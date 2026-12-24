'use strict';
// Terres du parcours de la course temps réel pour la carto live (public/live-land.json), tirées du moteur du jeu.
// À relancer si le parcours ou les côtes changent : node scripts/build-live.js
const fs = require('fs');
const path = require('path');
const { loadEngine } = require('../api/_lib/engine');
const E = loadEngine(path.join(__dirname, '..', 'public', 'index.html'));
const out = {};
for (const id of E.rtRaces()) out[id] = E.rtLand(id);
fs.writeFileSync(path.join(__dirname, '..', 'public', 'live-land.json'), JSON.stringify(out));
console.log('public/live-land.json', Object.keys(out).join(', '), (JSON.stringify(out).length / 1024).toFixed(0), 'Ko');
