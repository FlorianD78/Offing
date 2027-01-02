'use strict';
/* Bots de la course en temps réel : des bateaux d'accompagnement, hors classement. Leurs trajectoires sont calculées à l'avance
   (scripts/bots-corogne.js) et simplement lues ici : ils n'ont ni profil, ni place, ni ligne en base, et n'entrent jamais dans
   le calcul des positions, le classement, la médiane ou les récompenses. Le 🤖 du nom est interdit dans un pseudo de joueur. */
const { RT, nm } = require('./race');
// require écrits en clair pour que Vercel embarque les fichiers
const FILES = { 'brest-corogne-1': () => require('./rt/bots-brest-corogne-1.json') };
const botsOf = (raceId) => { try { return Object.hasOwn(FILES, raceId) ? FILES[raceId]() : null; } catch (e) { console.error('bots', raceId, e && e.message); return null; } };
const countBots = (raceId) => { const f = botsOf(raceId); return f ? f.bots.length : 0; };
const mix = (a, b, u) => +(a + (b - a) * u).toFixed(5);
function posAt(f, b, t) {
  if (t >= b.T) return [b.fin[0], b.fin[1]];
  const i = Math.min(b.pts.length - 1, Math.floor(t / f.pas)), p = b.pts[i], q = b.pts[i + 1], t1 = q ? (i + 1) * f.pas : b.T, e = q || b.fin;
  return [mix(p[0], e[0], (t - i * f.pas) / (t1 - i * f.pas)), mix(p[1], e[1], (t - i * f.pas) / (t1 - i * f.pas))];
}
// positions des bots à t (secondes de course), au format de la flotte ; r: null, bot: 1
function fleetBots(raceId, t, finish) {
  const f = botsOf(raceId); if (!f || !(t >= 0)) return [];
  return f.bots.map(b => {
    const fin = t >= b.T, p = posAt(f, b, t), s = b.pts[Math.min(b.pts.length - 1, Math.floor(t / f.pas))], tl = [];
    if (!fin) for (let k = Math.floor(t / RT.tailEvery) * RT.tailEvery; k >= 0 && tl.length < RT.tailPts; k -= RT.tailEvery) tl.unshift(posAt(f, b, k));
    return { n: b.n, bot: 1, r: null, lat: p[0], lon: p[1], h: s[2], s: fin ? 0 : +((s[3] + (b.pts[Math.floor(t / f.pas) + 1] || s)[3]) / 2).toFixed(1), sl: s[4], f: fin ? 0 : s[5], T: fin ? b.T : null, d: fin ? 0 : +nm(p[0], p[1], finish.lat, finish.lon).toFixed(1), tl };
  });
}
// trace d'un bot jusqu'à t seulement (sa route à venir n'est pas donnée)
function traceBot(raceId, name, t) {
  const f = botsOf(raceId), b = f && f.bots.find(x => x.n === name); if (!b || !(t >= 0)) return null;
  const pts = b.pts.map((p, i) => [i * f.pas, p[0], p[1]]).filter(p => p[0] <= t && p[0] < b.T); if (t >= b.T) pts.push([b.T, b.fin[0], b.fin[1]]);
  return { n: b.n, pts };
}
module.exports = { countBots, fleetBots, traceBot };
