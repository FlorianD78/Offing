'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { jeu, PUBLIC } = require('./_jeu');

test('fonds marins : toutes les tuiles existent et restent légères', () => {
  for (let r = 0; r < 6; r++) for (let c = 0; c < 12; c++) { const f = path.join(PUBLIC, 'fonds', `${90 - r * 30}_${-180 + c * 30}.webp`); assert.ok(fs.existsSync(f), f); assert.ok(fs.statSync(f).size < 60e3, f); }
  assert.ok(fs.statSync(path.join(PUBLIC, 'fonds', 'monde.webp')).size < 400e3);
});

test('fonds marins : codage des profondeurs et lecture entre les points', () => {
  const { G, J } = jeu();
  for (const m of [0, 2, 10, 60, 200, 4500, 10900]) assert.ok(Math.abs(G(`fndM(Math.round(fndV(${m})))`) - m) <= Math.max(0.2, m * 0.016), `${m} m`);
  assert.ok(G('fndV(11000)') <= 255.01); assert.equal(G('depthAt(47, -6)'), null); // sans tuile chargée : inconnu, jamais zéro
  // tuile d'essai : 100 partout, un point de terre ignoré par l'interpolation
  assert.equal(J("(() => { const a = new Uint8Array(361 * 361).fill(100); a[10 * 361 + 10] = 0; FND.T.set(1 * 12 + 5, { a, r: 1, c: 5 }); return [fndCode(60 - 10.5 / 12, -30 + 10.5 / 12), fndCode(60 - 10 / 12, -30 + 10 / 12)]; })()")[0], 100);
  assert.equal(G('fndCode(60 - 10 / 12, -30 + 10 / 12)'), 0);
});

test('fonds marins : près de terre, le fond remonte vers le rivage', () => {
  const { J } = jeu(); // rivage à l'ouest, grille à 80 m
  const p = J("(() => { FND.T.set(1 * 12 + 5, { a: new Uint8Array(361 * 361).fill(Math.round(fndV(80))), r: 1, c: 5 }); SDF.lat = 45; SDF.lon = -10; SDF.sl = 0.045; for (let j = 0; j < SDF_N; j++) for (let i = 0; i < SDF_N; i++) sdfD[j * SDF_N + i] = i * SDF_S / SDF_N; shoreTex(); return [1, 3, 10, 40, 120].map(i => fndM(sdfData[(64 * SDF_N + i) * 2 + 1])); })()");
  for (let i = 1; i < p.length; i++) assert.ok(p[i] >= p[i - 1], p.join(' ')); assert.ok(p[0] < 4 && p[4] > 60 && p[4] < 90, p.join(' '));
});
