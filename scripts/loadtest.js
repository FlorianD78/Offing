'use strict';
/* Test de charge de la course temps réel : N bateaux (défaut 2 000) sur la base en mémoire, un tiers en journal,
   un tiers avec quelques ordres en direct, un tiers absents ; calculs toutes les 5 min pendant les premières heures.
   Mesure : temps d'un calcul, taille de la flotte publiée, volume écrit en base à chaque calcul.
   Lancement : node scripts/loadtest.js [N] [heures] */
process.env.NODE_ENV = 'test';
process.env.CRON_SECRET = 'test-secret';
const assert = require('assert');
const { setDb } = require('../api/_lib/db');
const { loadRtEngine, loadEngine } = require('../api/_lib/engine');
const mem = require('./memdb').memDb(); setDb(mem);
const N = +process.argv[2] || 2000, HOURS = +process.argv[3] || 3;
const E = loadRtEngine(loadEngine().rtVersion), RACE = E.rtRaces()[0], START = Date.parse('2027-01-04T20:00:00Z');
const at = (s) => { process.env.TEST_NOW = new Date(START + s * 1000).toISOString(); };
mem._rtRace({ id: RACE, course: 'corogne', cls: 'imoca', ver: E.rtVersion, start_at: new Date(START).toISOString(), closes_at: new Date(START + 48 * 3600_000).toISOString(), places: N });
async function call(file, { method = 'GET', body, query = {}, headers = {} } = {}) {
  const fn = require(`../api/${file}`); let status = 200, json;
  const res = { headersSent: false, setHeader: () => {}, status(s) { status = s; return this; }, json(j) { json = j; this.headersSent = true; return this; } };
  await fn({ method, body, query, headers: { 'x-forwarded-for': '1.2.3.4', ...headers } }, res); return { status, json };
}
const post = (P, body) => call('race.js', { method: 'POST', body: { race: RACE, id: P.id, token: P.token, ...body } });
const ctl = (v, extra) => ['twa', v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0].concat(extra || []);

(async () => {
  at(-86400);
  const P = [];
  for (let i = 0; i < N; i++) { const r = await call('register.js', { method: 'POST', body: { name: 'Lt' + String(i + 1).padStart(4, '0') }, headers: { 'x-forwarded-for': `10.${i >> 8}.${i & 255}.9` } }); P.push(r.json); }
  for (const X of P) assert.equal((await post(X, { a: 'join' })).json.status, 'in');
  at(-600);
  const jr = []; for (let k = 0; k < 8; k++) jr.push([k * 3 * 3600 + 60, 'c', ctl(k % 2 ? 70 : -50, [1, 0])]);
  for (const [i, X] of P.entries()) { if (i % 3 === 0) await post(X, { a: 'journal', pts: jr }); else if (i % 3 === 1) await post(X, { a: 'order', o: ['c', ctl(-48)] }); }
  const ms = [], rowsB = []; let fleetB = 0;
  const origSave = mem.rtSave.bind(mem); mem.rtSave = async (id, rows, fleet, t, status, now) => { rowsB.push(JSON.stringify(rows).length); fleetB = JSON.stringify(fleet).length; return origSave(id, rows, fleet, t, status, now); };
  for (let t = 0; t < HOURS * 3600; t += 300) {
    if (t % 3600 === 1800) { at(t); for (const [i, X] of P.entries()) if (i % 3 === 1 && i % 9 === 1) await post(X, { a: 'order', o: ['c', ctl(t % 7200 ? -52 : -46)] }); }
    at(t + 300 + 40); const r = await call('race.js', { method: 'POST', query: { a: 'tick' }, headers: { authorization: 'Bearer test-secret' } });
    const x = r.json.races[0]; assert.equal(x.errors, 0); assert.equal(x.boats, N); ms.push(x.ms);
  }
  const f = await call('race.js', { query: { a: 'fleet', race: RACE } }), fl = JSON.stringify(f.json).length;
  ms.sort((a, b) => a - b); const kb = n => (n / 1024).toFixed(0) + ' Ko';
  console.log(`${N} bateaux, ${ms.length} calculs de 5 min : médiane ${ms[ms.length >> 1]} ms, max ${ms[ms.length - 1]} ms (${(ms[ms.length >> 1] / N).toFixed(2)} ms par bateau)`);
  // panne de 6 h : le calcul s'arrête à son budget de temps, les suivants rattrapent
  process.env.RT_BUDGET_MS = String(Math.round(ms[ms.length >> 1] * 6)); let calls = 0, last;
  do { at(HOURS * 3600 + 6 * 3600 + 340 + calls); last = (await call('race.js', { method: 'POST', query: { a: 'tick' }, headers: { authorization: 'Bearer test-secret' } })).json.races[0]; calls++; } while (last.behind > 0 && calls < 200);
  assert.equal(last.behind, 0); assert.equal(last.errors, 0);
  console.log(`panne de 6 h rattrapée en ${calls} appels de ${(+process.env.RT_BUDGET_MS / 1000).toFixed(1)} s au plus (budget réduit pour le test ; 40 s en ligne)`);
  console.log(`flotte publiée ${kb(fl)} (${kb(fleetB)} en base) ; écrit en base à chaque calcul ≈ ${kb(rowsB[rowsB.length - 1])} (états et traces des ${N} bateaux)`);
})().catch(e => { console.error('❌', e && e.stack || e); process.exit(1); });
