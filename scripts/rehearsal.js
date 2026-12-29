'use strict';
/* Répétition générale de la course temps réel Brest → La Corogne, sur la base en mémoire et l'horloge simulée :
   160 inscrits pour 150 places (liste d'attente, désinscriptions avant le départ), des bots qui jouent en direct (ordres
   toutes les 1 à 2 h, en suivant la route), d'autres qui partent sur un journal (routage appliqué, perf conseillée,
   attaque ou prudent), d'autres absents, quelques-uns qui reprennent la main en cours de route, un qui spamme ;
   le serveur calcule toutes les 5 min simulées jusqu'à la fermeture. On vérifie la chaîne entière et on mesure.
   Lancement : node scripts/rehearsal.js [nombre de places] (défaut 150) */
process.env.NODE_ENV = 'test';
process.env.CRON_SECRET = 'test-secret';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { setDb } = require('../api/_lib/db');
const { makeSandbox, scriptOf, loadRtEngine } = require('../api/_lib/engine');
const mem = require('./memdb').memDb(); setDb(mem);

const PLACES = +process.argv[2] || 150, N = PLACES + 10, T_ALL = Date.now();
// moteur « bots » : le même jeu, avec un accès aux fonctions internes (vent, routeur, conversion du routage en journal)
const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const SB = makeSandbox(scriptOf(html).replace("'use strict';", "'use strict'; window.__G = s => eval(s);")), G = SB.__G, avec = (vars, code) => { SB.__A = vars; return G(code); };
const E = loadRtEngine(SB.__ENGINE.rtVersion), RACE = E.rtRaces()[0];
const START = Date.parse('2027-01-04T20:00:00Z'), CLOSE = START + 42 * 3600_000;
const at = (s) => { process.env.TEST_NOW = new Date(START + s * 1000).toISOString(); };
mem._rtRace({ id: RACE, course: 'corogne', cls: 'imoca', ver: E.rtVersion, start_at: new Date(START).toISOString(), closes_at: new Date(CLOSE).toISOString(), places: PLACES });

async function call(file, { method = 'GET', body, query = {}, headers = {} } = {}) {
  const fn = require(`../api/${file}`);
  let status = 200, json; const hdr = {};
  const res = { headersSent: false, setHeader: (k, v) => { hdr[k] = v; }, status(s) { status = s; return this; }, json(j) { json = j; this.headersSent = true; return this; } };
  await fn({ method, body, query, headers: { 'x-forwarded-for': '1.2.3.4', ...headers } }, res);
  return { status, json, hdr };
}
const post = (P, body) => call('race.js', { method: 'POST', body: { race: RACE, id: P.id, token: P.token, ...body } });
const tick = () => call('race.js', { method: 'POST', query: { a: 'tick' }, headers: { authorization: 'Bearer test-secret' } });
const rnd = (() => { let s = 12345; return () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648; })();
const ctl = (mode, v, extra) => [mode, v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0].concat(extra || []);

// ---- route de référence depuis le départ, et journal « routage appliqué » tiré du jeu lui-même ----
const R = G(`(() => { rtSetup('${RACE}'); const s0 = rtStart('${RACE}'), b = rtBoat(s0); b.t = 0;
  const dest = COURSE.marks[COURSE.marks.length - 1], st = makeRouteState(dest, b, false, null); let x, n = 0; while ((x = routeStep(st)) === null && ++n < 5000);
  return flatNodes(st.best).map(n => ({ t: n.t, lat: n.lat, lon: n.lon, twa: n.twa })); })()`);
