'use strict';
const { test, expect } = require('@playwright/test');

// Ouvre le jeu en graphismes légers. __G('expression') lit l'état interne : crochet ajouté à la volée, absent de la page publiée.
async function ouvre(page, { sansSons = false } = {}) {
  const pb = { erreurs: [], absents: [], sons: new Set() };
  page.on('pageerror', e => pb.erreurs.push(String(e.stack || e).slice(0, 400)));
  page.on('response', r => { const u = new URL(r.url()); if (u.hostname !== 'localhost') return; if (r.status() >= 400 && !u.pathname.startsWith('/_vercel')) pb.absents.push(`${r.status()} ${u.pathname}`); if (u.pathname.startsWith('/sons/') && r.status() === 200) pb.sons.add(u.pathname); });
  await page.addInitScript(() => { if (window !== window.top) return; localStorage.setItem('gl3d_gfxcap', 'low'); if (!localStorage.getItem('gl3d_settings')) localStorage.setItem('gl3d_settings', JSON.stringify({ gfx: 'low', lang: 'fr' })); });
  await page.route(/data\.geopf\.fr/, r => r.abort()); // photos et altitudes de l'IGN : facultatives, la CI n'en dépend pas
  if (sansSons) await page.route('**/sons/**', r => r.abort());
  await page.route(u => u.pathname === '/', async r => { const x = await r.fetch(); await r.fulfill({ response: x, body: (await x.text()).replace("'use strict';", "'use strict'; window.__G = s => eval(s);") }); });
  await page.goto('/'); await expect(page.locator('#card')).toBeVisible();
  const non = page.locator('#card button', { hasText: 'Non merci' }); if (await non.count()) await non.first().click();
  return pb;
}
const lit = (page, s) => page.evaluate(x => JSON.parse(JSON.stringify(window.__G(x) ?? null)), s);
const attend = (page, s, ms = 90_000) => page.waitForFunction(x => window.__G(x), s, { timeout: ms, polling: 250 });
// machine de CI sans carte graphique : image réduite et temps de jeu accéléré, pour attendre l'état du jeu et non le rendu
const vite = page => page.evaluate(() => window.__G('renderer.setPixelRatio(0.35); accel = ACCELS[ACCELS.length - 1]; 1'));
// menus : la course se choisit dans la liste (sur téléphone, elle s'ouvre en touchant le titre), le bateau dans le panneau qui s'ouvre en touchant son nom
async function course(page, texte) { const L = page.locator('#card .rxRow', { hasText: texte }).first(); if (!await L.isVisible()) await page.locator('#bxTitle').click(); await L.click(); }
async function bateau(page, id) { if (await page.locator('#bxBoat').getAttribute('aria-expanded') !== 'true') await page.locator('#bxBoat').click(); await page.locator(`.bxCls [data-cls="${id}"]`).click(); if (await page.locator('.bxCls').isVisible()) await page.locator('#bxBoat').click(); }
async function entrainement(page, bouton) {
  if (bouton === 'goLorient') { await page.locator('#goPlais').click(); await bateau(page, 'f31'); await course(page, 'Sortie de Lorient'); await page.locator('#goLorient').click(); await attend(page, 'running && GAME.loaded && !paused'); await page.locator('#rigMoor').click(); await vite(page); return; }
  await page.locator('#card button', { hasText: 'Solo' }).first().click();
  await page.locator('[data-tab="train"]').click();
  await course(page, 'Navigation libre');
  await page.locator('#' + bouton).click(); await attend(page, 'running && GAME.loaded && !paused');
  await vite(page);
}
const propre = pb => { expect(pb.erreurs, 'erreurs JavaScript').toEqual([]); expect(pb.absents, 'fichiers introuvables').toEqual([]); };

test('le jeu démarre et affiche le menu', async ({ page }) => {
  const pb = await ouvre(page);
  await expect(page.locator('#card button', { hasText: 'Solo' }).first()).toBeVisible();
  expect(await lit(page, 'renderer.getContext().isContextLost()')).toBe(false);
  for (const v of ['Solo', 'Multi']) await expect(page.locator('#card button', { hasText: v }).first()).toBeEnabled();
  propre(pb);
});

