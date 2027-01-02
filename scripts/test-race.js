'use strict';
// Tests de la course en temps réel (/api/race) avec la base en mémoire : inscriptions et liste d'attente, ordres et limites,
// journal, calcul toutes les 5 min (identique au moteur appelé directement), flotte, fermeture.
process.env.NODE_ENV = 'test';
process.env.CRON_SECRET = 'test-secret';
const assert = require('assert');
const path = require('path');
const { setDb } = require('../api/_lib/db');
const { loadEngine } = require('../api/_lib/engine');
const E = loadEngine(path.join(__dirname, '..', 'public', 'index.html'));
const mem = require('./memdb').memDb(); setDb(mem);
const KIT5 = ['j3', 'j2', 'j1', 'fr0', 'a2']; // course au large : 5 voiles au choix (+ tourmentin)

const RACE = E.rtRaces()[0], START = Date.parse('2027-01-04T20:00:00Z');
const at = (s) => { process.env.TEST_NOW = new Date(START + s * 1000).toISOString(); }; // s : secondes de course (négatif avant le départ)
mem._rtRace({ id: RACE, course: 'corogne', cls: 'imoca', ver: E.rtVersion, start_at: new Date(START).toISOString(), closes_at: new Date(START + 48 * 3600_000).toISOString(), places: 3 });

async function call(file, { method = 'GET', body, query = {}, headers = {} } = {}) {
  const fn = require(`../api/${file}`);
  let status = 200, json; const hdr = {};
  const res = { headersSent: false, setHeader: (k, v) => { hdr[k] = v; }, status(s) { status = s; return this; }, json(j) { json = j; this.headersSent = true; return this; } };
  await fn({ method, body, query, headers: { 'x-forwarded-for': '1.2.3.4', ...headers } }, res);
  return { status, json, hdr };
}
const post = (body) => call('race.js', { method: 'POST', body: { race: RACE, ...body } });
const as = (P) => ({ id: P.id, token: P.token });
const tick = () => call('race.js', { method: 'POST', query: { a: 'tick' }, headers: { authorization: 'Bearer test-secret' } });
const ctl = (mode, v) => [mode, v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0];

