'use strict';
// Comptes joueurs : pseudo + mot de passe. Une connexion ouvre une session (jeton) par appareil ; la livrée est attachée au compte.
// POST { action, ... } :
//   signup   { name, password [, id, token] }  crée un compte, ou protège le profil de cet appareil (id + jeton) par un mot de passe
//   login    { name, password }                -> { id, name, token, livery, liveryAt }
//   logout   { id, token }                     ferme la session de cet appareil
//   password { id, token, old, password }      change le mot de passe et ferme les autres sessions
//   livery   { id, token [, livery, at] }      lit (sans livery) ou enregistre la livrée du compte
//   prog     { id, token [, prog, badge, at] } lit (sans prog) ou enregistre la progression et le badge (niveau, titre) ; tout profil, compte ou non
const { authOk, checkPass, hashPass, verifyPass, handler, HttpError, NAME_RE, UUID_RE, LIMITS, sha256, newToken, safeEq, clientIpHash } = require('./_lib/util');
const { db } = require('./_lib/db');
const { meta } = require('./_lib/meta');
const { titleOK } = require('./_lib/race');

const BAD_LOGIN = 'pseudo ou mot de passe incorrect';
const cleanName = (n) => { const name = String(n || '').trim().replace(/\s+/g, ' '); if (!NAME_RE.test(name)) throw new HttpError(400, 'pseudo invalide : 3 à 20 lettres, chiffres, espaces, . _ - \''); return name; };

async function authed(b, needAccount = true) {
  if (!UUID_RE.test(String(b.id || ''))) throw new HttpError(400, 'identifiant invalide');
  const p = await db().getPlayer(b.id);
  if (!p || !authOk(p, b.token)) throw new HttpError(401, 'session expirée : reconnecte-toi');
  if (needAccount && !p.pass_hash) throw new HttpError(403, 'ce profil n\'a pas de mot de passe');
  return p;
}
const addSession = (p, token) => [sha256(token)].concat((p.sessions || []).filter(s => !safeEq(s, sha256(token)))).slice(0, LIMITS.maxSessions);

// Livrée : uniquement des traits (couleur, épaisseur, points en fractions) et des couleurs de voiles, taille bornée
const CLASSES = ['imoca', 'o50', 'c40', 'mini'], HEX = /^#[0-9a-f]{6}$/i, num = (v, a, b) => typeof v === 'number' && isFinite(v) && v >= a && v <= b;
function cleanStroke(s) {
  if (!s || typeof s !== 'object' || !HEX.test(s.c)) return null;
  if (s.f) return { c: s.c, f: 1 };
  const pts = (a, n) => Array.isArray(a) ? a.slice(0, n).filter(q => Array.isArray(q) && num(q[0], -2, 3) && num(q[1], -2, 3)).map(q => [q[0], q[1]]) : [];
  if (s.poly) { const poly = pts(s.poly, 400); if (poly.length < 3) return null; const o = { c: s.c, poly };
    if (Array.isArray(s.grad) && s.grad.length === 5 && s.grad.slice(0, 4).every(v => num(v, -3, 3)) && Array.isArray(s.grad[4])) { const st = s.grad[4].slice(0, 8).filter(x => Array.isArray(x) && num(x[0], 0, 1) && HEX.test(x[1])).map(x => [x[0], x[1]]); if (st.length) o.grad = s.grad.slice(0, 4).concat([st]); }
    return o; }
  for (const k of ['ring', 'globe']) if (s[k]) { const v = s[k]; return Array.isArray(v) && v.length === 3 && v.every(x => num(x, -2, 3)) && num(s.w, 0, 1) ? { c: s.c, w: s.w, [k]: v.slice() } : null; }
  if (!num(s.w, 0, 1) || !Array.isArray(s.p) || !s.p.length) return null;
  const p = s.p.slice(0, 4000).filter(q => Array.isArray(q) && num(q[0], -0.5, 1.5) && num(q[1], -0.5, 1.5)).map(q => [q[0], q[1]]);
  return p.length ? { c: s.c, w: s.w, p } : null;
}
function cleanLivery(L) {
  if (!L || typeof L !== 'object') throw new HttpError(400, 'livrée invalide');
  const out = { liv: {}, sails: {} };
  Object.entries(L.liv || {}).forEach(([k, v]) => { if (/^(imoca|o50|c40|mini)(_deck|_bot)?$/.test(k) && Array.isArray(v)) out.liv[k] = v.slice(0, 3000).map(cleanStroke).filter(Boolean); });
  Object.entries(L.sails || {}).forEach(([k, v]) => { if (!CLASSES.includes(k) || !v || typeof v !== 'object') return; const o = {};
    ['main', 'jib', 'spi', 'acc', 'sacc', 'bot', 'patc'].forEach(f => { if (HEX.test(v[f])) o[f] = v[f]; }); if (/^[a-z0-9_-]{1,16}$/i.test(v.pat || '')) o.pat = v.pat; out.sails[k] = o; });
  if (JSON.stringify(out).length > LIMITS.maxLiveryBytes) throw new HttpError(413, 'livrée trop lourde : simplifie le dessin');
  return out;
}

