'use strict';
// Course en temps réel (une seule fonction : l'offre Hobby de Vercel limite le nombre de fonctions)
//   GET  ?a=info&race=…              → course, places, inscrits, liste d'attente
//   GET  ?a=fleet&race=…             → dernière position de chaque bateau, traînes et trajectoire médiane (en cache, recalculé toutes les 5 min) ; bots : bateaux d'accompagnement hors classement
//   GET  ?a=trace&race=…&n=pseudo    → trace complète d'un bateau
//   POST { a: 'join' | 'leave' | 'kit' | 'order' | 'journal' | 'me', id, token, race, … }
//   POST ?a=tick (Authorization: Bearer CRON_SECRET) → calcul des positions, lancé toutes les 5 min par Supabase (pg_cron)
const { authOk, handler, HttpError, UUID_RE } = require('./_lib/util');
const { db } = require('./_lib/db');
const { loadRtEngine } = require('./_lib/engine');
const { RT, clock, raceT, checkOrder, checkJournal, tick, award } = require('./_lib/race');
const { countBots, fleetBots, traceBot } = require('./_lib/bots');

async function raceOf(id) {
  const race = await db().rtRace(String(id || ''));
  if (!race) throw new HttpError(404, 'course inconnue');
  return race;
}
function engineFor(race) {
  const E = loadRtEngine(race.ver), info = E.rtInfo(race.id);
  if (!info || info.ver !== race.ver || E.rtVersion !== race.ver) throw new HttpError(409, 'version du jeu différente : recharge la page');
  return { E, info };
}
async function player(b) {
  if (!UUID_RE.test(String(b.id || ''))) throw new HttpError(400, 'identifiant invalide');
  const p = await db().getPlayer(b.id);
  if (!p || !authOk(p, b.token)) throw new HttpError(401, 'profil inconnu');
  return p;
}
const pub = (race, info, counts, d) => ({ id: race.id, name: info.name, course: race.course, cls: race.cls, nm: info.nm, start: info.start, finish: { lat: info.finish.lat, lon: info.finish.lon, r: info.finish.r },
  startAt: race.start_at, closesAt: race.closes_at, places: race.places, lateS: RT.lateS, status: race.status, entered: counts.in, waiting: counts.wait, bots: countBots(race.id), now: d.toISOString(), t: raceT(race, d) });