(async () => {
  at(-86400);
  const P = [];
  for (const [i, n] of ['Anne', 'Bruno', 'Chloé', 'David', 'Emma', 'Fanny'].entries()) { const r = await call('register.js', { method: 'POST', body: { name: n }, headers: { 'x-forwarded-for': '10.0.0.' + i } }); assert.ok(r.json.id); P.push(r.json); }
  const [A, B, C, D, Em, F] = P;
  let r = await call('race.js', { query: { a: 'info', race: RACE } });
  assert.equal(r.status, 200); assert.equal(r.json.status, 'open'); assert.equal(r.json.entered, 0); assert.equal(r.json.places, 3); assert.match(r.hdr['cache-control'], /s-maxage/);

  // ---- inscriptions : 3 places, puis liste d'attente ----
  r = await post({ a: 'join', ...as(A), kit: ['j1', 'j1', 'j1'] }); assert.equal(r.status, 400, 'garde-robe invalide');
  r = await post({ a: 'join', ...as(A), kit: KIT5 }); assert.equal(r.json.status, 'in');
  for (const X of [B, C]) { const j = await post({ a: 'join', ...as(X) }); assert.equal(j.json.status, 'in', JSON.stringify(j.json)); }
  r = await post({ a: 'join', ...as(D) }); assert.deepEqual([r.json.status, r.json.pos], ['wait', 1]);
  r = await post({ a: 'join', ...as(Em) }); assert.deepEqual([r.json.status, r.json.pos], ['wait', 2]);
  r = await post({ a: 'join', id: A.id, token: B.token }); assert.equal(r.status, 401);
  r = await post({ a: 'leave', ...as(A) }); assert.ok(r.json.left && r.json.promoted);
  assert.equal((await post({ a: 'me', ...as(D) })).json.status, 'in', 'le premier de la liste d\'attente prend la place');
  r = await post({ a: 'me', ...as(Em) }); assert.deepEqual([r.json.status, r.json.pos], ['wait', 1]);
  console.log('✅ inscriptions : 3 places, liste d\'attente, désinscription → le premier en attente prend la place');
  let lim = 0; for (let k = 0; k < 4; k++) { if ((await post({ a: 'join', ...as(F) })).status === 429) lim++; if ((await post({ a: 'leave', ...as(F) })).status === 429) lim++; }
  assert.ok(lim > 0); console.log('✅ inscriptions et désinscriptions : 5 par heure au plus');
  r = await post({ a: 'kit', ...as(B), kit: KIT5 }); assert.equal(r.status, 200); assert.deepEqual(r.json.kit, KIT5);

  // ---- ordres : validation, avant le départ (appliqués au départ), réserve anti-spam ----
  for (const bad of [['z', 1], ['c', ['cap', 9999, 0.25, 1, 1, 1, 0, 0, 0]], ['c', [1, 2, 3]], ['m', { type: 'turn', hack: 1 }], ['m', { type: 'sail', toSail: 'x' }]]) {
    r = await post({ a: 'order', ...as(B), o: bad }); assert.equal(r.status, 400, JSON.stringify(bad));
  }
  r = await post({ a: 'order', ...as(Em), o: ['x', null] }); assert.equal(r.status, 403, 'pas d\'ordre depuis la liste d\'attente');
  r = await post({ a: 'order', ...as(B), o: ['c', ctl('twa', -50).concat([3, 0.95])] }); assert.equal(r.status, 400, 'mode jeu fermé inconnu');
  r = await post({ a: 'order', ...as(B), o: ['c', ctl('twa', -50).concat([1, 1.2])] }); assert.equal(r.status, 400, 'niveau de perf inconnu');
  r = await post({ a: 'order', ...as(B), o: ['c', ctl('twa', -50)] }); assert.equal(r.status, 200); assert.equal(r.json.t, 0);
  const codes = []; for (let k = 0; k < 8; k++) codes.push((await post({ a: 'order', ...as(D), o: ['c', ctl('twa', -50)] })).status);
  assert.deepEqual(codes, [200, 200, 200, 200, 200, 200, 429, 429]);
  r = await post({ a: 'order', ...as(D), o: ['c', ctl('twa', -50)] }); assert.equal(r.status, 429); assert.equal(r.hdr['retry-after'], '300', '3 dépassements → 5 min');
  at(-86400 + 200); r = await post({ a: 'order', ...as(D), o: ['c', ctl('twa', -50)] }); assert.equal(r.status, 429);
  at(-86400 + 301); r = await post({ a: 'order', ...as(D), o: ['c', ctl('twa', -50)] }); assert.equal(r.status, 200);
  console.log('✅ ordres : 6 d\'affilée puis 1 toutes les 10 s ; 3 dépassements → bloqué 5 min ; ordres invalides refusés');

  // ---- journal : points programmés, 30 s entre deux enregistrements ----
  const J = [[0, 'c', ctl('twa', -50)], [6 * 3600 + 3, 'c', ctl('twa', 50)], [14 * 3600 + 1, 'c', ctl('twa', -55)], [20 * 3600, 'c', ctl('twa', -75)]];
  r = await post({ a: 'journal', ...as(C), pts: J, doc: { pts: 4 } }); assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await post({ a: 'journal', ...as(C), pts: J }); assert.equal(r.status, 429);
  r = await post({ a: 'journal', ...as(C), pts: [[10, 'c', ctl('twa', -50)], [5, 'x', null]] }); assert.equal(r.status, 400, 'points dans le désordre');
  r = await post({ a: 'journal', ...as(C), pts: Array.from({ length: 201 }, (_, i) => [i, 'x', null]) }); assert.equal(r.status, 400);
  // points à l'endroit : validation stricte, réservés au journal
  const pt = (x) => [0, 'p', x], c15 = ctl('twa', 80).concat([1, 0]);
  for (const bad of [{ r: 2 }, { la: 48, lo: -5, h: 180, tl: 7200, o: [] }, { la: 91, lo: -5, h: 180, tl: 7200, o: [['c', c15]] }, { la: 48, lo: -5, h: 180, tl: 7200, o: [['x', null]] },
    { la: 48, lo: -5, h: 180, tl: 7200, o: [['c', c15]], hack: 1 }, { la: 48, lo: -5, h: 180, tl: 7200, o: [['c', c15]], go: [1] }, { la: 48, lo: -5, h: 180, tl: 7200, o: [['p', { r: 1 }]] }]) {
    at(-3600 + 31 * (1 + Math.random())); r = await post({ a: 'journal', ...as(B), pts: [pt(bad)] }); assert.equal(r.status, 400, JSON.stringify(bad));
  }
  r = await post({ a: 'order', ...as(B), o: ['p', { r: 1 }] }); assert.equal(r.status, 400, 'point à l\'endroit hors journal');
  at(-3600 + 200); r = await post({ a: 'journal', ...as(B), pts: [pt({ r: 1 }), pt({ la: 48.2, lo: -4.9, h: 200, tl: 7200, o: [['c', c15]], go: [43.43, -8.42] })] }); assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await post({ a: 'journal', ...as(B), pts: [] }); at(-3600 + 240); r = await post({ a: 'journal', ...as(B), pts: [pt({ r: 1 })] }); assert.equal(r.status, 200);
  console.log('✅ journal : enregistré, 30 s entre deux envois, 200 points au plus ; points à l\'endroit validés (7 refus), réservés au journal');

  // ---- départ ----
  at(10); r = await post({ a: 'join', ...as(F) }); assert.equal(r.status, 400, 'départ décalé : garde-robe obligatoire');
  r = await post({ a: 'join', ...as(F), kit: KIT5 }); assert.equal(r.json.status, 'wait', 'en liste d\'attente au départ : y reste, pas de départ décalé (détail dans test-late)');
  r = await call('race.js', { method: 'POST', query: { a: 'tick' } }); assert.equal(r.status, 401);
  r = await tick(); assert.equal(r.json.races[0].skipped, 'avant le départ', 'marge de 30 s');
  at(3600 + 30); r = await tick(); const t1 = r.json.races[0]; assert.equal(t1.t, 3600); assert.equal(t1.advanced, 3); assert.equal(t1.status, 'running');
  at(2 * 3600 + 30); r = await tick(); assert.equal(r.json.races[0].t, 2 * 3600);
  // rejouer le même calcul ne change rien (pas de trace en double)
  r = await tick(); assert.equal(r.json.races[0].advanced, 0);
  // le calcul par tranches via la base = le moteur appelé d'un seul tenant
  const mc = await post({ a: 'me', ...as(C) }), direct = E.rtAdvance(RACE, E.rtStart(RACE, undefined, E.rtSeed(C.id)), J, 2 * 3600);
  assert.equal(mc.json.state.t, 2 * 3600); assert.equal(JSON.stringify(mc.json.state), JSON.stringify(direct.state));
  const mb = await post({ a: 'me', ...as(B) }), db_ = E.rtAdvance(RACE, E.rtStart(RACE, KIT5, E.rtSeed(B.id)), [[0, 'c', ctl('twa', -50)], [0, 'p', { r: 1 }]], 2 * 3600); // + journal vidé avant le départ
  assert.equal(JSON.stringify(mb.json.state), JSON.stringify(db_.state), 'garde-robe et ordre d\'avant le départ appliqués');
  assert.equal(mem._rt.states.get(RACE + '|' + C.id).trace.length, direct.trace.length);
  console.log(`✅ calcul : 2 tranches = moteur d'un seul tenant (${direct.state.b.log.toFixed(1)} nm en 2 h), calcul relancé sans effet`);
  r = await call('race.js', { query: { a: 'fleet', race: RACE } });
  assert.equal(r.json.boats.length, 3); assert.deepEqual(r.json.boats.map(b => b.r), [1, 2, 3]); assert.ok(r.json.boats.every((b, i, a) => !i || a[i - 1].d <= b.d)); assert.match(r.hdr['cache-control'], /s-maxage=120/);
  assert.ok(!JSON.stringify(r.json).includes(C.id), 'pas d\'identifiant de joueur dans la flotte publique');
  assert.ok(r.json.boats.every(b => b.tl.length >= 1) && r.json.med.length >= 1, 'traînes et trajectoire médiane');
  r = await call('race.js', { query: { a: 'trace', race: RACE, n: 'Chloé' } }); assert.equal(r.json.pts.length, direct.trace.length);
  r = await call('race.js', { query: { a: 'trace', race: RACE, n: 'Personne' } }); assert.equal(r.status, 404);
  // bots : à part, sans rang ni influence sur le classement, la médiane ou la base ; route à venir non publiée
  { const f = (await call('race.js', { query: { a: 'fleet', race: RACE } })).json; assert.equal(f.bots.length, 20); assert.ok(f.bots.every(b => b.bot === 1 && b.r === null && b.T === null && b.n.startsWith('🤖')));
    assert.ok(!f.boats.some(b => b.bot)); assert.equal(mem._rt.entries.filter(e => e.race_id === RACE && e.status === 'in').length, 3); assert.equal(f.med.at(-1)[1], +f.boats.map(b => b.lat).sort((x, y) => x - y)[1].toFixed(4), 'médiane des joueurs seulement');
    assert.equal((await call('race.js', { query: { a: 'info', race: RACE } })).json.bots, 20);
    const t = (await call('race.js', { query: { a: 'trace', race: RACE, n: f.bots[0].n } })).json; assert.ok(t.pts.length > 5 && t.pts.every(p => p[0] <= f.t), 'trace limitée au dernier calcul');
    assert.equal((await call('race.js', { query: { a: 'trace', race: RACE, n: '🤖 Inconnu' } })).status, 404);
    assert.equal((await call('register.js', { method: 'POST', body: { name: f.bots[0].n }, headers: { 'x-forwarded-for': '10.0.9.9' } })).status, 400, 'nom de bot impossible pour un joueur'); }
  console.log('✅ bots : 20 bateaux hors classement, sans place ni ligne en base, trace limitée au présent');
  console.log('✅ flotte publique : dernier point de chaque bateau, classée à la distance au but, en cache');

  // ordre en course : daté par le serveur, appliqué au calcul suivant ; un calcul déjà en cours n'est pas doublé
  at(2 * 3600 + 100); r = await post({ a: 'order', ...as(C), o: ['m', { type: 'turn' }] }); assert.equal(r.json.t, 2 * 3600 + 100);
  assert.ok(await mem.rtTickBegin(RACE, process.env.TEST_NOW)); r = await tick(); assert.equal(r.json.races[0].skipped, 'calcul déjà en cours'); mem._rt.races.get(RACE).tick_until = null;

  // ---- fermeture de la ligne ----
  at(48 * 3600 + 60); let n = 0; do { r = await tick(); n++; } while (r.json.races[0].status !== 'closed' && n < 20);
  assert.ok(n > 1, 'après une panne, rattrapage par tranches de 6 h avant de fermer'); assert.equal(r.json.races[0].status, 'closed');
  { const F = await mem.rtFleet(RACE), Bs = Array.isArray(F.boats) ? F.boats : F.boats.boats; // flotte publique = état de chaque bateau après le rattrapage (pas celui de la 1re tranche)
    for (const X of [B, C, D]) { const st = mem._rt.states.get(RACE + '|' + X.id).state.b, b = Bs.find(x => x.n === mem._name(X.id)); assert.ok(Math.abs(b.lat - st.lat) < 1e-4 && Math.abs(b.lon - st.lon) < 1e-4, 'flotte à jour après rattrapage'); } }
  r = await post({ a: 'order', ...as(B), o: ['x', null] }); assert.equal(r.status, 409);
  r = await tick(); assert.equal(r.json.races.length, 0, 'plus de calcul après la fermeture');
  console.log('✅ fermeture : ligne fermée à l\'heure prévue, ordres refusés ensuite');

  // ---- récompenses : rang final pour chaque partant, rien pour la liste d'attente ; titres vérifiés par le classement ----
  r = await call('race.js', { query: { a: 'fleet', race: RACE } }); const fin = r.json.boats;
  assert.ok(r.json.bots.every(b => b.T > 37 * 3600 && b.T < 41.5 * 3600 && b.r === null), 'bots arrivés, toujours sans rang'); assert.deepEqual(fin.map(b => b.r), [1, 2, 3]);
  for (const X of [B, C, D]) { const me = (await post({ a: 'me', ...as(X) })).json, b = fin.find(x => x.n === mem._name(X.id));
    assert.ok(me.closed); assert.deepEqual(me.award, { r: b.r, n: 3, fin: b.T != null }); }
  for (const X of [A, Em]) { r = await post({ a: 'me', ...as(X) }); assert.ok(r.json.closed); assert.equal(r.json.award, null, 'désinscrit ou liste d\'attente : pas partant, pas de récompense'); }
  const badge = async (X, ti) => { await call('account.js', { method: 'POST', body: { action: 'prog', id: X.id, token: X.token, prog: { pts: 10 }, badge: { lv: 2, st: 0, ti }, at: Date.now() } }); return (mem._badge(X.id) || {}).ti || null; };
  const top = fin[0], first = [B, C, D].find(X => mem._name(X.id) === top.n), other = [B, C, D].find(X => X !== first);
  assert.equal(await badge(other, 'a:rt1_pion'), 'a:rt1_pion', 'partant : titre de pionnier');
  assert.equal(await badge(Em, 'a:rt1_pion'), null, 'pas partant : pas de titre de pionnier');
  assert.equal(await badge(first, 'a:rt1_1'), top.T != null ? 'a:rt1_1' : null, 'vainqueur : titre s\'il est arrivé');
  assert.equal(await badge(other, 'a:rt1_1'), null, 'titre de vainqueur refusé aux autres');
  { const F = mem._rt.fleet.get(RACE), Bs = Array.isArray(F.boats) ? F.boats : F.boats.boats; Bs.find(x => x.n === top.n).T = 130000; } // arrivée simulée du premier
  assert.equal(await badge(first, 'a:rt1_1'), 'a:rt1_1', 'vainqueur arrivé : titre accordé'); assert.equal(await badge(first, 'a:rt1_2'), null, 'pas le titre d\'un autre rang');
  console.log(`✅ récompenses : rang final pour les ${fin.length} partants (${fin.filter(b => b.T != null).length} arrivés), titres de podium et de pionnier vérifiés, rien pour les désinscrits et la liste d'attente`);
  process.exit(0);
})().catch(e => { console.error('❌', e); process.exit(1); });
