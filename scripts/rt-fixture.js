'use strict';
// Génère la fixture d'empreinte de la course temps réel (scripts/fixtures/rt-ref.json).
// À relancer seulement quand RT_VER change (nouvelle version du moteur de course, hors édition en cours).
const fs = require('fs');
const path = require('path');
const { loadEngine } = require('../api/_lib/engine');

const E = loadEngine(path.join(__dirname, '..', 'public', 'index.html'));
const race = E.rtRaces()[0];
const ctl = (mode, v) => [mode, v, 0.25, 1, 1, 1, 0, 0, 0, -0.1, 0.5, 1, 0];
// ordres datés en secondes de course, dont certains hors pas de 5 s (appliqués au pas suivant)
// en direct (13 valeurs) puis journal (15 valeurs : 1 à la main / 2 routage appliqué, niveau de perf −1 / 0 / 1) : l'empreinte couvre aussi le jeu fermé
const jr = (mode, v, off, p) => ctl(mode, v).concat([off, p]);
const orders = [[0, 'c', ctl('twa', -50)], [6 * 3600 + 3, 'c', ctl('twa', 50)], [14 * 3600 + 1, 'c', jr('twa', -55, 1, 1)], [20 * 3600, 'c', jr('twa', -75, 2, 0)]];
const tTo = 24 * 3600;
const r = E.rtAdvance(race, E.rtStart(race), orders, tTo);
const b = r.state.b;
const fx = { ver: E.rtVersion, race, orders, tTo, expect: { t: r.state.t, lat: b.lat, lon: b.lon, log: b.log, finished: r.finished, T: r.T, trace: r.trace.length } };
fs.writeFileSync(path.join(__dirname, 'fixtures', 'rt-ref.json'), JSON.stringify(fx, null, 1) + '\n');
console.log('fixture écrite', fx.expect);
