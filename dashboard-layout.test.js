const assert = require('node:assert/strict');
const test = require('node:test');
const {
  CARD_IDS,
  canResizeDashboard,
  moveDashboardLayoutItem,
  normalizeDashboardLayout,
  resizeDashboardLayoutItem,
  hasCollapsedDashboardDisclosure,
} = require('./public/dashboard-layout');

test('Layoutzustand ergänzt fehlende Bereiche und verwirft ungültige Einträge', () => {
  const state = normalizeDashboardLayout({
    order: ['live', 'live', 'unknown', 'chart'],
    sizes: { chart: { columns: 0, height: 1900 }, pellets: { columns: 24, height: 'auto' } },
  });

  assert.deepEqual(state.order, ['live', 'chart', 'series', 'pellets', 'consumption', 'ash', 'settings']);
  assert.equal(state.sizes.chart.columns, 12);
  assert.equal(state.sizes.chart.height, 1800);
  assert.deepEqual(state.sizes.pellets, { columns: 24, height: null });
  assert.deepEqual(Object.keys(state.sizes), CARD_IDS);
});

test('Alte Layouts bekommen eine eigene Auswahl- und Verbrauchskarte', () => {
  const state = normalizeDashboardLayout({
    order: ['chart', 'pellets', 'ash', 'live'],
    sizes: { chart: { columns: 96, height: null } },
  });

  assert.deepEqual(state.order, ['chart', 'series', 'pellets', 'consumption', 'ash', 'live', 'settings']);
  assert.equal(state.sizes.chart.columns, 66);
  assert.equal(state.sizes.series.columns, 30);
});

test('Bereiche lassen sich einzeln nach oben und unten sortieren', () => {
  const initial = normalizeDashboardLayout({ order: ['chart', 'pellets', 'ash', 'live'] });

  assert.deepEqual(moveDashboardLayoutItem(initial, 'ash', -1).order, ['chart', 'series', 'pellets', 'ash', 'consumption', 'live', 'settings']);
  assert.deepEqual(moveDashboardLayoutItem(initial, 'series', 1).order, ['chart', 'pellets', 'series', 'consumption', 'ash', 'live', 'settings']);
  assert.deepEqual(moveDashboardLayoutItem(initial, 'chart', -1).order, initial.order);
  assert.deepEqual(moveDashboardLayoutItem(initial, 'live', 1).order, ['chart', 'series', 'pellets', 'consumption', 'ash', 'settings', 'live']);
});

test('Bereichsgröße bleibt unabhängig von der Reihenfolge erhalten und wird begrenzt', () => {
  const initial = normalizeDashboardLayout({ order: ['live', 'chart', 'pellets', 'ash'] });
  const resized = resizeDashboardLayoutItem(initial, 'pellets', { columns: 40, height: 420 });

  assert.deepEqual(resized.order, initial.order);
  assert.deepEqual(resized.sizes.pellets, { columns: 39, height: 420 });
  assert.deepEqual(resizeDashboardLayoutItem(resized, 'consumption', { columns: 48, height: 360 }).sizes.consumption, {
    columns: 48,
    height: 360,
  });
  assert.deepEqual(resizeDashboardLayoutItem(resized, 'pellets', { columns: 41, height: 431 }).sizes.pellets, {
    columns: 42,
    height: 420,
  });
  assert.equal(resizeDashboardLayoutItem(resized, 'pellets', { height: 449 }).sizes.pellets.height, 420);
  assert.equal(resizeDashboardLayoutItem(resized, 'pellets', { height: 451 }).sizes.pellets.height, 480);
  assert.deepEqual(resizeDashboardLayoutItem(resized, 'pellets', { columns: 999, height: 0 }).sizes.pellets, {
    columns: 96,
    height: 180,
  });
  assert.deepEqual(resizeDashboardLayoutItem(resized, 'unknown', { columns: 4 }), resized);
});

test('Live-Messwerte bleiben auf Standardgröße und sind nicht resizebar', () => {
  const state = normalizeDashboardLayout({ sizes: { live: { columns: 24, height: 480 } } });

  assert.deepEqual(state.sizes.live, { columns: 96, height: null });
  assert.deepEqual(resizeDashboardLayoutItem(state, 'live', { columns: 24, height: 480 }).sizes.live, {
    columns: 96,
    height: null,
  });
});

test('Größenänderung ist nur oberhalb der mobilen Bildschirmgrenze aktiviert', () => {
  assert.equal(canResizeDashboard(760), false);
  assert.equal(canResizeDashboard(390), false);
  assert.equal(canResizeDashboard(761), true);
});

test('Geschlossene Dashboard-Bereiche ignorieren ihre gespeicherte Resize-Höhe', () => {
  assert.equal(hasCollapsedDashboardDisclosure([{ open: true }, { open: true }]), false);
  assert.equal(hasCollapsedDashboardDisclosure([{ open: true }, { open: false }]), true);
});

test('Verbindungseinstellungen bleiben in Inhaltsgröße, sind aber verschiebbar', () => {
  const state = normalizeDashboardLayout({
    order: ['chart', 'settings'],
    sizes: { settings: { columns: 60, height: 420 } },
  });

  assert.ok(CARD_IDS.includes('settings'));
  assert.deepEqual(state.sizes.settings, { columns: 96, height: null });
  assert.deepEqual(moveDashboardLayoutItem(state, 'settings', -1).order.slice(0, 3), ['chart', 'settings', 'series']);
  assert.deepEqual(resizeDashboardLayoutItem(state, 'settings', { columns: 60, height: 420 }).sizes.settings, {
    columns: 96,
    height: null,
  });
});