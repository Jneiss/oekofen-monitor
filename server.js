const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const nodemailer = require('nodemailer');
const parse5 = require('parse5');
const { catalog, groupNames } = require('./device-catalog');
const createAshEmailNotifier = require('./ash-email-notifier');
const createAshTestEmailSender = require('./ash-test-email');
const MeasurementArchive = require('./measurement-archive');
const createSmtpTransport = require('./smtp-transport');
const { updateEnvFileValue } = require('./outlook-oauth');
loadEnvFile();

let deviceUrl = new URL(process.env.OEKOFEN_URL || 'http://192.168.1.104');
let username = process.env.OEKOFEN_USERNAME || '';
let password = process.env.OEKOFEN_PASSWORD || '';
const pollInterval = Math.max(15000, Number(process.env.POLL_INTERVAL_MS) || 60000);
const port = Number(process.env.PORT) || 3000;
const publicDirectory = path.join(__dirname, 'public');
const archiveMaxBytes = Math.max(1048576, Number(process.env.ARCHIVE_MAX_BYTES) || 5 * 1024 ** 3);
const archive = new MeasurementArchive(path.join(__dirname, 'data', 'measurements.sqlite'), archiveMaxBytes);
const smtpFrom = process.env.SMTP_FROM || process.env.SMTP_USER || '';
const mailTransport = createSmtpTransport(nodemailer, process.env, {
  persistRefreshToken: (refreshToken) => {
    updateEnvFileValue(path.join(__dirname, '.env'), 'SMTP_OAUTH_REFRESH_TOKEN', refreshToken);
    process.env.SMTP_OAUTH_REFRESH_TOKEN = refreshToken;
  },
});
const sendConfiguredMail = mailTransport ? async (message) => {
  const result = await mailTransport.sendMail({ from: smtpFrom, ...message });
  const accepted = result.accepted?.some((address) => String(address).toLowerCase() === message.to.toLowerCase());
  if (!accepted || result.rejected?.some((address) => String(address).toLowerCase() === message.to.toLowerCase())) {
    throw new Error('Der SMTP-Server hat die Empfängeradresse nicht angenommen.');
  }
} : null;
const sendAshTestEmail = createAshTestEmailSender(sendConfiguredMail);
let ashEmailError = null;
const notifyAshEmail = createAshEmailNotifier({
  archive,
  sendMail: sendConfiguredMail,
});
const storedDeviceSettings = archive.getDeviceSettings({ url: deviceUrl.href, username, password });
deviceUrl = new URL(storedDeviceSettings.url);
username = storedDeviceSettings.username;
password = storedDeviceSettings.password;
const powerMetric = { key: 'estimatedPower', label: 'Leistung', type: 'number', groups: ['Leistung'], unit: 'kW', chartable: true };
const deviceSources = [...new Set(catalog.map((metric) => metric.source))];
const chartableKeys = new Set([...catalog.map((metric) => metric.key), powerMetric.key]);
const fuelConsumptionRetentionMs = 3660 * 24 * 60 * 60 * 1000;

function withAshEmailStatus(reminder) {
  return {
    ...reminder,
    emailDeliveryConfigured: Boolean(mailTransport),
    ashEmailError,
  };
}

const state = {
  connected: false,
  metrics: [],
  fuel: null,
  updatedAt: null,
  lastAttemptAt: null,
  error: 'Warte auf den ersten Abruf.',
};

function loadEnvFile() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;

  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (match && process.env[match[1]] === undefined) {
      process.env[match[1]] = match[2].replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}

function cookieHeader(cookies) {
  return [...cookies.entries()].map(([name, value]) => `${name}=${value}`).join('; ');
}

function storeCookies(headers, cookies) {
  const setCookies = typeof headers.getSetCookie === 'function'
    ? headers.getSetCookie()
    : (headers.get('set-cookie') || '').split(/, (?=[^;,]+=)/);

  for (const cookie of setCookies) {
    const pair = cookie.split(';', 1)[0];
    const separator = pair.indexOf('=');
    if (separator > 0) cookies.set(pair.slice(0, separator), pair.slice(separator + 1));
  }
}

function findNodes(node, predicate, matches = []) {
  if (predicate(node)) matches.push(node);
  for (const child of node.childNodes || []) findNodes(child, predicate, matches);
  return matches;
}

