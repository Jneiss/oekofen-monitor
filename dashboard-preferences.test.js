const assert = require('node:assert/strict');
const test = require('node:test');
const createDashboardPreferences = require('./public/dashboard-preferences');

function createMemoryStorage() {
  const values = new Map();
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, String(value)); },
  };
}

test('Live-Messwertkategorie wird wiederhergestellt und unbekannte Kategorien fallen auf Alle zurück', () => {
  const storage = createMemoryStorage();
  const preferences = createDashboardPreferences(storage);

  assert.equal(preferences.setLiveGroup('Heizung', ['Heizung', 'Warmwasser'], false), 'Heizung');
  const reloaded = createDashboardPreferences(storage);
  assert.equal(reloaded.restoreLiveGroup(['Heizung', 'Warmwasser'], false), 'Heizung');
  assert.equal(reloaded.restoreLiveGroup(['Warmwasser'], false), 'Alle');
});

test('Ausgeblendete Messwerte können als Live-Kategorie wiederhergestellt werden', () => {
  const storage = createMemoryStorage();
  const preferences = createDashboardPreferences(storage);
  preferences.setLiveGroup('Ausgeblendet', ['Heizung'], true);

  assert.equal(createDashboardPreferences(storage).restoreLiveGroup(['Heizung'], true), 'Ausgeblendet');
  assert.equal(createDashboardPreferences(storage).restoreLiveGroup(['Heizung'], false), 'Alle');
});

test('Windows-95-Theme wird auf das Wurzelelement angewendet und dauerhaft gespeichert', () => {
  const storage = createMemoryStorage();
  const attributes = new Map();
  const target = {
    setAttribute(key, value) { attributes.set(key, value); },
    removeAttribute(key) { attributes.delete(key); },
  };
  const preferences = createDashboardPreferences(storage);

  assert.equal(preferences.toggleTheme(target), 'win95');
  assert.equal(attributes.get('data-theme'), 'win95');
  const reloaded = createDashboardPreferences(storage);
  assert.equal(reloaded.restoreTheme(target), 'win95');
  assert.equal(reloaded.toggleTheme(target), 'default');
  assert.equal(attributes.has('data-theme'), false);
});

test('Shrek- und Addams-Family-Themes lassen sich auswählen und nach dem Laden wiederherstellen', () => {
  const storage = createMemoryStorage();
  const attributes = new Map();
  const target = {
    setAttribute(key, value) { attributes.set(key, value); },
    removeAttribute(key) { attributes.delete(key); },
  };
  const preferences = createDashboardPreferences(storage);

  assert.equal(preferences.setTheme('shrek', target), 'shrek');
  assert.equal(attributes.get('data-theme'), 'shrek');
  assert.equal(createDashboardPreferences(storage).restoreTheme(target), 'shrek');

  assert.equal(preferences.setTheme('addams', target), 'addams');
  assert.equal(attributes.get('data-theme'), 'addams');
  assert.equal(createDashboardPreferences(storage).restoreTheme(target), 'addams');
});

test('Unbekannte Themes fallen sicher auf das Standard-Theme zurück', () => {
  const attributes = new Map();
  const target = {
    setAttribute(key, value) { attributes.set(key, value); },
    removeAttribute(key) { attributes.delete(key); },
  };

  assert.equal(createDashboardPreferences().setTheme('unknown', target), 'default');
  assert.equal(attributes.has('data-theme'), false);
});

test('Zu- und aufgeklappte Dashboard-Fenster werden nach dem Laden wiederhergestellt', () => {
  const storage = createMemoryStorage();
  const preferences = createDashboardPreferences(storage);
  preferences.setDashboardWindowOpen('chart', false);
  preferences.setDashboardWindowOpen('live', false);
  preferences.setDashboardWindowOpen('series', true);

  const windows = [
    { id: 'chart', disclosure: { open: true } },
    { id: 'series', disclosure: { open: false } },
    { id: 'live', disclosure: { open: true } },
    { id: 'settings', disclosure: { open: false } },
  ];
  createDashboardPreferences(storage).restoreDashboardWindows(windows);

  assert.deepEqual(windows.map(({ disclosure }) => disclosure.open), [false, true, false, true]);
});

test('Fehlerhafte gespeicherte Fensterzustände lassen die HTML-Standardwerte bestehen', () => {
  const storage = createMemoryStorage();
  storage.setItem('oekofen-monitor-collapsed-windows', '{invalid');
  const windows = [{ id: 'chart', disclosure: { open: true } }];

  createDashboardPreferences(storage).restoreDashboardWindows(windows);

  assert.equal(windows[0].disclosure.open, true);
});