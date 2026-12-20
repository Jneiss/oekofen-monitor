const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PAGE_SIZE = 4096;
const FUEL_CONSUMPTION_RETENTION_MS = 3660 * 24 * 60 * 60 * 1000;

class MeasurementArchive {
  constructor(filePath, maxBytes) {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.maxBytes = maxBytes;
    this.maxPages = Math.max(256, Math.floor(maxBytes / PAGE_SIZE));
    this.database = new DatabaseSync(filePath);
    this.database.exec('PRAGMA page_size=4096; PRAGMA journal_mode=DELETE; PRAGMA synchronous=NORMAL; PRAGMA auto_vacuum=INCREMENTAL;');
    this.database.exec(`PRAGMA max_page_count=${this.maxPages};`);
    this.database.exec(`
      CREATE TABLE IF NOT EXISTS measurements (
        timestamp INTEGER NOT NULL,
        metric_key TEXT NOT NULL,
        numeric_value REAL,
        text_value TEXT NOT NULL,
        unit TEXT NOT NULL,
        PRIMARY KEY (timestamp, metric_key)
      ) WITHOUT ROWID;
      CREATE INDEX IF NOT EXISTS measurements_by_metric_time ON measurements (metric_key, timestamp);
      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      ) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS fuel_consumption_hourly (
        hour_timestamp INTEGER PRIMARY KEY,
        consumed_kg REAL NOT NULL
      );
      CREATE TABLE IF NOT EXISTS fuel_consumption_quarter_hourly (
        quarter_timestamp INTEGER PRIMARY KEY,
        consumed_kg REAL NOT NULL
      );
      INSERT OR IGNORE INTO fuel_consumption_quarter_hourly (quarter_timestamp, consumed_kg)
      SELECT hour_timestamp, consumed_kg FROM fuel_consumption_hourly;
    `);

    this.insertMeasurement = this.database.prepare(`
      INSERT INTO measurements (timestamp, metric_key, numeric_value, text_value, unit)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(timestamp, metric_key) DO UPDATE SET
        numeric_value = excluded.numeric_value,
        text_value = excluded.text_value,
        unit = excluded.unit
    `);
    this.measurementCount = this.database.prepare('SELECT COUNT(*) AS count FROM measurements');
    this.sampleCount = this.database.prepare('SELECT COUNT(DISTINCT timestamp) AS count FROM measurements');
    this.oldestSamples = this.database.prepare(`
      SELECT timestamp FROM measurements GROUP BY timestamp ORDER BY timestamp LIMIT ?
    `);
    this.deleteThrough = this.database.prepare('DELETE FROM measurements WHERE timestamp <= ?');
    this.historyQuery = this.database.prepare(`
      SELECT timestamp, numeric_value AS value
      FROM measurements
      WHERE metric_key = ? AND numeric_value IS NOT NULL AND timestamp BETWEEN ? AND ?
      ORDER BY timestamp
    `);
    this.getSetting = this.database.prepare('SELECT value FROM settings WHERE key = ?');
    this.setSetting = this.database.prepare(`
      INSERT INTO settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO UPDATE SET value = excluded.value
    `);
    this.addQuarterHourlyFuelConsumption = this.database.prepare(`
      INSERT INTO fuel_consumption_quarter_hourly (quarter_timestamp, consumed_kg) VALUES (?, ?)
      ON CONFLICT(quarter_timestamp) DO UPDATE SET consumed_kg = consumed_kg + excluded.consumed_kg
    `);
    this.fuelConsumptionHistoryQueries = {
      '15min': this.database.prepare(`
        SELECT quarter_timestamp AS timestamp, consumed_kg AS consumedKg
        FROM fuel_consumption_quarter_hourly
        WHERE quarter_timestamp >= ? AND quarter_timestamp < ?
        ORDER BY quarter_timestamp
      `),
    };
    for (const [interval, dateFormat] of Object.entries({ year: '%Y', month: '%Y-%m', day: '%Y-%m-%d' })) {
      this.fuelConsumptionHistoryQueries[interval] = this.database.prepare(`
        SELECT MIN(quarter_timestamp) AS timestamp, SUM(consumed_kg) AS consumedKg
        FROM fuel_consumption_quarter_hourly
        WHERE quarter_timestamp >= ? AND quarter_timestamp < ?
        GROUP BY strftime('${dateFormat}', quarter_timestamp / 1000.0, 'unixepoch', 'localtime')
        ORDER BY timestamp
      `);
    }
    this.fuelConsumptionHistoryQueries.hour = this.database.prepare(`
      SELECT CAST(quarter_timestamp / 3600000 AS INTEGER) * 3600000 AS timestamp, SUM(consumed_kg) AS consumedKg
      FROM fuel_consumption_quarter_hourly
      WHERE quarter_timestamp >= ? AND quarter_timestamp < ?
      GROUP BY CAST(quarter_timestamp / 3600000 AS INTEGER)
      ORDER BY timestamp
    `);
    this.discardOldFuelConsumption = this.database.prepare('DELETE FROM fuel_consumption_quarter_hourly WHERE quarter_timestamp < ?');
    this.fuelConsumptionTotalQuery = this.database.prepare(`
      SELECT COALESCE(SUM(consumed_kg), 0) AS consumedKg
      FROM fuel_consumption_quarter_hourly
      WHERE quarter_timestamp >= ? AND quarter_timestamp < ?
    `);
  }