test('plaisance : ponton, amarres, moteur, grand-voile et sons enregistrés', async ({ page }) => {
  const pb = await ouvre(page); await page.locator('#goPlais').click(); await bateau(page, 'f31'); await course(page, 'Sortie de Lorient');
  await page.locator('#goLorient').click(); await attend(page, 'running && GAME.loaded && !paused'); await vite(page);
  expect(await lit(page, '[CLS.id, SITE && SITE.id, isLand(player.lat, player.lon), !!player.rig.moor]')).toEqual(['f31', 'lorient', false, true]); await attend(page, 'PORTV.on');
  const p0 = await lit(page, '[player.lat, player.lon]'); await attend(page, 'gameT > 60'); expect(await lit(page, '[player.lat, player.lon]'), 'amarré').toEqual(p0);
  await attend(page, "smpOn('marina')"); expect([...pb.sons]).toContain('/sons/marina.mp3');
  await page.locator('#rigMoor').click(); await expect(page.locator('#rigMoor')).toBeHidden(); await page.locator('#rigEng [data-eng="0.6"]').click(); await attend(page, 'player.spd > 3');
  await page.locator('#rigM').click(); await expect(page.locator('#rigM')).toContainText('Affaler'); expect(await lit(page, 'player.rig.mT')).toBe(1); propre(pb);
});

test('plaisance : IMOCA au départ d\'un port breton, puis retour aux classes de course', async ({ page }) => {
  const pb = await ouvre(page); await page.locator('#goPlais').click(); await bateau(page, 'imoca'); await page.locator('#bxPins [data-port="palais"]').click(); await page.locator('#goBzh').click();
  await attend(page, 'running && GAME.loaded && !paused'); await vite(page); expect(await lit(page, '[CLS.id, SITE && SITE.id, SITE_PORT]')).toEqual(['imoca', 'bretagne', 'palais']); await attend(page, 'PORTV.on');
  await attend(page, 'bzFond(player) !== null && BALI.n[0] > 20'); expect(await lit(page, 'bzFond(player)'), 'fond sous le ponton').toBeGreaterThan(4.5); expect(await lit(page, 'SITE.land.length'), 'trait de côte fin').toBeGreaterThan(1500);
  await page.locator('#rigMoor').click(); await attend(page, 'player.spd > 1.5 && player.mainMesh === undefined && !player.vis.mainMesh.visible');
  await page.evaluate(() => window.__G("unloadGame(); showMenu('plais'); 1")); await bateau(page, 'oc40'); expect(await lit(page, 'CLS.id')).toBe('oc40');
  await page.locator('#back').click(); await page.locator('#goSolo').click(); expect(await lit(page, '!CLS.plais')).toBe(true); expect(await page.locator('[data-cls="oc40"]').count(), 'pas de croiseur en course').toBe(0); propre(pb);
});

test('navigation : barre, virement, pause, carte, puis reprise après rechargement', async ({ page }) => {
  const pb = await ouvre(page); await entrainement(page, 'goTrain');
  await attend(page, 'player.spd > 2'); const h0 = await lit(page, 'player.hdg');
  await page.keyboard.down('ArrowRight'); await attend(page, `Math.abs(norm180(player.hdg - ${h0})) > 2`); await page.keyboard.up('ArrowRight');
  const a0 = await lit(page, 'Math.sign(norm180(curWind().twd - player.hdg))'); await page.keyboard.press('Space'); await attend(page, `!player.man && !player.queue.length && Math.sign(norm180(curWind().twd - player.hdg)) === ${-a0}`);
  await page.keyboard.press('m'); await expect(page.locator('#tr')).toHaveClass(/big/);
  await expect.poll(async () => (await page.locator('#tr').boundingBox()).width, 'carte agrandie').toBeGreaterThan(page.viewportSize().width * 0.6); await page.locator('#mapFond').click(); await attend(page, 'FND.on && FND.W && FND.W.a || [...FND.T.values()].some(t => t.a)'); await page.locator('#mapFond').click(); await page.keyboard.press('m');
  await page.keyboard.press('p'); await attend(page, 'paused'); await page.keyboard.press('p'); await attend(page, '!paused');
  await page.keyboard.press('Escape'); await expect(page.locator('#overlay')).not.toHaveClass(/hide/); await page.locator('#resume').click(); await attend(page, '!paused');
  await attend(page, 'gameT > 60'); await page.evaluate(() => window.__G('saveGame(); 1')); const t = await lit(page, 'gameT');
  await page.reload(); const rep = page.locator('#goLoad'); await expect(rep).toBeVisible(); await rep.click();
  await attend(page, 'running && GAME.loaded'); expect(await lit(page, 'gameT')).toBeGreaterThanOrEqual(t - 1); propre(pb);
});