function nodeText(node) {
  if (node.nodeName === '#text') return node.value;
  return (node.childNodes || []).map(nodeText).join('');
}

function hasPasswordField(html) {
  const document = parse5.parse(html);
  return findNodes(document, (node) => node.tagName === 'input'
    && (node.attrs || []).some((attribute) => attribute.name === 'name' && attribute.value === 'password')).length > 0;
}

async function requestWithCookies(url, options, cookies) {
  let currentUrl = new URL(url, deviceUrl);
  let method = options.method || 'GET';
  let body = options.body;

  for (let redirectCount = 0; redirectCount <= 5; redirectCount += 1) {
    const headers = new Headers(options.headers || {});
    const cookie = cookieHeader(cookies);
    if (cookie) headers.set('cookie', cookie);

    const response = await fetch(currentUrl, {
      method,
      body,
      headers,
      redirect: 'manual',
      signal: AbortSignal.timeout(10000),
    });
    storeCookies(response.headers, cookies);

    if (![301, 302, 303, 307, 308].includes(response.status)) return response;
    const location = response.headers.get('location');
    if (!location) return response;
    const nextUrl = new URL(location, currentUrl);
    if (nextUrl.origin !== deviceUrl.origin) throw new Error('Das Gerät hat auf eine andere Adresse umgeleitet.');
    currentUrl = nextUrl;
    if (response.status === 303 || ((response.status === 301 || response.status === 302) && method === 'POST')) {
      method = 'GET';
      body = undefined;
    }
  }

  throw new Error('Zu viele Weiterleitungen beim Geräte-Login.');
}

function parseApiMetrics(payload) {
  if (!Array.isArray(payload)) throw new Error('Das Gerät hat kein gültiges Messwertformat geliefert.');
  const values = new Map(payload.map((item) => [item.name, item]));

  return catalog.map((definition) => {
    const item = values.get(definition.source);
    if (!item || item.status !== 'OK' || item.value === null || item.value === undefined || item.value === '') {
      return { ...definition, available: false, value: '–', numericValue: null, textValue: '', unit: '' };
    }

    const unit = String(item.unitText || '').trim();
    if (definition.type === 'options') {
      const options = String(item.formatTexts || '').split('|');
      const textValue = options[Number(item.value)] || String(item.value);
      const stateLabels = options.map((option) => option.trim().toLocaleLowerCase('de'));
      const minimumStates = ['aus', 'off', 'zu', 'closed', 'geschlossen'];
      const maximumStates = ['ein', 'on', 'auf', 'open', 'offen'];
      const isBinary = stateLabels.length === 2
        && stateLabels.some((label) => minimumStates.includes(label))
        && stateLabels.some((label) => maximumStates.includes(label));
      const normalizedValue = textValue.trim().toLocaleLowerCase('de');
      const rawValue = Number(item.value);
      const isSmallStateSet = stateLabels.length >= 3 && stateLabels.length <= 4
        && Number.isInteger(rawValue) && rawValue >= 0 && rawValue < stateLabels.length;
      const numericValue = isBinary
        ? (maximumStates.includes(normalizedValue) ? 1 : minimumStates.includes(normalizedValue) ? 0 : null)
        : isSmallStateSet ? rawValue : null;
      return {
        ...definition,
        available: true,
        binary: isBinary,
        chartable: numericValue !== null,
        value: textValue,
        numericValue,
        textValue,
        unit: isBinary ? 'Min/Max' : isSmallStateSet ? 'Stufe' : unit,
      };
    }

    const numericValue = Number(item.value) / (Number(item.divisor) || 1);
    if (!Number.isFinite(numericValue) || (definition.type === 'temperature' && (numericValue < -100 || numericValue > 300))) {
      return { ...definition, available: false, value: '–', numericValue: null, textValue: '', unit };
    }

    const textValue = `${new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 }).format(numericValue)}${unit ? ` ${unit}` : ''}`;
    return { ...definition, available: true, value: textValue, numericValue, textValue, unit };
  });
}

function estimateThermalPowerKw(dutyCycle, fuel) {
  if (!Number.isFinite(dutyCycle)) return null;
  if (dutyCycle === 0) return 0;
  if (!Number.isFinite(fuel.kgPerRunningMinute) || fuel.kgPerRunningMinute <= 0) return null;
  return dutyCycle * fuel.kgPerRunningMinute * 60
    * fuel.heatingValueKwhPerKg * fuel.efficiencyPercent / 100;
}