// Progression : nombres et petits objets seulement, taille bornée ; le badge n'accepte que des titres connus du jeu
const N = v => typeof v === 'number' && isFinite(v) && v >= 0 && v < 1e9, ID = /^[a-z0-9_-]{1,24}$/i, DAY = /^\d{4}-\d{2}-\d{2}$/;
const numMap = (o, deep) => { const out = {}; if (!o || typeof o !== 'object' || Array.isArray(o)) return out; Object.entries(o).slice(0, 80).forEach(([k, v]) => { if (!ID.test(k)) return; if (N(v)) out[k] = v; else if (deep && v && typeof v === 'object') out[k] = numMap(v, false); }); return out; };
function cleanProg(P) {
  if (!P || typeof P !== 'object' || !N(P.pts)) throw new HttpError(400, 'progression invalide');
  const out = { pts: Math.round(P.pts) }; ['races', 'wins', 'podiums'].forEach(k => { if (N(P[k])) out[k] = Math.round(P[k]); });
  out.ach = numMap(P.ach); out.cnt = numMap(P.cnt, true);
  if (P.streak && typeof P.streak === 'object') out.streak = { n: N(P.streak.n) ? P.streak.n : 0, best: N(P.streak.best) ? P.streak.best : 0, last: DAY.test(P.streak.last || '') ? P.streak.last : null };
  if (Array.isArray(P.extra)) out.extra = P.extra.slice(0, 40).filter(x => /^[a-z]{1,8}:[a-z0-9_-]{1,24}$/i.test(x));
  if (P.cos && typeof P.cos === 'object') { out.cos = {}; ['finish', 'flag', 'wake', 'title'].forEach(k => { if (typeof P.cos[k] === 'string' && P.cos[k].length <= 40) out.cos[k] = P.cos[k]; });
    if (P.cos.by && typeof P.cos.by === 'object') { out.cos.by = {}; ['imoca', 'o50', 'c40', 'mini', 'r30', 'f31'].forEach(c => { const B = P.cos.by[c]; if (!B || typeof B !== 'object') return; const o = {}; ['finish', 'flag', 'wake'].forEach(k => { if (typeof B[k] === 'string' && ID.test(B[k])) o[k] = B[k]; }); if (Object.keys(o).length) out.cos.by[c] = o; }); } } // finition, pavillon et sillage propres à chaque bateau
  if (JSON.stringify(out).length > LIMITS.maxProgBytes) throw new HttpError(413, 'progression trop lourde');
  return out;
}
async function cleanBadge(B, p) {
  if (!B || typeof B !== 'object') return null;
  const lv = Math.round(Number(B.lv)), st = Math.round(Number(B.st) || 0); if (!(lv >= 1 && lv <= 60) || !(st >= 0 && st <= 999)) return null;
  let ti = typeof B.ti === 'string' ? B.ti : null; const m = meta();
  if (ti && !(ti.startsWith('g:') ? m.grades.includes(ti.slice(2)) : ti.startsWith('a:') && m.titles.includes(ti.slice(2)))) ti = null;
  if (ti === 'a:vgwin' && !((await db().vgWins(p.id)) || []).length) ti = null; // titre vérifié par le palmarès
  if (ti && ti.startsWith('a:rt') && !(await titleOK(db(), ti.slice(2), p.name))) ti = null; // titres des courses temps réel : vérifiés par le classement final
  return { lv, st, ti };
}

