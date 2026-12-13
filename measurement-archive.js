const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const PAGE_SIZE = 4096;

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

  getFuelTracking() {
    const readNumber = (key, fallback = 0) => {
      const value = Number(this.getSetting.get(key)?.value);
      return Number.isFinite(value) ? value : fallback;
    };
    const heatingValueKwhPerKg = readNumber('heatingValueKwhPerKg', 4.8);
    const efficiencyPercent = readNumber('boilerEfficiencyPercent', 90);
    const totalRefilledKg = readNumber('pelletsTotalRefilledKg');
    const totalConsumedKg = readNumber('pelletsTotalConsumedKg');
    const ashThresholdKg = readNumber('ashThresholdKg');
    const ashConsumedBaselineKg = readNumber('ashConsumedBaselineKg');
    const consumedSinceAshKg = Math.max(0, totalConsumedKg - ashConsumedBaselineKg);
    const lastClearedAt = readNumber('ashLastClearedAt') || null;

    return {
      heatingValueKwhPerKg,
      efficiencyPercent,
      totalRefilledKg,
      totalConsumedKg,
      remainingStockKg: totalRefilledKg > 0 ? Math.max(0, totalRefilledKg - totalConsumedKg) : null,
      ashThresholdKg: ashThresholdKg > 0 ? ashThresholdKg : null,
      consumedSinceAshKg,
      remainingUntilAshKg: ashThresholdKg > 0 ? Math.max(0, ashThresholdKg - consumedSinceAshKg) : null,
      ashDue: ashThresholdKg > 0 && consumedSinceAshKg >= ashThresholdKg,
      lastClearedAt,
    };
  }

  setFuelParameters({ heatingValueKwhPerKg, efficiencyPercent, ashThresholdKg }) {
    this.setSetting.run('heatingValueKwhPerKg', String(heatingValueKwhPerKg));
    this.setSetting.run('boilerEfficiencyPercent', String(efficiencyPercent));
    this.setSetting.run('ashThresholdKg', String(ashThresholdKg));
    return this.getFuelTracking();
  }

  addPelletsRefill(amountKg, timestamp = Date.now()) {
    const current = Number(this.getSetting.get('pelletsTotalRefilledKg')?.value) || 0;
    this.setSetting.run('pelletsTotalRefilledKg', String(current + amountKg));
    this.setSetting.run('pelletsLastRefillAt', String(timestamp));
    return this.getFuelTracking();
  }

  updateFuelConsumption(burnerRuntimeHours, nominalPowerKw) {
    const runtime = Number(burnerRuntimeHours);
    const power = Number(nominalPowerKw);
    if (!Number.isFinite(runtime) || runtime < 0) return { deltaHours: 0, consumedKg: 0 };

    const previousRuntime = this.getSetting.get('lastBurnerRuntimeHours');
    this.setSetting.run('lastBurnerRuntimeHours', String(runtime));
    if (!previousRuntime || !Number.isFinite(power) || power <= 0) return { deltaHours: 0, consumedKg: 0 };

    const deltaHours = runtime - Number(previousRuntime.value);
    if (!Number.isFinite(deltaHours) || deltaHours <= 0) return { deltaHours: 0, consumedKg: 0 };
    const fuel = this.getFuelTracking();
    const consumedKg = deltaHours * power / (fuel.heatingValueKwhPerKg * fuel.efficiencyPercent / 100);
    const totalConsumedKg = fuel.totalConsumedKg + consumedKg;
    this.setSetting.run('pelletsTotalConsumedKg', String(totalConsumedKg));
    return { deltaHours, consumedKg };
  }

  markAshCleared(timestamp = Date.now()) {
    const fuel = this.getFuelTracking();
    this.setSetting.run('ashConsumedBaselineKg', String(fuel.totalConsumedKg));
    this.setSetting.run('ashLastClearedAt', String(timestamp));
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