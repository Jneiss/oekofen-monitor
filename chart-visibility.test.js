const assert = require('node:assert/strict');
const test = require('node:test');
const createChartVisibility = require('./public/chart-visibility');

test('ausgeblendete Messwerte bleiben nach dem Neuaufbau der Datensätze ausgeblendet', () => {
  const visibility = createChartVisibility();
  visibility.setVisible('boiler-power', false);

  const reloadedVisibility = createChartVisibility(visibility.hiddenKeys());

  assert.equal(reloadedVisibility.isVisible('boiler-power'), false);
  assert.equal(reloadedVisibility.isVisible('outside-temperature'), true);
});

test('wieder eingeblendete Messwerte werden aus dem gespeicherten Zustand entfernt', () => {
  const visibility = createChartVisibility(['boiler-power']);
  visibility.setVisible('boiler-power', true);

  assert.deepEqual(visibility.hiddenKeys(), []);
  assert.equal(visibility.isVisible('boiler-power'), true);
});