test('course : la mer se dessine, le routeur trace une route jusqu\'à l\'arrivée', async ({ page }) => {
  const pb = await ouvre(page); await page.evaluate(() => window.__G("solo(); setClass('imoca'); setupMode('race', COASTAL[0].id); start(''); GAME.loaded = true; 1"));
  await attend(page, 'ROUTE.nodes && ROUTE.nodes.length > 3 && !ROUTE.busy'); await attend(page, 'player.spd > 3'); expect(await lit(page, 'active.length')).toBeGreaterThan(1);
  // image réelle : le ciel (haut) et l'eau (bas) ont des couleurs différentes, et l'eau n'est pas un aplat
  const px = await lit(page, `(() => { renderer.render(scene, camera); const g = renderer.getContext(), W = g.drawingBufferWidth, H = g.drawingBufferHeight, b = new Uint8Array(W * 4), l = y => { g.readPixels(0, Math.floor(H * y), W, 1, g.RGBA, g.UNSIGNED_BYTE, b); let s = 0, m = 255, M = 0; for (let i = 0; i < W; i++) { const v = (b[i * 4] + b[i * 4 + 1] + b[i * 4 + 2]) / 3; s += v; m = Math.min(m, v); M = Math.max(M, v); } return [s / W, M - m]; }; return { bas: l(0.15), eau: l(0.45), haut: l(0.9) }; })()`);
  expect(px.eau[1], 'relief de l\'eau').toBeGreaterThan(8); expect(Math.abs(px.haut[0] - px.bas[0]), 'ciel et mer distincts').toBeGreaterThan(8); propre(pb);
});

test('qualité haute : nuages, occlusion, matières, flou et couleurs sans erreur de nuanceur', async ({ page }) => {
  const nuanceurs = []; page.on('console', m => { if (m.type() === 'error' && /WebGLProgram|Shader/.test(m.text())) nuanceurs.push(m.text().slice(0, 600)); });
  const pb = await ouvre(page); await page.evaluate(() => window.__G("localStorage.removeItem('gl3d_gfxcap'); GFX_CAP = 'high'; SETTINGS.gfx = 'high'; applyGfx('high'); solo(); setClass('imoca'); setupMode('race', COASTAL[0].id); start(''); GAME.loaded = true; 1"));
  await attend(page, 'running && !paused && IMOCA_MODEL.hi'); await page.evaluate(() => window.__G('PERF.off = true; renderer.setPixelRatio(0.3); 1'));
  await attend(page, 'player.vis.ao && AOV.uAoK.value > 0 && PHS.U.uPhOn.value === 0 && CLP.vol && CLP.rh && FXP.prev'); // auto sur ordinateur : nuages en volume, avec leur image précédente
  await page.evaluate(() => window.__G("SETTINGS.nuages = 'photo'; 1")); await attend(page, 'PHS.U.uPhOn.value === 1 && !CLP.vol'); await page.evaluate(() => window.__G("SETTINGS.nuages = 'auto'; 1")); await attend(page, 'CLP.vol');
  expect(await lit(page, 'oceanU.uAbs.value.x > oceanU.uAbs.value.y'), 'l\'eau absorbe d\'abord le rouge').toBe(true); expect(await lit(page, 'oceanMat.blending === THREE.NormalBlending'), 'mélange de la carène remis à la normale').toBe(true);
  // upscaling : 3D plus petite que l'écran, image agrandie non noire, puis retour en définition native
  expect(await lit(page, 'FXP.s'), 'qualité haute : définition native par défaut').toBe(1); await page.evaluate(() => window.__G("SETTINGS.ups = 'perf'; 1")); await attend(page, 'FXP.s === 0.6 && FXP.U.uUp.value > 0 && FXP.prev');
  const ups = await lit(page, '[FXP.w / renderer.domElement.width, renderer.getPixelRatio()]'); expect(ups[0]).toBeGreaterThan(0.58); expect(ups[0]).toBeLessThan(0.62); await page.evaluate(() => window.__G('GCK.n = 0; 1')); await attend(page, 'GCK.n > 4'); expect(await lit(page, 'SAFE.fx')).toBe(0);
  await page.evaluate(() => window.__G("SETTINGS.ups = 'auto'; 1")); await attend(page, 'FXP.s === 1 && FXP.U.uUp.value === 0');
  await page.evaluate(() => window.__G("setCamMode('onboard'); 1")); await attend(page, "FXP.mode === 'onboard'");
  expect(await lit(page, 'player.vis.mainMesh.geometry.userData.su.uCl.value'), 'grand-voile simulée').toBe(1);
  const mer = await lit(page, 'OC_ALL.map(o => [o.geometry.drawRange.count, o.geometry.userData.NS * o.geometry.userData.per])'); expect(mer[2][0], 'mer hors champ non dessinée').toBeLessThan(mer[2][1] * 0.75); expect(mer[2][0]).toBeGreaterThan(0);
  expect(nuanceurs).toEqual([]); expect(await lit(page, 'renderer.getContext().getError()')).toBe(0);
  const o = await lit(page, '(() => { const a = player.vis.ao.t.image.data; let m = 0; for (let i = 3; i < a.length; i += 4) m = Math.max(m, a[i]); return m / 255; })()'); expect(o, 'le volume contient des creux').toBeGreaterThan(0.5); propre(pb);
});