module.exports = handler(['GET', 'POST'], async (req, res) => {
  const b = req.body || {}, q = req.query || {}, a = String(q.a || b.a || ''), d = clock();

  if (a === 'tick') {
    const secret = process.env.CRON_SECRET;
    if (!secret || req.headers.authorization !== `Bearer ${secret}`) throw new HttpError(401, 'non autorisé');
    const ids = q.race ? [String(q.race)] : (await db().rtOpenRaces()).map(r => r.id), out = [];
    for (const id of ids) { const race = await db().rtRace(id); out.push(race ? await tick(loadRtEngine(race.ver), db(), id, d) : { race: id, skipped: 'course inconnue' }); }
    return { ok: true, races: out };
  }

  if (req.method === 'GET') {
    const race = await raceOf(q.race);
    if (a === 'info') {
      const { info } = engineFor(race);
      res.setHeader('cache-control', 'public, max-age=0, s-maxage=30, stale-while-revalidate=60');
      return pub(race, info, await db().rtCounts(race.id), d);
    }
    if (a === 'fleet') {
      const f = await db().rtFleet(race.id), fb = f && f.boats ? (Array.isArray(f.boats) ? { boats: f.boats } : f.boats) : { boats: [] };
      res.setHeader('cache-control', 'public, max-age=0, s-maxage=120, stale-while-revalidate=180');
      return { race: race.id, status: race.status, t: f ? f.t : null, at: f ? f.at : null, boats: fb.boats || [], med: fb.med || [], bots: f ? fleetBots(race.id, f.t, engineFor(race).info.finish) : [] };
    }
    if (a === 'trace') { // trace complète d'un bateau (1 point / 10 min), pour la carte
      if (String(q.n || '').startsWith('🤖')) {
        const f = await db().rtFleet(race.id), bt = f && traceBot(race.id, String(q.n).slice(0, 40), f.t); if (!bt) throw new HttpError(404, 'bateau inconnu');
        res.setHeader('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=300'); return bt;
      }
      const p = await db().getPlayerByName(String(q.n || '').slice(0, 20));
      const tr = p ? await db().rtTrace(race.id, p.id) : null;
      if (!tr) throw new HttpError(404, 'bateau inconnu');
      res.setHeader('cache-control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=300');
      return { n: p.name, pts: tr.map(x => [x[0], x[1], x[2]]) };
    }
    throw new HttpError(400, 'action inconnue');
  }

  // ---- actions d'un joueur (POST) ----
  const race = await raceOf(b.race), { E } = engineFor(race), p = await player(b), t = raceT(race, d), iso = d.toISOString();
  if (a === 'join' || a === 'kit') {
    let kit = null;
    if (b.kit !== undefined && b.kit !== null) { try { E.rtStart(race.id, b.kit); kit = b.kit.map(String); } catch (e) { throw new HttpError(400, 'garde-robe invalide'); } }
    if (a === 'kit' && !kit) throw new HttpError(400, 'garde-robe manquante');
    if (a === 'kit' && !(await db().rtEntry(race.id, p.id))) throw new HttpError(403, 'pas inscrit à cette course');
    // course partie : départ décalé jusqu'à 2 h après le départ, garde-robe obligatoire, le bateau part au prochain pas de calcul
    const tj = raceT(race, d), late = a === 'join' && tj >= 0 ? Math.ceil(tj / E.rtStep) * E.rtStep : null;
    if (a === 'join' && tj >= 0) { if (tj >= RT.lateS || race.status === 'closed') throw new HttpError(409, 'inscriptions fermées'); if (!kit) throw new HttpError(400, 'garde-robe manquante'); }
    const r = await db().rtJoin(race.id, p.id, kit, iso, late);
    return { status: r.status, pos: r.pos, kit }; // heure de départ (départ décalé) : dans me
  }
  if (a === 'leave') {
    const r = await db().rtLeave(race.id, p.id, iso);
    return { left: !!r.removed, promoted: !!r.promoted };
  }
  if (a === 'order') {
    if (race.status === 'closed') throw new HttpError(409, 'course terminée');
    if (!Array.isArray(b.o) || b.o.length !== 2 || b.o[0] === 'p') throw new HttpError(400, 'ordre invalide'); // les points à l'endroit passent par le journal
    const data = checkOrder(b.o[0], b.o[1]), at = Math.max(0, t); // avant le départ : appliqué au départ
    const r = await db().rtOrder(race.id, p.id, at, b.o[0], data, iso);
    if (!r.ok) { res.setHeader('retry-after', String(r.retry)); throw Object.assign(new HttpError(429, `trop d'ordres : réessaie dans ${r.retry} s`), { retry: r.retry }); }
    return { ok: true, t: at };
  }
  if (a === 'journal') {
    if (race.status === 'closed') throw new HttpError(409, 'course terminée');
    const pts = checkJournal(b.pts, b.doc), from = Math.max(0, t);
    const r = await db().rtJournal(race.id, p.id, from, pts.filter(x => x[0] >= from), b.doc ?? null, iso);
    if (!r.ok) { res.setHeader('retry-after', String(r.retry)); throw new HttpError(429, `journal enregistré il y a moins de 30 s : réessaie dans ${r.retry} s`); }
    return { ok: true, from };
  }
  if (a === 'me') {
    const m = await db().rtMe(race.id, p.id), closed = race.status === 'closed', aw = closed ? await award(db(), race, p.name) : null; // récompense : rang final, ligne fermée
    if (!m) return { entered: false, now: iso, t, closed, award: aw };
    return { entered: true, status: m.status, pos: m.pos, kit: m.kit, startT: m.start_t || 0, journal: m.journal, blockedUntil: m.blocked_until, state: m.state, finished: m.finished, finishS: m.finish_s, orders: m.orders, now: iso, t, closed, award: aw };
  }
  throw new HttpError(400, 'action inconnue');
});
