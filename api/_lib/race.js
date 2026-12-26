'use strict';
// Course en temps réel : validation des ordres et calcul des positions toutes les 5 min (appelé par /api/race?a=tick)
const { HttpError } = require('./util');

// burst / refill / journalGap : rappel des règles appliquées en SQL (rt_order, rt_journal) et dans la base en mémoire des tests
const RT = { lateS: 7200, burst: 6, refill: 10, journalGap: 30, journalMax: 200, journalDocBytes: 20_000, margin: 30, catchUp: 6 * 3600, budgetMs: 40_000, changesPerHour: 5, tailEvery: 1800, tailPts: 12 };
// lateS : départ décalé possible jusqu'à 2 h après le départ (temps toujours compté depuis le départ officiel)
// budgetMs : temps de calcul au plus par appel (Vercel coupe à 60 s) ; les bateaux non avancés le seront au calcul suivant

// heure du serveur (TEST_NOW en test, pour faire avancer le temps)
const clock = () => (process.env.NODE_ENV === 'test' && process.env.TEST_NOW ? new Date(process.env.TEST_NOW) : new Date());
// secondes de course à l'instant d (négatif avant le départ)
const raceT = (race, d) => Math.floor((d.getTime() - new Date(race.start_at).getTime()) / 1000);

const num = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const flag = (v) => v === 0 || v === 1;
const int = (v, lo, hi) => Number.isInteger(v) && v >= lo && v <= hi;
const onlyKeys = (o, keys) => Object.keys(o).every(k => keys.includes(k));

// Un ordre = [genre, données] : 'c' réglages (même tableau que le journal du jeu, ctlOf, + mode jeu fermé et niveau de perf pour le journal), 'm' manœuvre, 'x' annulation de la dernière manœuvre
function checkOrder(kind, data, inP) {
  if (kind === 'x') return null;
  if (kind === 'p' && !inP) { // point du journal déclenché à l'endroit : { r: 1 } vide la file ; { la, lo, h, tl, o: [[c|m, données], …] } arme un point
    const p = data;
    if (!p || typeof p !== 'object' || Array.isArray(p) || !onlyKeys(p, ['r', 'la', 'lo', 'h', 'tl', 'o', 'go'])) throw new HttpError(400, 'point invalide');
    if (p.r !== undefined && p.r !== 1) throw new HttpError(400, 'point invalide');
    if (p.la === undefined) { if (p.r !== 1 || p.lo !== undefined || p.o !== undefined) throw new HttpError(400, 'point invalide'); return p; }
    if (!num(p.la, -90, 90) || !num(p.lo, -180, 180) || !num(p.h, 0, 360) || !int(p.tl, 0, 30 * 86400) || !Array.isArray(p.o) || p.o.length < 1 || p.o.length > 3) throw new HttpError(400, 'point invalide');
    if (p.go !== undefined && !(Array.isArray(p.go) && p.go.length === 2 && num(p.go[0], -90, 90) && num(p.go[1], -180, 180))) throw new HttpError(400, 'point invalide');
    p.o.forEach(x => { if (!Array.isArray(x) || x.length !== 2 || !['c', 'm'].includes(x[0])) throw new HttpError(400, 'point invalide'); checkOrder(x[0], x[1], true); });
    return p;
  }
  if (kind === 'c') {
    const c = data;
    if (!Array.isArray(c) || ![9, 12, 13, 15].includes(c.length)) throw new HttpError(400, 'réglages invalides');
    const ok = (c[0] === 'cap' || c[0] === 'twa') && num(c[1], -360, 360) && num(c[2], 0, 1) && flag(c[3]) && flag(c[4]) && flag(c[5]) && flag(c[6]) && num(c[7], -1, 1) && num(c[8], -1, 1)
      && (c.length < 12 || (num(c[9], -1, 1) && num(c[10], -1, 1) && flag(c[11]))) && (c.length < 13 || flag(c[12]))
      && (c.length < 15 || ((c[13] === 1 || c[13] === 2) && [-1, 0, 1].includes(c[14]))); // 14e et 15e : jeu fermé (1 journal à la main, 2 routage appliqué) et niveau de perf (−1 prudent, 0 conseillée, 1 attaque)
    if (!ok) throw new HttpError(400, 'réglages invalides');
    return c;
  }
  if (kind === 'm') {
    const m = data;
    if (!m || typeof m !== 'object' || Array.isArray(m)) throw new HttpError(400, 'manœuvre invalide');
    const ok = m.type === 'turn' ? onlyKeys(m, ['type', 'toTwa']) && (m.toTwa === undefined || num(m.toTwa, -180, 180))
      : m.type === 'sail' ? onlyKeys(m, ['type', 'toSail']) && int(m.toSail, 0, 15)
      : m.type === 'reef' ? onlyKeys(m, ['type', 'toReef']) && int(m.toReef, 0, 3)
      : m.type === 'foil' ? onlyKeys(m, ['type', 'P', 'S']) && num(m.P, 0, 1) && num(m.S, 0, 1) : false;
    if (!ok) throw new HttpError(400, 'manœuvre invalide');
    return m;
  }
  throw new HttpError(400, 'ordre inconnu');
}