async function pollDevice() {
  state.lastAttemptAt = new Date().toISOString();
  if (!username || !password) throw new Error('Bitte OEKOFEN_USERNAME und OEKOFEN_PASSWORD in .env setzen.');

  const cookies = new Map();
  const loginPage = await requestWithCookies('/login.cgi', {}, cookies);
  if (!loginPage.ok) throw new Error(`Login-Seite antwortet mit HTTP ${loginPage.status}.`);

  const form = new URLSearchParams({ username, password, language: 'de', submit: '' });
  const loginResponse = await requestWithCookies('/index.cgi', {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded',
      referer: new URL('/login.cgi', deviceUrl).href,
    },
    body: form,
  }, cookies);
  const loginHtml = await loginResponse.text();
  if (hasPasswordField(loginHtml)) {
    throw new Error('Login abgelehnt. Bitte Zugangsdaten in .env pruefen.');
  }

  const dashboardResponse = await requestWithCookies('/index.cgi', {}, cookies);
  if (!dashboardResponse.ok) throw new Error(`Datenseite antwortet mit HTTP ${dashboardResponse.status}.`);
  const dashboardHtml = await dashboardResponse.text();
  if (hasPasswordField(dashboardHtml)) {
    throw new Error('Die Sitzung wurde nicht angemeldet. Zugangsdaten oder Login-Ablauf pruefen.');
  }

  const dataResponse = await requestWithCookies('/?action=get&attr=1', {
    method: 'POST',
    headers: {
      accept: 'application/json, text/javascript, */*; q=0.01',
      'accept-language': 'de',
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      'x-requested-with': 'XMLHttpRequest',
    },
    body: JSON.stringify(deviceSources),
  }, cookies);
  if (!dataResponse.ok) throw new Error(`Messwert-Endpunkt antwortet mit HTTP ${dataResponse.status}.`);

  let payload;
  try {
    payload = await dataResponse.json();
  } catch {
    throw new Error('Messwert-Endpunkt hat keine JSON-Antwort geliefert.');
  }

  const timestamp = Date.now();
  const metrics = parseApiMetrics(payload);
  const burnerRuntimeHours = metrics.find((metric) => metric.key === 'peBurnerRuntime')?.numericValue;
  const feedTime = metrics.find((metric) => metric.key === 'peFeedTime');
  const pauseTime = metrics.find((metric) => metric.key === 'pePauseTime');
  const runtimeUpdate = archive.updateFuelConsumption(
    burnerRuntimeHours,
    feedTime?.available ? feedTime.numericValue : null,
    pauseTime?.available ? pauseTime.numericValue : null,
    timestamp,
  );
  const fuelTracking = archive.getFuelTracking();
  const currentPowerKw = estimateThermalPowerKw(runtimeUpdate.dutyCycle, fuelTracking);
  const powerAvailable = Number.isFinite(currentPowerKw);
  const estimatedPower = {
    ...powerMetric,
    available: powerAvailable,
    value: powerAvailable ? `${new Intl.NumberFormat('de-AT', { maximumFractionDigits: 1 }).format(currentPowerKw)} kW` : '–',
    numericValue: powerAvailable ? currentPowerKw : null,
    textValue: powerAvailable ? String(currentPowerKw) : '',
  };
  metrics.push(estimatedPower);
  archive.append(timestamp, metrics);
  state.connected = true;
  state.metrics = metrics;
  state.fuel = {
    ...withAshEmailStatus(archive.getFuelTracking()),
    currentPowerKw,
    feedDutyCycle: runtimeUpdate.dutyCycle,
    estimatedPower: true,
    lastRuntimeDeltaHours: runtimeUpdate.deltaHours,
    lastPollConsumptionKg: runtimeUpdate.consumedKg,
  };
  state.updatedAt = new Date(timestamp).toISOString();
  state.error = metrics.some((metric) => metric.available) ? null : 'Für die abgefragten Messwerte liegen derzeit keine Werte vor.';
}

