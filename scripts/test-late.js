'use strict';
// Tests du départ décalé de la course en temps réel (/api/race, base en mémoire) : jusqu'à 2 h après le départ,
// s'il reste une place, garde-robe obligatoire ; le bateau quitte la ligne à l'heure de son inscription, temps compté depuis le départ officiel.
process.env.NODE_ENV = 'test';
process.env.CRON_SECRET = 'test-secret';
const assert = require('assert');
const path = require('path');
const { setDb } = require('../api/_lib/db');
const { loadEngine } = require('../api/_lib/engine');
const { lateStart } = require('../api/_lib/race');
const E = loadEngine(path.join(__dirname, '..', 'public', 'index.html'));
const mem = require('./memdb').memDb(); setDb(mem);
const KIT5 = ['j3', 'j2', 'j1', 'fr0', 'a2'];

const RACE = E.rtRaces()[0], START = Date.parse('2027-01-04T20:00:00Z');
const at = (s) => { process.env.TEST_NOW = new Date(START + s * 1000).toISOString(); };
mem._rtRace({ id: RACE, course: 'corogne', cls: 'imoca', ver: E.rtVersion, start_at: new Date(START).toISOString(), closes_at: new Date(START + 42 * 3600_000).toISOString(), places: 3 });

async function call(file, { method = 'GET', body, query = {}, headers = {} } = {}) {
  const fn = require(`../api/${file}`);
  let status = 200, json; const hdr = {};
  const res = { headersSent: false, setHeader: (k, v) => { hdr[k] = v; }, status(s) { status = s; return this; }, json(j) { json = j; this.headersSent = true; return this; } };
  await fn({ method, body, query, headers: { 'x-forwarded-for': '1.2.3.' + Math.floor(Math.random() * 200), ...headers } }, res);
  return { status, json, hdr };
}
const post = (body) => call('race.js', { method: 'POST', body: { race: RACE, ...body } });
const as = (P) => ({ id: P.id, token: P.token });
const tick = () => call('race.js', { method: 'POST', query: { a: 'tick' }, headers: { authorization: 'Bearer test-secret' } });
const reg = async (name) => (await call('register.js', { method: 'POST', body: { name } })).json;

(async () => {
  const A = await reg('Avel'), L1 = await reg('Lenn'), L2 = await reg('Morgan'), L3 = await reg('Tardif'), L4 = await reg('Trop_tard');
  at(-3600); assert.equal((await post({ a: 'join', ...as(A), kit: KIT5 })).json.status, 'in');
  let r = await call('race.js', { query: { a: 'info', race: RACE } }); assert.equal(r.json.lateS, 7200);

  at(330); r = await tick(); assert.equal(r.json.races[0].advanced, 1);
  r = await call('race.js', { query: { a: 'fleet', race: RACE } }); assert.equal(r.json.boats.length, 1);

  // ---- départ décalé ----
  at(598); r = await post({ a: 'join', ...as(L1) }); assert.equal(r.status, 400, 'garde-robe obligatoire après le départ');
  r = await post({ a: 'join', ...as(L1), kit: ['j3'] }); assert.equal(r.status, 400, 'garde-robe invalide');
  r = await post({ a: 'join', ...as(L1), kit: KIT5 }); assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.status, 'in');
  r = await post({ a: 'join', ...as(L1), kit: KIT5 }); assert.equal(r.json.status, 'in', 'deuxième clic sans effet');
  r = await post({ a: 'me', ...as(L1) }); assert.equal(r.json.startT, 600, 'part au pas de calcul suivant'); assert.equal(r.json.state, null);
  at(650); assert.equal((await post({ a: 'join', ...as(L2), kit: KIT5 })).json.status, 'in'); assert.equal((await post({ a: 'me', ...as(L2) })).json.startT, 650);
  at(700); r = await post({ a: 'join', ...as(L3), kit: KIT5 }); assert.equal(r.status, 409); assert.match(r.json.error, /complète/, 'plus de place : pas de liste d\'attente après le départ');
  r = await post({ a: 'leave', ...as(L1) }); assert.equal(r.status, 409, 'pas de désinscription après le départ');
  at(7201); r = await post({ a: 'join', ...as(L4), kit: KIT5 }); assert.equal(r.status, 409); assert.match(r.json.error, /fermées/, 'fermé 2 h après le départ');
  console.log('✅ départ décalé : jusqu\'à 2 h, garde-robe obligatoire, plus de liste d\'attente, refus quand c\'est complet ou trop tard');

  // un ordre du retardataire après son départ, puis calcul par tranches
  at(900); r = await post({ a: 'order', ...as(L1), o: ['c', ['twa', -55, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0]] }); assert.equal(r.status, 200); assert.equal(r.json.t, 900);
  at(1830); await tick(); at(3630); r = await tick(); assert.equal(r.json.races[0].advanced, 3);
  const direct = E.rtAdvance(RACE, lateStart(E.rtStart(RACE, KIT5, E.rtSeed(L1.id)), 600, E.rtStep), [[900, 'c', ['twa', -55, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0]]], 3600);
  const me = (await post({ a: 'me', ...as(L1) })).json;
  assert.equal(me.state.t, 3600); assert.equal(JSON.stringify(me.state), JSON.stringify(direct.state), 'calcul par tranches = moteur d\'un seul tenant, départ à 600 s');
  r = await call('race.js', { query: { a: 'fleet', race: RACE } }); assert.equal(r.json.boats.length, 3);
  const bA = r.json.boats.find(b => b.n === 'Avel'), bL = r.json.boats.find(b => b.n === 'Lenn');
  assert.ok(bA.d < bL.d, 'parti 10 min plus tard : derrière au classement');
  console.log(`✅ calcul : le retardataire part de la ligne à 600 s, 2 tranches = moteur direct ; ${(bL.d - bA.d).toFixed(1)} nm derrière le bateau parti à l'heure`);
  process.exit(0);
})().catch(e => { console.error('❌', e); process.exit(1); });