test('eau sur le pont : un paquet de mer embarque, passe sur le rouf, ressort, sans erreur de nuanceur ; coupé en qualité basse', async ({ page }) => {
  const nuanceurs = []; page.on('console', m => { if (m.type() === 'error' && /WebGLProgram|Shader/.test(m.text())) nuanceurs.push(m.text().slice(0, 600)); });
  const pb = await ouvre(page); await page.evaluate(() => window.__G("GFX_CAP = 'high'; SETTINGS.gfx = 'med'; applyGfx('med'); solo(); setClass('c40'); setupMode('race', COASTAL[0].id); start(''); GAME.loaded = true; 1"));
  await attend(page, "running && !paused && DW.V && DW.g"); await page.evaluate(() => window.__G('PERF.off = true; renderer.setPixelRatio(0.3); wetImpact(1); 1'));
  await attend(page, 'DW.vol > 0.05 && DW.g.visible'); await attend(page, 'DW.roof > 0 && PANE.uF.value > 0'); await page.evaluate(() => window.__G("setCamMode('cabin'); 1")); await attend(page, '!DW.pw.visible'); expect(nuanceurs).toEqual([]); expect(await lit(page, 'renderer.getContext().getError()')).toBe(0);
  await page.evaluate(() => window.__G("setCamMode('chase'); SETTINGS.gfx = 'low'; applyGfx('low'); 1")); await attend(page, '!DW.V && WETU.uTerB.value.w === 0'); propre(pb);
});

test('carte graphique capricieuse : la passe finale sort noire, le jeu la coupe et reste visible', async ({ page }) => {
  await ouvre(page); await page.evaluate(() => window.__G("FXP.mat.fragmentShader = FXP.mat.fragmentShader.replace(/gl_FragColor = [^;]+;/, 'gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0);'); FXP.mat.needsUpdate = true; GFX_CAP = 'high'; SETTINGS.gfx = 'med'; applyGfx('med'); solo(); setClass('imoca'); setupMode('race', COASTAL[0].id); START_H = 13; start(''); GAME.loaded = true; PERF.off = true; renderer.setPixelRatio(0.3); 1"));
  await attend(page, 'SAFE.fx === 1 && !FXP.rt'); expect(await lit(page, "(() => { renderer.setRenderTarget(null); renderer.render(scene, camera); return gpuBlack(); })()")).toBe(false);
  expect(await lit(page, '[SAFE.surf, SAFE.sky]')).toEqual([0, 0]); expect(await page.evaluate(() => JSON.parse(localStorage.getItem('offing.gpu')).fx)).toBe(1);
});

test('sans les fichiers de son, le jeu continue', async ({ page }) => {
  const pb = await ouvre(page, { sansSons: true }); await entrainement(page, 'goLorient'); await page.locator('#rigEng [data-eng="1"]').click(); await attend(page, 'player.spd > 3'); expect(pb.erreurs).toEqual([]);
});

test.describe('téléphone', () => {
  test.use({ viewport: { width: 390, height: 780 }, hasTouch: true, isMobile: true });
  test('le menu tient dans l\'écran et une partie se lance', async ({ page }) => {
    const pb = await ouvre(page); expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1);
    await entrainement(page, 'goLorient'); await expect(page.locator('#rigBox')).toBeVisible(); const b = await page.locator('#rigBox').boundingBox(); expect(b.x).toBeGreaterThanOrEqual(0); expect(b.x + b.width).toBeLessThanOrEqual(390); propre(pb);
  });
});

