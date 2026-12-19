const assert = require('node:assert/strict');
const test = require('node:test');
const createChartYScales = require('./public/chart-axis');

test('binäre Kurven zeigen Aus bei 0 und Ein bei 30 Prozent der Achsenhöhe', () => {
  const scales = createChartYScales({ hasBinary: true, binaryOnly: true });

  assert.equal(scales.binary.min, 0);
  assert.ok(Math.abs(1 / scales.binary.max - 0.3) < 1e-12);
  assert.equal(scales.binary.ticks.callback(0), 'Aus');
  assert.equal(scales.binary.ticks.callback(1), 'Ein');
  assert.equal(scales.binary.position, 'left');
  assert.equal(scales.y.display, false);
});

test('binäre Kurven behalten bei gemischten Messwerten eine eigene rechte Achse', () => {
  const scales = createChartYScales({ hasBinary: true, binaryOnly: false });

  assert.equal(scales.binary.min, 0);
  assert.ok(Math.abs(1 / scales.binary.max - 0.3) < 1e-12);
  assert.equal(scales.binary.position, 'right');
  assert.equal(scales.binary.display, true);
  assert.equal(scales.y.display, true);
});

test('die Binärachse bleibt verborgen, wenn keine binäre Kurve gewählt ist', () => {
  const scales = createChartYScales({ hasBinary: false, binaryOnly: false });

  assert.equal(scales.binary.display, false);
  assert.equal(scales.y.display, true);
});