function journalPlan(lv, kit) { // « Appliquer le routage » du jeu, avec la garde-robe du joueur : points à l'endroit, compilés comme dans le jeu (armés à l'enregistrement)
  return avec({ R, kit }, `(() => { const { R, kit } = globalThis.__A, id = '${RACE}', s0 = rtStart(id, kit || undefined);
    const comp = (pts, arm) => [[arm, 'p', { r: 1 }]].concat(pts.map(p => [arm, 'p', { la: p.la, lo: p.lo, h: p.h, tl: Math.round(Math.max(p.t, arm) + 6 * 3600),
      o: [['c', [p.mode === 'fin' ? 'cap' : p.mode, p.v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0, 2, ${lv}]]], ...(p.mode === 'fin' ? { go: [COURSE.marks[COURSE.marks.length - 1].lat, COURSE.marks[COURSE.marks.length - 1].lon] } : {}) }]));
    const g = rtJGenInit(R, s0, 60); g.id = id; g.st0t = 0; let n = 0; while (!g.done && n++ < 2000) rtJGenStep(g, comp);
    return comp(g.pts, 0); })()`);
}
// bot en direct : depuis sa dernière position connue, vise la route 15 nm devant et en tire l'angle au vent
function liveDecision(st, t) {
  return avec({ R, b: { lat: st.b.lat, lon: st.b.lon, hdg: st.b.hdg } }, `(() => { const { R, b } = globalThis.__A;
    let bi = 0, bd = 1e9; R.forEach((n, i) => { const d = gcDist(b.lat, b.lon, n.lat, n.lon); if (d < bd) { bd = d; bi = i; } });
    const tg = R[Math.min(R.length - 1, bi + 1)], w = wind(b.lat, b.lon, ${t}), hT = gcBrg(b.lat, b.lon, tg.lat, tg.lon), twaT = norm180(w.twd - hT);
    const side = Math.sign(norm180(w.twd - b.hdg)) || 1, a = Math.abs(twaT);
    const v = a < 42 ? side * 42 : a > 165 ? side * 160 : Math.round(twaT); return { v, turn: Math.sign(v) !== side }; })()`);
}

