'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { jeu } = require('./_jeu');
const { G, J } = jeu();

// voile de 10 × 20 m au repos dans l'axe du bateau, creux de 10 % sous le vent ; vent de `deg` (° depuis l'étrave, + = tribord), 12 m/s
const essai = (kind, s) => J(`(() => {
  const S = { uSR: { value: new Float32Array((SNV + 1) * 4) }, uST: { value: [0, 2, -5] }, uSK: { value: [0, 20, 1] }, uS0: { value: [1, 0, 1, 0] } }, st = CLOTH.make('${kind}');
  const regle = cote => { const a = 0.25 * cote; for (let j = 0; j <= SNV; j++) { const L = 10 * (1 - 0.8 * j / SNV); S.uSR.value.set([-Math.sin(a) * L, 0, Math.cos(a) * L, 0.1], j * 4); } S.uS0.value[1] = -cote; CLOTH.target(S, st.t); };
  const souffle = (deg, sec, flog, V = 12) => { const a = deg * D2R, e = { wx: -Math.sin(a) * V, wz: Math.cos(a) * V, gx: 0, gy: -3.5, gz: 0, flog, sc: 1 }; let mv = 0; const q = new Float32Array(st.x.length); for (let i = 0; i < sec * 60; i++) { q.set(st.x); CLOTH.step(st, e, 1 / 60); if (i > sec * 30) for (let k = 0; k < q.length; k++) mv = Math.max(mv, Math.abs(st.x[k] - q[k])); } return mv; };
  const creux = () => { let m = 0; for (let j = 4; j < 14; j++) { const o = j * CLOTH.W, a = o * 3, b = (o + SNU) * 3, c = (o + 7) * 3; const d = st.x[c] - (st.x[a] + st.x[b]) / 2; if (Math.abs(d) > Math.abs(m)) m = d; } return m; };
  const etire = () => { const [A, B, K] = CLOTH.links(); let m = 0; for (let c = 0; c < A.length; c++) if (K[c] === 1) { const a = A[c] * 3, b = B[c] * 3, l = Math.hypot(st.x[a] - st.x[b], st.x[a + 1] - st.x[b + 1], st.x[a + 2] - st.x[b + 2]); if (st.L[c] > 0.05) m = Math.max(m, l / st.L[c]); } return m; };
  return (${s})(st, regle, souffle, creux, etire); })()`);

for (const kind of ['main', 'jib', 'spi']) test(`tissu (${kind}) : gonfle sous le vent, stable et sans s'étirer, même à 40 nœuds`, () => {
  const r = essai(kind, `(st, regle, souffle, creux, etire) => { regle(1); const calme = souffle(${kind === 'spi' ? 80 : 40}, 6, 0), c = creux(), e1 = etire(); const fort = souffle(${kind === 'spi' ? 80 : 40}, 6, 0, 21); return { calme, c, e1, fort, e2: etire(), fini: st.x.every(Number.isFinite) }; }`);
  assert.ok(r.fini); assert.ok(r.c < -0.3, `vent de tribord : creux à bâbord (${r.c})`); assert.ok(r.e1 < 1.06 && r.e2 < 1.12, `étirement ${r.e1} ${r.e2}`); assert.ok(r.calme < 0.06 && r.fort < 0.12, `voile portée : presque immobile (${r.calme} ${r.fort} m par image)`);
});

test('tissu : le virement fait passer le creux de l\'autre côté, face au vent la voile bat', () => {
  const r = essai('jib', `(st, regle, souffle, creux) => { regle(1); souffle(40, 4, 0); const a = creux(); const bat = souffle(3, 4, 1); regle(-1); souffle(-40, 5, 0); return { a, bat, b: creux() }; }`);
  assert.ok(r.a < -0.3 && r.b > 0.3, `${r.a} → ${r.b}`); assert.ok(r.bat > 0.03, `battement ${r.bat}`);
});

test('tissu : les points tenus ne bougent pas, une valeur aberrante remet la voile en forme', () => {
  const r = essai('main', `(st, regle, souffle) => { regle(1); souffle(40, 2, 0); let d = 0; for (let j = 0; j <= SNV; j++) for (let q = 0; q < 3; q++) d = Math.max(d, Math.abs(st.x[j * CLOTH.W * 3 + q] - st.t[j * CLOTH.W * 3 + q])); st.x[100] = NaN; souffle(40, 0.2, 0); return { d, ok: st.x.every(Number.isFinite) }; }`);
  assert.equal(r.d, 0); assert.ok(r.ok);
});

// vrillage : angle de la corde de chaque laize par rapport à celle du bas, en degrés ; le bateau roule de ±12°
for (const kind of ['main', 'jib', 'spi']) test(`tissu (${kind}) : la voile ne se tord pas, même au roulis`, () => {
  const r = essai(kind, `(st, regle, souffle) => { regle(1); souffle(${kind === 'spi' ? 80 : 40}, 4, 0);
    const vr = () => { const f = j => { const o = j * CLOTH.W * 3, e = o + SNU * 3; return Math.atan2(st.x[e] - st.x[o], st.x[e + 2] - st.x[o + 2]) / D2R; }, b = f(0); let m = 0; for (let j = 1; j <= SNV - 2; j++) m = Math.max(m, Math.abs(((f(j) - b + 540) % 360) - 180)); return m; };
    const calme = vr(), a = ${kind === 'spi' ? 80 : 40} * D2R; let roulis = 0;
    for (let i = 0; i < 480; i++) { const w = 12 * D2R * Math.cos(i / 60 * 2.2) * 2.2 / 60, c = Math.cos(-w), s = Math.sin(-w); CLOTH.step(st, { wx: -Math.sin(a) * 12, wz: Math.cos(a) * 12, gx: 0, gy: -3.5, gz: 0, flog: 0, sc: 1, mv: [c, s, 0, -s, c, 0, 0, 0, 1, 0, 0, 0] }, 1 / 60); if (i > 120) roulis = Math.max(roulis, vr()); }
    return { calme, roulis }; }`);
  assert.ok(r.calme < 8, `vrillage établi ${r.calme}°`); assert.ok(r.roulis < 12, `vrillage au roulis ${r.roulis}°`);
});
