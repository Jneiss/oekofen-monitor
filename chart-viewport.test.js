const assert = require('node:assert/strict');
const test = require('node:test');
const createChartViewport = require('./public/chart-viewport');

test('Live-Zeitfenster folgt neuen Messpunkten mit gleichbleibender Breite', () => {
  const viewport = createChartViewport(24 * 60 * 60 * 1000);

  assert.deepEqual(viewport.getBounds(100000), { from: 100000 - 86400000, to: 100000 });
  assert.deepEqual(viewport.getBounds(160000), { from: 160000 - 86400000, to: 160000 });
});

test('manuell verschobenes Zeitfenster bleibt bei neuen Messpunkten erhalten', () => {
  const viewport = createChartViewport(86400000);
  viewport.pan(3600000, 100000000);

  assert.deepEqual(viewport.getBounds(100060000), { from: 100000000 - 3600000 - 86400000, to: 100000000 - 3600000 });
});

test('manueller Zoom hält das Zeitfenster bis zur Rückkehr zu Jetzt fest', () => {
  const viewport = createChartViewport(86400000);
  viewport.zoom(0.5, 1, 100000000);

  assert.equal(viewport.range, 43200000);
  assert.deepEqual(viewport.getBounds(100060000), { from: 100000000 - 43200000, to: 100000000 });
});

test('Jetzt aktiviert das Live-Folgen nach manuellem Verschieben oder Zoomen erneut', () => {
  const viewport = createChartViewport(86400000);
  viewport.zoom(0.5, 1, 100000000);
  viewport.goNow();

  assert.deepEqual(viewport.getBounds(100060000), { from: 100060000 - 43200000, to: 100060000 });
});