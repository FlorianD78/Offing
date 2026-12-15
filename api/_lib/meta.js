'use strict';
// Métadonnées légères lues dans public/index.html sans charger le moteur (le chargement du moteur prend ≈ 5 s à froid :
// /api/health dépassait le délai du client, qui affichait alors « Hors ligne »)
const fs = require('fs');
const path = require('path');

let META = null;
function meta() {
  if (META) return META;
  const file = [path.join(process.cwd(), 'public', 'index.html'), path.join(__dirname, '..', '..', 'public', 'index.html')].find(f => fs.existsSync(f));
  if (!file) throw new Error('public/index.html introuvable');
  const html = fs.readFileSync(file, 'utf8');
  const v = html.match(/ENGINE_VER\s*=\s*(\d+)/), c = html.match(/const DAILY_CLASSES\s*=\s*\[([^\]]*)\]/), w = html.match(/const WEEKLY_POOL\s*=\s*\[([^\]]*)\]/);
  // parcours côtiers (défi du jour) : identifiants du tableau COASTAL
  const i0 = html.indexOf('const COASTAL = ['), i1 = i0 < 0 ? -1 : html.indexOf('\n];', i0), coastal = i0 < 0 || i1 < 0 ? [] : [...html.slice(i0, i1).matchAll(/^\s*\{ id: '([a-z0-9_-]+)'/gm)].map(m => m[1]);
  // événement (ex. Course de Noël) : const EVENT = { id: '…', course: '…', key: 'AAAA-MM-JJ', from: 'AAAA-MM-JJ', to: 'AAAA-MM-JJ' };
  const ev = html.match(/const EVENT = \{ id: '([a-z0-9_-]+)', course: '([a-z0-9_-]+)', key: '(\d{4}-\d{2}-\d{2})', from: '(\d{4}-\d{2}-\d{2})', to: '(\d{4}-\d{2}-\d{2})' \}/);
  // progression : grades (const GRADES = [[1, 'Moussaillon', 0], …]) et succès qui donnent un titre ({ id: '…', … ti: [ … ] })
  const g0 = html.indexOf('const GRADES = ['), grades = g0 < 0 ? [] : [...html.slice(g0, html.indexOf('\n', g0)).matchAll(/\[\d+, '([^']+)', \d+\]/g)].map(x => x[1]);
  const a0 = html.indexOf('const ACH = ['), a1 = a0 < 0 ? -1 : html.indexOf('\n];', a0), titles = a0 < 0 ? [] : [...html.slice(a0, a1).matchAll(/^\s*\{ id: '([a-z0-9_]+)'.*\bti: \[/gm)].map(x => x[1]);
  // Vendée Globe : const VG_STAGES = ['vg1', …];
  const vg = html.match(/const VG_STAGES\s*=\s*\[([^\]]*)\]/);
  META = { grades, titles, vg: vg ? vg[1].match(/[a-z0-9_-]+/g) : [], engine: v ? +v[1] : 0, classes: c ? c[1].match(/[a-z0-9]+/g) : ['imoca', 'o50', 'c40', 'proto'], weekly: w ? w[1].match(/[a-z0-9_-]+/g) : [], coastal,
    event: ev ? { id: ev[1], course: ev[2], key: ev[3], from: ev[4], to: ev[5] } : null };
  return META;
}
// validation sans moteur : parcours côtier pour le défi du jour, parcours du lot hebdomadaire pour la course de la semaine
const isVg = course => meta().vg.includes(String(course || ''));
const isEvent = course => { const E = meta().event; return !!E && E.course === String(course || ''); };
const validCourse = (course, cls, weekly) => { const M = meta(); if (isVg(course)) return !!weekly && cls === 'imoca'; return M.classes.includes(cls) && (weekly ? (M.weekly.includes(String(course || '')) || isEvent(course)) : M.coastal.includes(String(course || ''))); };
// clé de classement : le jour, le lundi de la semaine, ou la clé fixe de l'événement
const { parisDay, weekKey, vgEdition } = require('./util');
const periodKey = (course, weekly, now) => weekly ? (isVg(course) ? vgEdition(now) : isEvent(course) ? meta().event.key : weekKey(now)) : parisDay(now);
// envois acceptés pendant l'événement (jours de Paris, bornes comprises) et 6 h après sa fin
const eventOpen = (now = new Date()) => { const E = meta().event; if (!E) return false; const d = parisDay(now), d6 = parisDay(new Date(now.getTime() - 6 * 3600_000)); return d >= E.from && (d <= E.to || d6 <= E.to); };

module.exports = { meta, validCourse, isVg, isEvent, periodKey, eventOpen };
