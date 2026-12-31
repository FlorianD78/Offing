// Eau sur le pont (visuel) : la nappe se comporte comme de l'eau sur le vrai modèle du Class40
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), path = require('path');
const { jeu, PUBLIC } = require('./_jeu.js');

// lecture minimale du format OFM1 : pièces avec positions et index, sans carte graphique
function pieces(nom) {
  const j = JSON.parse(fs.readFileSync(path.join(PUBLIC, 'models', nom + '.json'), 'utf8')), B = Buffer.from(j.b64, 'base64'), buf = B.buffer.slice(B.byteOffset, B.byteOffset + B.length), dv = new DataView(buf);
  const hl = dv.getUint32(4, true), head = JSON.parse(Buffer.from(buf, 8, hl).toString()), base = 8 + hl, att = a => ({ count: a.length / 3, getX: i => a[i * 3], getY: i => a[i * 3 + 1], getZ: i => a[i * 3 + 2] });
  return { meta: head.meta, parts: head.parts.map(p => { let o = base + p.off; const q = new Uint16Array(buf, o, p.nv * 3); o += p.nv * 6 + (4 - p.nv * 6 % 4) % 4; const I = p.i32 ? new Uint32Array(buf, o, p.ni) : new Uint16Array(buf, o, p.ni);
    const pos = new Float32Array(p.nv * 3); for (let i = 0; i < pos.length; i++) { const c = i % 3; pos[i] = p.min[c] + q[i] / 65535 * (p.max[c] - p.min[c]); } return { grp: p.grp, mat: p.mat, geo: { attributes: { position: att(pos) }, index: { count: I.length, getX: i => I[i] } } }; }) };
}
const { G } = jeu(), M = pieces('c40-hi'), sc = 12.19 / M.meta.L;
const terrain = () => { const T = G('dwTerrain')(M.parts, sc, 0.1, M.meta.deckY * sc * 0.4), n = T.nx * T.nz, F = () => new Float32Array(n); return Object.assign({ d: F(), m: F(), u: F(), w: F(), u1: F(), w1: F(), Fx: F(), Fz: F(), o: F(), j0: 0, j1: T.nz - 1, vol: 0 }, T); };
const pas = G('dwStep'), vol = D => D.d.reduce((a, b) => a + b, 0) * D.dx * D.dx;

test('relevé du pont : rouf plus haut que le pont, plancher de cockpit plus bas, symétrique', () => {
  const D = terrain(), at = (x, z) => D.b[Math.round((z - D.z0) / D.dx - 0.5) * D.nx + Math.round((x - D.x0) / D.dx - 0.5)];
  assert.ok(at(0.05, 0.5) > at(1.9, 0.5) + 0.3); assert.ok(at(0.05, 4) < at(1.7, 4) - 0.3);
  for (const z of [-4, 0, 4]) assert.ok(Math.abs(at(1.05, z) - at(-1.05, z)) < 0.06, 'z ' + z);
  assert.ok(D.N * 0.01 > 38 && D.N * 0.01 < 55, 'surface ' + D.N * 0.01);
});

test('bateau à plat : l\'eau posée dans le cockpit garde son volume tant qu\'elle ne sort pas', () => {
  const D = terrain(), q0 = Math.round((3.5 - D.z0) / D.dx) * D.nx + D.nx / 2; for (let j = 0; j < 4; j++) for (let i = -2; i < 2; i++) D.d[q0 + j * D.nx + i] = 0.1;
  const v0 = vol(D); for (let k = 0; k < 12; k++) pas(D, 1 / 120, 0, 9.81, 0); const v = vol(D); assert.ok(v <= v0 + 1e-6 && v > v0 * 0.98, v0 + ' → ' + v);
});

test('à la gîte, l\'eau part sous le vent, sort, et n\'est jamais négative ni infinie', () => {
  for (const s of [1, -1]) { const D = terrain(); for (let q = 0; q < D.d.length; q++) if (D.ins[q] && q < D.d.length * 0.3) { D.d[q] = 0.2; D.w[q] = 5; }
    const v0 = vol(D); let tot = 0, mom = 0; for (let k = 0; k < 600; k++) { pas(D, 1 / 120, 4 * s, 8.9, 0.3); if (k === 60) for (let q = 0; q < D.d.length; q++) { tot += D.d[q]; mom += D.d[q] * (D.x0 + (q % D.nx + 0.5) * D.dx); } }
    assert.ok(mom / tot * s > 0.15, 'côté ' + mom / tot); for (const a of D.d) assert.ok(a >= 0 && a < 0.91); for (const a of D.w) assert.ok(Number.isFinite(a)); assert.ok(vol(D) < v0 * 0.25, 'reste ' + vol(D) / v0); }
});

test('le rouf arrête l\'eau lente et la fait passer sur les côtés', () => {
  const D = terrain(); for (let q = 0; q < D.d.length; q++) { const z = D.z0 + (Math.floor(q / D.nx) + 0.5) * D.dx; if (D.ins[q] && z > -3.6 && z < -2.6) { D.d[q] = 0.06; D.w[q] = 1.5; } }
  let toit = 0, cote = 0; for (let k = 0; k < 360; k++) { pas(D, 1 / 120, 0, 9.81, 0.4); for (let q = 0; q < D.d.length; q++) if (D.d[q] > 0) { const z = D.z0 + (Math.floor(q / D.nx) + 0.5) * D.dx; if (z > 0.8 && z < 1.6) { if (D.b[q] > 1.6) toit += D.d[q]; else cote += D.d[q]; } } }
  assert.ok(cote > 4 * toit, cote + ' / ' + toit);
});

test('IMOCA, Ocean Fifty et Mini : dessus relevé, rouf reconnu, l\'eau embarquée finit par ressortir', () => {
  for (const [n, L] of [['imoca-hi', 18.28], ['o50-hi', 15.24], ['mini-hi', 6.5]]) { const P = pieces(n), h = P.parts.filter(p => p.mat === 'hull' && (p.grp || 'static') === 'static')[0].geo.attributes.position; let y = 0, a = 9, b = -9; for (let i = 0; i < h.count; i++) { y = Math.max(y, h.getY(i)); a = Math.min(a, h.getZ(i)); b = Math.max(b, h.getZ(i)); }
    const k = L / (b - a), T = G('dwTerrain')(P.parts, k, L / 90, y * k * 0.32), N = T.nx * T.nz, F = () => new Float32Array(N), D = Object.assign({ d: F(), m: F(), u: F(), w: F(), u1: F(), w1: F(), Fx: F(), Fz: F(), o: F(), j0: 0, j1: T.nz - 1, vol: 0 }, T);
    assert.ok(T.yr > y * k * 0.85 && T.jR !== 0, n + ' rouf ' + T.yr); let c = 0; for (let q = 0; q < N; q++) { assert.ok(Number.isFinite(T.b[q])); if (D.ins[q] && T.b[q] > T.yr) c++; if (D.ins[q] && q < N * 0.25) { D.d[q] = 0.12 * L / 12; D.w[q] = 5; } } assert.ok(c > 0.03 * T.N && c < 0.5 * T.N, n + ' part de rouf ' + c / T.N);
    const v0 = vol(D); for (let i = 0; i < 1200; i++) pas(D, 1 / 150, 2.2, 9.4, 0.3); assert.ok(vol(D) < 0.15 * v0, n + ' reste ' + vol(D) / v0); }
});
