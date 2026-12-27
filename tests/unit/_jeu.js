// Charge le jeu publié (public/index.html) sans rendu ; G('expression') lit ou modifie son état interne.
'use strict';
const fs = require('fs');
const path = require('path');
const { scriptOf, makeSandbox } = require('../../api/_lib/engine.js');
const PUBLIC = path.join(__dirname, '..', '..', 'public');
const html = fs.readFileSync(path.join(PUBLIC, 'index.html'), 'utf8');
function jeu() {
  const box = makeSandbox(scriptOf(html).replace("'use strict';", "'use strict'; globalThis.__G = s => eval(s);"));
  const G = box.__G, J = (s) => { const r = G(`JSON.stringify(${s})`); return r === undefined ? undefined : JSON.parse(r); };
  // navigation libre au large, vent réglé à la main, sans départ de routage
  const large = (cls, tws = 14, hdg = 90, twd = 0) => G(`setClass('${cls}'); DAILY.on = false; SITE_REQ = null; TW.auto = false; TW.tws = ${tws}; TW.twd = ${twd}; setupMode('train'); player.hdg = ${hdg}; player.mode = 'cap'; player.autoTrim = true; player.autoSail = false; ISLANDS = []; 1`);
  const avance = (s) => G(`for (let i = 0; i < ${s}; i++) { stepBoat(player, 1); gameT += 1; } 1`);
  return { G, J, large, avance };
}
module.exports = { jeu, html, PUBLIC };