(async () => {
  console.log(`Répétition : ${N} inscrits pour ${PLACES} places, route de référence ${R.length} nœuds (${(R[R.length - 1].t / 3600).toFixed(1)} h au routeur)`);
  // ---- inscriptions la veille ----
  at(-86400);
  const P = [];
  for (let i = 0; i < N; i++) { const r = await call('register.js', { method: 'POST', body: { name: 'Bot' + String(i + 1).padStart(3, '0') }, headers: { 'x-forwarded-for': `10.${i >> 8}.${i & 255}.7` } }); assert.ok(r.json && r.json.id, JSON.stringify(r.json)); P.push(r.json); }
  const KITS = [undefined, ['j3', 'j2', 'j1', 'fr0', 'a2'], ['j3', 'j1', 'fr0', 'c0', 'gk']];
  let wait = 0; for (const [i, X] of P.entries()) { const k = KITS[i % 7 === 0 ? 1 : i % 11 === 0 ? 2 : 0]; const r = await post(X, { a: 'join', ...(k ? { kit: k } : {}) }); assert.ok([200].includes(r.status), JSON.stringify(r.json)); if (r.json.status === 'wait') wait++; }
  assert.equal(wait, N - PLACES);
  // 6 désinscriptions la veille : les 6 premiers de la liste d'attente prennent leur place
  let prom = 0; for (const X of P.slice(20, 26)) { const r = await post(X, { a: 'leave' }); if (r.json.promoted) prom++; }
  const info0 = (await call('race.js', { query: { a: 'info', race: RACE } })).json;
  assert.equal(info0.entered, PLACES); assert.equal(info0.waiting, N - PLACES - 6); assert.equal(prom, 6);
  console.log(`✅ inscriptions : ${info0.entered} places prises, ${info0.waiting} en liste d'attente, 6 désinscriptions → 6 promus`);

  // ---- rôles : en direct, journal (perf conseillée / attaque / prudent), absents, reprise en main, spammeur ----
  const ins = []; for (const X of P) { const m = (await post(X, { a: 'me' })).json; if (m.status === 'in') ins.push(X); }
  const role = {}; ins.forEach((X, i) => { role[X.id] = i % 3 === 0 ? 'live' : i % 3 === 1 ? 'journal' : 'absent'; });
  const takeOver = ins.filter((X, i) => role[X.id] === 'journal' && i % 5 === 1).slice(0, 10).map(X => X.id), spammer = ins.find(X => role[X.id] === 'live');
  const plans = {}, planOf = (lv, kit) => plans[lv + '|' + kit] || (plans[lv + '|' + kit] = journalPlan(lv, kit ? JSON.parse(kit) : null));
  at(-3600);
  let jn = 0; for (const [i, X] of ins.entries()) if (role[X.id] === 'journal') { const lv = i % 7 === 1 ? 1 : i % 7 === 4 ? -1 : 0; X.lv = lv; const e = mem._rt.entries.find(e => e.player_id === X.id); const r = await post(X, { a: 'journal', pts: planOf(lv, e.kit ? JSON.stringify(e.kit) : '') }); assert.equal(r.status, 200, JSON.stringify(r.json)); jn++; }
  // les bots en direct règlent leur angle avant le départ (appliqué au départ)
  for (const X of ins) if (role[X.id] === 'live') { const r = await post(X, { a: 'order', o: ['c', ctl('twa', R[1].twa > 0 ? 45 : -45)] }); assert.equal(r.status, 200); X.next = 1800 + Math.floor(rnd() * 3600); }
  console.log(`✅ avant le départ : ${jn} journaux enregistrés (${Object.keys(plans).length} routages différents, ≈ ${Object.values(plans)[0].length} ordres chacun), ${ins.filter(X => role[X.id] === 'live').length} bots en direct réglés`);

  // ---- course : calcul toutes les 5 min simulées ----
  const ticks = [], stats = { orders: 0, refused: 0, spam429: 0, live: 0 }; let maxFleet = 0, closedAt = null, lastTick = null;
  for (let t = -300; t <= 48 * 3600 + 600; t += 300) {
    // actions des bots dans cette tranche
    for (const X of ins) {
      const isLive = role[X.id] === 'live' || (takeOver.includes(X.id) && t >= 12 * 3600);
      if (!isLive || t < 0) continue;
      if (X.next === undefined) X.next = t;
      if (t < X.next || X.done) continue;
      at(t + 60);
      const m = (await post(X, { a: 'me' })).json; if (m.finished) { X.done = true; continue; }
      if (!m.state) { X.next = t + 600; continue; }
      const d = liveDecision(m.state, t + 60);
      const os = d.turn ? [['m', { type: 'turn', toTwa: d.v }], ['c', ctl('twa', d.v)]] : [['c', ctl('twa', d.v)]];
      for (const o of os) { const r = await post(X, { a: 'order', o }); stats.orders++; if (r.status !== 200) stats.refused++; }
      if (X === spammer && t > 3600 && t < 7200) for (let k = 0; k < 15; k++) { const r = await post(X, { a: 'order', o: ['c', ctl('twa', d.v + (k % 2 ? 1 : -1))] }); if (r.status === 429) stats.spam429++; }
      stats.live++; X.next = t + 3600 + Math.floor(rnd() * 3600);
    }
    at(t + 300 + 40);
    const r = await tick(); assert.equal(r.status, 200, JSON.stringify(r.json));
    const x = r.json.races[0]; lastTick = x;
    if (x.ms !== undefined) { ticks.push(x.ms); assert.equal(x.errors, 0, 'aucune erreur de calcul'); }
    if (t % 3600 === 0 && t > 0) { const f = await call('race.js', { query: { a: 'fleet', race: RACE } }); maxFleet = Math.max(maxFleet, JSON.stringify(f.json).length); }
    if (x.status === 'closed') { closedAt = t + 300; break; }
  }
  // ---- bilan ----
  const fleet = (await call('race.js', { query: { a: 'fleet', race: RACE } })).json, byName = new Map(fleet.boats.map(b => [b.n, b]));
  const res = { live: [], journal: [], absent: [], takeover: [] };
  for (const X of ins) { const b = byName.get(X.name); const k = takeOver.includes(X.id) ? 'takeover' : role[X.id]; res[k].push(b); }
  const fin = a => a.filter(b => b.T != null), med = a => { const v = a.slice().sort((x, y) => x - y); return v.length ? v[v.length >> 1] : null; }, hh = s => s == null || !isFinite(s) ? '—' : `${Math.floor(Math.round(s / 60) / 60)} h ${String(Math.round(s / 60) % 60).padStart(2, '0')}`;
  for (const [k, a] of Object.entries(res)) console.log(`   ${k.padEnd(8)} ${String(fin(a).length).padStart(3)}/${a.length} arrivés, temps médian ${hh(med(fin(a).map(b => b.T)))}, meilleur ${hh(Math.min(...fin(a).map(b => b.T)))}, distance médiane restante ${med(a.filter(b => b.T == null).map(b => b.d)) ?? 0} nm`);
  const jr = { 0: [], 1: [], '-1': [] }; ins.filter(X => role[X.id] === 'journal' && !takeOver.includes(X.id)).forEach(X => jr[X.lv].push(byName.get(X.name)));
  console.log(`   journal : conseillée ${hh(med(fin(jr[0]).map(b => b.T)))} (${fin(jr[0]).length}/${jr[0].length}), attaque ${hh(med(fin(jr[1]).map(b => b.T)))} (${fin(jr[1]).length}/${jr[1].length}), prudent ${hh(med(fin(jr[-1]).map(b => b.T)))} (${fin(jr[-1]).length}/${jr[-1].length})`);
  if (process.env.RH_DEBUG) ins.filter(X => role[X.id] === 'journal' && !takeOver.includes(X.id)).forEach(X => { const b = byName.get(X.name), e = mem._rt.entries.find(e => e.player_id === X.id), st = mem._rt.states.get(RACE + '|' + X.id);
    console.log('   ', X.name, 'lv', X.lv, 'kit', JSON.stringify(e.kit), 'T', hh(b.T), 'd', b.d, 'pens', st && st.pens, 'pos', b.lat, b.lon); });
  // classement : arrivés au temps, puis en mer à la distance
  const B = fleet.boats; for (let i = 1; i < B.length; i++) { const a = B[i - 1], b = B[i]; assert.ok(a.T != null ? (b.T == null || a.T <= b.T) : (b.T == null && a.d <= b.d + 1e-6), `classement ${i}`); }
  assert.equal(B.length, PLACES);
  console.log(`✅ classement cohérent : ${fin(B).length} arrivés au temps, ${B.length - fin(B).length} en mer à la distance`);
  assert.ok(stats.spam429 > 0, 'le spammeur est freiné'); assert.equal(stats.refused, 0, 'les ordres normaux passent');
  console.log(`✅ ordres en direct : ${stats.orders} acceptés sur ${stats.live} décisions, spammeur freiné ${stats.spam429} fois sur 15`);
  // rejeu : un bateau recalculé d'un seul tenant arrive au même endroit que le serveur, tranche par tranche
  const sample = [res.live[0], res.journal[0], res.takeover[0], res.absent[0]].filter(Boolean);
  for (const b of sample) {
    const X = ins.find(x => x.name === b.n), me = (await post(X, { a: 'me' })).json;
    const ords = mem._rt.orders.filter(o => o.race_id === RACE && o.player_id === X.id).sort((a, c) => a.t - c.t || a.id - c.id).map(o => [o.t, o.kind, o.data]);
    const st0 = E.rtStart(RACE, me.kit || undefined, E.rtSeed(X.id)), r = E.rtAdvance(RACE, st0, ords, me.state.t);
    const dm = G(`gcDist(${r.state.b.lat}, ${r.state.b.lon}, ${me.state.b.lat}, ${me.state.b.lon}) * 1852`);
    assert.ok(dm < 0.01, `${b.n} : rejeu d'un seul tenant à ${dm.toFixed(3)} m du serveur`);
  }
  console.log(`✅ rejeu d'un seul tenant identique au calcul par tranches de 5 min (${sample.length} bateaux, écart 0 m)`);
  const info1 = (await call('race.js', { query: { a: 'info', race: RACE } })).json;
  assert.equal(info1.status, 'closed'); const late = await post(ins[0], { a: 'order', o: ['c', ctl('twa', 60)] }); assert.equal(late.status, 409);
  ticks.sort((a, b) => a - b);
  console.log(`✅ ligne fermée à ${hh(closedAt)} de course ; ordre après la fermeture refusé`);
  console.log(`   calculs : ${ticks.length}, médiane ${ticks[ticks.length >> 1]} ms, max ${ticks[ticks.length - 1]} ms ; flotte au plus ${(maxFleet / 1024).toFixed(1)} Ko ; durée totale ${((Date.now() - T_ALL) / 1000).toFixed(0)} s`);
})().catch(e => { console.error('❌', e && e.stack || e); process.exit(1); });
