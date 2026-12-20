const connection = document.querySelector('#connection');
const notice = document.querySelector('#notice');
const dashboardPreferences = createDashboardPreferences();
dashboardPreferences.restoreTheme(document.documentElement);
const dashboardWindows = [...document.querySelectorAll('#dashboard-layout > [data-layout-id] details.dashboard-disclosure')]
  .map((disclosure) => ({ id: disclosure.closest('[data-layout-id]').dataset.layoutId, disclosure }));
dashboardPreferences.restoreDashboardWindows(dashboardWindows);
dashboardWindows.forEach(({ id, disclosure }) => {
  disclosure.addEventListener('toggle', () => dashboardPreferences.setDashboardWindowOpen(id, disclosure.open));
});
const themeChromeColors = { default: '#e9edf5', win95: '#008080', shrek: '#dce7c7', addams: '#19171d' };
document.querySelector('meta[name="theme-color"]').content = themeChromeColors[dashboardPreferences.theme()];
const catalogByKey = new Map();
const liveCells = new Map();
const defaultChartColors = ['#19b77a', '#8b5cf6', '#ef476f', '#f59e25', '#32a9e8', '#f472b6', '#10a981', '#a78bfa'];
const win95ChartColors = ['#000080', '#008000', '#800000', '#800080', '#008080', '#ff0000', '#808000', '#000000'];
const shrekChartColors = ['#4d8c3c', '#d2a73c', '#98552d', '#658f45', '#b5c76d', '#75432d', '#87a64a', '#3c6531'];
const addamsChartColors = ['#c19ad4', '#d2b56f', '#a94b59', '#8c7c9a', '#82a6a0', '#d48372', '#b38ac8', '#e9e1eb'];
const favoriteKeys = new Set(loadLocalList('oekofen-monitor-favorites'));
const selectedKeys = new Set(loadLocalList('oekofen-monitor-selected'));
const hiddenMetricKeys = new Set(loadLocalList('oekofen-monitor-hidden'));
const chartVisibility = createChartVisibility(loadLocalList('oekofen-monitor-chart-hidden'));
let interfaceReady = false;
let ashReminder = null;
let ashEmailTestStatus = null;
let ashEmailTestPending = false;
let ashEmailInputDirty = false;
let groups = [];
let chart;
let consumptionChart;
let pickerMode = 'all';
let chartRenderId = 0;
let consumptionRenderId = 0;
let lastUpdatedAt = null;
let latestStatus;
const consumptionRanges = new Set(['years', 'months', 'days', 'hours', '15min']);
const consumptionRangeStorageKey = 'oekofen-consumption-range';
const consumptionMeasureKeys = new Set(['consumption', 'stock', 'euro']);
const consumptionMeasureStorageKey = 'oekofen-consumption-measures';
const consumptionPriceStorageKey = 'oekofen-consumption-price-per-kg';
let consumptionRange = (() => {
  try {
    const savedRange = localStorage.getItem(consumptionRangeStorageKey);
    return consumptionRanges.has(savedRange) ? savedRange : 'days';
  } catch {
    return 'days';
  }
})();
let selectedConsumptionMeasures = (() => {
  try {
    const savedMeasures = JSON.parse(localStorage.getItem(consumptionMeasureStorageKey) || '["consumption"]');
    return new Set(Array.isArray(savedMeasures) ? savedMeasures.filter((measure) => consumptionMeasureKeys.has(measure)) : ['consumption']);
  } catch {
    return new Set(['consumption']);
  }
})();
let consumptionPricePerKg = (() => {
  try {
    const savedPrice = localStorage.getItem(consumptionPriceStorageKey);
    if (savedPrice === null || savedPrice === '') return null;
    const price = Number(savedPrice);
    return Number.isFinite(price) && price >= 0 ? price : null;
  } catch {
    return null;
  }
})();
const consumptionViewport = createChartViewport(
  window.buildConsumptionSeries([], consumptionRange).duration,
  15 * 60 * 1000,
  3660 * 24 * 60 * 60 * 1000,
);
const minChartRange = 60000;
const maxChartRange = 365 * 86400000;
const chartViewport = createChartViewport(86400000, minChartRange, maxChartRange);

function loadLocalList(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter((item) => typeof item === 'string') : [];
  } catch {
    return [];
  }
}

function saveLocalList(key, values) {
  try { localStorage.setItem(key, JSON.stringify([...values])); } catch {}
}

function formatTime(value, options = {}) {
  if (!value) return 'Noch keiner';
  return new Intl.DateTimeFormat('de-AT', { dateStyle: 'medium', timeStyle: 'short', ...options }).format(new Date(value));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const exponent = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
  return `${new Intl.NumberFormat('de-AT', { maximumFractionDigits: exponent > 1 ? 1 : 0 }).format(bytes / 1024 ** exponent)} ${units[exponent]}`;
}

const ashUnitMs = {
  minutes: 60 * 1000,
  hours: 60 * 60 * 1000,
  days: 24 * 60 * 60 * 1000,
  weeks: 7 * 24 * 60 * 60 * 1000,
};
function formatKg(value) {
  return new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 }).format(Number(value) || 0);
}

function formatEuro(value) {
  return new Intl.NumberFormat('de-AT', { style: 'currency', currency: 'EUR' }).format(Number(value) || 0);
}

function formatRate(value) {
  return new Intl.NumberFormat('de-AT', { maximumFractionDigits: 3 }).format(Number(value) || 0);
}

let screwCalculatorResult = null;

function updateScrewCalculatorMetrics(metrics) {
  const liveValues = [
    ['peFeedTime', '#calculator-feed-time'],
    ['pePauseTime', '#calculator-pause-time'],
  ];
  for (const [key, selector] of liveValues) {
    const metric = metrics.find((item) => item.key === key);
    const input = document.querySelector(selector);
    if (metric?.available && !input.dataset.manualOverride
      && document.activeElement !== input && input.value !== String(metric.numericValue)) {
      input.value = metric.numericValue;
      invalidateScrewCalculator();
    }
  }
}

function invalidateScrewCalculator() {
  screwCalculatorResult = null;
  document.querySelector('#screw-calculator-apply').disabled = true;
  document.querySelector('#screw-calculator-output').textContent = 'Werte geändert – bitte neu berechnen';
}

