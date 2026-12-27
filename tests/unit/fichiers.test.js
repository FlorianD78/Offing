'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { html, PUBLIC } = require('./_jeu');
const la = (f) => fs.existsSync(path.join(PUBLIC, f));

test('tous les fichiers cités par la page existent', () => {
  const cites = new Set(); for (const m of html.matchAll(/["'(`]((?:ciel|fonts|img|lib|models|sons)\/[\w./-]+\.(?:woff2|webp|jpg|png|svg|js|json|mp3))["')?`]/g)) cites.add(m[1]);
  assert.ok(cites.size > 5, 'liste trop courte'); for (const f of cites) assert.ok(la(f), f);
  for (const k of ['imoca', 'c40', 'mini']) for (const l of ['lo', 'hi']) { assert.ok(la(`models/${k}-${l}.json`)); JSON.parse(fs.readFileSync(path.join(PUBLIC, `models/${k}-${l}.json`), 'utf8')); }
  for (const s of ['cab-port', 'cab-route', 'cab-mer', 'bord', 'marina', 'voile', ...[1, 2, 3, 4, 5, 6, 7, 8].flatMap(i => ['choc' + i, 'claque' + i])]) { const f = path.join(PUBLIC, 'sons', s + '.mp3'); assert.ok(fs.existsSync(f) && fs.statSync(f).size > 4000, s); }
});

test('aucun identifiant HTML en double', () => {
  const corps = html.slice(html.indexOf('<body'), html.indexOf('three.min.js')), vus = new Set(); for (const m of corps.matchAll(/\sid="([\w-]+)"/g)) { assert.ok(!vus.has(m[1]), m[1]); vus.add(m[1]); }
});

test('aucun secret dans les fichiers publics', () => {
  const lit = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => e.isDirectory() ? lit(path.join(d, e.name)) : /\.(html|js|json|txt)$/.test(e.name) ? [path.join(d, e.name)] : []);
  for (const f of lit(PUBLIC)) assert.doesNotMatch(fs.readFileSync(f, 'utf8'), /sb_secret_|service_role|SUPABASE_SECRET_KEY\s*=|-----BEGIN [A-Z ]*PRIVATE KEY|eyJhbGciOi[\w-]{20,}\./, path.basename(f));
});

test('la page reste légère', () => { const ko = Buffer.byteLength(html) / 1024; assert.ok(ko < 2048, `${Math.round(ko)} Ko`); });
