// Section Plaisance : croiseurs exclus des courses, moteur pour tous, ponton de départ, ports bretons à flot.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const { jeu } = require('./_jeu.js');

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
