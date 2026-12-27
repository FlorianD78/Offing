'use strict';
// Base en mémoire au même format que api/_lib/db.js (tests et serveur local sans Supabase)
const { HttpError } = require('../api/_lib/util');
function memDb() {
const players = new Map(), bests = [], podiums = [];
const rt = { races: new Map(), entries: [], changes: [], orders: [], states: new Map(), fleet: new Map() };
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
  // ---- course en temps réel : même comportement que les fonctions SQL de 0005_realtime_race.sql ----
  async rtRace(id) { const r = rt.races.get(id); return r ? { ...r } : null; },
  async rtOpenRaces() { return [...rt.races.values()].filter(r => r.status !== 'closed').map(r => ({ ...r })); },
  async rtCounts(id) { const e = rt.entries.filter(x => x.race_id === id); return { in: e.filter(x => x.status === 'in').length, wait: e.filter(x => x.status === 'wait').length }; },
  async rtEntry(id, player) { const e = rtE(id, player); return e ? { status: e.status } : null; },
  async rtJoin(id, player, kit, now, lateT = null) {
    const T = new Date(now), r0 = rt.races.get(id);
    if (r0 && r0.status !== 'closed' && T >= new Date(r0.start_at)) { // départ décalé : jusqu'à 2 h après le départ, s'il reste une place, pas de liste d'attente
      if (lateT === null || T >= new Date(+new Date(r0.start_at) + 7200_000)) throw new HttpError(409, 'inscriptions fermées');
      const cur = rtE(id, player); if (cur) return { status: cur.status, pos: 0 };
      rtChange(id, player, T);
      if (rt.entries.filter(x => x.race_id === id && x.status === 'in').length >= r0.places) throw new HttpError(409, 'course complète');
      rt.entries.push({ race_id: id, player_id: player, status: 'in', seq: ++seq, kit, start_t: lateT, journal: null, journal_at: null, tokens: 6, tokens_at: T, strikes: 0, strike_at: null, blocked_until: null });
      return { status: 'in', pos: 0 };
    }
    const r = rtOpen(id, now), cur = rtE(id, player);
    if (cur) { if (kit) cur.kit = kit; return { status: cur.status, pos: cur.status === 'wait' ? rt.entries.filter(x => x.race_id === id && x.status === 'wait' && x.seq <= cur.seq).length : 0 }; }
    rtChange(id, player, T);
    const n = rt.entries.filter(x => x.race_id === id && x.status === 'in').length, status = n < r.places ? 'in' : 'wait';
    rt.entries.push({ race_id: id, player_id: player, status, seq: ++seq, kit, start_t: null, journal: null, journal_at: null, tokens: 6, tokens_at: T, strikes: 0, strike_at: null, blocked_until: null });
    return { status, pos: status === 'wait' ? rt.entries.filter(x => x.race_id === id && x.status === 'wait').length : 0 };
  },
  async rtLeave(id, player, now) {
    rtOpen(id, now); const cur = rtE(id, player); if (!cur) return { removed: false, promoted: null };
    rtChange(id, player, new Date(now)); rt.entries.splice(rt.entries.indexOf(cur), 1);
    let pr = null;
    if (cur.status === 'in') { const w = rt.entries.filter(x => x.race_id === id && x.status === 'wait').sort((a, b) => a.seq - b.seq)[0]; if (w) { w.status = 'in'; pr = w.player_id; } }
    return { removed: true, promoted: pr };
  },
  async rtOrder(id, player, t, kind, data, now) {
    const e = rtE(id, player), T = new Date(now); if (!e || e.status !== 'in') throw new HttpError(403, 'pas inscrit à cette course');
    if (e.blocked_until && e.blocked_until > T) return { ok: false, retry: Math.ceil((e.blocked_until - T) / 1000) };
    const tok = Math.min(6, e.tokens + (T - e.tokens_at) / 10000);
    if (tok < 1) {
      const st = !e.strike_at || e.strike_at <= new Date(T - 600_000) ? 1 : e.strikes + 1;
      Object.assign(e, { tokens: tok, tokens_at: T, strikes: st, strike_at: st === 1 ? T : e.strike_at, blocked_until: st >= 3 ? new Date(+T + 300_000) : null });
      return { ok: false, retry: st >= 3 ? 300 : Math.ceil((1 - tok) * 10) };
    }
    Object.assign(e, { tokens: tok - 1, tokens_at: T });
    rtKind(kind); rt.orders.push({ id: ++seq, race_id: id, player_id: player, t, kind, data: JSON.parse(JSON.stringify(data)), source: 'live' });
    return { ok: true, retry: 0 };
  },
  async rtJournal(id, player, t, pts, doc, now) {
    const e = rtE(id, player), T = new Date(now); if (!e || e.status !== 'in') throw new HttpError(403, 'pas inscrit à cette course');
    if (e.journal_at && e.journal_at > new Date(T - 30_000)) return { ok: false, retry: Math.ceil(30 - (T - e.journal_at) / 1000) };
    rt.orders = rt.orders.filter(o => !(o.race_id === id && o.player_id === player && o.source === 'journal' && o.t >= t));
    pts.forEach(p => rtKind(p[1])); pts.filter(p => p[0] >= t).forEach(p => rt.orders.push({ id: ++seq, race_id: id, player_id: player, t: p[0], kind: p[1], data: JSON.parse(JSON.stringify(p[2])), source: 'journal' }));
    Object.assign(e, { journal: doc, journal_at: T });
    return { ok: true, retry: 0 };
  },
  async rtTickBegin(id, now) { const r = rt.races.get(id), T = new Date(now); if (!r || (r.tick_until && r.tick_until >= T)) return false; r.tick_until = new Date(+T + 180_000); return true; },
  async rtTickLoad(id, H) {
    const entries = rt.entries.filter(e => e.race_id === id && e.status === 'in').sort((a, b) => a.seq - b.seq).map(e => ({ player_id: e.player_id, kit: e.kit, start_t: e.start_t || null, name: players.get(e.player_id).name }));
    const states = new Map([...rt.states.values()].filter(s => s.race_id === id).map(s => [s.player_id, JSON.parse(JSON.stringify(s))]));
    const minT = Math.min(...entries.map(e => { const s = states.get(e.player_id); return s && !s.finished ? s.t : s ? H : 0; }), H);
    const orders = rt.orders.filter(o => o.race_id === id && o.t >= minT && o.t <= H).sort((a, b) => a.t - b.t || a.id - b.id).map(o => JSON.parse(JSON.stringify(o)));
    return { entries, states, orders };
  },
  async rtSave(id, rows, fleet, t, status, now) {
    let n = 0;
    for (const x of JSON.parse(JSON.stringify(rows))) { const k = id + '|' + x.p, cur = rt.states.get(k);
      if (cur && cur.t >= x.t) continue;
      rt.states.set(k, { race_id: id, player_id: x.p, t: x.t, state: x.s, finished: !!x.f, finish_s: x.T ?? null, pens: x.pens || 0, dtf: x.d, trace: (cur ? cur.trace : []).concat(x.tr || []) }); n++; }
    const f = rt.fleet.get(id); if (!f || f.t <= t) rt.fleet.set(id, { t, at: now, boats: JSON.parse(JSON.stringify(fleet)) });
    const r = rt.races.get(id); r.tick_until = null; if (status) r.status = status;
    return n;
  },
  async rtFleet(id) { const f = rt.fleet.get(id); return f ? JSON.parse(JSON.stringify(f)) : null; },
  async rtTrace(id, player) { const s = rt.states.get(id + '|' + player); return s ? JSON.parse(JSON.stringify(s.trace)) : null; },
  async rtMe(id, player) {
    const e = rtE(id, player); if (!e) return null;
    const s = rt.states.get(id + '|' + player), from = s ? s.t : 0;
    return { status: e.status, pos: e.status === 'wait' ? rt.entries.filter(x => x.race_id === id && x.status === 'wait' && x.seq <= e.seq).length : 0, kit: e.kit, start_t: e.start_t || null, journal: e.journal, blocked_until: e.blocked_until,
      state: s ? s.state : null, finished: s ? s.finished : false, finish_s: s ? s.finish_s : null,
      orders: rt.orders.filter(o => o.race_id === id && o.player_id === player && o.t >= from).sort((a, b) => a.t - b.t || a.id - b.id).map(o => ({ t: o.t, kind: o.kind, data: o.data, source: o.source })) };
  },
  // tests : crée une course, lit l'état brut
  _rtRace(r) { rt.races.set(r.id, { places: 150, status: 'open', closes_at: null, tick_until: null, ...r }); },
  _rt: rt,
  _name(id) { const p = players.get(id); return p ? p.name : null; },
  _badge(id) { const p = players.get(id); return p ? p.badge : null; },
};
function rtE(id, player) { return rt.entries.find(x => x.race_id === id && x.player_id === player); }
function rtOpen(id, now) { const r = rt.races.get(id); if (!r) throw new HttpError(404, 'course inconnue'); if (r.status !== 'open' || new Date(now) >= new Date(r.start_at)) throw new HttpError(409, 'inscriptions fermées'); return r; }
// contrainte de la table rt_orders (0007) : un type d'ordre inconnu est refusé par la base
function rtKind(k) { if (!['c', 'm', 'x', 'p'].includes(k)) throw new Error(`violates check constraint "rt_orders_kind_check" (${k})`); }
function rtChange(id, player, T) { if (rt.changes.filter(c => c.race_id === id && c.player_id === player && c.at > new Date(T - 3600_000)).length >= 5) throw new HttpError(429, 'trop de changements'); rt.changes.push({ race_id: id, player_id: player, at: T }); }
}
module.exports = { memDb };
