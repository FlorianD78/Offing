// First 31.7 et rade de Lorient : polaire ORC, moteur, hissage, terre de la rade, aucun effet sur les autres classes.
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { scriptOf, makeSandbox } = require('../api/_lib/engine.js');

const html = fs.readFileSync(path.join(__dirname, '..', 'public', 'index.html'), 'utf8');
const box = makeSandbox(scriptOf(html).replace("'use strict';", "'use strict'; globalThis.__G = s => eval(s);"));
const G = box.__G || (box.window && box.window.__G) || (box.self && box.self.__G);
assert.ok(G, 'accès au moteur');
const J = (s) => JSON.parse(G(`JSON.stringify(${s})`));

try {
  // polaire : points du certificat ORC du First 31.7 (nœuds), à moins de 0,1 nd
  G("setClass('f31'); 1");
  for (const [a, t, v] of [[52, 6, 4.88], [60, 10, 6.55], [90, 12, 7.11], [110, 16, 7.96], [135, 20, 8.67], [150, 8, 4.85]]) assert.ok(Math.abs(J(`baseSpeed(${a}, ${t})`) - v) < 0.1, `polaire ${a}° ${t} nd`);
  assert.ok(!J('DAILY_CLASSES').includes('f31') && J('CRUISE_CLASSES').includes('f31'), 'solo seulement');
  console.log('✅ First 31.7 : polaire conforme aux valeurs ORC, réservée à la plaisance');

  // sortie du port : moteur, puis grand-voile face au vent, puis voile d'avant
  G("DAILY.on = false; SITE_REQ = 'lorient'; TW.auto = false; TW.tws = 12; TW.twd = 280; setupMode('train'); running = false; 1");
  const step = (n) => G(`for (let i = 0; i < ${n}; i++) { stepBoat(player, 1); gameT += 1; } 1`);
  assert.strictEqual(J('isLand(player.lat, player.lon)'), false, 'départ à flot');
  assert.strictEqual(J('isLand(...PXL(640, 480))'), true, 'Lorient est à terre'); assert.strictEqual(J('isLand(47.64, -3.46)'), true, 'Groix est à terre'); assert.strictEqual(J('isLand(...PXL(668, 812))'), false, 'la passe est libre');
  step(120); assert.ok(J('player.spd') < 1, 'sans moteur ni voile, le bateau dérive à peine');
  G('player.lat = PXL(640, 1000)[0]; player.lon = PXL(640, 1000)[1]; player.hdg = 280; player.rig.eT = 1; 1'); step(120);
  const vm = J('player.spd'); assert.ok(vm > 5 && vm < 7.2, `plein gaz face au vent : ${vm.toFixed(1)} nd`);
  G('player.rig.mT = 1; 1'); step(90); assert.strictEqual(J('player.rig.m'), 1, 'grand-voile haute face au vent');
  G('player.rig.mT = 0; 1'); step(60); G('player.hdg = 100; player.rig.mT = 1; 1'); step(60);
  assert.ok(J('player.rig.m') < 0.05 && J('player.rig.jam'), 'vent arrière : la grand-voile ne monte pas');
  G('player.hdg = 280; 1'); step(90); G('player.rig.hT = 1; player.rig.eT = 0; player.hdg = 220; player.autoTrim = true; 1'); step(240);
  const vs = J('player.spd'); assert.ok(vs > 5 && vs < 7.5, `à la voile à 60° du vent : ${vs.toFixed(1)} nd`);
  console.log(`✅ Lorient : moteur ${vm.toFixed(1)} nd face au vent, hissage face au vent seulement, ${vs.toFixed(1)} nd à la voile`);

  // les autres classes et les courses classées n'ont pas de gréement réglable
  G("SITE_REQ = null; setClass('imoca'); setupMode('train'); 1"); assert.strictEqual(J('boats.some(b => \"rig\" in b)'), false);
  assert.strictEqual(J('SITE'), null); assert.strictEqual(J('TRAIN_BUOYS[0].name'), 'E1');
  G("setClass('f31'); DAILY.on = true; setupMode('race', 'normandes'); 1"); assert.strictEqual(J('boats.some(b => \"rig\" in b)'), false);
  console.log('✅ moteur et hissage absents des autres classes et des courses classées ; archipel intact');
} catch (e) { console.log('❌', e); process.exit(1); }
