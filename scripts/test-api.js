'use strict';
// Tests des fonctions /api avec une base en mémoire (pas besoin de Supabase).
process.env.NODE_ENV = 'test';
const assert = require('assert');
const path = require('path');
const fx = require('./fixtures/daily-ref.json'), fw = require('./fixtures/weekly-ref.json'), fv = require('./fixtures/vg-ref.json');
process.env.TEST_DAY = fx.log.day; process.env.TEST_WEEK = fw.log.week; process.env.TEST_VG = fv.log.week;
process.env.CRON_SECRET = 'test-secret';

const { setDb } = require('../api/_lib/db');
const { loadEngine } = require('../api/_lib/engine');
loadEngine(path.join(__dirname, '..', 'public', 'index.html'));

const mem = require('./memdb').memDb(); setDb(mem);

// ---- appel d'une fonction comme Vercel ----
async function call(file, { method = 'GET', body, query = {}, headers = {} } = {}) {
  const fn = require(`../api/${file}`);
  let status = 200, json; const hdr = {};
  const res = { headersSent: false, setHeader: (k, v) => { hdr[k] = v; }, status(s) { status = s; return this; }, json(j) { json = j; this.headersSent = true; return this; } };
  await fn({ method, body, query, headers: { 'x-forwarded-for': '1.2.3.4', ...headers } }, res);
  return { status, json, hdr };
}

