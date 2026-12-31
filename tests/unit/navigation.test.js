'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { jeu } = require('./_jeu');
const { G, J, large, avance } = jeu();
const CLASSES = J('PLAIS_CLASSES');
const proche = (a, b, tol, m) => assert.ok(Math.abs(a - b) <= tol, `${m} : ${a} au lieu de ${b} ± ${tol}`);

test('géométrie : distances, caps et déplacements', () => {
  proche(J('gcDist(48.38, -4.49, 40.7, -74)'), 2907, 15, 'Brest → New York (milles)');
  proche(J('gcBrg(0, 0, 10, 0)'), 0, 1e-6, 'cap plein nord'); proche(J('gcBrg(0, 0, 0, 10)'), 90, 1e-6, 'cap plein est');
  const p = J('moveLL(45, -10, 135, 30)'); proche(J(`gcDist(45, -10, ${p[0]}, ${p[1]})`), 30, 0.1, 'déplacement de 30 milles'); proche(J(`gcBrg(45, -10, ${p[0]}, ${p[1]})`), 135, 0.5, 'cap 135°');
  assert.equal(J('norm180(190)'), -170); assert.equal(J('norm180(-190)'), 170);
  proche(J('gcDist(0, 179.5, 0, -179.5)'), 60, 0.5, 'passage de l\'antiméridien');
});

test('polaires : toutes les classes ont des vitesses plausibles', () => {
  for (const c of CLASSES) {
    G(`setClass('${c}'); 1`);
    for (const tws of [4, 8, 12, 20, 30, 45]) for (let a = 0; a <= 180; a += 15) { const v = J(`baseSpeed(${a}, ${tws})`); assert.ok(Number.isFinite(v) && v >= 0 && v < 50, `${c} ${a}° ${tws} nd : ${v}`); }
    assert.ok(J('baseSpeed(5, 15)') < 1.5, `${c} n'avance pas face au vent`);
    assert.ok(J('baseSpeed(100, 15)') > 5, `${c} avance au travers`);
    assert.ok(J('baseSpeed(100, 14)') > J('baseSpeed(100, 6)'), `${c} va plus vite quand le vent monte`);
    const u = J('vmgOpt(14, true).ang'), d = J('vmgOpt(14, false).ang'); assert.ok(u >= 28 && u <= 65, `${c} angle de près ${u}°`); assert.ok(d >= 115 && d <= 180, `${c} angle de portant ${d}°`);
  }
});

test('le bateau accélère, avance dans son cap et de la bonne distance', () => {
  for (const c of CLASSES) {
    large(c, 14, 90, 0); avance(900);
    const [la, lo] = J('[player.lat, player.lon]'), v = J('player.spd'); assert.ok(v > 4, `${c} : ${v} nd après 15 min`);
    avance(600); const [la2, lo2] = J('[player.lat, player.lon]'), d = J(`gcDist(${la}, ${lo}, ${la2}, ${lo2})`);
    proche(d, v * 600 / 3600, 0.25 * v / 6, `${c} distance en 10 min`); assert.ok(lo2 > lo, `${c} va vers l'est`);
  }
});

test('face au vent, le bateau s\'arrête', () => { large('c40', 14, 90, 0); avance(600); G('player.hdg = 2; player.prevTwa = -2; player.man = null; player.queue = []; 1'); avance(600); assert.ok(J('player.spd') < 2.5, `${J('player.spd')} nd`); });

test('virement : change d\'amure, coûte de la vitesse, puis repart', () => {
  large('imoca', 14, 50, 0); avance(900); const v0 = J('player.spd'), t0 = J('Math.sign(norm180(curWind().twd - player.hdg))'); assert.ok(v0 > 5);
  G('doTack(); 1'); avance(2); assert.equal(J('!!player.man'), true, 'manœuvre engagée'); let min = v0; for (let i = 0; i < 40; i++) { avance(10); min = Math.min(min, J('player.spd')); }
  assert.equal(J('Math.sign(norm180(curWind().twd - player.hdg))'), -t0, 'autre amure'); assert.ok(min < v0 * 0.9, 'le virement ralentit'); avance(900); assert.equal(J('player.man'), null, 'manœuvre finie'); assert.ok(J('player.spd') > v0 * 0.85, 'la vitesse revient');
});

test('changement de voile et prise de ris', () => {
  large('c40', 18, 70, 0); avance(300); const s = J('player.sail'), n = J('kitOf(player).length'), k = (s + 1) % n; G(`setSail(${k}); 1`); avance(1500); assert.equal(J('player.sail'), k);
  G('reefBy(1); 1'); avance(900); assert.equal(J('player.reef'), 1); G('reefBy(1); 1'); avance(900); G('reefBy(1); 1'); avance(900); assert.equal(J('player.reef'), 2, 'deux ris au plus');
});

test('échouement : un bateau ne traverse jamais une île', () => {
  G("setClass('imoca'); DAILY.on = false; SITE_REQ = null; TW.auto = false; TW.tws = 15; TW.twd = 0; setupMode('train'); 1");
  const i = J('ISLANDS.map(i => ({ lat: i.lat, lon: i.lon, r: i.rmax })).sort((a, b) => b.r - a.r)[0]'), q = J(`moveLL(${i.lat}, ${i.lon}, 270, ${i.r + 2})`);
  assert.equal(J(`isLand(${i.lat}, ${i.lon})`), true); G(`player.lat = ${q[0]}; player.lon = ${q[1]}; player.hdg = 90; player.mode = 'cap'; 1`);
  let aTerre = 0; for (let k = 0; k < 240; k++) { avance(15); if (J('isLand(player.lat, player.lon)')) aTerre++; } assert.equal(aTerre, 0, 'position dans la terre'); assert.ok(J('player.lon') < i.lon + i.r / 60, 'il est resté du bon côté ou a contourné');
});

test('rafales : bornées et sans effet sur la moyenne', () => {
  for (const tws of [5, 15, 30]) { let s = 0; const m = J(`gustMax(${tws})`); for (let t = 0; t < 4000; t += 3) { G(`gameT = ${t}; 1`); const k = J(`gustK(player, ${tws}, true)`); assert.ok(k <= m + 1e-9 && k >= 2 - m - 1e-9); s += k; } proche(s / 1334, 1, 0.02, 'moyenne'); }
  G('GST.g = 0; 1'); for (let i = 0; i < 3000; i++) { const g = J('gustHear(player, 20, 0.05)'); assert.ok(g >= -1 && g <= 1); }
});