module.exports = handler(['POST'], async (req) => {
  const b = req.body || {}, act = String(b.action || '');

  if (act === 'signup') {
    const name = cleanName(b.name), pw = checkPass(b.password), ph = await hashPass(pw);
    if (b.id) { // le profil de cet appareil (chronos, classement) devient un compte
      const p = await authed(b, false);
      if (p.pass_hash) throw new HttpError(409, 'ce profil a déjà un mot de passe');
      const f = { pass_hash: ph, login_fails: 0, login_lock: null }; if (name !== p.name) f.name = name;
      const r = await db().updatePlayer(p.id, f);
      return { id: r.id, name: r.name, token: b.token, account: true };
    }
    const ipHash = clientIpHash(req), since = new Date(Date.now() - 86400_000).toISOString();
    if (await db().countRecentPlayersByIp(ipHash, since) >= LIMITS.registersPerIpPerDay) throw new HttpError(429, 'trop de comptes créés depuis cette connexion aujourd\'hui');
    const token = newToken(), r = await db().createPlayer({ name, tokenHash: sha256(token), ipHash, passHash: ph });
    return { id: r.id, name: r.name, token, account: true };
  }

  if (act === 'login') {
    const name = String(b.name || '').trim().replace(/\s+/g, ' '), pw = String(b.password || '');
    const p = NAME_RE.test(name) ? await db().getPlayerByName(name) : null;
    if (p && p.login_lock && new Date(p.login_lock) > new Date()) throw new HttpError(429, 'trop d\'essais : réessaie dans quelques minutes');
    const ok = await verifyPass(pw, p && p.pass_hash); // calcule toujours un scrypt : même durée que le compte existe ou non
    if (!p || !p.pass_hash || !ok) {
      if (p && p.pass_hash) { const n = (p.login_fails || 0) + 1, lock = n >= LIMITS.loginFails;
        await db().updatePlayer(p.id, { login_fails: lock ? 0 : n, login_lock: lock ? new Date(Date.now() + LIMITS.lockMinutes * 60_000).toISOString() : null }); }
      throw new HttpError(401, BAD_LOGIN);
    }
    const token = newToken();
    await db().updatePlayer(p.id, { sessions: addSession(p, token), login_fails: 0, login_lock: null });
    const L = await db().getLivery(p.id); let G = null; try { G = await db().getProg(p.id); } catch (e) { /* migration 0004 pas encore passée */ }
    return { id: p.id, name: p.name, token, account: true, livery: L && L.livery, liveryAt: L && L.livery_at, prog: G && G.prog, progAt: G && G.prog_at };
  }

  if (act === 'logout') {
    const p = await authed(b, false), h = sha256(b.token);
    if (safeEq(p.token_hash, h)) await db().updatePlayer(p.id, { token_hash: sha256(newToken()) }); // jeton d'origine : rendu inutilisable
    else await db().updatePlayer(p.id, { sessions: (p.sessions || []).filter(s => !safeEq(s, h)) });
    return { ok: true };
  }

  if (act === 'password') {
    const p = await authed(b);
    if (!(await verifyPass(String(b.old || ''), p.pass_hash))) throw new HttpError(401, 'mot de passe actuel incorrect');
    const ph = await hashPass(checkPass(b.password)), token = newToken();
    await db().updatePlayer(p.id, { pass_hash: ph, token_hash: sha256(newToken()), sessions: [sha256(token)], login_fails: 0, login_lock: null }); // les autres appareils sont déconnectés
    return { ok: true, token };
  }

  if (act === 'livery') {
    const p = await authed(b);
    if (b.livery === undefined) { const L = await db().getLivery(p.id); return { livery: L && L.livery, liveryAt: L && L.livery_at }; }
    const at = new Date(Number(b.at) || Date.now()); if (isNaN(at) || at > new Date(Date.now() + 300_000)) throw new HttpError(400, 'date invalide');
    await db().updatePlayer(p.id, { livery: cleanLivery(b.livery), livery_at: at.toISOString() });
    return { ok: true, liveryAt: at.toISOString() };
  }

  if (act === 'prog') {
    const p = await authed(b, false);
    if (b.prog === undefined) { const G = await db().getProg(p.id); return { prog: G && G.prog, progAt: G && G.prog_at }; }
    const at = new Date(Number(b.at) || Date.now()); if (isNaN(at) || at > new Date(Date.now() + 300_000)) throw new HttpError(400, 'date invalide');
    await db().updatePlayer(p.id, { prog: cleanProg(b.prog), prog_at: at.toISOString(), badge: await cleanBadge(b.badge, p) });
    return { ok: true, progAt: at.toISOString() };
  }

  throw new HttpError(400, 'action inconnue');
});
