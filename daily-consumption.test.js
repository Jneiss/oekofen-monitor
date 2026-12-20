const assert = require('node:assert/strict');
const test = require('node:test');
const { buildConsumptionSeries, buildConsumptionMetrics, getConsumptionInterval } = require('./public/daily-consumption');

test('berechnet Verbrauch, rückgerechneten Bestand und Kosten je Zeitabschnitt', () => {
  const result = buildConsumptionMetrics([
    { consumedKg: 2 },
    { consumedKg: 3 },
    { consumedKg: 1 },
  ], 10, 0.4);

  assert.deepEqual(result.consumptionKg, [2, 3, 1]);
  assert.deepEqual(result.stockKg, [14, 11, 10]);
  assert.deepEqual(result.costEuro, [0.8, 1.2, 0.4]);
  assert.equal(result.totalEuro, 2.4);
});

test('bezieht Verbrauch nach dem dargestellten Zeitraum in den rückgerechneten Bestand ein', () => {
  const result = buildConsumptionMetrics([
    { consumedKg: 2 },
    { consumedKg: 3 },
    { consumedKg: 1 },
  ], 10, null, 5);

  assert.deepEqual(result.stockKg, [19, 16, 15]);
});

test('lässt Bestand ohne gültigen Live-Bestand und Kosten ohne Kilopreis offen', () => {
  const result = buildConsumptionMetrics([{ consumedKg: 2 }], null, '');

  assert.deepEqual(result.stockKg, [null]);
  assert.deepEqual(result.costEuro, [null]);
  assert.equal(result.totalEuro, null);
});

test('aggregiert Verbrauchswerte für Tage und ergänzt Tage ohne Verbrauch', () => {
  const now = new Date(2026, 0, 3, 12).getTime();
  const result = buildConsumptionSeries([
    { timestamp: new Date(2026, 0, 1, 1).getTime(), consumedKg: 1.25 },
    { timestamp: new Date(2026, 0, 1, 20).getTime(), consumedKg: 0.75 },
    { timestamp: new Date(2026, 0, 2, 23).getTime(), consumedKg: 2 },
    { timestamp: new Date(2025, 10, 30, 23).getTime(), consumedKg: 50 },
  ], 'days', now);

  assert.deepEqual(result.periods
    .filter(({ key }) => ['2026-01-01', '2026-01-02', '2026-01-03'].includes(key))
    .map(({ key, consumedKg }) => ({ key, consumedKg })), [
    { key: '2026-01-01', consumedKg: 2 },
    { key: '2026-01-02', consumedKg: 2 },
    { key: '2026-01-03', consumedKg: 0 },
  ]);
  assert.equal(result.totalKg, 4);
});

test('stellt Jahre, Monate, Stunden und 15-Minuten-Zeiträume passend bereit', () => {
  const now = new Date(2026, 0, 3, 12, 37).getTime();
  const rows = [
    { timestamp: new Date(2026, 0, 3, 12, 32).getTime(), consumedKg: 1.25 },
    { timestamp: new Date(2026, 0, 3, 12, 40).getTime(), consumedKg: 0.75 },
    { timestamp: new Date(2026, 0, 3, 11, 50).getTime(), consumedKg: 2 },
  ];
  const result = buildConsumptionSeries(rows, '15min', now);
  const years = buildConsumptionSeries([], 'years', now);
  const months = buildConsumptionSeries([], 'months', now);
  const hours = buildConsumptionSeries([], 'hours', now);

  assert.equal(years.periods.length, 10);
  assert.equal(years.periods[0].key, '2017');
  assert.equal(months.periods.length, 12);
  assert.equal(months.periods[0].key, '2025-02');
  assert.equal(hours.periods.length, 24);
  assert.equal(result.periods.length, 96);
  assert.equal(result.totalKg, 4);
  for (const range of ['years', 'months', 'days', 'hours']) {
    assert.equal(buildConsumptionSeries(rows, range, now).totalKg, 4);
  }
  assert.equal(result.periods.find(({ key }) => key === String(Math.floor(new Date(2026, 0, 3, 12, 30).getTime() / 900000) * 900000)).consumedKg, 2);
});

test('ignoriert ungültige oder negative Verbrauchswerte und Werte außerhalb des Zeitraums', () => {
  const now = new Date(2026, 0, 2, 12).getTime();
  const result = buildConsumptionSeries([
    { timestamp: new Date(2026, 0, 2, 1).getTime(), consumedKg: -1 },
    { timestamp: 'invalid', consumedKg: 2 },
    { timestamp: new Date(2025, 11, 1).getTime(), consumedKg: 8 },
  ], 'days', now);

  assert.equal(result.periods.length, 30);
  assert.equal(result.totalKg, 0);
});

test('baut beim Zoomen ein korrekt ausgerichtetes 15-Minuten-Zeitfenster', () => {
  const now = new Date(2026, 0, 3, 12, 37).getTime();
  const result = buildConsumptionSeries([
    { timestamp: new Date(2026, 0, 3, 12, 3).getTime(), consumedKg: 0.5 },
    { timestamp: new Date(2026, 0, 3, 12, 18).getTime(), consumedKg: 1.25 },
    { timestamp: new Date(2026, 0, 3, 12, 33).getTime(), consumedKg: 0.75 },
  ], '15min', now, {
    from: new Date(2026, 0, 3, 12, 14).getTime(),
    to: new Date(2026, 0, 3, 12, 40).getTime(),
  });

  assert.equal(result.interval, '15min');
  assert.equal(result.from, new Date(2026, 0, 3, 12, 0).getTime());
  assert.equal(result.to, new Date(2026, 0, 3, 12, 45).getTime());
  assert.deepEqual(result.periods.map(({ consumedKg }) => consumedKg), [0.5, 1.25, 0.75]);
  assert.equal(result.totalKg, 2.5);
});

test('wechselt beim Zoomen automatisch zur passenden Verbrauchsauflösung', () => {
  const now = new Date(2026, 0, 3, 12, 37).getTime();
  const day = 24 * 60 * 60 * 1000;
  const hour = 60 * 60 * 1000;
  const expected = [
    ['years', 3660 * day, 'years', 'year'],
    ['months', 365 * day, 'months', 'month'],
    ['days', 30 * day, 'days', 'day'],
    ['hours', 24 * hour, 'hours', 'hour'],
    ['15min', 24 * hour, '15min', '15min'],
  ];

  for (const [range, span, resolution, interval] of expected) {
    assert.equal(getConsumptionInterval(range, span), resolution);
    assert.equal(buildConsumptionSeries([], range, now, { from: now - span, to: now }).interval, interval);
  }
  assert.equal(buildConsumptionSeries([], 'years', now, { from: now - 120 * day, to: now }).interval, 'month');
  assert.equal(buildConsumptionSeries([], 'hours', now, { from: now - 6 * hour, to: now }).interval, '15min');
});