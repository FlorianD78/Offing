'use strict';
// GET ?course&cls[&day][&player][&week=1] -> top 50 du jour ou de la semaine (+ ta place)
// GET ?vg=cumul[&ed][&player] -> Vendée Globe : classement au cumulé des 5 étapes d'une édition
// GET ?vg=palmares[&player]   -> Vendée Globe : podium au cumulé de chaque édition terminée
const { handler, HttpError, UUID_RE, vgEdition } = require('./_lib/util');
const { db } = require('./_lib/db');
const { meta, validCourse, periodKey } = require('./_lib/meta');

// cumul : seuls les skippers qui ont couru les 5 étapes de l'édition sont classés (égalité : le premier arrivé garde la place)
async function vgStandings(ed) {
  const stages = meta().vg, rows = await db().vgRows(ed, stages), by = new Map();
  rows.forEach(r => { let p = by.get(r.player_id); if (!p) by.set(r.player_id, p = { player_id: r.player_id, name: r.players?.name || '?', legs: {} }); p.legs[r.course] = r.time_s; if (r.players && r.players.badge) p.badge = r.players.badge; });
  return [...by.values()].filter(p => stages.every(s => p.legs[s] > 0))
    .map(p => ({ player_id: p.player_id, name: p.name, badge: p.badge || null, legs: stages.map(s => p.legs[s]), T: stages.reduce((a, s) => a + p.legs[s], 0) }))
    .sort((a, b) => a.T - b.T).map((p, i) => ({ ...p, rank: i + 1 }));
}

async function vgBoard(q, res) {
  const me = q.player && UUID_RE.test(q.player) ? q.player : null;
  res.setHeader('cache-control', me ? 'private, no-store' : 'public, s-maxage=60, stale-while-revalidate=120');
  if (q.vg === 'palmares') {
    const rows = await db().vgPodiums(), eds = new Map();
    rows.forEach(r => { if (!eds.has(r.edition)) eds.set(r.edition, []); eds.get(r.edition).push({ rank: r.rank, name: r.name, T: r.time_s, me: !!me && r.player_id === me }); });
    return { editions: [...eds.entries()].map(([ed, podium]) => ({ ed, podium })) };
  }
  if (q.vg !== 'cumul') throw new HttpError(400, 'classement inconnu');
  const ed = /^\d{4}-\d{2}-01$/.test(q.ed || '') ? q.ed : vgEdition(), all = await vgStandings(ed), mine = me && all.find(p => p.player_id === me);
  return { ed, total: all.length, top: all.slice(0, 50).map(p => ({ rank: p.rank, name: p.name, badge: p.badge || null, T: p.T, legs: p.legs, me: !!me && p.player_id === me })), me: mine ? { rank: mine.rank, T: mine.T } : null };
}

const lb = handler(['GET'], async (req, res) => {
  const q = req.query || {};
  if (q.vg) return vgBoard(q, res);
  const weekly = q.week === '1';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(q.day || '') ? q.day : periodKey(q.course, weekly);
  if (!validCourse(q.course, q.cls, weekly)) throw new HttpError(400, 'parcours invalide');
  const rows = await db().top(day, q.course, q.cls, 50);
  const top = rows.map((x, i) => ({ rank: i + 1, name: x.players?.name || '?', badge: x.players?.badge || null, T: x.time_s, attempts: x.attempts, me: !!q.player && x.player_id === q.player }));
  let me = null, total = top.length;
  if (q.player && UUID_RE.test(q.player)) {
    const b = await db().getBest(q.player, day, q.course, q.cls);
    if (b) { const r = await db().rankOf(day, q.course, q.cls, b.time_s); me = { rank: r.rank, T: b.time_s }; total = r.total; }
  }
  if (!me && top.length === 50) total = (await db().rankOf(day, q.course, q.cls, 1e9)).total;
  res.setHeader('cache-control', q.player ? 'private, no-store' : 'public, s-maxage=30, stale-while-revalidate=60');
  return { day, total, top, me };
});
module.exports = lb;
module.exports.vgStandings = vgStandings;
