'use strict';
// Comptes joueurs : pseudo + mot de passe. Une connexion ouvre une session (jeton) par appareil ; la livrée est attachée au compte.
// POST { action, ... } :
//   signup   { name, password [, id, token] }  crée un compte, ou protège le profil de cet appareil (id + jeton) par un mot de passe
//   login    { name, password }                -> { id, name, token, livery, liveryAt }
//   logout   { id, token }                     ferme la session de cet appareil
//   password { id, token, old, password }      change le mot de passe et ferme les autres sessions
//   livery   { id, token [, livery, at] }      lit (sans livery) ou enregistre la livrée du compte
const { authOk, checkPass, hashPass, verifyPass, handler, HttpError, NAME_RE, UUID_RE, LIMITS, sha256, newToken, safeEq, clientIpHash } = require('./_lib/util');
const { db } = require('./_lib/db');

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
  if (!num(s.w, 0, 1) || !Array.isArray(s.p) || !s.p.length) return null;
  const p = s.p.slice(0, 4000).filter(q => Array.isArray(q) && num(q[0], -0.5, 1.5) && num(q[1], -0.5, 1.5)).map(q => [q[0], q[1]]);
  return p.length ? { c: s.c, w: s.w, p } : null;
}
function cleanLivery(L) {
  if (!L || typeof L !== 'object') throw new HttpError(400, 'livrée invalide');
  const out = { liv: {}, sails: {} };
  Object.entries(L.liv || {}).forEach(([k, v]) => { if (/^(imoca|o50|c40|mini)(_deck|_bot)?$/.test(k) && Array.isArray(v)) out.liv[k] = v.slice(0, 3000).map(cleanStroke).filter(Boolean); });
  Object.entries(L.sails || {}).forEach(([k, v]) => { if (!CLASSES.includes(k) || !v || typeof v !== 'object') return; const o = {};
    ['main', 'jib', 'spi', 'acc', 'bot', 'patc'].forEach(f => { if (HEX.test(v[f])) o[f] = v[f]; }); if (/^[a-z0-9_-]{1,16}$/i.test(v.pat || '')) o.pat = v.pat; out.sails[k] = o; });
  if (JSON.stringify(out).length > LIMITS.maxLiveryBytes) throw new HttpError(413, 'livrée trop lourde : simplifie le dessin');
  return out;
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
    const L = await db().getLivery(p.id);
    return { id: p.id, name: p.name, token, account: true, livery: L && L.livery, liveryAt: L && L.livery_at };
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

  throw new HttpError(400, 'action inconnue');
});