test('fluidité : ombres une image sur deux, aucun nuanceur recompilé au coucher du soleil', async ({ page }) => {
  await page.addInitScript(() => { window.__liens = 0; const P = WebGL2RenderingContext.prototype, l = P.linkProgram; P.linkProgram = function (x) { window.__liens++; return l.call(this, x); }; });
  const pb = await ouvre(page); await page.evaluate(() => window.__G("localStorage.removeItem('gl3d_gfxcap'); GFX_CAP = 'high'; SETTINGS.gfx = 'med'; applyGfx('med'); solo(); setClass('imoca'); PERF.off = true; window.__h = 12; localTime = () => window.__h; pickKit = async () => {}; launch({ t: 'essai', s: '' }, async () => { setupMode('race', 'transat'); }, ''); 1"));
  await attend(page, 'running && !LAUNCHING && !SHW.busy'); await page.evaluate(() => window.__G('PERF.off = true; renderer.setPixelRatio(0.3); window.__i = 0; { const f = fxRender; fxRender = (...a) => { window.__i++; return f(...a); }; } 1'));
  await attend(page, 'SHD.n > 0 && sunLight.shadow.intensity === 1'); const [i0, n0] = await lit(page, '[window.__i, SHD.n]'); await attend(page, `window.__i >= ${i0 + 20}`); const [i1, n1] = await lit(page, '[window.__i, SHD.n]');
  expect((n1 - n0) / (i1 - i0), 'ombres redessinées par image').toBeLessThan(0.6); expect(n1).toBeGreaterThan(n0);
  const avant = await page.evaluate(() => window.__liens); await page.evaluate(() => { window.__h = 1; }); await attend(page, 'ENV.dayF < 0.05'); const i2 = await lit(page, 'window.__i'); await attend(page, `window.__i >= ${i2 + 6}`);
  expect(await lit(page, 'sunLight.castShadow'), 'la lumière reste porteuse d\'ombre la nuit').toBe(true); expect(await page.evaluate(() => window.__liens), 'nuanceurs compilés en pleine partie').toBe(avant); propre(pb);
});

test('menus : la carte suit la course choisie, le bateau se change, l\'éditeur montre le bateau sous voiles', async ({ page }) => {
  const pb = await ouvre(page); await page.locator('#goSolo').click(); await expect(page.locator('#bxMap canvas')).toBeVisible();
  for (const [t, n] of [['ocean', 5], ['tours', 3], ['coast', 14], ['train', 3]]) { await page.locator(`[data-tab="${t}"]`).click(); await expect(page.locator('#rxList .rxRow')).toHaveCount(n); }
  await page.locator('[data-tab="ocean"]').click(); await course(page, 'Fastnet'); await expect(page.locator('#bxTitle h2')).toHaveText('Fastnet'); expect(await lit(page, 'BX.key.split("|")[0]')).toBe('fastnet'); await expect(page.locator('#goFast')).toBeVisible();
  // la carte n'est pas un aplat : mer, terres et tracé
  expect(await page.evaluate(() => { const c = document.querySelector('#bxMap canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, S = new Set(); for (let i = 0; i < d.length; i += 4 * 97) S.add((d[i] >> 4) + ',' + (d[i + 1] >> 4) + ',' + (d[i + 2] >> 4)); return S.size; })).toBeGreaterThan(8);
  const c0 = await lit(page, 'CLS.id'); await page.locator('.bxB [data-bcls]').last().click(); expect(await lit(page, 'CLS.id')).not.toBe(c0);
  await page.locator('#back').click(); await page.locator('#goMulti').click(); for (const t of ['Course de la semaine', 'Vendée Globe', 'temps réel']) await expect(page.locator('#rxList .rxRow', { hasText: t })).toHaveCount(1);
  await course(page, 'Course de la semaine'); await bateau(page, 'c40'); await expect(page.locator('.rxCta [data-daily]')).toHaveAttribute('data-dcls', 'c40'); await page.locator('#bxAcct').click(); await expect(page.locator('.bxNet')).toBeVisible();
  await page.locator('#back').click(); await page.locator('#goLiv').click(); await attend(page, 'STUDIO.v && STUDIO.mer && STUDIO.v.mainMesh.visible && STUDIO.box.d > 0');
  for (const k of ['paint', 'sails', 'hull', 'coll', 'pre']) { await page.locator(`.lvNav [data-lsec="${k}"]`).click(); await expect(page.locator(`.lvS[data-sec="${k}"]`)).toBeVisible(); await expect(page.locator('.lvS:visible')).toHaveCount(1); }
  await page.locator('.lvBoats [data-lcls="c40"]').click(); await attend(page, "STUDIO.v && STUDIO.sig.startsWith('c40')"); propre(pb);
});
