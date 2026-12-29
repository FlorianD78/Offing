'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { jeu } = require('./_jeu');
const { G, J } = jeu();

test('terres et mers connues', () => {
  G("DAILY.on = false; SITE_REQ = null; setClass('imoca'); setupMode('race', 'transat'); 1");
  for (const [n, a, o] of [['Rennes', 48.1, -1.68], ['Madrid', 40.4, -3.7], ['Londres', 51.5, -0.6]]) assert.equal(J(`isLand(${a}, ${o})`), true, n);
  for (const [n, a, o] of [['Atlantique', 40, -40], ['golfe de Gascogne', 45.5, -6], ['Pacifique sud', -50, -120]]) assert.equal(J(`isLand(${a}, ${o})`), false, n);
});

test('chaque parcours part en mer et ses marques sont en mer', () => {
  const ids = J('Object.keys(COURSES)'); assert.ok(ids.length > 15);
  for (const id of ids) { G(`setClass('imoca'); setupMode('race', '${id}'); 1`);
    assert.equal(J('isLand(player.lat, player.lon)'), false, `${id} : départ à terre`);
    const M = J('curMarks().map(m => [m.name, m.lat, m.lon, m.r || 0])'); assert.ok(M.length >= 1, `${id} : aucune marque`);
    for (const [n, a, o, r] of M) { assert.ok(Number.isFinite(a) && Number.isFinite(o), `${id} : ${n}`); // un phare à contourner peut être sur son île : il faut alors de l'eau dans son rayon
      assert.ok([0, 45, 90, 135, 180, 225, 270, 315].some(c => J(`(() => { const q = moveLL(${a}, ${o}, ${c}, ${r}); return !isLand(q[0], q[1]); })()`)), `${id} : ${n} inaccessible`); }
    assert.ok(J('active.length') >= 1); }
});

test('météo : finie, continue et identique pour la même graine', () => {
  G("setClass('imoca'); setupMode('race', 'transat'); 1"); const P = [[47, -5], [40, -30], [20, -55]];
  const lit = () => P.flatMap(([a, o]) => [0, 3600, 86400, 5 * 86400].map(t => { const w = J(`(() => { const w = wind(${a}, ${o}, ${t}); return [w.tws, w.twd]; })()`); assert.ok(w[0] >= 0 && w[0] < 90 && w[1] >= 0 && w[1] <= 360, String(w)); return w; }));
  assert.deepEqual(lit(), lit());
  // hors des grains : leur bord fait monter le vent d'un coup, c'est voulu
  for (const off of [0, 129600, 3823200, 5061600, 7038000]) { const m = J(`(() => { WX_OFF = ${off}; let m = 0; for (let i = 0; i < 40; i++) { const a = wind(40, -30 + i * 0.05, 7200), b = wind(40, -30 + (i + 1) * 0.05, 7200); if (Math.max(a.sq || 0, b.sq || 0) < 0.05) m = Math.max(m, Math.abs(a.tws - b.tws)); } return m; })()`); assert.ok(m < 3, `pas de saut de vent entre deux points voisins (${m} nœuds, météo ${off})`); }
});

test('défi du jour : deux parcours valides, stables, différents', () => {
  for (const d of ['2026-12-27', '2027-01-04', '2027-06-15']) { const p = J(`dailyPick('${d}')`); assert.deepEqual(p, J(`dailyPick('${d}')`)); assert.ok(JSON.stringify(p).length > 5); }
});

test('sauvegarde : la partie reprend au même endroit', () => {
  G("setClass('c40'); DAILY.on = false; SITE_REQ = null; setupMode('train'); running = true; player.hdg = 100; for (let i = 0; i < 900; i++) { stepBoat(player, 1); gameT += 1; } saveGame(); 1");
  const a = J('[CLS.id, MODE, Math.round(gameT), +player.lat.toFixed(6), +player.lon.toFixed(6), +player.spd.toFixed(3), player.sail]');
  G("setClass('imoca'); setupMode('race', 'transat'); 1"); assert.notEqual(J('CLS.id'), 'c40');
  G('restoreGame(loadSave()); 1'); assert.deepEqual(J('[CLS.id, MODE, Math.round(gameT), +player.lat.toFixed(6), +player.lon.toFixed(6), +player.spd.toFixed(3), player.sail]'), a);
  G("localStorage.setItem(SAVE_KEY, '{abîmé'); 1"); assert.equal(J('loadSave()'), null, 'une sauvegarde abîmée est ignorée');
  G("SITE_REQ = 'lorient'; setClass('f31'); setupMode('train'); running = true; player.rig.mT = 1; player.rig.m = 0.4; gameT = 60; saveGame(); SITE_REQ = null; setupMode('train'); restoreGame(loadSave()); 1"); assert.deepEqual(J('[SITE && SITE.id, player.rig.m]'), ['lorient', 0.4]);
});