function handleScrewCalculatorInput(event) {
  if (event.target.id === 'calculator-feed-time' || event.target.id === 'calculator-pause-time') {
    event.target.dataset.manualOverride = 'true';
  }
  invalidateScrewCalculator();
}

function handleScrewCalculatorSubmit(event) {
  event.preventDefault();
  const result = window.calculateScrewFeedRate({
    nominalPowerKw: Number(document.querySelector('#calculator-nominal-power').value),
    powerPercent: Number(document.querySelector('#calculator-power-percent').value),
    feedTime: Number(document.querySelector('#calculator-feed-time').value),
    pauseTime: Number(document.querySelector('#calculator-pause-time').value),
    heatingValueKwhPerKg: Number(document.querySelector('#heating-value').value),
    efficiencyPercent: Number(document.querySelector('#boiler-efficiency').value),
  });
  if (!result) {
    screwCalculatorResult = null;
    document.querySelector('#screw-calculator-output').textContent = 'Keine Berechnung möglich';
    document.querySelector('#screw-calculator-details').textContent = 'Bitte gültige Werte eingeben; bei 0/0 findet keine Förderung statt.';
    document.querySelector('#screw-calculator-apply').disabled = true;
    return;
  }

  screwCalculatorResult = result;
  document.querySelector('#screw-calculator-output').textContent = `≈ ${formatRate(result.kgPerRunningMinute)} kg/Laufminute`;
  document.querySelector('#screw-calculator-details').textContent = `Schnecke läuft ${formatRate(result.screwMinutesPerBurnerHour)} min je Brennerstunde (${formatKg(result.dutyCycle * 100)} %); geschätzte Wärmeleistung ${formatKg(result.thermalPowerKw)} kW.`;
  document.querySelector('#screw-calculator-apply').disabled = false;
}

function applyScrewFeedRate() {
  if (!screwCalculatorResult) return;
  document.querySelector('#kg-per-running-minute').value = screwCalculatorResult.kgPerRunningMinute.toFixed(3);
  showPelletFeedback('Berechneter Wert übernommen. Zum Speichern anschließend „Werte speichern“ drücken.');
}

function renderFuelTracking(fuel) {
  if (!fuel) return;
  if (latestStatus) latestStatus = { ...latestStatus, fuel: { ...latestStatus.fuel, ...fuel } };
  document.querySelector('#current-power').textContent = Number.isFinite(fuel.currentPowerKw)
    ? `${formatKg(fuel.currentPowerKw)} kW`
    : '– kW';
  document.querySelector('#pellets-consumed').textContent = `${formatKg(fuel.totalConsumedKg)} kg`;
  const stockInput = document.querySelector('#pellets-stock');
  if (document.activeElement !== stockInput) {
    stockInput.value = fuel.remainingStockKg === null ? '' : Number(fuel.remainingStockKg.toFixed(1));
  }
  const heatingValue = document.querySelector('#heating-value');
  const efficiency = document.querySelector('#boiler-efficiency');
  const feedRate = document.querySelector('#kg-per-running-minute');
  if (document.activeElement !== heatingValue) heatingValue.value = fuel.heatingValueKwhPerKg;
  if (document.activeElement !== efficiency) efficiency.value = fuel.efficiencyPercent;
  if (document.activeElement !== feedRate) feedRate.value = fuel.kgPerRunningMinute || '';
}

function renderAshReminder(reminder) {
  ashReminder = reminder;
  const input = document.querySelector('#ash-threshold');
  if (document.activeElement !== input) input.value = reminder.ashThresholdKg || '';
  const emailInput = document.querySelector('#ash-email');
  if (!ashEmailInputDirty && document.activeElement !== emailInput) emailInput.value = reminder.ashEmail || '';
  const emailNote = document.querySelector('#ash-email-note');
  if (ashEmailTestStatus) {
    emailNote.textContent = ashEmailTestStatus.message;
    emailNote.dataset.kind = ashEmailTestStatus.kind;
  } else {
    emailNote.textContent = !reminder.ashEmail
      ? 'E-Mail ist optional. SMTP-Zugangsdaten werden serverseitig in .env eingerichtet.'
      : !reminder.emailDeliveryConfigured
        ? 'Empfänger gespeichert. Für den Versand SMTP_HOST, SMTP_FROM und gegebenenfalls SMTP-Zugangsdaten in .env konfigurieren.'
        : reminder.ashEmailError
          ? `E-Mail-Versand fehlgeschlagen; es wird erneut versucht: ${reminder.ashEmailError}`
          : reminder.ashEmailSent
            ? `Erinnerungs-E-Mail an ${reminder.ashEmail} wurde für diesen Leerungszyklus gesendet.`
            : `Bei erreichter Schwelle wird einmalig eine E-Mail an ${reminder.ashEmail} gesendet.`;
    emailNote.dataset.kind = reminder.ashEmailError ? 'error' : '';
  }
  updateAshEmailTestButton();

  const countdown = document.querySelector('#ash-countdown');
  const section = document.querySelector('.ash-reminder');
  const output = document.querySelector('#ash-remaining');
  const due = Boolean(reminder.ashDue);
  countdown.classList.toggle('is-due', due);
  section.classList.toggle('is-due', due);
  if (!reminder.ashThresholdKg) output.textContent = 'Schwelle einstellen';
  else if (due) output.textContent = `Fällig · ${formatKg(reminder.consumedSinceAshKg - reminder.ashThresholdKg)} kg darüber`;
  else output.textContent = `Noch ${formatKg(reminder.remainingUntilAshKg)} kg Verbrauch`;
}

async function postJson(path, payload) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Speichern fehlgeschlagen.');
  return result;
}

function showPelletFeedback(message, isError = false) {
  const feedback = document.querySelector('#pellet-feedback');
  feedback.textContent = message;
  feedback.dataset.kind = isError ? 'error' : 'success';
}

async function saveFuelSettings(event) {
  event.preventDefault();
  try {
    const fuel = await postJson('/api/pellets', {
      action: 'configure',
      heatingValueKwhPerKg: Number(document.querySelector('#heating-value').value),
      efficiencyPercent: Number(document.querySelector('#boiler-efficiency').value),
      kgPerRunningMinute: Number(document.querySelector('#kg-per-running-minute').value),
    });
    renderFuelTracking({ ...latestStatus?.fuel, ...fuel });
    showPelletFeedback('Heizwert, Wirkungsgrad und Schneckenförderung gespeichert.');
  } catch (error) {
    showPelletFeedback(error.message, true);
  }
}

