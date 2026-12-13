const connection = document.querySelector('#connection');
const notice = document.querySelector('#notice');
const catalogByKey = new Map();
const liveCells = new Map();
const chartColors = ['#ff644f', '#273cde', '#08a89b', '#e3a817', '#9d4edd', '#2798d2', '#d13b8a', '#648d16'];
const favoriteKeys = new Set(loadLocalList('oekofen-monitor-favorites'));
const selectedKeys = new Set(loadLocalList('oekofen-monitor-selected'));
const hiddenMetricKeys = new Set(loadLocalList('oekofen-monitor-hidden'));
let interfaceReady = false;
let ashReminder = null;
let groups = [];
let chart;
let pickerMode = 'all';
let activeRange = 86400000;
let lastUpdatedAt = null;
let latestStatus;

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

function renderFuelTracking(fuel) {
  if (!fuel) return;
  document.querySelector('#current-power').textContent = `${formatKg(fuel.currentPowerKw)} kW`;
  document.querySelector('#pellets-consumed').textContent = `${formatKg(fuel.totalConsumedKg)} kg`;
  document.querySelector('#pellets-stock').textContent = fuel.remainingStockKg === null
    ? 'Noch keine Nachfüllung'
    : `${formatKg(fuel.remainingStockKg)} kg`;
  document.querySelector('#fuel-estimate-note').textContent = fuel.nominalPowerKw > 0
    ? `Geschätzt mit ${formatKg(fuel.nominalPowerKw)} kW Nennleistung, Brennerlaufzeit und ${formatKg(fuel.efficiencyPercent)} % Wirkungsgrad.`
    : 'Nennleistung oder Brennerlaufzeit vom Gerät noch nicht verfügbar.';

  const heatingValue = document.querySelector('#heating-value');
  const efficiency = document.querySelector('#boiler-efficiency');
  if (document.activeElement !== heatingValue) heatingValue.value = fuel.heatingValueKwhPerKg;
  if (document.activeElement !== efficiency) efficiency.value = fuel.efficiencyPercent;
}

function renderAshReminder(reminder) {
  ashReminder = reminder;
  const input = document.querySelector('#ash-threshold');
  if (document.activeElement !== input) input.value = reminder.ashThresholdKg || '';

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
    });
    renderFuelTracking({ ...latestStatus?.fuel, ...fuel });
    showPelletFeedback('Heizwert und Wirkungsgrad gespeichert.');
  } catch (error) {
    showPelletFeedback(error.message, true);
  }
}

async function addPelletRefill(event) {
  event.preventDefault();
  const input = document.querySelector('#pellet-refill-amount');
  try {
    const fuel = await postJson('/api/pellets', { action: 'refill', amountKg: Number(input.value) });
    renderFuelTracking({ ...latestStatus?.fuel, ...fuel });
    input.value = '';
    showPelletFeedback('Nachfüllung gebucht.');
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
    });
    renderAshReminder(reminder);
  } catch (error) {
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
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

  row.append(name, valueCell, curveCell, visibilityCell);
  if (!liveCells.has(metric.key)) liveCells.set(metric.key, []);
  liveCells.get(metric.key).push({ row, value, checkbox: curveCell.querySelector('input'), hiddenView });
  return row;
}
function createLiveTable() {
  const table = document.createElement('table');
  table.className = 'live-table';
  table.innerHTML = '<colgroup><col class="metric-column"><col class="value-column"><col class="curve-column"><col class="visibility-column"></colgroup><thead><tr><th scope="col">Messgröße</th><th scope="col">Aktuell</th><th scope="col"><span class="sr-only">Kurvenauswahl</span></th><th scope="col"><span class="sr-only">Sichtbarkeit</span></th></tr></thead>';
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
  setActiveGroup('Alle');
}

function setActiveGroup(group) {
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

function setRange(range, button) {
  activeRange = Number(range);
  document.querySelectorAll('[data-range]').forEach((item) => item.classList.toggle('is-active', item === button));
  renderChart();
}

function timeTick(value) {
  return new Intl.DateTimeFormat('de-AT', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }).format(new Date(value));
}

