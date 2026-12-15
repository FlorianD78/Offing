'use strict';
const crypto = require('crypto');

const LIMITS = { submitsPerDay: 40, registersPerIpPerDay: 5, maxLogBytes: 400_000, maxEvents: 20_000, loginFails: 5, lockMinutes: 15, maxSessions: 10, maxLiveryBytes: 300_000, maxProgBytes: 40_000, vgMaxLogBytes: 1_500_000, vgMaxEvents: 60_000 };

// Jour du défi = date à Paris (comme le client)
function parisDay(d = new Date()) {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_DAY) return process.env.TEST_DAY;
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
// Semaine de la course hebdo = date (Paris) du lundi
function weekKey(d = new Date()) {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_WEEK) return process.env.TEST_WEEK;
  const t = new Date(parisDay(d) + 'T12:00:00Z'); t.setUTCDate(t.getUTCDate() - ((t.getUTCDay() + 6) % 7)); return t.toISOString().slice(0, 10);
}
// Semaine acceptée : la semaine en cours, ou la précédente pendant les 6 premières heures du lundi (course commencée dimanche soir)
function acceptedWeeks(now = new Date()) {
  const cur = weekKey(now), early = weekKey(new Date(now.getTime() - 6 * 3600_000));
  return early === cur ? [cur] : [cur, early];
}
// Jour accepté : aujourd'hui, ou hier pendant les 45 premières minutes (course commencée avant minuit)
function acceptedDays(now = new Date()) {
  const today = parisDay(now), early = parisDay(new Date(now.getTime() - 45 * 60_000));
  return early === today ? [today] : [today, early];
}
// Vendée Globe : une édition par mois (clé = 1er du mois, Paris), envois acceptés 12 h après la fin du mois
function vgEdition(d = new Date()) {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_VG) return process.env.TEST_VG;
  return parisDay(d).slice(0, 7) + '-01';
}
function acceptedEditions(now = new Date()) {
  const cur = vgEdition(now), early = vgEdition(new Date(now.getTime() - 12 * 3600_000));
  return early === cur ? [cur] : [cur, early];
}
const prevEdition = (ed) => { const t = new Date(ed + 'T12:00:00Z'); t.setUTCMonth(t.getUTCMonth() - 1); return t.toISOString().slice(0, 8) + '01'; };
// ouverture du Vendée Globe (jour de Paris) : avant, aucun envoi n'est accepté
const vgOpenDay = () => process.env.VG_OPEN || '2026-12-16';
const vgLive = (now = new Date()) => parisDay(now) >= vgOpenDay();
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('hex');
const safeEq = (a, b) => { const A = Buffer.from(String(a)), B = Buffer.from(String(b)); return A.length === B.length && crypto.timingSafeEqual(A, B); };
const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} _.'-]{1,18}[\p{L}\p{N}]$/u;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Jeton : celui du profil (premier appareil) ou une session ouverte par connexion
const authOk = (p, token) => { if (!p || !token) return false; const h = sha256(token); return safeEq(p.token_hash, h) || (p.sessions || []).some(x => safeEq(x, h)); };
// Mots de passe : scrypt avec sel aléatoire (jamais stockés en clair)
const PASS_MIN = 8, PASS_MAX = 128, SC = { N: 16384, r: 8, p: 1, len: 32 };
const scryptP = (pw, salt, o) => new Promise((ok, ko) => crypto.scrypt(String(pw).normalize('NFC'), salt, o.len, { N: o.N, r: o.r, p: o.p, maxmem: 64 * 1024 * 1024 }, (e, k) => e ? ko(e) : ok(k)));
function checkPass(pw) { const s = String(pw || ''); if ([...s].length < PASS_MIN || [...s].length > PASS_MAX) throw new HttpError(400, `mot de passe : ${PASS_MIN} à ${PASS_MAX} caractères`); return s; }
async function hashPass(pw) { const salt = crypto.randomBytes(16); const k = await scryptP(pw, salt, SC); return `scrypt$${SC.N}$${SC.r}$${SC.p}$${salt.toString('hex')}$${k.toString('hex')}`; }
async function verifyPass(pw, stored) {
  const m = String(stored || '').match(/^scrypt\$(\d+)\$(\d+)\$(\d+)\$([0-9a-f]+)\$([0-9a-f]+)$/);
  if (!m) { await scryptP(pw, 'leurre', SC); return false; } // même durée quand le compte n'existe pas
  const want = Buffer.from(m[5], 'hex'), k = await scryptP(pw, Buffer.from(m[4], 'hex'), { N: +m[1], r: +m[2], p: +m[3], len: want.length });
  return crypto.timingSafeEqual(k, want);
}

function clientIpHash(req) {
  const ip = String(req.headers['x-forwarded-for'] || req.headers['x-real-ip'] || '').split(',')[0].trim() || 'unknown';
  return sha256((process.env.IP_SALT || 'gl3d') + '|' + ip).slice(0, 32);
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

// Enveloppe commune : méthode, JSON, erreurs
function handler(methods, fn) {
  return async (req, res) => {
    res.setHeader('content-type', 'application/json; charset=utf-8');
    // CORS : le jeu peut aussi tourner hors du domaine Vercel (aperçu claude.ai, autre hébergement) ; pas de cookie, le jeton est dans le corps
    res.setHeader('access-control-allow-origin', '*'); res.setHeader('access-control-allow-headers', 'content-type, accept'); res.setHeader('access-control-allow-methods', methods.concat('OPTIONS').join(', '));
    if (req.method === 'OPTIONS') { res.setHeader('access-control-max-age', '86400'); return res.status(204).end(); }
    if (!methods.includes(req.method)) { res.setHeader('allow', methods.join(', ')); return res.status(405).json({ error: 'méthode non autorisée' }); }
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.status(200).json(out);
    } catch (e) {
      const status = e.status || 500;
      if (status >= 500) console.error(e);
      if (!res.headersSent) res.status(status).json({ error: status >= 500 ? 'erreur serveur' : e.message });
    }
  };
}

// Trace fantôme allégée : un point toutes les `every` secondes de course (+ le dernier)
function thinTrace(trace, every = 120) {
  if (!Array.isArray(trace) || trace.length < 3) return trace || [];
  const out = []; let last = -Infinity;
  trace.forEach((p, i) => { if (p[0] - last >= every || i === trace.length - 1) { out.push(p); last = p[0]; } });
  return out;
}

module.exports = { authOk, checkPass, hashPass, verifyPass, LIMITS, parisDay, acceptedDays, weekKey, acceptedWeeks, vgEdition, acceptedEditions, prevEdition, vgOpenDay, vgLive, sha256, newToken, safeEq, NAME_RE, UUID_RE, clientIpHash, HttpError, handler, thinTrace };
