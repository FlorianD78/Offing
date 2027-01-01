// Section Plaisance : croiseurs exclus des courses, moteur pour tous, ponton de départ, ports bretons à flot.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path');
const { jeu, PUBLIC } = require('./_jeu.js');
const lis = f => JSON.parse(fs.readFileSync(path.join(PUBLIC, 'plaisance', f), 'utf8'));

test('les voiliers de croisière ne sont proposés dans aucune course', () => {
  const { J } = jeu(), croiseurs = J('CRUISE_CLASSES');
  assert.deepStrictEqual(croiseurs, ['f31', 'oc40', 'pogo36', 'boreal44']);
  for (const c of croiseurs) { assert.ok(J(`CLASSES['${c}'].plais`), c); assert.ok(!J('DAILY_CLASSES').includes(c), c); }
  for (const c of J('DAILY_CLASSES')) { assert.ok(!J(`!!CLASSES['${c}'].plais`), c); assert.ok(J('PLAIS_CLASSES').includes(c), `${c} utilisable en plaisance`); }
});

test('chaque port de départ est à flot, avec de l’eau devant', () => {
  const { G, J } = jeu(); G("SITE_REQ = 'bretagne'; setClass('oc40'); setupMode('train'); 1");
  for (const [id, nom, la, lo, cap] of J('PORTS')) {
    assert.strictEqual(J(`isLand(${la}, ${lo})`), false, `${nom} : à flot`);
    assert.strictEqual(J(`(() => { for (let m = 10; m <= 60; m += 10) { const q = moveLL(${la}, ${lo}, ${cap}, m / NM); if (isLand(q[0], q[1])) return true; } return false; })()`), false, `${nom} : sortie libre`);
    assert.ok(id && nom);
  }
});

test('côtes bretonnes : repères à terre, chenaux et baies en mer', () => {
  const { G, J } = jeu(); G("SITE_REQ = 'bretagne'; setClass('oc40'); setupMode('train'); 1");
  for (const [n, la, lo] of [['Rennes ouest', 48.1, -2.2], ['Brest', 48.40, -4.49], ['Belle-Île', 47.33, -3.18], ['Groix', 47.64, -3.46], ['Ouessant', 48.457, -5.09], ['Lorient', 47.75, -3.38]]) assert.strictEqual(J(`isLand(${la}, ${lo})`), true, n);
  for (const [n, la, lo] of [['Raz de Sein', 48.05, -4.76], ['baie de Quiberon', 47.52, -3.0], ['rade de Brest', 48.34, -4.45], ['golfe du Morbihan', 47.585, -2.83], ['Coureaux de Groix', 47.68, -3.44], ['large de Bréhat', 48.92, -3.0]]) assert.strictEqual(J(`isLand(${la}, ${lo})`), false, n);
});

test('amarré, le bateau ne bouge pas ; amarres larguées, chaque classe avance au moteur', () => {
  const { G, J } = jeu();
  for (const c of J('PLAIS_CLASSES')) {
    G(`DAILY.on = false; SITE_PORT = 'palais'; SITE_REQ = 'bretagne'; TW.auto = false; TW.tws = 6; TW.twd = 280; setClass('${c}'); setupMode('train'); running = false; 1`);
    const p0 = J('[player.lat, player.lon]'); G('player.hdg = 200; for (let i = 0; i < 60; i++) { stepBoat(player, 1); gameT += 1; } 1');
    assert.deepStrictEqual(J('[player.lat, player.lon]'), p0, `${c} amarré`); assert.strictEqual(J('player.hdg'), J('SITE.start.hdg'), `${c} : cap tenu au ponton`);
    G('player.rig.eT = 1; for (let i = 0; i < 120; i++) { stepBoat(player, 1); gameT += 1; } 1');
    const v = J('player.spd'), vm = J('engV()'); assert.ok(v > vm * 0.75 && v <= vm + 0.3, `${c} au moteur : ${v.toFixed(1)} nd pour ${vm}`); assert.ok(!J('player.rig.moor'));
  }
});