async function attemptAshEmailReminder() {
  const emailResult = await notifyAshEmail();
  if (emailResult.error) {
    ashEmailError = emailResult.error.message || 'E-Mail konnte nicht gesendet werden.';
    console.error(`[${new Date().toISOString()}] Asche-Erinnerung: ${ashEmailError}`);
  } else if (emailResult.sent) {
    ashEmailError = null;
  }
  if (state.fuel) state.fuel = { ...state.fuel, ...withAshEmailStatus(archive.getFuelTracking()) };
}

let currentPoll;
async function runPoll() {
  if (currentPoll) return currentPoll;
  currentPoll = pollDevice()
    .catch((error) => {
      state.connected = false;
      state.error = error.message || 'Abruf fehlgeschlagen.';
      console.error(`[${new Date().toISOString()}] ${state.error}`);
    })
    .then(attemptAshEmailReminder)
    .finally(() => { currentPoll = null; });
  return currentPoll;
}

function sendJson(response, data, statusCode = 200) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  response.end(JSON.stringify(data));
}

async function readJsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 8192) throw new Error('Anfrageinhalt ist zu groß.');
  }
  return JSON.parse(body || '{}');
}

function sendFile(response, filePath, contentType) {
  fs.readFile(filePath, (error, contents) => {
    if (error) {
      response.writeHead(404);
      return response.end('Not found');
    }
    response.writeHead(200, { 'content-type': contentType, 'cache-control': 'public, max-age=3600' });
    response.end(contents);
  });
}

