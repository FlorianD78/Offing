'use strict';
// Base en mémoire au même format que api/_lib/db.js (tests et serveur local sans Supabase)
const { HttpError } = require('../api/_lib/util');
function memDb() {
const players = new Map(), bests = [], podiums = [];
let seq = 0;
const taken = (name, self) => [...players.values()].some(p => p.id !== self && p.name.toLowerCase() === String(name).toLowerCase());
const key = (b) => [b.player_id, b.day, b.course, b.cls].join('|');
const withName = (b) => ({ ...b, players: { name: players.get(b.player_id).name, badge: players.get(b.player_id).badge || null } });
const scope = (day, course, cls) => bests.filter(b => b.day === day && b.course === course && b.cls === cls).sort((a, b) => a.time_s - b.time_s || a.seq - b.seq);
return {
  async getPlayer(id) { return players.get(id) || null; },
  async countRecentPlayersByIp(ip) { return [...players.values()].filter(p => p.ip_hash === ip).length; },
  async createPlayer({ name, tokenHash, ipHash, passHash = null }) {
    if (taken(name)) throw new HttpError(409, 'pseudo déjà pris');
    const id = `00000000-0000-4000-8000-${String(++seq).padStart(12, '0')}`; players.set(id, { id, name, token_hash: tokenHash, ip_hash: ipHash, pass_hash: passHash, sessions: [], login_fails: 0, login_lock: null, livery: null, livery_at: null }); return { id, name };
  },
  async renamePlayer(id, name) { if (taken(name, id)) throw new HttpError(409, 'pseudo déjà pris'); players.get(id).name = name; return { id, name }; },
  async getPlayerByName(name) { return [...players.values()].find(p => p.name.toLowerCase() === String(name).toLowerCase()) || null; },
  async updatePlayer(id, f) { const p = players.get(id); if (f.name && taken(f.name, id)) throw new HttpError(409, 'pseudo déjà pris'); Object.assign(p, JSON.parse(JSON.stringify(f))); return { id, name: p.name }; },
  async getProg(id) { const p = players.get(id); return p ? { prog: p.prog || null, prog_at: p.prog_at || null } : null; },
  async getLivery(id) { const p = players.get(id); return p ? { livery: p.livery, livery_at: p.livery_at } : null; },
  async getBest(p, day, course, cls) { return bests.find(b => key(b) === [p, day, course, cls].join('|')) || null; },
  async submitBest(r) {
    const k = [r.player, r.day, r.course, r.cls].join('|'), cur = bests.find(b => key(b) === k);
    if (!cur) { bests.push({ player_id: r.player, day: r.day, course: r.course, cls: r.cls, time_s: r.time, attempts: 1, trace: r.trace, log: r.log, seq: ++seq }); return { improved: true, best: r.time, attempts: 1 }; }
    cur.attempts++; if (r.time < cur.time_s) { Object.assign(cur, { time_s: r.time, trace: r.trace, log: r.log }); return { improved: true, best: r.time, attempts: cur.attempts }; }
    return { improved: false, best: cur.time_s, attempts: cur.attempts };
  },
  async rankOf(day, course, cls, t) { const s = scope(day, course, cls); return { rank: s.filter(b => b.time_s < t).length + 1, total: s.length }; },
  async top(day, course, cls, n) { return scope(day, course, cls).slice(0, n).map(withName); },
  async ghosts(day, course, cls, { dir = 'top', time = 0, exclude = null, limit = 10 } = {}) {
    let s = scope(day, course, cls).filter(b => b.player_id !== exclude);
    if (dir === 'faster') s = s.filter(b => b.time_s < time).reverse(); else if (dir === 'slower') s = s.filter(b => b.time_s >= time);
    return s.slice(0, limit).map(withName);
  },
  async vgRows(ed, stages) { return bests.filter(b => b.day === ed && b.cls === 'imoca' && stages.includes(b.course)).map(withName); },
  async vgPodiums(limit = 36) { return podiums.slice().sort((a, b) => b.edition.localeCompare(a.edition) || a.rank - b.rank).slice(0, limit * 3); },
  async vgArchived(ed) { return podiums.filter(p => p.edition === ed).length; },
  async vgArchive(ed, pod) { pod.forEach(x => { const i = podiums.findIndex(p => p.edition === ed && p.rank === x.rank); const r = { edition: ed, rank: x.rank, player_id: x.player_id, name: x.name, time_s: x.T }; if (i >= 0) podiums[i] = r; else podiums.push(r); }); return pod.length; },
  async vgWins(player) { return podiums.filter(p => p.player_id === player && p.rank === 1).map(p => p.edition); },
  // tests : insère des chronos sans rejeu
  _seed(r) { bests.push({ player_id: r.player, day: r.day, course: r.course, cls: r.cls, time_s: r.time, attempts: 1, trace: [], log: null, seq: ++seq }); },
  async purge() { return 0; },
};
}
module.exports = { memDb };