test('hors plaisance, aucune classe de course n’a de moteur', () => {
  const { G, J } = jeu(); G("SITE_REQ = null; setClass('imoca'); setupMode('train'); 1"); assert.strictEqual(J("boats.some(b => 'rig' in b)"), false);
  G("setupMode('race', 'transat'); 1"); assert.strictEqual(J("boats.some(b => 'rig' in b)"), false);
});

test('polaires des croiseurs : croissantes en taille, sans vitesse irréaliste', () => {
  const { G, J } = jeu(), v = (c, a, t) => { G(`setClass('${c}'); 1`); return J(`bestFull(${a}, ${t})`); };
  assert.ok(v('oc40', 60, 14) > v('f31', 60, 14)); assert.ok(v('oc40', 90, 14) < 9.5); assert.ok(v('boreal44', 60, 6) < v('oc40', 60, 6));
  const p = v('pogo36', 135, 24); assert.ok(p > 11 && p < 16, `Pogo 36 au portant dans 24 nd : ${p.toFixed(1)}`); assert.ok(v('oc40', 135, 24) < 11.5);
});

test('trait de côte fin : ports à flot, sortie libre, repères à terre', () => {
  const { G, J } = jeu(); G(`bzCote(${JSON.stringify(lis('cote.json').cote)}); SITE_REQ = 'bretagne'; setClass('oc40'); setupMode('train'); 1`);
  assert.ok(J('SITE.land.length') > 1500);
  for (const [, nom, la, lo, cap] of J('PORTS')) for (let m = 0; m <= 60; m += 10) assert.strictEqual(J(`(() => { const q = moveLL(${la}, ${lo}, ${cap}, ${m} / NM); return isLand(q[0], q[1]); })()`), false, `${nom} à ${m} m`);
  for (const [n, la, lo, t] of [['Rennes ouest', 48.1, -2.2, true], ['Groix', 47.64, -3.46, true], ['Houat', 47.39, -2.96, true], ['Sein', 48.0375, -4.8535, true], ['Raz de Sein', 48.05, -4.76, false], ['golfe du Morbihan', 47.585, -2.83, false], ['rade de Brest', 48.34, -4.45, false]]) assert.strictEqual(J(`isLand(${la}, ${lo})`), t, n);
});

test('données de Bretagne : balises, phares, bâtiments et tuiles de fond présents et lisibles', () => {
  const { J } = jeu(), b = lis('balises.json'), T = new Set(['R', 'G', 'RG', 'GR', 'N', 'S', 'E', 'W', 'DI', 'SAW', 'Y', 'BL']);
  assert.ok(b.b.length > 2500 && b.p.length > 150);
  for (const m of b.b) { assert.ok(T.has(m[0]), m[0]); assert.ok(m[1] >= 0 && m[1] <= 4); assert.ok(m[2] > 47 && m[2] < 49.1 && m[3] > -5.6 && m[3] < -1.4, m[4]); }
  for (const p of b.p) { assert.ok(p[2] >= 0 && p[2] < 120, p[4]); assert.strictEqual(p[3].length, 5, p[4]); }
  for (const [id] of J('PORTS')) if (id !== 'kernevel') { const a = lis(`bati/${id}.json`); assert.ok(a.length % 7 === 0, id); }
  for (let j = 0; j < 4; j++) for (let k = 0; k < 8; k++) assert.ok(fs.existsSync(path.join(PUBLIC, 'plaisance', 'sol', `${j}_${k}.webp`)), `${j}_${k}`);
});

test('rythme des feux : fixe, éclats, isophase et occultations', () => {
  const { J } = jeu(), part = (f) => J(`(() => { let n = 0; for (let t = 0; t < 600; t += 0.05) n += BALI.allume(${JSON.stringify(f)}, t); return n / 12000; })()`);
  assert.strictEqual(part(['F', 0, 0, 0, 5]), 1); assert.ok(Math.abs(part(['Iso', 1, 4, 0, 5]) - 0.5) < 0.02); assert.ok(part(['Oc', 1, 4, 0, 5]) > 0.5);
  assert.ok(part(['Fl', 1, 10, 0, 5]) < 0.1); assert.ok(part(['Fl', 3, 12, 0, 5]) > 2 * part(['Fl', 1, 12, 0, 5]));
});