(async () => {
  let r = await call('health.js'); assert.equal(r.status, 200); assert.equal(r.json.engine, fx.log.eng);
  r = await call('register.js', { method: 'POST', body: { name: 'x' } }); assert.equal(r.status, 400);
  const A = (await call('register.js', { method: 'POST', body: { name: 'Flo' } })).json; assert.ok(A.token);
  r = await call('register.js', { method: 'POST', body: { name: 'flo' } }); assert.equal(r.status, 409, 'pseudo unique (casse ignorée)');
  const B = (await call('register.js', { method: 'POST', body: { name: 'Bob' } })).json;
  r = await call('register.js', { method: 'POST', body: { id: A.id, token: 'faux', name: 'Pirate' } }); assert.equal(r.status, 401);

  // envoi valide
  let t = Date.now(); r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: fx.log } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.T, fx.expectT); assert.equal(r.json.rank, 1); assert.ok(r.json.improved);
  console.log(`✅ submit : ${r.json.T} s vérifié en ${Date.now() - t} ms, rang ${r.json.rank}/${r.json.total}`);
  // mauvais jeton, autre jour, autre version, journal falsifié
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: B.token, log: fx.log } }); assert.equal(r.status, 401);
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fx.log, day: '2020-01-01' } } }); assert.equal(r.status, 400);
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fx.log, eng: 999 } } }); assert.equal(r.status, 409);
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fx.log, ev: [] } } });
  assert.equal(r.status, 422, 'sans ordres le bateau ne finit pas'); console.log('✅ journal falsifié refusé :', r.json.error);
  // un chrono client mensonger est ignoré : seul le rejeu compte
  r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B.token, log: { ...fx.log, T: 10 } } });
  assert.equal(r.json.T, fx.expectT); assert.equal(r.json.total, 2);

  // fantômes : premier essai = top 10, ensuite les plus proches hors soi
  const C = (await call('register.js', { method: 'POST', body: { name: 'Chloé' } })).json;
  r = await call('ghosts.js', { query: { course: fx.log.course, cls: fx.log.cls, player: C.id } });
  assert.equal(r.json.mine, null); assert.equal(r.json.ghosts.length, 2); assert.match(r.hdr['cache-control'], /s-maxage/);
  r = await call('ghosts.js', { query: { course: fx.log.course, cls: fx.log.cls, player: A.id } });
  assert.equal(r.json.ghosts.length, 1); assert.equal(r.json.ghosts[0].name, 'Bob'); assert.ok(r.json.ghosts[0].trace.length > 10);
  r = await call('leaderboard.js', { query: { course: fx.log.course, cls: fx.log.cls, player: B.id } });
  assert.equal(r.json.top.length, 2); assert.equal(r.json.me.rank, 1);
  r = await call('leaderboard.js', { query: { course: 'nope', cls: 'imoca' } }); assert.equal(r.status, 400);
  // fantôme du n°1 (analyse de course) et hors tirage du jour
  r = await call('ghosts.js', { query: { course: fx.log.course, cls: fx.log.cls, player: A.id, mode: 'top' } }); assert.equal(r.json.ghosts.length, 2);
  const E = require('../api/_lib/engine').loadEngine(), other = E.classes().find(c => !E.dailyPick(fx.log.day).classes.includes(c));
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fx.log, cls: other } } }); assert.equal(r.status, 400);
  // course de la semaine : classement à part (même table, jour = lundi), toutes les classes, autre semaine refusée
  t = Date.now(); r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B.token, log: fw.log } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.T, fw.expectT); assert.equal(r.json.rank, 1); assert.equal(r.json.total, 1);
  console.log(`✅ semaine : ${r.json.T} s vérifiés en ${Date.now() - t} ms (${fw.log.course}/${fw.log.cls})`);
  r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B.token, log: { ...fw.log, week: '2020-01-06', day: '2020-01-06' } } }); assert.equal(r.status, 400);
  r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B.token, log: { ...fw.log, course: 'fastnet' === fw.log.course ? 'horta' : 'fastnet' } } }); assert.equal(r.status, 400);
  r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B.token, log: { ...fw.log, day: fx.log.day } } }); assert.equal(r.status, 400, 'jour ≠ semaine');
  r = await call('leaderboard.js', { query: { course: fw.log.course, cls: fw.log.cls, week: '1', player: B.id } }); assert.equal(r.json.top.length, 1); assert.equal(r.json.me.rank, 1); assert.equal(r.json.day, fw.log.week);
  r = await call('leaderboard.js', { query: { course: fw.log.course, cls: fw.log.cls } }); assert.equal(r.status, 400, 'parcours hebdo absent du défi du jour');
  r = await call('ghosts.js', { query: { course: fw.log.course, cls: fw.log.cls, week: '1', player: A.id } }); assert.equal(r.json.ghosts.length, 1); assert.ok(r.json.ghosts[0].trace.length > 5);
  // code de récupération
  r = await call('me.js', { method: 'POST', body: { id: A.id, token: A.token } }); assert.equal(r.json.name, 'Flo');
  r = await call('me.js', { method: 'POST', body: { id: A.id, token: 'f'.repeat(64) } }); assert.equal(r.status, 401);
  r = await call('cron.js'); assert.equal(r.status, 401);
  r = await call('cron.js', { headers: { authorization: 'Bearer test-secret' } }); assert.equal(r.status, 200);
  // ---- comptes : pseudo + mot de passe, sessions, livrée ----
  const ip = { 'x-forwarded-for': '9.9.9.9' }, acc = (body, h = ip) => call('account.js', { method: 'POST', body, headers: h });
  r = await acc({ action: 'signup', name: 'Marin', password: 'court' }); assert.equal(r.status, 400, 'mot de passe trop court');
  r = await acc({ action: 'signup', name: 'flo', password: 'motdepasse' }); assert.equal(r.status, 409, 'pseudo déjà pris');
  const M = (await acc({ action: 'signup', name: 'Marin', password: 'motdepasse' })).json; assert.ok(M.token && M.account);
  // profil existant sans mot de passe -> compte (garde id et jeton)
  r = await acc({ action: 'signup', name: 'Bob', password: 'secretbob1', id: B.id, token: 'faux' }); assert.equal(r.status, 401);
  r = await acc({ action: 'signup', name: 'Bob', password: 'secretbob1', id: B.id, token: B.token }); assert.equal(r.json.id, B.id); assert.equal(r.json.token, B.token);
  r = await acc({ action: 'signup', name: 'Bob', password: 'autre12345', id: B.id, token: B.token }); assert.equal(r.status, 409, 'déjà un mot de passe');
  r = await acc({ action: 'login', name: 'Flo', password: 'nimportequoi' }); assert.equal(r.status, 401, 'profil sans mot de passe : pas de connexion');
  r = await acc({ action: 'login', name: 'BOB', password: 'secretbob1' }); assert.equal(r.status, 200, 'casse du pseudo ignorée'); const B2 = r.json; assert.notEqual(B2.token, B.token);
  r = await call('submit.js', { method: 'POST', body: { id: B.id, token: B2.token, log: {} } }); assert.notEqual(r.status, 401, 'la session ouvre aussi l\'envoi des chronos');
  // livrée : enregistrée, nettoyée, relue depuis un autre appareil
  const liv = { liv: { imoca: [{ c: '#ff0000', w: 0.01, p: [[0.1, 0.2], [0.3, 0.4]] }, { c: 'rouge', w: 1, p: [[0, 0]] }], hack: [1] }, sails: { imoca: { main: '#112233', pat: 'stripes', evil: '<script>' } } };
  r = await acc({ action: 'livery', id: B.id, token: B2.token, livery: liv, at: Date.now() }); assert.equal(r.status, 200);
  r = await acc({ action: 'login', name: 'bob', password: 'secretbob1' }); const B3 = r.json;
  assert.deepEqual(B3.livery, { liv: { imoca: [{ c: '#ff0000', w: 0.01, p: [[0.1, 0.2], [0.3, 0.4]] }] }, sails: { imoca: { main: '#112233', pat: 'stripes' } } });
  r = await acc({ action: 'livery', id: A.id, token: A.token }); assert.equal(r.status, 403, 'livrée réservée aux comptes');
  r = await acc({ action: 'livery', id: B.id, token: B3.token, livery: { liv: { imoca: Array.from({ length: 3000 }, () => ({ c: '#ffffff', w: 0.01, p: Array.from({ length: 40 }, () => [0.123456, 0.654321]) })) } } }); assert.equal(r.status, 413);
  // déconnexion : la session ne marche plus, les autres oui
  r = await acc({ action: 'logout', id: B.id, token: B2.token }); assert.equal(r.status, 200);
  r = await acc({ action: 'livery', id: B.id, token: B2.token }); assert.equal(r.status, 401);
  r = await acc({ action: 'livery', id: B.id, token: B3.token }); assert.equal(r.status, 200);
  // changement de mot de passe : les autres appareils sont déconnectés
  r = await acc({ action: 'password', id: B.id, token: B3.token, old: 'mauvais', password: 'nouveau123' }); assert.equal(r.status, 401);
  r = await acc({ action: 'password', id: B.id, token: B3.token, old: 'secretbob1', password: 'nouveau123' }); const B4 = r.json; assert.ok(B4.token);
  r = await acc({ action: 'livery', id: B.id, token: B3.token }); assert.equal(r.status, 401);
  r = await acc({ action: 'livery', id: B.id, token: B.token }); assert.equal(r.status, 401, 'jeton d\'origine invalidé');
  r = await acc({ action: 'livery', id: B.id, token: B4.token }); assert.equal(r.status, 200);
  // blocage après 5 échecs
  for (let i = 0; i < 5; i++) r = await acc({ action: 'login', name: 'Marin', password: 'mauvais' + i });
  r = await acc({ action: 'login', name: 'Marin', password: 'motdepasse' }); assert.equal(r.status, 429, 'compte bloqué un moment');
  r = await acc({ action: 'bidule' }); assert.equal(r.status, 400);
  console.log('✅ comptes : création, connexion, sessions, livrée, mot de passe, blocage OK');
  // ---- événement (Course de Noël) : clé fixe, toutes classes, envoi hors période refusé ----
  r = await call('leaderboard.js', { query: { course: 'noel', cls: 'o50', week: '1' } }); assert.equal(r.status, 200); assert.equal(r.json.day, '2026-12-25', 'classement de l\'événement sur sa clé');
  r = await call('ghosts.js', { query: { course: 'noel', cls: 'c40', week: '1' } }); assert.equal(r.status, 200);
  r = await call('leaderboard.js', { query: { course: 'noel', cls: 'imoca' } }); assert.equal(r.status, 400, 'l\'événement n\'est pas un défi du jour');
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { v: 1, eng: 1, day: '2026-11-30', week: '2026-11-30', course: 'noel', cls: 'imoca', ev: [] } } }); assert.equal(r.status, 400, 'journal d\'événement avec une mauvaise clé');
  console.log('✅ événement : clé, classement, fantômes, refus hors clé OK');
  // ---- Vendée Globe : ouverture, étape IMOCA, édition du mois, cumul des 5 étapes, palmarès archivé par le cron ----
  process.env.VG_OPEN = '2099-01-01';
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: fv.log } }); assert.equal(r.status, 403, 'Vendée Globe pas encore ouvert'); console.log('✅ Vendée Globe fermé avant l\'ouverture :', r.json.error);
  process.env.VG_OPEN = '2000-01-01';
  t = Date.now(); r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: fv.log } });
  assert.equal(r.status, 200, JSON.stringify(r.json)); assert.equal(r.json.T, fv.expectT); assert.equal(r.json.rank, 1);
  console.log(`✅ Vendée Globe : ${fv.log.course} ${(r.json.T / 86400).toFixed(2)} j vérifiés en ${Date.now() - t} ms`);
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fv.log, cls: 'o50' } } }); assert.equal(r.status, 400, 'IMOCA seulement');
  r = await call('submit.js', { method: 'POST', body: { id: A.id, token: A.token, log: { ...fv.log, week: '2026-01-01', day: '2026-01-01' } } }); assert.equal(r.status, 400, 'autre édition');
  r = await call('leaderboard.js', { query: { course: fv.log.course, cls: 'imoca', week: '1', player: A.id } }); assert.equal(r.json.day, fv.log.week); assert.equal(r.json.me.rank, 1);
  r = await call('leaderboard.js', { query: { course: fv.log.course, cls: 'c40', week: '1' } }); assert.equal(r.status, 400, 'pas de classement VG hors IMOCA');
  r = await call('ghosts.js', { query: { course: fv.log.course, cls: 'imoca', week: '1', player: B.id } }); assert.equal(r.json.ghosts.length, 1);
  // cumul : seuls les skippers ayant couru les 5 étapes sont classés
  const ed = fv.log.week, stages = ['vg1', 'vg2', 'vg3', 'vg4', 'vg5'];
  stages.filter(s => s !== fv.log.course).forEach(s => mem._seed({ player: A.id, day: ed, course: s, cls: 'imoca', time: 400000 }));
  stages.forEach(s => mem._seed({ player: B.id, day: ed, course: s, cls: 'imoca', time: 300000 }));
  stages.slice(0, 2).forEach(s => mem._seed({ player: C.id, day: ed, course: s, cls: 'imoca', time: 100000 }));
  r = await call('leaderboard.js', { query: { vg: 'cumul', ed, player: A.id } });
  assert.equal(r.json.total, 2); assert.equal(r.json.top[0].name, 'Bob'); assert.equal(r.json.top[0].T, 1500000); assert.equal(r.json.me.rank, 2); assert.equal(r.json.top[1].legs.length, 5);
  // cron : archive le podium de l'édition précédente une seule fois
  const prev = '2026-11-01';
  stages.forEach(s => { mem._seed({ player: C.id, day: prev, course: s, cls: 'imoca', time: 200000 }); mem._seed({ player: A.id, day: prev, course: s, cls: 'imoca', time: 250000 }); });
  r = await call('cron.js', { headers: { authorization: 'Bearer test-secret' } }); assert.equal(r.status, 200); assert.deepEqual(r.json.vg, { edition: prev, archived: 2 });
  r = await call('cron.js', { headers: { authorization: 'Bearer test-secret' } }); assert.equal(r.json.vg, null, 'déjà archivé');
  r = await call('leaderboard.js', { query: { vg: 'palmares', player: C.id } });
  assert.equal(r.json.editions.length, 1); assert.equal(r.json.editions[0].ed, prev); assert.equal(r.json.editions[0].podium[0].name, 'Chloé'); assert.ok(r.json.editions[0].podium[0].me);
  r = await call('me.js', { method: 'POST', body: { id: C.id, token: C.token } }); assert.deepEqual(r.json.vgWins, [prev]);
  console.log('✅ Vendée Globe : ouverture, étape, édition, cumul, palmarès OK');
  // ---- progression : synchro, badge (niveau + titre connu du jeu) affiché dans les classements et sur les fantômes ----
  const prog = { pts: 3400, races: 12, wins: 2, podiums: 5, ach: { first: 1, caphorn: 2 }, cnt: { clean: 3, cls: { imoca: 4 }, evil: 'x' }, streak: { n: 3, best: 5, last: '2026-12-14' }, extra: ['flag:pirate', 'bad entry!'], cos: { finish: 'carbon', title: 'a:caphorn', by: { imoca: { finish: 'gold', flag: 'bzh', x: 1 }, pirogue: { flag: 'fr' }, c40: { wake: '<b>' } } }, junk: 1 };
  r = await acc({ action: 'prog', id: A.id, token: A.token, prog, badge: { lv: 21, st: 0, ti: 'a:caphorn' }, at: Date.now() }); assert.equal(r.status, 200, JSON.stringify(r.json));
  r = await acc({ action: 'prog', id: A.id, token: A.token }); assert.equal(r.json.prog.pts, 3400); assert.equal(r.json.prog.junk, undefined); assert.equal(r.json.prog.cnt.evil, undefined); assert.equal(r.json.prog.cnt.cls.imoca, 4); assert.deepEqual(r.json.prog.extra, ['flag:pirate']); assert.deepEqual(r.json.prog.cos.by, { imoca: { finish: 'gold', flag: 'bzh' } });
  r = await call('leaderboard.js', { query: { course: fx.log.course, cls: fx.log.cls } }); const fl = r.json.top.find(x => x.name === 'Flo'); assert.deepEqual(fl.badge, { lv: 21, st: 0, ti: 'a:caphorn' });
  r = await call('ghosts.js', { query: { course: fx.log.course, cls: fx.log.cls, player: B.id } }); assert.ok(r.json.ghosts.some(g => g.badge && g.badge.lv === 21));
  r = await acc({ action: 'prog', id: A.id, token: A.token, prog, badge: { lv: 99, ti: 'a:nimportequoi' } }); r = await call('leaderboard.js', { query: { course: fx.log.course, cls: fx.log.cls } }); assert.equal(r.json.top.find(x => x.name === 'Flo').badge, null, 'badge hors bornes refusé');
  r = await acc({ action: 'prog', id: A.id, token: A.token, prog, badge: { lv: 30, ti: 'a:vgwin' } }); r = await call('leaderboard.js', { query: { course: fx.log.course, cls: fx.log.cls } }); assert.equal(r.json.top.find(x => x.name === 'Flo').badge.ti, null, 'titre de vainqueur du VG non vérifié refusé');
  r = await acc({ action: 'prog', id: A.id, token: A.token, prog: { pts: 'beaucoup' } }); assert.equal(r.status, 400);
  r = await acc({ action: 'prog', id: A.id, token: 'faux', prog }); assert.equal(r.status, 401);
  // livrée prédéfinie (aplats, dégradés, anneaux, accent de voile) conservée par la synchro du compte
  const pre = { liv: { imoca: [{ c: '#ffffff', f: 1 }, { c: '#123a72', poly: [[0, 0], [0.5, 0.2], [0.3, 0.9]], grad: [0, 0, 1, 0, [[0, '#6a4cff'], [1, '#8fd8ff']]] }, { c: '#c99526', w: 0.03, ring: [0.1, 0.5, 0.1] }] }, sails: { imoca: { main: '#ffffff', sacc: '#c99526', pat: 'fade' } } };
  r = await acc({ action: 'livery', id: B.id, token: B4.token, livery: pre, at: Date.now() }); assert.equal(r.status, 200);
  r = await acc({ action: 'livery', id: B.id, token: B4.token }); assert.deepEqual(r.json.livery, pre);
  console.log('✅ progression : synchro, badge, titres vérifiés, livrées prédéfinies OK');
  console.log('✅ register / submit / ghosts / leaderboard / cron OK');
})().catch(e => { console.error('❌', e); process.exit(1); });
