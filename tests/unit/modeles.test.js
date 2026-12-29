// Modèles 3D générés (tools/gen_grands.py, tools/gen_ponts.py) : cotes de jauge et cockpits complets
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const lire = nom => { const b = Buffer.from(JSON.parse(readFileSync(new URL(`../../public/models/${nom}.json`, import.meta.url))).b64, 'base64'); assert.equal(b.toString('latin1', 0, 4), 'OFM1'); return JSON.parse(b.toString('utf8', 8, 8 + b.readUInt32LE(4))); };
const boite = (h, f) => h.parts.filter(f).reduce((a, p) => ({ min: a.min.map((v, i) => Math.min(v, p.min[i])), max: a.max.map((v, i) => Math.max(v, p.max[i])) }), { min: [9e9, 9e9, 9e9], max: [-9e9, -9e9, -9e9] });
const coque = p => p.mat === 'hull' || p.mat === 'acc';

test('IMOCA : longueur 18,28 m et bau 5,85 m au plus', () => {
  for (const n of ['imoca-hi', 'imoca-lo']) { const b = boite(lire(n), p => coque(p) && p.grp === 'static'); assert.ok(b.max[2] - b.min[2] <= 18.289, n); assert.ok(b.max[0] - b.min[0] <= 5.851, n); }
});
test('Ocean Fifty : longueur et largeur de 15,24 m au plus', () => {
  for (const n of ['o50-hi', 'o50-lo']) { const h = lire(n), c = boite(h, p => coque(p) && p.grp === 'static'), f = boite(h, p => coque(p) && p.grp === 'flot'); assert.ok(c.max[2] - c.min[2] <= 15.241, n); assert.ok(2 * (h.meta.flotX + f.max[0]) <= 15.24, n); }
});
test('Cockpits : œil sous le toit, écrans et winchs présents', () => {
  for (const [n, pieces] of [['imoca-hi', ['cabine', 'siege', 'maniv']], ['o50-hi', ['cabine', 'siege', 'maniv', 'volant']]]) {
    const h = lire(n), c = h.meta.cab, toit = boite(h, p => p.mat === 'Coach_White' && p.grp === 'static').max[1];
    for (const g of pieces) assert.ok(h.parts.some(p => p.grp === g), `${n} ${g}`);
    assert.ok(c.oeil[1] > 1.8 && c.oeil[1] < toit - 0.1, n); assert.equal(c.winchs.length, 4); assert.ok(c.ecrans.length >= 6);
    for (const e of c.ecrans) assert.ok(Math.abs(e.r[0] * e.u[0] + e.r[1] * e.u[1] + e.r[2] * e.u[2]) < 1e-6, `${n} ${e.k}`);
  }
});
test('Versions allégées : sans aménagement, moins de 200 ko', () => {
  for (const n of ['imoca-lo', 'o50-lo']) { const h = lire(n); assert.ok(!h.meta.cab); assert.ok(readFileSync(new URL(`../../public/models/${n}.json`, import.meta.url)).length < 200e3, n); }
});