  append(timestamp, measurements) {
    const records = measurements.filter((measurement) => measurement.available);
    if (!records.length) return;

    for (let attempt = 0; attempt < 4; attempt += 1) {
      try {
        this.database.exec('BEGIN IMMEDIATE');
        for (const measurement of records) {
          this.insertMeasurement.run(
            timestamp,
            measurement.key,
            measurement.numericValue,
            measurement.textValue,
            measurement.unit,
          );
        }
        this.database.exec('COMMIT');
        return;
      } catch (error) {
        try { this.database.exec('ROLLBACK'); } catch {}
        if (!/SQLITE_FULL|database or disk is full/i.test(error.message) || !this.discardOldest()) throw error;
      }
    }

    throw new Error('Das Messwertarchiv konnte trotz Freigabe alter Daten nicht beschrieben werden.');
  }

  discardOldest() {
    const count = Number(this.sampleCount.get().count);
    if (count < 2) return false;

    const deleteCount = Math.max(1, Math.ceil(count * 0.1));
    const oldest = this.oldestSamples.all(deleteCount);
    if (!oldest.length) return false;
    this.deleteThrough.run(oldest.at(-1).timestamp);
    return true;
  }

  history(metricKey, from, to, maxPoints = 1200) {
    const rows = this.historyQuery.all(metricKey, from, to);
    if (rows.length <= maxPoints) return rows;

    const sampled = [];
    const stride = (rows.length - 1) / (maxPoints - 1);
    for (let index = 0; index < maxPoints; index += 1) sampled.push(rows[Math.round(index * stride)]);
    return sampled;
  }

  fuelConsumptionHistory(from, to, interval = '15min') {
    const start = Number(from);
    const end = Number(to);
    const query = this.fuelConsumptionHistoryQueries[interval];
    if (!query || !Number.isFinite(start) || !Number.isFinite(end) || start >= end) return [];
    return query.all(start, end).map((row) => ({
      timestamp: Number(row.timestamp),
      consumedKg: Number(row.consumedKg),
    }));
  }

