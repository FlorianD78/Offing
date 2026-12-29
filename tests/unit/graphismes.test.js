'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { jeu, html } = require('./_jeu');

test('qualité auto : déduite du nom de la carte graphique', () => {
  const { G } = jeu(), t = (n) => G(`gpuTier(${JSON.stringify(n)})`);
  const cas = {
    high: ['ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)', 'NVIDIA GeForce GTX 1650', 'NVIDIA GeForce GTX 980, or similar', 'AMD Radeon RX 6700 XT', 'Radeon RX Vega 64', 'Intel(R) Arc(TM) B580 Graphics', 'ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)'],
    med: ['ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x00009A49) Direct3D11)', 'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11)', 'NVIDIA GeForce GTX 1050 Ti', 'NVIDIA GeForce MX450', 'ANGLE (AMD, AMD Radeon(TM) Graphics (0x00001638) Direct3D11)', 'AMD Radeon(TM) RX Vega 10 Graphics', 'Intel(R) Arc(TM) Graphics'],
    low: ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device), SwiftShader driver)', 'Microsoft Basic Render Driver', 'Intel(R) HD Graphics 4000', 'ANGLE (Intel, Intel(R) UHD Graphics 600 (0x3185) Direct3D11)'],
    '': ['Radeon R9 200 Series, or similar', 'Apple GPU', ''], // inconnue : on se rabat sur le nombre de cœurs
  };
  for (const k of Object.keys(cas)) for (const n of cas[k]) assert.equal(t(n), k, n);
});

test('pas de flou d’arrière-plan au-dessus de la 3D', () => { assert.doesNotMatch(html, /backdrop-filter\s*:/); });
