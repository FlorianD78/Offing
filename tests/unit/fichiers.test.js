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

test('Class40 et Mini : cotes de jauge et repères attendus par le jeu', () => {
  for (const [k, S, bau, cote] of [['c40', 12.19 / 6.5, 4.5, 'cab'], ['mini', 1, 3.0, null]]) for (const l of ['lo', 'hi']) {
    const b = Buffer.from(JSON.parse(fs.readFileSync(path.join(PUBLIC, `models/${k}-${l}.json`), 'utf8')).b64, 'base64'), H = JSON.parse(b.subarray(8, 8 + b.readUInt32LE(4)).toString()), M = H.meta;
    const P = H.parts.filter(p => p.mat === 'hull' && p.grp !== 'keel'), x = Math.max(...P.map(p => p.max[0])) * S, L = (Math.max(...P.map(p => p.max[2])) - Math.min(...P.map(p => p.min[2]))) * S;
    assert.ok(Math.abs(2 * x - bau) < 0.02, `${k}-${l} : largeur ${2 * x}`); assert.ok(Math.abs(L - 6.5 * S) < 0.02, `${k}-${l} : longueur ${L}`);
    assert.equal(M.safran.length, 3); assert.ok(M.masque.length > 20 && M.masque[0][0] > -3.25, 'le couvercle d\'eau ne dépasse pas sous l\'étrave'); assert.ok(H.parts.some(p => p.grp === 'keel'));
    if (cote) assert.ok(M[cote].za - M[cote].zb > 2 && M[cote].bord.length > 10, 'cotes de l\'habitacle');
  }
});