const server = http.createServer(async (request, response) => {
  const requestUrl = new URL(request.url, 'http://localhost');
  if (requestUrl.pathname === '/api/settings' && request.method === 'GET') {
    return sendJson(response, { url: deviceUrl.href, username, passwordConfigured: Boolean(password) });
  }
  if (requestUrl.pathname === '/api/settings' && request.method === 'POST') {
    let payload;
    try {
      payload = await readJsonBody(request);
    } catch (error) {
      return sendJson(response, { error: error.message || 'Ungültige JSON-Anfrage.' }, 400);
    }

    let nextUrl;
    try {
      nextUrl = new URL(String(payload.url || ''));
    } catch {
      return sendJson(response, { error: 'Bitte eine gültige Anlagen-IP oder URL eingeben.' }, 400);
    }
    if (!['http:', 'https:'].includes(nextUrl.protocol) || nextUrl.username || nextUrl.password) {
      return sendJson(response, { error: 'Erlaubt sind HTTP- oder HTTPS-Adressen ohne Zugangsdaten in der URL.' }, 400);
    }
    if (typeof payload.username !== 'string' || !payload.username.trim() || payload.username.length > 128) {
      return sendJson(response, { error: 'Bitte einen gültigen Benutzernamen eingeben.' }, 400);
    }
    if (payload.password !== undefined && (typeof payload.password !== 'string' || payload.password.length > 512)) {
      return sendJson(response, { error: 'Das Passwort ist ungültig oder zu lang.' }, 400);
    }

    const nextPassword = payload.password ? payload.password : password;
    if (!nextPassword) return sendJson(response, { error: 'Bitte ein Passwort eingeben.' }, 400);
    archive.setDeviceSettings({ url: nextUrl.href, username: payload.username.trim(), password: payload.password || undefined });
    deviceUrl = nextUrl;
    username = payload.username.trim();
    password = nextPassword;
    await runPoll();
    return sendJson(response, { url: deviceUrl.href, username, passwordConfigured: true, connected: state.connected, error: state.error });
  }
  if (requestUrl.pathname === '/api/ash-reminder' && request.method === 'GET') {
    return sendJson(response, withAshEmailStatus(archive.getFuelTracking()));
  }
  if (requestUrl.pathname === '/api/ash-reminder' && request.method === 'POST') {
    let payload;
    try {
      payload = await readJsonBody(request);
    } catch (error) {
      return sendJson(response, { error: error.message || 'Ungültige JSON-Anfrage.' }, 400);
    }

    if (payload.action === 'testEmail') {
      const email = typeof payload.email === 'string' ? payload.email.trim() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return sendJson(response, { error: 'Bitte eine gültige E-Mail-Adresse eingeben.' }, 400);
      }
      if (!mailTransport) {
        return sendJson(response, { error: 'SMTP-Versand ist nicht konfiguriert.' }, 503);
      }
      try {
        return sendJson(response, await sendAshTestEmail(email));
      } catch (error) {
        return sendJson(response, { error: error.message || 'Test-E-Mail konnte nicht gesendet werden.' }, 502);
      }
    }

    if (payload.action === 'markCleared') {
      const fuel = archive.markAshCleared();
      ashEmailError = null;
      state.fuel = { ...(state.fuel || {}), ...fuel };
      return sendJson(response, withAshEmailStatus(fuel));
    }
    if (payload.action === 'setThreshold') {
      const thresholdKg = Number(payload.thresholdKg);
      if (!Number.isFinite(thresholdKg) || thresholdKg < 1 || thresholdKg > 100000) {
        return sendJson(response, { error: 'Die Asche-Schwelle muss zwischen 1 und 100.000 kg liegen.' }, 400);
      }
      if (typeof payload.email !== 'string') {
        return sendJson(response, { error: 'Bitte eine E-Mail-Adresse eingeben oder das Feld leer lassen.' }, 400);
      }
      const email = payload.email.trim();
      if (email.length > 254 || (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
        return sendJson(response, { error: 'Bitte eine gültige E-Mail-Adresse eingeben.' }, 400);
      }
      const fuel = archive.setAshReminder({ thresholdKg, email });
      ashEmailError = null;
      state.fuel = { ...(state.fuel || {}), ...fuel };
      return sendJson(response, withAshEmailStatus(fuel));
    }
    return sendJson(response, { error: 'Unbekannte Aktion.' }, 400);
  }
  if (requestUrl.pathname === '/api/pellets' && request.method === 'GET') {
    return sendJson(response, { ...archive.getFuelTracking(), ...(state.fuel || {}) });
  }
  if (requestUrl.pathname === '/api/pellet-consumption' && request.method === 'GET') {
    const now = Date.now();
    const interval = requestUrl.searchParams.get('interval') || 'day';
    if (!['year', 'month', 'day', 'hour', '15min'].includes(interval)) {
      return sendJson(response, { error: 'Die Verbrauchsauflösung ist ungültig.' }, 400);
    }
    const requestedFrom = requestUrl.searchParams.has('from')
      ? Number(requestUrl.searchParams.get('from')) : now - 31 * 24 * 60 * 60 * 1000;
    const requestedTo = requestUrl.searchParams.has('to')
      ? Number(requestUrl.searchParams.get('to')) : now;
    if (!Number.isFinite(requestedFrom) || !Number.isFinite(requestedTo) || requestedFrom > requestedTo) {
      return sendJson(response, { error: 'Der Zeitraum für den Pelletverbrauch ist ungültig.' }, 400);
    }
    if (requestedTo - requestedFrom > fuelConsumptionRetentionMs + 24 * 60 * 60 * 1000) {
      return sendJson(response, { error: 'Der angeforderte Zeitraum ist zu groß.' }, 400);
    }
    const from = Math.max(requestedFrom, now - fuelConsumptionRetentionMs);
    const to = Math.min(requestedTo, now + 15 * 60 * 1000);
    const futureConsumedKg = to < now ? archive.fuelConsumptionTotal(to, now) : 0;
    return sendJson(response, {
      samples: archive.fuelConsumptionHistory(from, to, interval),
      futureConsumedKg,
    });
  }
  if (requestUrl.pathname === '/api/pellets' && request.method === 'POST') {
    let payload;
    try {
      payload = await readJsonBody(request);
    } catch (error) {
      return sendJson(response, { error: error.message || 'Ungültige JSON-Anfrage.' }, 400);
    }

    if (payload.action === 'configure') {
      const current = archive.getFuelTracking();
      const heatingValueKwhPerKg = Number(payload.heatingValueKwhPerKg);
      const efficiencyPercent = Number(payload.efficiencyPercent);
      const kgPerRunningMinute = Number(payload.kgPerRunningMinute);
      if (!Number.isFinite(heatingValueKwhPerKg) || heatingValueKwhPerKg < 1 || heatingValueKwhPerKg > 10) {
        return sendJson(response, { error: 'Der Heizwert muss zwischen 1 und 10 kWh/kg liegen.' }, 400);
      }
      if (!Number.isFinite(efficiencyPercent) || efficiencyPercent < 1 || efficiencyPercent > 100) {
        return sendJson(response, { error: 'Der Wirkungsgrad muss zwischen 1 und 100 Prozent liegen.' }, 400);
      }
      if (!Number.isFinite(kgPerRunningMinute) || kgPerRunningMinute < 0 || kgPerRunningMinute > 100) {
        return sendJson(response, { error: 'Die Schneckenförderung muss zwischen 0 und 100 kg pro Laufminute liegen.' }, 400);
      }
      const fuel = archive.setFuelParameters({
        heatingValueKwhPerKg,
        efficiencyPercent,
        kgPerRunningMinute,
        ashThresholdKg: current.ashThresholdKg || 0,
      });
      const feedDutyCycle = state.fuel?.feedDutyCycle ?? null;
      state.fuel = {
        ...(state.fuel || {}),
        ...fuel,
        currentPowerKw: estimateThermalPowerKw(feedDutyCycle, fuel),
        feedDutyCycle,
      };
      return sendJson(response, state.fuel);
    }

    if (payload.action === 'refill') {
      const amountKg = Number(payload.amountKg);
      if (!Number.isFinite(amountKg) || amountKg <= 0 || amountKg > 100000) {
        return sendJson(response, { error: 'Die Nachfüllmenge muss größer als 0 und höchstens 100.000 kg sein.' }, 400);
      }
      const fuel = archive.addPelletsRefill(amountKg);
      state.fuel = { ...(state.fuel || {}), ...fuel };
      return sendJson(response, fuel);
    }
    if (payload.action === 'setStock') {
      const stockKg = Number(payload.stockKg);
      if (!Number.isFinite(stockKg) || stockKg < 0 || stockKg > 100000) {
        return sendJson(response, { error: 'Der Bestand muss zwischen 0 und 100.000 kg liegen.' }, 400);
      }
      const fuel = archive.setPelletStock(stockKg);
      state.fuel = { ...(state.fuel || {}), ...fuel };
      return sendJson(response, fuel);
    }
    return sendJson(response, { error: 'Unbekannte Aktion.' }, 400);
  }
  if (requestUrl.pathname === '/api/status') {
    return sendJson(response, {
      ...state,
      archive: { sizeBytes: archive.sizeBytes, maxBytes: archiveMaxBytes, rows: archive.rows },
      fuel: withAshEmailStatus(state.fuel || archive.getFuelTracking()),
      ashReminder: withAshEmailStatus(archive.getFuelTracking()),
    });
  }
  if (requestUrl.pathname === '/api/catalog') {
    return sendJson(response, {
      groups: [...groupNames, powerMetric.groups[0]],
      metrics: [...catalog.map(({ key, label, type, groups }) => {
        const live = state.metrics.find((metric) => metric.key === key);
        return { key, label, type, groups, binary: Boolean(live?.binary), chartable: live?.chartable ?? type !== 'options' };
      }), { ...powerMetric, binary: false }],
    });
  }
  if (requestUrl.pathname === '/api/history') {
    const keys = requestUrl.searchParams.getAll('metric').filter((key) => chartableKeys.has(key)).slice(0, 8);
    const to = Number(requestUrl.searchParams.get('to')) || Date.now();
    const from = Number(requestUrl.searchParams.get('from')) || to - 24 * 60 * 60 * 1000;
    const series = Object.fromEntries(keys.map((key) => [key, archive.history(key, from, to)]));
    return sendJson(response, { from, to, series });
  }
  if (requestUrl.pathname === '/api/refresh' && request.method === 'POST') {
    await runPoll();
    return sendJson(response, state);
  }

  if (requestUrl.pathname === '/vendor/chart.umd.js') {
    return sendFile(response, path.join(__dirname, 'node_modules', 'chart.js', 'dist', 'chart.umd.js'), 'text/javascript; charset=utf-8');
  }

  const relativePath = requestUrl.pathname === '/' ? 'dashboard.html' : decodeURIComponent(requestUrl.pathname.slice(1));
  const filePath = path.resolve(publicDirectory, relativePath);
  if (!filePath.startsWith(`${publicDirectory}${path.sep}`)) {
    response.writeHead(403);
    return response.end('Forbidden');
  }

  const extension = path.extname(filePath);
  const types = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml' };
  sendFile(response, filePath, types[extension] || 'application/octet-stream');
});

server.listen(port, '0.0.0.0', () => {
  console.log(`Oekofen-Dashboard: http://0.0.0.0:${port}`);
  runPoll();
  setInterval(runPoll, pollInterval);
});