// Journal de pilote : [[t, genre, données], …] triés, t entier en secondes de course
function checkJournal(pts, doc) {
  if (!Array.isArray(pts) || pts.length > RT.journalMax) throw new HttpError(400, `journal : ${RT.journalMax} points au plus`);
  let last = -1;
  const out = pts.map(p => {
    if (!Array.isArray(p) || p.length !== 3 || !int(p[0], 0, 30 * 86400) || p[0] < last) throw new HttpError(400, 'point de journal invalide');
    last = p[0]; return [p[0], p[1], checkOrder(p[1], p[2])];
  });
  if (doc !== undefined && doc !== null && JSON.stringify(doc).length > RT.journalDocBytes) throw new HttpError(413, 'journal trop volumineux');
  return out;
}

// distance orthodromique en milles
function nm(la1, lo1, la2, lo2) {
  const r = Math.PI / 180, a = Math.sin((la2 - la1) * r / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin((lo2 - lo1) * r / 2) ** 2;
  return 2 * 3440.065 * Math.asin(Math.min(1, Math.sqrt(a)));
}

// Classement : arrivés au temps, puis distance au but
function rankFleet(boats) {
  boats.sort((a, b) => { const fa = a.T != null, fb = b.T != null; if (fa !== fb) return fa ? -1 : 1; return fa ? a.T - b.T : a.d - b.d; });
  boats.forEach((b, i) => { b.r = i + 1; });
  return boats;
}

// départ décalé : le bateau quitte la ligne à t (même état qu'au départ officiel, horloge de course avancée) ; même calcul dans le jeu
function lateStart(st, t, step) { st.t = t; st.K = Math.round(t / step); return st; }

// Calcul des positions d'une course jusqu'à maintenant − 30 s (les ordres arrivés pendant le calcul sont datés après l'horizon)
async function tick(E, db, raceId, d = clock()) {
  const race = await db.rtRace(raceId);
  if (!race || race.status === 'closed') return { race: raceId, skipped: 'fermée' };
  const info = E.rtInfo(raceId);
  if (!info || info.ver !== race.ver || E.rtVersion !== race.ver) return { race: raceId, skipped: 'version du moteur de course différente' };
  const now = raceT(race, d) - RT.margin;
  if (now <= 0) return { race: raceId, skipped: 'avant le départ' };
  const iso = d.toISOString();
  if (!(await db.rtTickBegin(raceId, iso))) return { race: raceId, skipped: 'calcul déjà en cours' };
  const t0 = Date.now(), H = Math.floor(now / E.rtStep) * E.rtStep;
  const { entries, states, orders } = await db.rtTickLoad(raceId, H);
  const prevF = await db.rtFleet(raceId), prev = prevF && !Array.isArray(prevF.boats) && prevF.boats ? prevF.boats : { boats: [], med: [], tt: -1e9 };
  const prevTl = new Map((prev.boats || []).map(b => [b.n, b.tl || []])), addTl = H - (prev.tt ?? -1e9) >= RT.tailEvery;
  const byP = new Map(); orders.forEach(o => { if (!byP.has(o.player_id)) byP.set(o.player_id, []); byP.get(o.player_id).push([o.t, o.kind, o.data]); });
  const rows = [], boats = []; let errors = 0, done = 0, behind = 0;
  for (const e of entries) {
    const prev = states.get(e.player_id);
    let st = prev && prev.state, fin = prev ? prev.finished : false, T = prev ? prev.finish_s : null, pens = prev ? prev.pens : 0;
    if (!st) { if ((e.start_t || 0) > H) continue; // parti en retard : pas encore sur l'eau à cet horizon
      const sd = E.rtSeed ? E.rtSeed(e.player_id) : 0; try { st = E.rtStart(raceId, e.kit || undefined, sd); } catch (err) { st = E.rtStart(raceId, undefined, sd); } // sd : tirage des incidents propre au joueur
      if (e.start_t) lateStart(st, e.start_t, E.rtStep); }
    const budget = +(process.env.NODE_ENV === 'test' && process.env.RT_BUDGET_MS) || RT.budgetMs;
    if (!fin && st.t < H && Date.now() - t0 < budget) {
      try {
        const r = E.rtAdvance(raceId, st, (byP.get(e.player_id) || []).filter(o => o[0] >= st.t), Math.min(H, st.t + RT.catchUp));
        st = r.state; fin = r.finished; T = r.T === null ? null : Math.round(r.T); pens = r.pens;
        rows.push({ p: e.player_id, t: st.t, s: st, f: fin, T, pens, d: +nm(st.b.lat, st.b.lon, info.finish.lat, info.finish.lon).toFixed(2), tr: r.trace });
        done++;
      } catch (err) { errors++; console.error('rt tick', raceId, e.player_id, err && err.message); }
    }
    if (!fin && st.t < H) behind++; // rattrapage limité à 6 h et à 40 s de calcul par appel (après une panne) : la suite au calcul suivant
    const b = st.b;
    boats.push({ n: e.name, lat: +b.lat.toFixed(5), lon: +b.lon.toFixed(5), h: Math.round(b.hdg), s: +(b.spd || 0).toFixed(1), sl: b.sail, f: (b.fly || 0) > 0.5 ? 1 : 0, T: fin ? T : null, d: +nm(b.lat, b.lon, info.finish.lat, info.finish.lon).toFixed(1) });
  }
  rankFleet(boats);
  // traînes (un point toutes les 30 min, 6 h) et trajectoire médiane de la flotte, gardées d'un calcul à l'autre dans la ligne de flotte
  boats.forEach(b => { const tl = (prevTl.get(b.n) || []).slice(); if (addTl && b.T == null) { tl.push([b.lat, b.lon]); if (tl.length > RT.tailPts) tl.splice(0, tl.length - RT.tailPts); } b.tl = tl; });
  const med = (prev.med || []).slice(), sea = boats.filter(b => b.T == null);
  if (addTl && sea.length) { const m = a => { const v = a.slice().sort((x, y) => x - y), k = v.length >> 1; return v.length % 2 ? v[k] : (v[k - 1] + v[k]) / 2; }; med.push([H, +m(sea.map(b => b.lat)).toFixed(4), +m(sea.map(b => b.lon)).toFixed(4)]); }
  const fleet = { boats, med, tt: addTl ? H : prev.tt };
  const closing = !behind && !errors && ((race.closes_at && d >= new Date(race.closes_at)) || (boats.length > 0 && boats.every(b => b.T != null)));
  const status = closing ? 'closed' : race.status === 'open' ? 'running' : null;
  await db.rtSave(raceId, rows, fleet, H, status, iso);
  return { race: raceId, t: H, boats: boats.length, advanced: done, behind, errors, status: status || race.status, ms: Date.now() - t0 };
}

// ---- Récompenses, une fois la ligne fermée : rang au classement final (flotte) ; tout bateau classé (inscrit au départ) est « pionnier » ----
const RT_TITLES = { rt1_pion: ['brest-corogne-1', 0], rt1_1: ['brest-corogne-1', 1], rt1_2: ['brest-corogne-1', 2], rt1_3: ['brest-corogne-1', 3] };
async function award(db, race, name) {
  if (!race || race.status !== 'closed') return null;
  const f = await db.rtFleet(race.id), boats = f && f.boats ? (Array.isArray(f.boats) ? f.boats : f.boats.boats || []) : [];
  const b = boats.find(x => x.n === name); if (!b) return null;
  return { r: b.r, n: boats.length, fin: b.T != null };
}
// titre d'une course temps réel : accordé seulement si le classement final le dit (podium : arrivé et dans les 3 premiers)
async function titleOK(db, id, name) {
  const k = RT_TITLES[id]; if (!k) return true;
  const a = await award(db, await db.rtRace(k[0]), name); if (!a) return false;
  return k[1] === 0 || (a.fin && a.r === k[1]);
}

module.exports = { RT, RT_TITLES, clock, raceT, checkOrder, checkJournal, nm, rankFleet, lateStart, tick, award, titleOK };
