'use strict';
// Vérifie que le moteur se charge hors navigateur et que le rejeu redonne le chrono de référence.
// Si la physique ou la météo change : incrémenter ENGINE_VER dans public/index.html et régénérer la fixture.
const path = require('path');
const { loadEngine } = require('../api/_lib/engine');
const fx = require('./fixtures/daily-ref.json');

const t0 = Date.now();
const E = loadEngine(path.join(__dirname, '..', 'public', 'index.html'));
const t1 = Date.now();
if (fx.log.eng !== E.version) { console.log(`ℹ️  fixture en version ${fx.log.eng}, moteur en version ${E.version} : fixture à régénérer, test ignoré`); process.exit(0); }
const r = E.serverReplay(fx.log, fx.log.day);
let ok = r.T === fx.expectT;
console.log(`${ok ? '✅' : '❌'} rejeu ${fx.log.course}/${fx.log.cls} : ${r.T} s (attendu ${fx.expectT}) · trace ${r.trace.length} pts · chargement ${t1 - t0} ms · rejeu ${Date.now() - t1} ms`);
// course de la semaine : rejeu au pas de 5 s sur plusieurs jours de course
const fw = require('./fixtures/weekly-ref.json');
if (fw.log.eng === E.version) {
  const t2 = Date.now(), w = E.serverReplay(fw.log, fw.log.week), okW = w.T === fw.expectT; ok = ok && okW;
  console.log(`${okW ? '✅' : '❌'} rejeu semaine ${fw.log.week} ${fw.log.course}/${fw.log.cls} : ${w.T} s (attendu ${fw.expectT}, ${(w.T / 3600).toFixed(1)} h de course) · trace ${w.trace.length} pts · rejeu ${Date.now() - t2} ms`);
  let badW = false; try { E.serverReplay({ ...fw.log, course: 'fastnet' }, fw.log.week); badW = true; } catch (e) { /* attendu : parcours hors tirage */ }
  if (badW) { console.log('❌ un parcours hors tirage de la semaine a été accepté'); ok = false; }
} else console.log('ℹ️  fixture semaine à régénérer');
// garde-robe : le jeu de 3 voiles du journal est bien appliqué (autre jeu → autre chrono) et un jeu invalide est refusé
if (Array.isArray(fx.log.kit)) {
  const alt = ['j3', 'j2', 'j1', 'fr0', 'c0', 'gk', 'a2'].filter(k => !fx.log.kit.includes(k)).slice(0, fx.log.kit.length - 1).concat(fx.log.kit[0]), k2 = E.serverReplay({ ...fx.log, kit: alt }, fx.log.day);
  const okK = k2.T !== r.T; ok = ok && okK; console.log(`${okK ? '✅' : '❌'} garde-robe ${fx.log.kit.join('+')} → ${r.T} s · ${alt.join('+')} → ${k2.T} s`);
  let badK = false; try { E.serverReplay({ ...fx.log, kit: ['j1', 'j1', 'a2'] }, fx.log.day); badK = true; } catch (e) { /* attendu */ }
  if (badK) { console.log('❌ une garde-robe invalide a été acceptée'); ok = false; }
} else { console.log('❌ fixture sans garde-robe (log.kit)'); ok = false; }
// Vendée Globe : étape au pas de 10 s sur plusieurs jours de course, IMOCA seulement
const fv = require('./fixtures/vg-ref.json');
if (fv.log.eng === E.version) {
  const t3 = Date.now(), v = E.serverReplay(fv.log, fv.log.week), okV = v.T === fv.expectT; ok = ok && okV;
  console.log(`${okV ? '✅' : '❌'} rejeu Vendée Globe ${fv.log.week} ${fv.log.course} : ${v.T} s (attendu ${fv.expectT}, ${(v.T / 86400).toFixed(2)} j de course) · trace ${v.trace.length} pts · rejeu ${Date.now() - t3} ms`);
  let badV = false; try { E.serverReplay({ ...fv.log, cls: 'o50' }, fv.log.week); badV = true; } catch (e) { /* attendu : IMOCA seulement */ }
  if (badV) { console.log('❌ un Vendée Globe hors IMOCA a été accepté'); ok = false; }
} else console.log('ℹ️  fixture Vendée Globe à régénérer');
// course temps réel : même résultat en un seul calcul et par tranches de 5 min ; empreinte figée tant que RT_VER ne change pas
const fr = require('./fixtures/rt-ref.json');
if (fr.ver === E.rtVersion) {
  const t4 = Date.now(), s0 = E.rtStart(fr.race, undefined, fr.seed || 0), tS = Date.now() - t4, full = E.rtAdvance(fr.race, s0, fr.orders, fr.tTo), b = full.state.b, x = fr.expect;
  const okF = full.state.t === x.t && b.lat === x.lat && b.lon === x.lon && b.log === x.log && full.finished === x.finished && full.T === x.T && full.trace.length === x.trace; ok = ok && okF;
  console.log(`${okF ? '✅' : '❌'} course temps réel ${fr.race} (moteur v${E.rtVersion}) : ${(b.log).toFixed(1)} nm en ${(x.t / 3600).toFixed(0)} h${okF ? '' : ` — empreinte différente : la physique ou la météo de la course a changé, incrémenter RT_VER (jamais pendant une édition) puis node scripts/rt-fixture.js`}`);
  let s = s0, n = 0; const t5 = Date.now();
  for (let tt = 300; tt <= fr.tTo; tt += 300) { s = E.rtAdvance(fr.race, s, fr.orders.filter(o => o[0] >= s.t), tt).state; n++; }
  const dt = Date.now() - t5, okT = JSON.stringify(s) === JSON.stringify(full.state); ok = ok && okT;
  console.log(`${okT ? '✅' : '❌'} ${n} tranches de 5 min = calcul d'un seul tenant · mise en place ${tS} ms · ${(dt / n).toFixed(1)} ms par bateau et par tranche`);
  const refuse = (f) => { try { f(); return false; } catch (e) { return true; } };
  const okR = refuse(() => E.rtAdvance(fr.race, s, [[s.t - 5, 'c', fr.orders[0][2]]], s.t + 300)) && refuse(() => E.rtAdvance(fr.race, { ...s, v: E.rtVersion + 1 }, [], s.t + 300)) && refuse(() => E.rtStart('inconnue'));
  ok = ok && okR; console.log(`${okR ? '✅' : '❌'} refus : ordre rétroactif, état d'une autre version, course inconnue`);
  // jeu fermé (lot 4) : journal à la main plus rapide que le jeu ouvert tout auto, routage appliqué plus lent ; cape avant la côte ; incidents déterministes
  const c13 = (m, v) => [m, v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0], c15 = (m, v, o, p) => c13(m, v).concat([o, p]);
  const plan = mk => [[0, 'c', mk(-50)], [6 * 3600 + 3, 'm', { type: 'turn', toTwa: 50 }], [6 * 3600 + 3, 'c', mk(-50)], [14 * 3600 + 1, 'c', mk(55)]], H24 = 18 * 3600;
  const dist = o => E.rtAdvance(fr.race, s0, o, H24).state.b.log, dL = dist(plan(v => c13('twa', v))), dH = dist(plan(v => c15('twa', v, 1, 0))), dR = dist(plan(v => c15('twa', v, 2, 0))), dP = dist(plan(v => c15('twa', v, 1, -1)));
  const hot = () => { const b = E.rtAdvance(fr.race, s0, plan(v => c15('twa', v, 1, 1)), H24).state.b; return [b.log, (b.crashes || 0) + (b.pens || 0)]; }, h1 = hot(), h2 = hot();
  const cape = E.rtAdvance(fr.race, s0, [[0, 'c', c15('cap', 110, 1, 0)]], 12 * 3600).state.b, wreck = E.rtAdvance(fr.race, s0, [[0, 'c', c13('cap', 110)]], 12 * 3600).state.b;
  const okO = dH > dL && dR < dH && dP < dH && cape.cape && !cape.grounded && wreck.grounded && h1[1] > 0 && h1[0] === h2[0]; ok = ok && okO;
  console.log(`${okO ? '✅' : '❌'} jeu fermé : journal ${(dH / dL * 100 - 100).toFixed(1)} % vs jeu ouvert, routage appliqué ${(dR / dH * 100 - 100).toFixed(1)} %, prudent ${(dP / dH * 100 - 100).toFixed(1)} %, attaque ${(h1[0] / dH * 100 - 100).toFixed(1)} % ; cape avant la côte ; attaque → ${h1[1]} incidents, identiques d'un calcul à l'autre`);
} else console.log(`ℹ️  fixture temps réel en v${fr.ver}, moteur de course en v${E.rtVersion} : node scripts/rt-fixture.js`);
// moteurs de course figés (api/_lib/rt) : celui de la version de la fixture doit donner exactement la même empreinte
{ const { loadRtEngine, frozenVersions } = require('../api/_lib/engine'), F = frozenVersions();
  for (const v of F) { if (v !== fr.ver) continue; const Ef = loadRtEngine(v), r = Ef.rtAdvance(fr.race, Ef.rtStart(fr.race, undefined, fr.seed || 0), fr.orders, fr.tTo), b = r.state.b, x = fr.expect;
    const okZ = Ef.rtVersion === v && b.lat === x.lat && b.lon === x.lon && b.log === x.log && r.trace.length === x.trace; ok = ok && okZ;
    console.log(`${okZ ? '✅' : '❌'} moteur de course v${v} figé : ${okZ ? 'même empreinte que la fixture' : 'empreinte différente'}${E.rtVersion === v ? ' (et que le jeu publié)' : ` ; le jeu publié est en v${E.rtVersion}`}`); }
  if (!F.includes(E.rtVersion)) console.log(`ℹ️  moteur de course v${E.rtVersion} pas encore figé : npm run rt:freeze avant d'ouvrir une vraie course`); }
let bad = false;
try { E.serverReplay({ ...fx.log, eng: E.version + 1 }, fx.log.day); bad = true; } catch (e) { /* attendu */ }
if (bad) { console.log('❌ un journal d\'une autre version a été accepté'); process.exit(1); }
process.exit(ok ? 0 : 1);