async function savePelletStock(event) {
  event.preventDefault();
  const input = document.querySelector('#pellets-stock');
  try {
    const fuel = await postJson('/api/pellets', { action: 'setStock', stockKg: Number(input.value) });
    renderFuelTracking({ ...latestStatus?.fuel, ...fuel });
    renderConsumptionChart();
    showPelletFeedback('Bestand gespeichert.');
  } catch (error) {
    showPelletFeedback(error.message, true);
  }
}

async function saveAshThreshold(event) {
  event.preventDefault();
  try {
    const reminder = await postJson('/api/ash-reminder', {
      action: 'setThreshold',
      thresholdKg: Number(document.querySelector('#ash-threshold').value),
      email: document.querySelector('#ash-email').value.trim(),
    });
    ashEmailInputDirty = false;
    renderAshReminder(reminder);
  } catch (error) {
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
  }
}

function updateAshEmailTestButton() {
  const input = document.querySelector('#ash-email');
  const button = document.querySelector('#ash-email-test');
  button.disabled = ashEmailTestPending || !input.value.trim() || !input.checkValidity();
}

async function testAshEmail() {
  const input = document.querySelector('#ash-email');
  ashEmailTestPending = true;
  ashEmailTestStatus = { message: 'Test-E-Mail wird gesendet …', kind: '' };
  renderAshReminder(ashReminder);
  try {
    const result = await postJson('/api/ash-reminder', { action: 'testEmail', email: input.value.trim() });
    ashEmailTestStatus = { message: `Test-E-Mail an ${result.to} gesendet.`, kind: 'success' };
  } catch (error) {
    ashEmailTestStatus = { message: error.message, kind: 'error' };
  } finally {
    ashEmailTestPending = false;
    renderAshReminder(ashReminder);
  }
}