async function renderChart() {
  const canvas = document.querySelector('#history-chart');
  const to = Date.now();
  const from = to - activeRange;
  const query = new URLSearchParams({ from: String(from), to: String(to) });
  for (const key of selectedKeys) query.append('metric', key);

  try {
    const response = await fetch(`/api/history?${query}`, { cache: 'no-store' });
    if (!response.ok) throw new Error('Verlauf konnte nicht geladen werden.');
    const result = await response.json();
    const datasets = [...selectedKeys].map((key, index) => {
      const metric = catalogByKey.get(key);
      const live = latestStatus?.metrics.find((item) => item.key === key);
      const binary = live?.binary === true;
      const color = chartColors[index % chartColors.length];
      return {
        key,
        binary,
        label: `${metric.label}${binary ? ' (Min/Max)' : live?.unit ? ` (${live.unit})` : ''}`,
        data: (result.series[key] || []).map((point) => ({ x: point.timestamp, y: point.value })),
        borderColor: color,
        backgroundColor: color,
        borderWidth: 2,
        pointRadius: 1.5,
        pointHoverRadius: 4,
        tension: 0.22,
        spanGaps: true,
      };
    });
    const binaryOnly = datasets.length > 0 && datasets.every((dataset) => dataset.binary);
    const yTick = (value) => {
      if (!binaryOnly) return value;
      if (Number(value) === 0) return 'Minimum (Aus)';
      if (Number(value) === 1) return 'Maximum (Ein)';
      return '';
    };
    const tooltipLabel = (context) => {
      if (context.dataset.binary) {
        return `${context.dataset.label}: ${Number(context.parsed.y) === 1 ? 'Maximum (Ein)' : 'Minimum (Aus)'}`;
      }
      return `${context.dataset.label}: ${context.parsed.y}`;
    };

    if (chart) {
      chart.data.datasets = datasets;
      chart.options.scales.x.min = from;
      chart.options.scales.x.max = to;
      chart.options.scales.y.ticks.callback = yTick;
      chart.options.scales.y.title.text = binaryOnly ? 'Minimum (Aus) / Maximum (Ein)' : 'Wert';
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
            legend: { position: 'bottom', labels: { color: '#28344a', usePointStyle: true, boxWidth: 8, padding: 18 } },
            tooltip: { callbacks: {
              title: (items) => items.length ? formatTime(items[0].parsed.x) : '',
              label: tooltipLabel,
            } },
          },
          scales: {
            x: {
              type: 'linear', min: from, max: to,
              grid: { color: 'rgba(39,60,222,.08)' },
              ticks: { color: '#6f7890', maxTicksLimit: 6, callback: timeTick },
              title: { display: true, text: 'Zeit', color: '#28344a', font: { weight: '700' } },
            },
            y: {
              grid: { color: 'rgba(39,60,222,.08)' },
              ticks: { color: '#6f7890', maxTicksLimit: 6, callback: yTick },
              title: { display: true, text: binaryOnly ? 'Minimum (Aus) / Maximum (Ein)' : 'Wert', color: '#28344a', font: { weight: '700' } },
            },
          },
        },
      });
    }

    const pointCount = datasets.reduce((total, dataset) => total + dataset.data.length, 0);
    document.querySelector('#chart-meta').textContent = `${pointCount.toLocaleString('de-AT')} Verlaufspunkte`;
  } catch (error) {
    document.querySelector('#chart-meta').textContent = error.message;
  }
}

function renderStatus(data) {
  latestStatus = data;
  connection.dataset.state = data.connected ? 'online' : 'offline';
  document.querySelector('#connection-label').textContent = data.connected ? 'Anlage erreichbar' : 'Anlage nicht erreichbar';
  document.querySelector('#updated-at').textContent = formatTime(data.updatedAt);
  document.querySelector('#attempt-at').textContent = data.lastAttemptAt ? `Letzter Versuch ${formatTime(data.lastAttemptAt)}` : 'Warte auf ersten Messpunkt';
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
  } catch (error) {
    notice.hidden = false;
    notice.dataset.kind = 'error';
    notice.textContent = error.message;
  }
}

document.querySelector('#device-settings-form').addEventListener('submit', saveDeviceSettings);
document.querySelector('#fuel-settings-form').addEventListener('submit', saveFuelSettings);
document.querySelector('#pellet-refill-form').addEventListener('submit', addPelletRefill);
document.querySelector('#ash-threshold-form').addEventListener('submit', saveAshThreshold);
document.querySelector('#ash-cleared').addEventListener('click', markAshCleared);

document.querySelectorAll('[data-picker-mode]').forEach((tab) => tab.addEventListener('click', () => setPickerMode(tab.dataset.pickerMode)));
document.querySelectorAll('[data-range]').forEach((button) => button.addEventListener('click', () => setRange(button.dataset.range, button)));
document.querySelector('#metric-search').addEventListener('input', renderPicker);

initialize();
setInterval(refreshStatus, 5000);