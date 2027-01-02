'use strict';
/* Fabrique les 20 bots de la course temps réel Brest → La Corogne (api/_lib/rt/bots-brest-corogne-1.json).
   La météo de la course est fixée par son numéro : les trajectoires se calculent donc à l'avance, avec le moteur figé de la
   course, et le serveur n'a plus qu'à les lire à l'heure voulue. Chaque bot suit la route conseillée, décalée de quelques
   dizaines de milles, avec des décisions espacées et des réglages de pilote automatique : il est toujours plus lent.
   Lancement : node scripts/bots-corogne.js (une minute) */
const fs = require('fs'), path = require('path');
const { makeSandbox } = require('../api/_lib/engine');
const RACE = 'brest-corogne-1', VER = 1, NB = 20, PAS = 600, MAX = 41.5 * 3600, AVANCE = 75 * 60; // AVANCE : retard minimal sur la référence
const NOMS = ['Korrigan', 'Ankou', 'Kouign', 'Bigorneau', 'Goéland', 'Cormoran', 'Bernique', 'Triskell', 'Ajonc', 'Galette', 'Chistr', 'Biniou', 'Palourde', 'Macareux', 'Goémon', 'Farz', 'Menhir', 'Tourteau', 'Suroît', 'Noroît'];
const SB = makeSandbox(require(`../api/_lib/rt/engine-v${VER}.js`).replace("'use strict';", "'use strict'; window.__G = s => eval(s);")), G = SB.__G, E = SB.__ENGINE, avec = (v, c) => { SB.__A = v; return G(c); };
const rng = s => () => (s = (s * 1103515245 + 12345) % 2147483648) / 2147483648;
const R0 = G(`(() => { rtSetup('${RACE}'); const s0 = rtStart('${RACE}'), b = rtBoat(s0); b.t = 0;
  const dest = COURSE.marks[COURSE.marks.length - 1], st = makeRouteState(dest, b, false, null); let x, n = 0; while ((x = routeStep(st)) === null && ++n < 5000);
  return flatNodes(st.best).map(n => ({ t: n.t, lat: n.lat, lon: n.lon })); })()`);
