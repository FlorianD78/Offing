'use strict';
// Accès Supabase (clé secrète côté serveur uniquement). Remplaçable par un faux en test : setDb().
const { createClient } = require('@supabase/supabase-js');
const { HttpError } = require('./util');

let client = null;
function sb() {
  if (client) return client;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SECRET_KEY manquants');
  client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } });
  return client;
}
// RT00x : erreurs voulues des fonctions SQL de la course temps réel (0005_realtime_race.sql)
const RT_ERR = { RT001: 409, RT002: 404, RT003: 429, RT004: 403, RT005: 409 };
const chk = ({ data, error }) => { if (error) { if (error.code === '23505') throw new HttpError(409, 'pseudo déjà pris'); if (RT_ERR[error.code]) throw new HttpError(RT_ERR[error.code], error.message); throw new Error(error.message); } return data; };
const RACE_COLS = 'id,course,cls,ver,start_at,closes_at,places,status';
// lecture paginée (Supabase renvoie 1 000 lignes au plus par requête)
async function allRows(build) { const out = []; for (let i = 0; ; i += 1000) { const rows = chk(await build().range(i, i + 999)); out.push(...rows); if (rows.length < 1000) return out; } }

const PCOLS = 'id,name,token_hash,pass_hash,sessions,login_fails,login_lock';
// colonne badge : absente tant que la migration 0004 n'est pas passée → on relit sans elle (vérifié de nouveau toutes les 10 min)
let BADGE = { ok: true, at: 0 };
const pName = () => (BADGE.ok || Date.now() - BADGE.at > 600_000) ? 'players(name,badge)' : 'players(name)';
async function withBadge(run) { const sel = pName(), r = await run(sel); if (r.error && /badge/.test(r.error.message || '') && sel.includes('badge')) { BADGE = { ok: false, at: Date.now() }; return chk(await run('players(name)')); } if (sel.includes('badge')) BADGE.ok = true; return chk(r); }
const supabaseDb = {
  async getPlayer(id) { return chk(await sb().from('players').select(PCOLS).eq('id', id).maybeSingle()); },
  // pseudo sans tenir compte de la casse (les jokers de ilike sont neutralisés)
  async getPlayerByName(name) { return chk(await sb().from('players').select(PCOLS).ilike('name', String(name).replace(/[\\%_]/g, '\\$&')).maybeSingle()); },
  async updatePlayer(id, f) { return chk(await sb().from('players').update(f).eq('id', id).select('id,name').single()); },
  async getLivery(id) { return chk(await sb().from('players').select('livery,livery_at').eq('id', id).maybeSingle()); },
  async countRecentPlayersByIp(ipHash, sinceIso) {
    const { count, error } = await sb().from('players').select('id', { count: 'exact', head: true }).eq('ip_hash', ipHash).gte('created_at', sinceIso);
    if (error) throw new Error(error.message); return count || 0;
  },
  async createPlayer({ name, tokenHash, ipHash, passHash = null }) { return chk(await sb().from('players').insert({ name, token_hash: tokenHash, ip_hash: ipHash, pass_hash: passHash }).select('id,name').single()); },
  async renamePlayer(id, name) { return chk(await sb().from('players').update({ name }).eq('id', id).select('id,name').single()); },
  async getBest(player, day, course, cls) {
    return chk(await sb().from('bests').select('time_s,attempts').match({ player_id: player, day, course, cls }).maybeSingle());
  },
  async submitBest(r) {
    const rows = chk(await sb().rpc('submit_best', { p_player: r.player, p_day: r.day, p_course: r.course, p_cls: r.cls, p_time: r.time, p_pens: r.pens, p_engine: r.engine, p_trace: r.trace, p_log: r.log }));
    return rows[0];
  },
  async rankOf(day, course, cls, time) {
    const q = () => sb().from('bests').select('player_id', { count: 'exact', head: true }).match({ day, course, cls });
    const a = await q().lt('time_s', time), b = await q();
    if (a.error || b.error) throw new Error((a.error || b.error).message);
    return { rank: (a.count || 0) + 1, total: b.count || 0 };
  },
  // Classement : sans traces
  async top(day, course, cls, limit) {
    return withBadge(pn => sb().from('bests').select(`player_id,time_s,attempts,${pn}`).match({ day, course, cls }).order('time_s').order('created_at').limit(limit));
  },
  // Fantômes : avec traces. dir = 'top' | 'faster' | 'slower'
  async ghosts(day, course, cls, { dir = 'top', time = 0, exclude = null, limit = 10 } = {}) {
    return withBadge(pn => { let q = sb().from('bests').select(`player_id,time_s,trace,${pn}`).match({ day, course, cls });
      if (exclude) q = q.neq('player_id', exclude);
      if (dir === 'faster') q = q.lt('time_s', time).order('time_s', { ascending: false });
      else if (dir === 'slower') q = q.gte('time_s', time).order('time_s');
      else q = q.order('time_s');
      return q.limit(limit); });
  },
  // ---- Vendée Globe : chronos des 5 étapes d'une édition (cumul), palmarès (podium au cumulé de chaque édition) ----
  async vgRows(edition, stages) {
    return withBadge(pn => sb().from('bests').select(`player_id,course,time_s,${pn}`).eq('day', edition).eq('cls', 'imoca').in('course', stages).limit(20000));
  },
  async vgPodiums(limit = 36) { return chk(await sb().from('vg_podiums').select('edition,rank,player_id,name,time_s').order('edition', { ascending: false }).order('rank').limit(limit * 3)); },
  async vgArchived(edition) {
    const { count, error } = await sb().from('vg_podiums').select('rank', { count: 'exact', head: true }).eq('edition', edition);
    if (error) throw new Error(error.message); return count || 0;
  },
  async vgArchive(edition, podium) {
    if (!podium.length) return 0;
    chk(await sb().from('vg_podiums').upsert(podium.map(x => ({ edition, rank: x.rank, player_id: x.player_id, name: x.name, time_s: x.T })), { onConflict: 'edition,rank' }));
    return podium.length;
  },
  async vgWins(player) { return (chk(await sb().from('vg_podiums').select('edition').eq('player_id', player).eq('rank', 1)) || []).map(r => r.edition); },
  async getProg(id) { return chk(await sb().from('players').select('prog,prog_at').eq('id', id).maybeSingle()); },
  async purge(keepDays) { return chk(await sb().rpc('purge_old', { p_keep_days: keepDays })); },
  // ---- course en temps réel ----
  async rtRace(id) { return chk(await sb().from('rt_races').select(RACE_COLS).eq('id', id).maybeSingle()); },
  async rtOpenRaces() { return chk(await sb().from('rt_races').select(RACE_COLS).neq('status', 'closed')); },
  async rtCounts(id) {
    const c = async (st) => { const { count, error } = await sb().from('rt_entries').select('player_id', { count: 'exact', head: true }).eq('race_id', id).eq('status', st); if (error) throw new Error(error.message); return count || 0; };
    return { in: await c('in'), wait: await c('wait') };
  },
  async rtEntry(id, player) { return chk(await sb().from('rt_entries').select('status').eq('race_id', id).eq('player_id', player).maybeSingle()); },
  async rtJoin(id, player, kit, now, lateT = null) { return chk(await sb().rpc('rt_join', { p_race: id, p_player: player, p_kit: kit, p_now: now, p_late_t: lateT }))[0]; },
  async rtLeave(id, player, now) { return chk(await sb().rpc('rt_leave', { p_race: id, p_player: player, p_now: now }))[0]; },
  async rtOrder(id, player, t, kind, data, now) { return chk(await sb().rpc('rt_order', { p_race: id, p_player: player, p_t: t, p_kind: kind, p_data: data, p_now: now }))[0]; },
  async rtJournal(id, player, t, pts, doc, now) { return chk(await sb().rpc('rt_journal', { p_race: id, p_player: player, p_t: t, p_pts: pts, p_doc: doc, p_now: now }))[0]; },
  async rtTickBegin(id, now) { return !!chk(await sb().rpc('rt_tick_begin', { p_race: id, p_now: now })); },
  async rtTickLoad(id, H) {
    const entries = chk(await sb().from('rt_entries').select('player_id,kit,start_t,players(name)').eq('race_id', id).eq('status', 'in').order('seq')).map(e => ({ player_id: e.player_id, kit: e.kit, start_t: e.start_t, name: e.players?.name || '?' }));
    const states = new Map(chk(await sb().from('rt_states').select('player_id,t,state,finished,finish_s,pens').eq('race_id', id)).map(s => [s.player_id, s]));
    const minT = Math.min(...entries.map(e => { const s = states.get(e.player_id); return s && !s.finished ? s.t : s ? H : 0; }), H);
    const orders = await allRows(() => sb().from('rt_orders').select('player_id,t,kind,data').eq('race_id', id).gte('t', minT).lte('t', H).order('t').order('id'));
    return { entries, states, orders };
  },
  async rtSave(id, rows, fleet, t, status, now) { return chk(await sb().rpc('rt_save', { p_race: id, p_rows: rows, p_fleet: fleet, p_t: t, p_status: status, p_now: now })); },
  async rtFleet(id) { return chk(await sb().from('rt_fleet').select('t,at,boats').eq('race_id', id).maybeSingle()); },
  async rtTrace(id, player) { const r = chk(await sb().from('rt_states').select('trace').eq('race_id', id).eq('player_id', player).maybeSingle()); return r ? r.trace : null; },
  async rtMe(id, player) {
    const e = chk(await sb().from('rt_entries').select('status,seq,kit,start_t,journal,blocked_until').eq('race_id', id).eq('player_id', player).maybeSingle());
    if (!e) return null;
    let pos = 0;
    if (e.status === 'wait') { const { count, error } = await sb().from('rt_entries').select('player_id', { count: 'exact', head: true }).eq('race_id', id).eq('status', 'wait').lte('seq', e.seq); if (error) throw new Error(error.message); pos = count || 0; }
    const s = chk(await sb().from('rt_states').select('t,state,finished,finish_s').eq('race_id', id).eq('player_id', player).maybeSingle());
    const orders = chk(await sb().from('rt_orders').select('t,kind,data,source').eq('race_id', id).eq('player_id', player).gte('t', s ? s.t : 0).order('t').order('id').limit(1000));
    return { status: e.status, pos, kit: e.kit, start_t: e.start_t, journal: e.journal, blocked_until: e.blocked_until, state: s ? s.state : null, finished: s ? s.finished : false, finish_s: s ? s.finish_s : null, orders };
  },
};

let impl = supabaseDb;
module.exports = { db: () => impl, setDb: (d) => { impl = d; } };