  fuelConsumptionTotal(from, to) {
    const start = Number(from);
    const end = Number(to);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) return 0;
    return Number(this.fuelConsumptionTotalQuery.get(start, end).consumedKg) || 0;
  }

  getFuelTracking() {
    const readNumber = (key, fallback = 0) => {
      const value = Number(this.getSetting.get(key)?.value);
      return Number.isFinite(value) ? value : fallback;
    };
    const heatingValueKwhPerKg = readNumber('heatingValueKwhPerKg', 4.8);
    const efficiencyPercent = readNumber('boilerEfficiencyPercent', 90);
    const kgPerRunningMinute = readNumber('kgPerRunningMinute');
    const totalRefilledKg = readNumber('pelletsTotalRefilledKg');
    const totalConsumedKg = readNumber('pelletsTotalConsumedKg');
    const stockConfigured = readNumber('pelletsStockConfigured') === 1;
    const ashThresholdKg = readNumber('ashThresholdKg');
    const ashConsumedBaselineKg = readNumber('ashConsumedBaselineKg');
    const ashEmail = this.getSetting.get('ashEmail')?.value || '';
    const ashEmailSent = readNumber('ashEmailSent') === 1;
    const consumedSinceAshKg = Math.max(0, totalConsumedKg - ashConsumedBaselineKg);
    const lastClearedAt = readNumber('ashLastClearedAt') || null;

    return {
      heatingValueKwhPerKg,
      efficiencyPercent,
      kgPerRunningMinute,
      totalRefilledKg,
      totalConsumedKg,
      remainingStockKg: totalRefilledKg > 0 || stockConfigured ? Math.max(0, totalRefilledKg - totalConsumedKg) : null,
      ashThresholdKg: ashThresholdKg > 0 ? ashThresholdKg : null,
      consumedSinceAshKg,
      remainingUntilAshKg: ashThresholdKg > 0 ? Math.max(0, ashThresholdKg - consumedSinceAshKg) : null,
      ashDue: ashThresholdKg > 0 && consumedSinceAshKg >= ashThresholdKg,
      lastClearedAt,
      ashEmail,
      ashEmailSent,
    };
  }

  setFuelParameters({ heatingValueKwhPerKg, efficiencyPercent, kgPerRunningMinute, ashThresholdKg }) {
    this.setSetting.run('heatingValueKwhPerKg', String(heatingValueKwhPerKg));
    this.setSetting.run('boilerEfficiencyPercent', String(efficiencyPercent));
    if (kgPerRunningMinute !== undefined) this.setSetting.run('kgPerRunningMinute', String(kgPerRunningMinute));
    this.setSetting.run('ashThresholdKg', String(ashThresholdKg));
    return this.getFuelTracking();
  }

  addPelletsRefill(amountKg, timestamp = Date.now()) {
    const current = Number(this.getSetting.get('pelletsTotalRefilledKg')?.value) || 0;
    this.setSetting.run('pelletsTotalRefilledKg', String(current + amountKg));
    this.setSetting.run('pelletsLastRefillAt', String(timestamp));
    return this.getFuelTracking();
  }

  setPelletStock(stockKg) {
    const totalConsumedKg = Number(this.getSetting.get('pelletsTotalConsumedKg')?.value) || 0;
    this.setSetting.run('pelletsTotalRefilledKg', String(totalConsumedKg + stockKg));
    this.setSetting.run('pelletsStockConfigured', '1');
    return this.getFuelTracking();
  }

  updateFuelConsumption(burnerRuntimeHours, feedTime, pauseTime, timestamp = Date.now()) {
    const readDuration = (value) => {
      if (value === null || value === undefined || value === '') return null;
      const duration = Number(value);
      return Number.isFinite(duration) && duration >= 0 ? duration : null;
    };
    const feed = readDuration(feedTime);
    const pause = readDuration(pauseTime);
    const dutyCycle = feed === null || pause === null
      ? null
      : feed + pause > 0 ? feed / (feed + pause) : 0;
    const runtime = Number(burnerRuntimeHours);
    if (!Number.isFinite(runtime) || runtime < 0) return { deltaHours: 0, dutyCycle, consumedKg: 0 };

    const previousRuntime = this.getSetting.get('lastBurnerRuntimeHours');
    this.setSetting.run('lastBurnerRuntimeHours', String(runtime));
    if (!previousRuntime) return { deltaHours: 0, dutyCycle, consumedKg: 0 };

    const deltaHours = runtime - Number(previousRuntime.value);
    if (!Number.isFinite(deltaHours) || deltaHours <= 0) return { deltaHours: 0, dutyCycle, consumedKg: 0 };
    if (dutyCycle === null) return { deltaHours, dutyCycle, consumedKg: 0 };

    const fuel = this.getFuelTracking();
    const consumedKg = deltaHours * 60 * dutyCycle * fuel.kgPerRunningMinute;
    if (!Number.isFinite(consumedKg) || consumedKg <= 0) return { deltaHours, dutyCycle, consumedKg: 0 };
    const totalConsumedKg = fuel.totalConsumedKg + consumedKg;
    const timestampValue = Number(timestamp);
    const quarterTimestamp = Math.floor((Number.isFinite(timestampValue) ? timestampValue : Date.now()) / 900000) * 900000;
    this.database.exec('BEGIN IMMEDIATE');
    try {
      this.setSetting.run('pelletsTotalConsumedKg', String(totalConsumedKg));
      this.addQuarterHourlyFuelConsumption.run(quarterTimestamp, consumedKg);
      this.discardOldFuelConsumption.run(quarterTimestamp - FUEL_CONSUMPTION_RETENTION_MS);
      this.database.exec('COMMIT');
    } catch (error) {
      try { this.database.exec('ROLLBACK'); } catch {}
      throw error;
    }
    return { deltaHours, dutyCycle, consumedKg };
  }

  markAshCleared(timestamp = Date.now()) {
    const fuel = this.getFuelTracking();
    this.setSetting.run('ashConsumedBaselineKg', String(fuel.totalConsumedKg));
    this.setSetting.run('ashLastClearedAt', String(timestamp));
    this.setSetting.run('ashEmailSent', '0');
    return this.getFuelTracking();
  }

  setAshReminder({ thresholdKg, email }) {
    const current = this.getFuelTracking();
    const normalizedEmail = email.trim();
    this.setSetting.run('ashThresholdKg', String(thresholdKg));
    this.setSetting.run('ashEmail', normalizedEmail);
    if (current.ashThresholdKg !== thresholdKg || current.ashEmail !== normalizedEmail) {
      this.setSetting.run('ashEmailSent', '0');
    }
    return this.getFuelTracking();
  }

  markAshEmailSent() {
    this.setSetting.run('ashEmailSent', '1');
    return this.getFuelTracking();
  }

  getDeviceSettings(defaults) {
    return {
      url: this.getSetting.get('deviceUrl')?.value || defaults.url,
      username: this.getSetting.get('deviceUsername')?.value || defaults.username,
      password: this.getSetting.get('devicePassword')?.value || defaults.password,
    };
  }

  setDeviceSettings({ url, username, password }) {
    this.setSetting.run('deviceUrl', url);
    this.setSetting.run('deviceUsername', username);
    if (password !== undefined) this.setSetting.run('devicePassword', password);
  }

  get sizeBytes() {
    const result = this.database.prepare('PRAGMA page_count').get();
    return Number(result.page_count) * PAGE_SIZE;
  }

  get rows() {
    return Number(this.measurementCount.get().count);
  }
}

module.exports = MeasurementArchive;