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
const chk = ({ data, error }) => { if (error) { if (error.code === '23505') throw new HttpError(409, 'pseudo déjà pris'); throw new Error(error.message); } return data; };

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
};

let impl = supabaseDb;
module.exports = { db: () => impl, setDb: (d) => { impl = d; } };