async function markAshCleared() {
  const button = document.querySelector('#ash-cleared');
  button.disabled = true;
  try {
    const reminder = await postJson('/api/ash-reminder', { action: 'markCleared' });
    renderAshReminder(reminder);
  } catch (error) {
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

function isChartable(metric) {
  if (metric.type !== 'options') return true;
  return latestStatus?.metrics.find((item) => item.key === metric.key)?.chartable === true;
}

function createMetricRow(metric, hiddenView = false) {
  const row = document.createElement('tr');
  row.hidden = hiddenView ? !hiddenMetricKeys.has(metric.key) : hiddenMetricKeys.has(metric.key);
  const name = document.createElement('th');
  name.scope = 'row';
  name.textContent = metric.label;

  const valueCell = document.createElement('td');
  const value = document.createElement('span');
  value.className = 'live-value is-empty';
  value.textContent = '–';
  valueCell.append(value);

  const favoriteCell = document.createElement('td');
  favoriteCell.className = 'favorite-cell';
  const favoriteButton = document.createElement('button');
  favoriteButton.type = 'button';
  favoriteButton.className = 'favorite-button';
  favoriteButton.addEventListener('click', () => toggleFavorite(metric.key));
  syncFavoriteButton(favoriteButton, metric.key);
  favoriteCell.append(favoriteButton);

  const curveCell = document.createElement('td');
  curveCell.className = 'curve-cell';
  if (isChartable(metric)) {
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.className = 'curve-toggle';
    checkbox.dataset.metricKey = metric.key;
    checkbox.checked = selectedKeys.has(metric.key);
    checkbox.setAttribute('aria-label', `${metric.label} im Verlauf anzeigen`);
    checkbox.addEventListener('change', () => toggleSelected(metric.key, checkbox.checked));
    curveCell.append(checkbox);
  }

  const visibilityCell = document.createElement('td');
  visibilityCell.className = 'visibility-cell';
  const visibilityButton = document.createElement('button');
  visibilityButton.type = 'button';
  visibilityButton.className = 'visibility-toggle';
  visibilityButton.textContent = hiddenView ? '↶' : '×';
  visibilityButton.title = hiddenView ? 'Messwert einblenden' : 'Messwert ausblenden';
  visibilityButton.setAttribute('aria-label', `${metric.label} ${hiddenView ? 'einblenden' : 'ausblenden'}`);
  visibilityButton.addEventListener('click', () => setMetricHidden(metric.key, !hiddenView));
  visibilityCell.append(visibilityButton);

  row.append(name, valueCell, favoriteCell, curveCell, visibilityCell);
  if (!liveCells.has(metric.key)) liveCells.set(metric.key, []);
  liveCells.get(metric.key).push({ row, value, checkbox: curveCell.querySelector('input'), favoriteButton, hiddenView });
  return row;
}

function syncFavoriteButton(button, key) {
  const favorite = favoriteKeys.has(key);
  button.textContent = favorite ? '★' : '☆';
  button.classList.toggle('is-favorite', favorite);
  button.title = favorite ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen';
  button.setAttribute('aria-label', `${catalogByKey.get(key)?.label || key} ${button.title}`);
}

function createLiveTable() {
  const table = document.createElement('table');
  table.className = 'live-table';
  table.innerHTML = '<colgroup><col class="metric-column"><col class="value-column"><col class="favorite-column"><col class="curve-column"><col class="visibility-column"></colgroup><thead><tr><th scope="col">Messgröße</th><th scope="col">Aktuell</th><th scope="col"><span class="sr-only">Favorit</span></th><th scope="col"><span class="sr-only">Kurvenauswahl</span></th><th scope="col"><span class="sr-only">Sichtbarkeit</span></th></tr></thead>';
  const body = document.createElement('tbody');
  table.append(body);
  return { table, body };
}

function buildLiveTables() {
  const tabs = document.querySelector('#group-tabs');
  const container = document.querySelector('#live-tables');

  for (const group of groups) {
    const tab = document.createElement('button');
    tab.type = 'button';
    tab.setAttribute('role', 'tab');
    tab.dataset.liveGroup = group;
    tab.setAttribute('aria-selected', 'false');
    tab.textContent = group;
    tab.addEventListener('click', () => setActiveGroup(group));
    tabs.append(tab);

    const section = document.createElement('section');
    section.className = 'live-group';
    section.dataset.groupPanel = group;
    section.hidden = true;
    const heading = document.createElement('h3');
    heading.textContent = group;
    const { table, body } = createLiveTable();
    for (const metric of catalogByKey.values()) {
      if (metric.groups.includes(group)) body.append(createMetricRow(metric));
    }
    section.append(heading, table);
    container.append(section);
  }

  const hiddenTab = document.createElement('button');
  hiddenTab.type = 'button';
  hiddenTab.setAttribute('role', 'tab');
  hiddenTab.dataset.liveGroup = 'Ausgeblendet';
  hiddenTab.setAttribute('aria-selected', 'false');
  hiddenTab.addEventListener('click', () => setActiveGroup('Ausgeblendet'));
  tabs.append(hiddenTab);

  const hiddenSection = document.createElement('section');
  hiddenSection.className = 'live-group';
  hiddenSection.dataset.groupPanel = 'Ausgeblendet';
  hiddenSection.hidden = true;
  const hiddenHeading = document.createElement('h3');
  hiddenHeading.textContent = 'Ausgeblendete Messwerte';
  const hiddenEmpty = document.createElement('p');
  hiddenEmpty.id = 'hidden-empty';
  hiddenEmpty.className = 'hidden-empty';
  hiddenEmpty.textContent = 'Keine Messwerte ausgeblendet.';
  const { table: hiddenTable, body: hiddenBody } = createLiveTable();
  for (const metric of catalogByKey.values()) hiddenBody.append(createMetricRow(metric, true));
  hiddenSection.append(hiddenHeading, hiddenEmpty, hiddenTable);
  container.append(hiddenSection);

  tabs.querySelector('[data-live-group="Alle"]').addEventListener('click', () => setActiveGroup('Alle'));
  syncMetricVisibility();
  updateHiddenTab();
  setActiveGroup(dashboardPreferences.restoreLiveGroup(groups, hiddenMetricKeys.size > 0));
}

function setActiveGroup(group) {
  group = dashboardPreferences.setLiveGroup(group, groups, hiddenMetricKeys.size > 0);
  document.querySelectorAll('[data-live-group]').forEach((tab) => {
    const active = tab.dataset.liveGroup === group;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  document.querySelectorAll('[data-group-panel]').forEach((panel) => {
    const isHiddenPanel = panel.dataset.groupPanel === 'Ausgeblendet';
    panel.hidden = isHiddenPanel ? group !== 'Ausgeblendet' : group === 'Ausgeblendet' || (group !== 'Alle' && panel.dataset.groupPanel !== group);
  });
}

function syncMetricVisibility() {
  for (const [key, entries] of liveCells) {
    for (const entry of entries) entry.row.hidden = entry.hiddenView ? !hiddenMetricKeys.has(key) : hiddenMetricKeys.has(key);
  }
  const empty = document.querySelector('#hidden-empty');
  if (empty) empty.hidden = hiddenMetricKeys.size > 0;
}

function updateHiddenTab() {
  const tab = document.querySelector('[data-live-group="Ausgeblendet"]');
  if (!tab) return;
  tab.textContent = `Ausgeblendet (${hiddenMetricKeys.size})`;
  tab.disabled = hiddenMetricKeys.size === 0;
}

function setMetricHidden(key, hidden) {
  if (hidden) {
    hiddenMetricKeys.add(key);
    selectedKeys.delete(key);
    saveLocalList('oekofen-monitor-selected', selectedKeys);
  } else {
    hiddenMetricKeys.delete(key);
  }
  saveLocalList('oekofen-monitor-hidden', hiddenMetricKeys);
  syncMetricVisibility();
  updateHiddenTab();
  syncCheckboxes();
  updateSelectionCount();
  renderPicker();
  renderChart();
  if (!hiddenMetricKeys.size && document.querySelector('[data-live-group="Ausgeblendet"]').classList.contains('is-active')) setActiveGroup('Alle');
}

function renderPicker() {
  const container = document.querySelector('#series-list');
  const search = document.querySelector('#metric-search').value.trim().toLocaleLowerCase('de');
  container.replaceChildren();
  let visibleCount = 0;

  for (const group of groups) {
    const candidates = [...catalogByKey.values()].filter((metric) => metric.groups.includes(group)
      && !hiddenMetricKeys.has(metric.key)
      && (pickerMode !== 'favorites' || favoriteKeys.has(metric.key))
      && (!search || metric.label.toLocaleLowerCase('de').includes(search)));
    if (!candidates.length) continue;

    const heading = document.createElement('h3');
    heading.className = 'series-group-title';
    heading.textContent = group;
    container.append(heading);

    for (const metric of candidates) {
      const row = document.createElement('div');
      row.className = 'series-row';
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.metricKey = metric.key;
      checkbox.checked = selectedKeys.has(metric.key);
      const chartable = isChartable(metric);
      const binary = latestStatus?.metrics.find((item) => item.key === metric.key)?.binary === true;
      checkbox.disabled = !chartable;
      checkbox.setAttribute('aria-label', `${metric.label} im Verlauf auswählen`);
      checkbox.addEventListener('change', () => toggleSelected(metric.key, checkbox.checked));

      const label = document.createElement('span');
      label.className = 'series-label';
      label.textContent = metric.label;
      const favorite = document.createElement('button');
      favorite.type = 'button';
      favorite.className = `favorite-button${favoriteKeys.has(metric.key) ? ' is-favorite' : ''}`;
      favorite.textContent = favoriteKeys.has(metric.key) ? '★' : '☆';
      favorite.title = favoriteKeys.has(metric.key) ? 'Aus Favoriten entfernen' : 'Zu Favoriten hinzufügen';
      favorite.setAttribute('aria-label', favorite.title);
      favorite.addEventListener('click', () => toggleFavorite(metric.key));

      const item = document.createElement('div');
      item.className = `series-option${chartable ? '' : ' is-text-only'}`;
      item.append(checkbox, label, favorite);
      row.append(item);
      if (metric.type === 'options') {
        const type = document.createElement('span');
        type.className = 'series-type';
        type.textContent = !chartable ? 'Text' : binary ? 'Min/Max' : 'Stufe';
        row.append(type);
      }
      container.append(row);
      visibleCount += 1;
    }
  }

  if (!visibleCount) {
    const empty = document.createElement('p');
    empty.className = 'loading-copy';
    empty.textContent = pickerMode === 'favorites' ? 'Noch keine Favoriten gespeichert.' : 'Keine passenden Messwerte.';
    container.append(empty);
  }
  syncCheckboxes();
  updateSelectionCount();
}

function syncCheckboxes() {
  document.querySelectorAll('[data-metric-key]').forEach((checkbox) => {
    checkbox.checked = selectedKeys.has(checkbox.dataset.metricKey);
  });
}

function updateSelectionCount() {
  document.querySelector('#selected-count').textContent = `${selectedKeys.size} / 8`;
  document.querySelector('#chart-empty').hidden = selectedKeys.size > 0;
}

function toggleSelected(key, checked) {
  if (checked && selectedKeys.size >= 8) {
    notice.hidden = false;
    notice.dataset.kind = 'warning';
    notice.textContent = 'Für eine übersichtliche Darstellung sind höchstens acht Kurven gleichzeitig auswählbar.';
    renderPicker();
    return;
  }
  if (checked) selectedKeys.add(key);
  else selectedKeys.delete(key);
  saveLocalList('oekofen-monitor-selected', selectedKeys);
  syncCheckboxes();
  updateSelectionCount();
  renderChart();
}

function toggleFavorite(key) {
  if (favoriteKeys.has(key)) favoriteKeys.delete(key);
  else favoriteKeys.add(key);
  saveLocalList('oekofen-monitor-favorites', favoriteKeys);
  for (const entry of liveCells.get(key) || []) syncFavoriteButton(entry.favoriteButton, key);
  renderPicker();
}

function setPickerMode(mode) {
  pickerMode = mode;
  document.querySelectorAll('[data-picker-mode]').forEach((tab) => {
    const active = tab.dataset.pickerMode === mode;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
  });
  renderPicker();
}

function setRange(range) {
  chartViewport.setRange(range);
  document.querySelectorAll('[data-range]').forEach((item) => item.classList.toggle('is-active', Number(item.dataset.range) === chartViewport.range));
  renderChart();
}

function zoomChart(factor, anchorFraction = 1) {
  if (!chartViewport.zoom(factor, anchorFraction)) return;
  document.querySelectorAll('[data-range]').forEach((item) => item.classList.toggle('is-active', Number(item.dataset.range) === chartViewport.range));
  renderChart();
}

function moveChartTime(delta) {
  chartViewport.pan(delta);
  renderChart();
}

function timeTick(value) {
  return new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }).format(new Date(value));
}

function setConsumptionRange(range) {
  if (!consumptionRanges.has(range)) return;
  consumptionRange = range;
  consumptionViewport.setRange(window.buildConsumptionSeries([], range).duration);
  try { localStorage.setItem(consumptionRangeStorageKey, range); } catch {}
  document.querySelectorAll('[data-consumption-range]').forEach((button) => {
    const active = button.dataset.consumptionRange === range;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderConsumptionChart();
}

function setConsumptionMeasure(measure) {
  if (!consumptionMeasureKeys.has(measure)) return;
  if (selectedConsumptionMeasures.has(measure)) selectedConsumptionMeasures.delete(measure);
  else selectedConsumptionMeasures.add(measure);
  try { localStorage.setItem(consumptionMeasureStorageKey, JSON.stringify([...selectedConsumptionMeasures])); } catch {}
  document.querySelectorAll('[data-consumption-measure]').forEach((button) => {
    const active = selectedConsumptionMeasures.has(button.dataset.consumptionMeasure);
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  renderConsumptionChart();
}

async function renderConsumptionChart() {
  const now = Date.now();
  const requestId = ++consumptionRenderId;
  const bounds = consumptionViewport.getBounds(now);
  const view = window.buildConsumptionSeries([], consumptionRange, now, bounds);
  const query = new URLSearchParams({ from: String(view.from), to: String(view.to), interval: view.interval });
  const empty = document.querySelector('#consumption-empty');
  const meta = document.querySelector('#consumption-meta');

  try {
    const response = await fetch(`/api/pellet-consumption?${query}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Verbrauchsdaten konnten nicht geladen werden.');
    const result = await response.json();
    if (requestId !== consumptionRenderId) return;
    const consumption = window.buildConsumptionSeries(result.samples, consumptionRange, now, bounds);
    const remainingStockKg = latestStatus?.fuel?.remainingStockKg ?? null;
    const measures = window.buildConsumptionMetrics(
      consumption.periods,
      remainingStockKg,
      consumptionPricePerKg,
      result.futureConsumedKg,
    );
    const theme = dashboardPreferences.theme();
    const colors = theme === 'win95' ? win95ChartColors
      : theme === 'shrek' ? shrekChartColors : theme === 'addams' ? addamsChartColors : defaultChartColors;
    const textColor = theme === 'win95' ? '#000000' : theme === 'addams' ? '#e9e1eb' : theme === 'shrek' ? '#26351d' : '#28344a';
    const tickColor = theme === 'win95' ? '#202020' : theme === 'addams' ? '#b6aabb' : theme === 'shrek' ? '#64734f' : '#6f7890';
    const gridColor = theme === 'win95' ? 'rgba(0,0,0,.2)'
      : theme === 'addams' ? 'rgba(255,255,255,.13)' : theme === 'shrek' ? 'rgba(57,86,42,.16)' : 'rgba(31,41,55,.08)';
    const hasStock = remainingStockKg !== null && Number.isFinite(Number(remainingStockKg));
    const hasPrice = consumptionPricePerKg !== null && Number.isFinite(consumptionPricePerKg);
    const datasets = [];
    if (selectedConsumptionMeasures.has('consumption')) {
      datasets.push({
        measure: 'consumption',
        label: 'Verbrauch',
        data: measures.consumptionKg,
        backgroundColor: colors[0],
        borderColor: colors[0],
        borderWidth: 1,
        borderRadius: theme === 'win95' ? 0 : 4,
        maxBarThickness: 26,
        yAxisID: 'y',
      });
    }
    if (selectedConsumptionMeasures.has('stock') && hasStock) {
      datasets.push({
        type: 'line',
        measure: 'stock',
        label: 'Bestand (Schätzung)',
        data: measures.stockKg,
        backgroundColor: colors[1],
        borderColor: colors[1],
        borderWidth: 2,
        pointRadius: 1,
        pointHoverRadius: 4,
        tension: 0,
        fill: false,
        spanGaps: false,
        yAxisID: 'y',
      });
    }
    if (selectedConsumptionMeasures.has('euro') && hasPrice) {
      datasets.push({
        measure: 'euro',
        label: 'Kosten',
        data: measures.costEuro,
        backgroundColor: colors[2],
        borderColor: colors[2],
        borderWidth: 1,
        borderRadius: theme === 'win95' ? 0 : 4,
        maxBarThickness: 26,
        yAxisID: 'euro',
      });
    }

    const hasKgSeries = datasets.some((dataset) => dataset.yAxisID === 'y');
    const hasEuroSeries = datasets.some((dataset) => dataset.yAxisID === 'euro');
    const scales = {
      x: { grid: { color: gridColor }, ticks: { color: tickColor, maxTicksLimit: consumptionRange === '15min' ? 12 : 15, maxRotation: 0 } },
      y: {
        display: hasKgSeries,
        beginAtZero: true,
        grid: { color: gridColor },
        ticks: { color: tickColor, callback: (value) => formatKg(value) },
        title: { display: hasKgSeries, text: 'kg', color: textColor, font: { weight: '700' } },
      },
    };
    if (hasEuroSeries) {
      scales.euro = {
        beginAtZero: true,
        position: 'right',
        grid: { drawOnChartArea: false },
        ticks: { color: tickColor, callback: (value) => formatEuro(value) },
        title: { display: true, text: '€', color: textColor, font: { weight: '700' } },
      };
    }
    const tooltipLabel = (context) => context.dataset.measure === 'euro'
      ? `${context.dataset.label}: ${formatEuro(context.parsed.y)}`
      : `${context.dataset.label}: ${formatKg(context.parsed.y)} kg`;
    const hasVisibleData = consumption.totalKg > 0 && (hasKgSeries || hasEuroSeries)
      || selectedConsumptionMeasures.has('stock') && hasStock;
    empty.hidden = hasVisibleData;
    if (!hasVisibleData) {
      empty.textContent = selectedConsumptionMeasures.has('euro') && !hasPrice
        ? 'Kilopreis eingeben, um Eurokosten anzuzeigen.'
        : selectedConsumptionMeasures.has('stock') && !hasStock
          ? 'Für die Bestandskurve zuerst einen Bestand in der Pelletbilanz eintragen.'
          : selectedConsumptionMeasures.size === 0
            ? 'Alle Diagrammwerte sind ausgeblendet.'
            : 'Noch keine Verbrauchsdaten. Die Erfassung beginnt, sobald eine Schneckenförderung kalibriert ist.';
    }
    const summary = [`${formatTime(bounds.from)} – ${formatTime(bounds.to)}`];
    if (selectedConsumptionMeasures.has('consumption')) summary.push(`${formatKg(consumption.totalKg)} kg`);
    if (selectedConsumptionMeasures.has('stock') && hasStock) summary.push(`Bestand ${formatKg(remainingStockKg)} kg`);
    if (selectedConsumptionMeasures.has('euro')) summary.push(hasPrice ? formatEuro(measures.totalEuro) : 'Preis fehlt');
    meta.textContent = summary.join(' · ');
    if (consumptionChart) {
      consumptionChart.data.labels = consumption.periods.map((period) => period.label);
      consumptionChart.data.datasets = datasets;
      consumptionChart.options.scales = scales;
      consumptionChart.options.scales.x.ticks.color = tickColor;
      consumptionChart.options.plugins.tooltip.callbacks.label = tooltipLabel;
      consumptionChart.update('none');
      return;
    }

    consumptionChart = new Chart(document.querySelector('#consumption-chart'), {
      type: 'bar',
      data: { labels: consumption.periods.map((period) => period.label), datasets },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: false,
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: tooltipLabel } },
        },
        scales,
      },
    });
  } catch (error) {
    if (requestId !== consumptionRenderId) return;
    empty.hidden = false;
    empty.textContent = error.message;
    meta.textContent = 'Daten konnten nicht geladen werden';
  }
}

function zoomConsumptionChart(factor, anchorFraction = 1) {
  if (!consumptionViewport.zoom(factor, anchorFraction)) return;
  renderConsumptionChart();
}

function moveConsumptionChart(delta) {
  consumptionViewport.pan(delta);
  renderConsumptionChart();
}

async function renderChart() {
  const canvas = document.querySelector('#history-chart');
  const requestId = ++chartRenderId;
  const { from, to } = chartViewport.getBounds();
  const query = new URLSearchParams({ from: String(from), to: String(to) });
  for (const key of selectedKeys) query.append('metric', key);

  try {
    const response = await fetch(`/api/history?${query}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Verlauf konnte nicht geladen werden.');
    const result = await response.json();
    if (requestId !== chartRenderId) return;
    const theme = dashboardPreferences.theme();
    const isWindows95 = theme === 'win95';
    const isShrek = theme === 'shrek';
    const isAddams = theme === 'addams';
    const chartColors = isWindows95 ? win95ChartColors
      : isShrek ? shrekChartColors : isAddams ? addamsChartColors : defaultChartColors;
    const chartTextColor = isWindows95 ? '#000000' : isAddams ? '#e9e1eb' : isShrek ? '#26351d' : '#28344a';
    const chartTickColor = isWindows95 ? '#202020' : isAddams ? '#b6aabb' : isShrek ? '#64734f' : '#6f7890';
    const chartGridColor = isWindows95 ? 'rgba(0,0,0,.2)'
      : isAddams ? 'rgba(255,255,255,.13)' : isShrek ? 'rgba(57,86,42,.16)' : 'rgba(31,41,55,.08)';
    const datasets = [...selectedKeys].map((key, index) => {
      const metric = catalogByKey.get(key);
      const live = latestStatus?.metrics.find((item) => item.key === key);
      const binary = live?.binary === true;
      const color = chartColors[index % chartColors.length];
      return {
        key,
        binary,
        yAxisID: binary ? 'binary' : 'y',
        hidden: !chartVisibility.isVisible(key),
        label: `${metric.label}${binary ? ' (Ein/Aus)' : live?.unit ? ` (${live.unit})` : ''}`,
        data: (result.series[key] || []).map((point) => ({ x: point.timestamp, y: point.value })),
        borderColor: color,
        backgroundColor: `${color}18`,
        borderWidth: 2,
        pointRadius: 1,
        pointHoverRadius: 4,
        tension: binary ? 0 : 0.22,
        stepped: binary,
        fill: true,
        spanGaps: true,
      };
    });
    const binaryOnly = datasets.length > 0 && datasets.every((dataset) => dataset.binary);
    const hasBinary = datasets.some((dataset) => dataset.binary);
    const yTick = (value) => value;
    const yScales = createChartYScales({ hasBinary, binaryOnly, yTick, textColor: chartTickColor, titleColor: chartTextColor, gridColor: chartGridColor });
    const tooltipLabel = (context) => {
      if (context.dataset.binary) {
        return `${context.dataset.label}: ${Number(context.parsed.y) === 1 ? 'Ein' : 'Aus'}`;
      }
      return `${context.dataset.label}: ${context.parsed.y}`;
    };

    if (chart) {
      chart.data.datasets = datasets;
      chart.options.scales.x.min = from;
      chart.options.scales.x.max = to;
      chart.options.scales.y = yScales.y;
      chart.options.scales.binary = yScales.binary;
      chart.options.scales.x.grid.color = chartGridColor;
      chart.options.scales.x.ticks.color = chartTickColor;
      chart.options.scales.x.title.color = chartTextColor;
      chart.options.plugins.legend.labels.color = chartTextColor;
      chart.options.plugins.tooltip.callbacks.label = tooltipLabel;
      chart.update('none');
    } else {
      chart = new Chart(canvas, {
        type: 'line',
        data: { datasets },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: false,
          parsing: false,
          interaction: { intersect: false, mode: 'nearest' },
          plugins: {
            legend: {
              position: 'bottom',
              labels: { color: chartTextColor, usePointStyle: true, boxWidth: 8, padding: 18 },
              onClick(event, legendItem, legend) {
                const index = legendItem.datasetIndex;
                const key = legend.chart.data.datasets[index]?.key;
                if (!key) return;
                const visible = !legend.chart.isDatasetVisible(index);
                chartVisibility.setVisible(key, visible);
                saveLocalList('oekofen-monitor-chart-hidden', chartVisibility.hiddenKeys());
                legend.chart.setDatasetVisibility(index, visible);
                legend.chart.update();
              },
            },
            tooltip: { callbacks: {
              title: (items) => items.length ? formatTime(items[0].parsed.x) : '',
              label: tooltipLabel,
            } },
          },
          scales: {
            x: {
              type: 'linear', min: from, max: to,
              grid: { color: chartGridColor },
              ticks: { color: chartTickColor, maxTicksLimit: 6, callback: timeTick },
              title: { display: true, text: 'Zeit', color: chartTextColor, font: { weight: '700' } },
            },
            ...yScales,
          },
        },
      });
    }

    const pointCount = datasets.reduce((total, dataset) => total + dataset.data.length, 0);
    document.querySelector('#chart-meta').textContent = `${pointCount.toLocaleString('de-AT')} Punkte · ${formatTime(from, { dateStyle: 'short' })} – ${formatTime(to, { dateStyle: 'short' })}`;
  } catch (error) {
    if (requestId === chartRenderId) document.querySelector('#chart-meta').textContent = error.message;
  }
}

function renderStatus(data) {
  latestStatus = data;
  updateScrewCalculatorMetrics(data.metrics);
  connection.dataset.state = data.connected ? 'online' : 'offline';
  document.querySelector('#connection-label').textContent = data.connected ? 'Anlage erreichbar' : 'Anlage nicht erreichbar';
  document.querySelector('#updated-at').textContent = formatTime(data.updatedAt);
  if (data.archive) document.querySelector('#archive-size').textContent = `${formatBytes(data.archive.sizeBytes)} / ${formatBytes(data.archive.maxBytes)}`;
  if (data.ashReminder) renderAshReminder(data.ashReminder);
  if (data.fuel) renderFuelTracking(data.fuel);

  for (const metric of data.metrics) {
    for (const entry of liveCells.get(metric.key) || []) {
      if (entry.value.textContent !== metric.value) entry.value.textContent = metric.value;
      entry.value.classList.toggle('is-empty', !metric.available);
    }
  }

  notice.hidden = !data.error;
  notice.dataset.kind = data.connected ? 'warning' : 'error';
  notice.textContent = data.error || '';
  if (interfaceReady && data.updatedAt && data.updatedAt !== lastUpdatedAt) {
    lastUpdatedAt = data.updatedAt;
    renderChart();
    renderConsumptionChart();
  }
}

async function refreshStatus() {
  try {
    const response = await fetch('/api/status', { cache: 'no-store' });
    if (!response.ok) throw new Error(`Server antwortet mit HTTP ${response.status}.`);
    renderStatus(await response.json());
  } catch (error) {
    connection.dataset.state = 'offline';
    document.querySelector('#connection-label').textContent = 'Dashboard-Server nicht erreichbar';
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
  }
}

async function loadDeviceSettings() {
  const response = await fetch('/api/settings', { cache: 'no-store' });
  if (!response.ok) throw new Error('Verbindungseinstellungen konnten nicht geladen werden.');
  const settings = await response.json();
  document.querySelector('#device-url').value = settings.url;
  document.querySelector('#device-username').value = settings.username;
  document.querySelector('#device-password').value = '';
  document.querySelector('#device-password').placeholder = settings.passwordConfigured
    ? 'Passwort gespeichert; leer lassen zum Beibehalten'
    : 'Passwort eingeben';
}

async function saveDeviceSettings(event) {
  event.preventDefault();
  const button = document.querySelector('#device-settings-save');
  const feedback = document.querySelector('#device-settings-feedback');
  button.disabled = true;
  feedback.textContent = 'Speichere und teste Verbindung …';
  feedback.dataset.kind = '';

  try {
    const response = await fetch('/api/settings', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        url: document.querySelector('#device-url').value.trim(),
        username: document.querySelector('#device-username').value.trim(),
        password: document.querySelector('#device-password').value,
      }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Einstellungen konnten nicht gespeichert werden.');

    document.querySelector('#device-password').value = '';
    document.querySelector('#device-password').placeholder = 'Passwort gespeichert; leer lassen zum Beibehalten';
    feedback.textContent = result.connected ? 'Gespeichert · Anlage erreichbar' : `Gespeichert · ${result.error || 'Verbindung fehlgeschlagen'}`;
    feedback.dataset.kind = result.connected ? 'success' : 'error';
    await refreshStatus();
  } catch (error) {
    feedback.textContent = error.message;
    feedback.dataset.kind = 'error';
  } finally {
    button.disabled = false;
  }
}

async function initialize() {
  try {
    const response = await fetch('/api/catalog', { cache: 'no-store' });
    if (!response.ok) throw new Error('Messwertkatalog konnte nicht geladen werden.');
    const result = await response.json();
    groups = result.groups;
    for (const metric of result.metrics) catalogByKey.set(metric.key, metric);

    await loadDeviceSettings();
    await refreshStatus();
    for (const key of [...selectedKeys]) {
      const metric = catalogByKey.get(key);
      if (!metric || !isChartable(metric) || hiddenMetricKeys.has(key)) selectedKeys.delete(key);
    }
    if (!selectedKeys.size) {
      for (const key of ['peBoilerTemp', 'outside', 'heatingFlow']) {
        if (catalogByKey.has(key) && !hiddenMetricKeys.has(key)) selectedKeys.add(key);
      }
    }
    saveLocalList('oekofen-monitor-selected', selectedKeys);
    buildLiveTables();
    renderPicker();
    interfaceReady = true;
    renderChart();
    renderConsumptionChart();
  } catch (error) {
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
  }
}

createDashboardLayout(document.querySelector('#dashboard-layout'));

document.querySelector('#device-settings-form').addEventListener('submit', saveDeviceSettings);
const themeSelect = document.querySelector('#theme-select');
themeSelect.value = dashboardPreferences.theme();
themeSelect.addEventListener('change', () => {
  dashboardPreferences.setTheme(themeSelect.value, document.documentElement);
  document.querySelector('meta[name="theme-color"]').content = themeChromeColors[dashboardPreferences.theme()];
  if (interfaceReady) {
    renderChart();
    renderConsumptionChart();
  }
});
document.querySelector('#fuel-settings-form').addEventListener('submit', saveFuelSettings);
document.querySelector('#screw-calculator-form').addEventListener('submit', handleScrewCalculatorSubmit);
document.querySelector('#screw-calculator-form').addEventListener('input', handleScrewCalculatorInput);
document.querySelector('#heating-value').addEventListener('input', invalidateScrewCalculator);
document.querySelector('#boiler-efficiency').addEventListener('input', invalidateScrewCalculator);
document.querySelector('#screw-calculator-apply').addEventListener('click', applyScrewFeedRate);
document.querySelector('#pellet-stock-form').addEventListener('submit', savePelletStock);
document.querySelector('#ash-threshold-form').addEventListener('submit', saveAshThreshold);
document.querySelector('#ash-email-test').addEventListener('click', testAshEmail);
document.querySelector('#ash-email').addEventListener('input', () => {
  ashEmailInputDirty = true;
  ashEmailTestStatus = null;
  if (ashReminder) renderAshReminder(ashReminder);
  else updateAshEmailTestButton();
});
document.querySelector('#ash-cleared').addEventListener('click', markAshCleared);

document.querySelectorAll('[data-picker-mode]').forEach((tab) => tab.addEventListener('click', () => setPickerMode(tab.dataset.pickerMode)));
document.querySelectorAll('[data-range]').forEach((button) => button.addEventListener('click', () => setRange(button.dataset.range)));
document.querySelectorAll('[data-consumption-range]').forEach((button) => {
  const active = button.dataset.consumptionRange === consumptionRange;
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-pressed', String(active));
  button.addEventListener('click', () => setConsumptionRange(button.dataset.consumptionRange));
});
document.querySelectorAll('[data-consumption-measure]').forEach((button) => {
  const active = selectedConsumptionMeasures.has(button.dataset.consumptionMeasure);
  button.classList.toggle('is-active', active);
  button.setAttribute('aria-pressed', String(active));
  button.addEventListener('click', () => setConsumptionMeasure(button.dataset.consumptionMeasure));
});
const consumptionPriceInput = document.querySelector('#consumption-price');
if (consumptionPricePerKg !== null) consumptionPriceInput.value = String(consumptionPricePerKg);
consumptionPriceInput.addEventListener('change', () => {
  const value = consumptionPriceInput.value.trim();
  const price = value === '' ? null : Number(value);
  if (price !== null && (!Number.isFinite(price) || price < 0 || price > 1000)) return;
  consumptionPricePerKg = price;
  try {
    if (price === null) localStorage.removeItem(consumptionPriceStorageKey);
    else localStorage.setItem(consumptionPriceStorageKey, String(price));
  } catch {}
  renderConsumptionChart();
});
document.querySelector('[data-consumption-zoom="in"]').addEventListener('click', () => zoomConsumptionChart(0.8));
document.querySelector('[data-consumption-zoom="out"]').addEventListener('click', () => zoomConsumptionChart(1.25));
document.querySelector('[data-consumption-now]').addEventListener('click', () => {
  consumptionViewport.goNow();
  renderConsumptionChart();
});
document.querySelector('#consumption-chart').addEventListener('wheel', (event) => {
  if (!consumptionChart) return;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    const bounds = consumptionChart.chartArea;
    if (!bounds || !bounds.width) return;
    const position = Math.max(0, Math.min(1, (event.offsetX - bounds.left) / bounds.width));
    zoomConsumptionChart(Math.exp(event.deltaY * 0.002), position);
  } else {
    moveConsumptionChart((event.deltaY || event.deltaX) * consumptionViewport.range / 600);
  }
}, { passive: false });
document.querySelector('[data-zoom="in"]').addEventListener('click', () => zoomChart(0.8));
document.querySelector('[data-zoom="out"]').addEventListener('click', () => zoomChart(1.25));
document.querySelector('[data-chart-now]').addEventListener('click', () => {
  chartViewport.goNow();
  renderChart();
});
document.querySelector('#history-chart').addEventListener('wheel', (event) => {
  if (!chart) return;
  event.preventDefault();
  if (event.ctrlKey || event.metaKey) {
    const bounds = chart.chartArea;
    if (!bounds || !bounds.width) return;
    const position = Math.max(0, Math.min(1, (event.offsetX - bounds.left) / bounds.width));
    zoomChart(Math.exp(event.deltaY * 0.002), position);
  } else {
    moveChartTime((event.deltaY || event.deltaX) * chartViewport.range / 600);
  }
}, { passive: false });
document.querySelector('#metric-search').addEventListener('input', renderPicker);

initialize();
setInterval(refreshStatus, 5000);