'use strict';
/* Gèle le moteur de la course temps réel : copie le code du jeu publié (public/index.html) dans api/_lib/rt/engine-v<RT_VER>.js
   et l'inscrit dans api/_lib/engine.js. Le serveur calcule ensuite chaque course de cette version avec cette copie, quoi qu'il arrive
   au jeu : une mise à jour (polaires, foils, interface) ne change jamais une course en cours.
   Après le gel, toute modification de la physique de course demande RT_VER + 1 (nouvelle course, nouvelle copie).
   Lancement : npm run rt:freeze   (refuse d'écraser une version déjà figée ; --force pour la régénérer avant toute course réelle) */
const fs = require('fs');
const path = require('path');
const { makeSandbox, scriptOf } = require('../api/_lib/engine');

const ROOT = path.join(__dirname, '..');
const code = scriptOf(fs.readFileSync(path.join(ROOT, 'public', 'index.html'), 'utf8'));
const E = makeSandbox(code).__ENGINE, v = E.rtVersion;
const out = path.join(ROOT, 'api', '_lib', 'rt', `engine-v${v}.js`);
if (fs.existsSync(out) && !process.argv.includes('--force')) { console.error(`❌ le moteur de course v${v} est déjà figé (${path.relative(ROOT, out)}) : passe RT_VER à ${v + 1} pour une nouvelle version`); process.exit(1); }
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, `// Moteur de la course temps réel v${v}, figé le ${new Date().toISOString().slice(0, 10)} par scripts/rt-freeze.js — ne pas modifier à la main.\n`
  + `// Code du jeu (public/index.html) au moment du gel ; le serveur le fait tourner pour les courses en v${v}.\n`
  + `module.exports = ${JSON.stringify(code)};\n`);
const ef = path.join(ROOT, 'api', '_lib', 'engine.js'); let s = fs.readFileSync(ef, 'utf8');
const line = `  ${v}: () => require('./rt/engine-v${v}.js'),`;
if (!s.includes(line)) { s = s.replace('  // la ligne de chaque version figée est ajoutée par scripts/rt-freeze.js\n', m => m + line + '\n'); fs.writeFileSync(ef, s); }
console.log(`✅ moteur de course v${v} figé : ${path.relative(ROOT, out)} (${(fs.statSync(out).size / 1024).toFixed(0)} Ko)`);
