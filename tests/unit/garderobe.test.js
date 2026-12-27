'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { jeu } = require('./_jeu');
const { G, J } = jeu();

test('finition, pavillon et sillage : propres à chaque bateau', () => {
  G("COS.by = undefined; COS.finish = 'gloss'; COS.flag = 'none'; COS.wake = 'foam'; saveProfile({ pts: 60000, races: 0, wins: 0, podiums: 0, hist: [] }); 1");
  G("cosSet('finish', 'gold', 'imoca', false); cosSet('flag', 'bzh', 'imoca', false); cosSet('wake', 'turq', 'c40', false); 1");
  assert.deepEqual(J("['finish','flag','wake'].map(k => cosEq(k, 'imoca'))"), ['gold', 'bzh', 'foam']);
  assert.deepEqual(J("['finish','flag','wake'].map(k => cosEq(k, 'c40'))"), ['gloss', 'none', 'turq']);
  assert.equal(G("cosEq('finish', 'o50')"), 'gloss');
  assert.equal(G("cosSet('flag', 'fr', cosCls('proto'), false); cosEq('flag', cosVis({ kind: 'mini' }))"), 'fr'); // le prototype est un Mini
  assert.equal(G("cosSet('title', 'g:Moussaillon', null, false); COS.title"), 'g:Moussaillon');
});

test("les choix d'avant (communs à toutes les classes) sont gardés comme point de départ", () => {
  G("COS.by = undefined; COS.finish = 'matte'; COS.flag = 'fr'; 1");
  assert.equal(G("cosEq('finish', 'o50')"), 'matte'); G("cosSet('finish', 'satin', 'o50', false); 1");
  assert.equal(G("cosEq('finish', 'o50')"), 'satin'); assert.equal(G("cosEq('finish', 'imoca')"), 'matte'); assert.equal(G("cosEq('flag', 'o50')"), 'fr');
});