// un point tous les 8 nm environ
const R = R0.flatMap((p, i) => { const q = R0[i + 1]; if (!q) return [p]; const n = Math.max(1, Math.round(Math.hypot(q.lat - p.lat, (q.lon - p.lon) * 0.7) * 60 / 8)); return Array.from({ length: n }, (_, j) => ({ t: p.t + (q.t - p.t) * j / n, lat: p.lat + (q.lat - p.lat) * j / n, lon: p.lon + (q.lon - p.lon) * j / n })); });
// route décalée : écart en travers, nul au départ et à l'arrivée, qui varie lentement
function deforme(amp, r) {
  const a = [r() - 0.5, r() - 0.5, r() - 0.5].map(x => x * 2), N = R.length - 1;
  return R.map((p, i) => { const u = i / N, k = Math.sin(Math.PI * u) ** 0.8 * (a[0] + 0.7 * a[1] * Math.sin(2 * Math.PI * u) + 0.5 * a[2] * Math.sin(3 * Math.PI * u)) * amp;
    const q = R[Math.min(N, i + 1)], o = R[Math.max(0, i - 1)], dx = (q.lon - o.lon) * Math.cos(p.lat * Math.PI / 180), dy = q.lat - o.lat, l = Math.hypot(dx, dy) || 1;
    return { lat: p.lat + (-dx / l) * k / 60, lon: p.lon + (dy / l) * k / 60 / Math.cos(p.lat * Math.PI / 180) }; });
}
// pres : angle au près du bot (46 à 60°, les bateaux s'écartent dès le départ)
function decide(route, st, t, flou, pres) {
  return avec({ R: route, b: { lat: st.b.lat, lon: st.b.lon, hdg: st.b.hdg }, flou, pres }, `(() => { const { R, b, flou, pres } = globalThis.__A; let bi = 0, bd = 1e9;
    R.forEach((n, i) => { const d = gcDist(b.lat, b.lon, n.lat, n.lon); if (d < bd) { bd = d; bi = i; } });
    const F = COURSE.marks[COURSE.marks.length - 1], dF = gcDist(b.lat, b.lon, F.lat, F.lon), dR = gcDist(R[bi].lat, R[bi].lon, F.lat, F.lon);
    let tg = F; if (dF > 12) for (let i = bi; i < R.length; i++) if (gcDist(b.lat, b.lon, R[i].lat, R[i].lon) > 14 && gcDist(R[i].lat, R[i].lon, F.lat, F.lon) < dF) { tg = R[i]; break; }
    const w = wind(b.lat, b.lon, ${t}), tw = norm180(w.twd - gcBrg(b.lat, b.lon, tg.lat, tg.lon)), side = Math.sign(norm180(w.twd - b.hdg)) || 1, a = Math.abs(tw);
    const v = a < pres ? side * pres : a > 158 ? side * 154 : Math.round(tw + flou); return { v, turn: Math.sign(v) !== side, dF }; })()`);
}
function court(route, seed, r, pasDec) {
  let st = E.rtStart(RACE, undefined, seed), next = 0, pens = 0; const pts = [], pres = Math.round(46 + 14 * r());
  for (let t = 0; t < MAX; t += PAS / 2) {
    const os = []; if (t >= next) { const d = decide(route, st, t, (r() - 0.5) * 8, pres);
      if (d.turn && t > 0) os.push([t, 'm', { type: 'turn', toTwa: d.v }]); os.push([t, 'c', ['twa', d.v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0, 2, -1]]);
      next = t + (d.dF < 25 ? 300 : pasDec * (0.7 + 0.6 * r())); }
    if (t % PAS === 0) pts.push([+st.b.lat.toFixed(4), +st.b.lon.toFixed(4), Math.round(st.b.hdg), +(st.b.spd || 0).toFixed(1), st.b.sail, (st.b.fly || 0) > 0.5 ? 1 : 0]);
    const x = E.rtAdvance(RACE, st, os, t + PAS / 2); st = x.state; pens = x.pens;
    if (x.finished) return { T: Math.round(x.T), pts, pens, fin: [+st.b.lat.toFixed(4), +st.b.lon.toFixed(4)] };
  }
  return { T: null, pts, pens, b: st.b };
}
if (require.main === module) {
  const ref = R[R.length - 1].t, h = s => s == null ? '—' : (s / 3600).toFixed(2); console.log('route', R.length, 'nœuds', h(ref), 'h');
  const bots = [], min = +process.env.REF || 36.38 * 3600; let k = 0;
  while (bots.length < NB && k < 90) { const r = rng(1000 + 77 * k), amp = 8 + 34 * r(), pas = 2400 + 5400 * r(), x = court(deforme(amp, r), 500 + k, r, pas); k++;
    const ok = x.T && x.T >= min + AVANCE; console.log(k, 'écart', amp.toFixed(0), 'nm, décision', (pas / 60).toFixed(0), 'min →', h(x.T), 'pénalités', x.pens, ok ? 'gardé' : 'écarté' + (x.b ? ` ${x.b.lat.toFixed(2)} ${x.b.lon.toFixed(2)}` : ''));
    if (ok) { // ligne de départ : bateaux côte à côte tous les 150 m, sur deux rangs (sinon superposés en 3D) ; l'écart s'efface à l'arrivée
      const i = bots.length, dx = (i - (NB - 1) / 2) * 150 / 1852, dy = (i % 2 ? 90 : -90) / 1852, [fa, fo] = x.fin;
      x.pts.forEach(p => { const c = Math.cos(p[0] * Math.PI / 180), q = Math.min(1, Math.hypot(p[0] - fa, (p[1] - fo) * c) * 60 / 12); p[0] = +(p[0] + dy * q / 60).toFixed(5); p[1] = +(p[1] + dx * q / 60 / c).toFixed(5); });
      bots.push({ n: '🤖 ' + NOMS[i], T: x.T, fin: x.fin, pts: x.pts }); } }
  if (bots.length < NB) throw new Error('pas assez de bots');
  fs.writeFileSync(path.join(__dirname, '..', 'api', '_lib', 'rt', `bots-${RACE}.json`), JSON.stringify({ race: RACE, ver: VER, pas: PAS, bots }));
}
module.exports = { court, deforme, R };
