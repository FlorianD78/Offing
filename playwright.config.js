'use strict';
// Tests dans un vrai navigateur, sur le serveur local avec base en mémoire (aucun accès à la production).
const { defineConfig } = require('@playwright/test');
const PORT = 3123;
module.exports = defineConfig({
  testDir: 'tests/navigateur', timeout: 150_000, expect: { timeout: 60_000 }, workers: 1, retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://localhost:${PORT}`, viewport: { width: 960, height: 540 }, locale: 'fr-FR', trace: 'off', screenshot: 'only-on-failure',
    launchOptions: { executablePath: process.env.PW_CHROME || undefined, args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] }, // pas de carte graphique en CI : rendu logiciel
  },
  webServer: { command: 'node scripts/local-server.js', port: PORT, env: { PORT: String(PORT) }, reuseExistingServer: !process.env.CI },
});
