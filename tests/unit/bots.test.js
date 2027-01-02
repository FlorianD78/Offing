'use strict';
// Bots de la course temps réel : données lisibles, en mer du départ à l'arrivée, plus lents que la référence (36 h 23)
const test = require('node:test'), assert = require('node:assert');
const { jeu } = require('./_jeu.js');
const F = require('../../api/_lib/rt/bots-brest-corogne-1.json');

test('20 bots : noms uniques, arrivés entre 37 h 30 et 41 h 30, jamais à terre', () => {
  const { G, J } = jeu(); G(`rtSetup('${F.race}'); 1`);
  assert.strictEqual(F.bots.length, 20); assert.strictEqual(new Set(F.bots.map(b => b.n)).size, 20);
  for (const b of F.bots) {
    assert.ok(b.T > 37.5 * 3600 && b.T < 41.5 * 3600, `${b.n} ${b.T}`); assert.ok(Math.abs(b.pts.length - b.T / F.pas) <= 1.1, b.n);
    assert.strictEqual(J(`${JSON.stringify(b.pts.map(p => [p[0], p[1]]))}.filter(p => isLand(p[0], p[1])).length`), 0, b.n);
    for (let i = 1; i < b.pts.length; i++) { const p = b.pts[i - 1], q = b.pts[i], d = Math.hypot(q[0] - p[0], (q[1] - p[1]) * Math.cos(q[0] * Math.PI / 180)) * 60; assert.ok(d < 40 * F.pas / 3600, `${b.n} : saut de ${d.toFixed(1)} nm`); }
  }
});
