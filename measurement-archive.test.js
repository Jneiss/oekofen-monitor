const assert = require('node:assert/strict');
const test = require('node:test');
const MeasurementArchive = require('./measurement-archive');

function createArchive(kgPerRunningMinute = 0.5) {
  const archive = new MeasurementArchive(':memory:', 1024 * 1024);
  archive.setFuelParameters({
    heatingValueKwhPerKg: 4.8,
    efficiencyPercent: 90,
    kgPerRunningMinute,
    ashThresholdKg: 0,
  });
  return archive;
}

test('berechnet Verbrauch aus Brennerlaufzeit und Einschubanteil', () => {
  const archive = createArchive();
  archive.updateFuelConsumption(1, 2, 8);

  const result = archive.updateFuelConsumption(1.5, 2, 8);

  assert.equal(result.deltaHours, 0.5);
  assert.equal(result.dutyCycle, 0.2);
  assert.equal(result.consumedKg, 3);
  assert.equal(archive.getFuelTracking().totalConsumedKg, 3);
});

test('archiviert Verbrauch in 15-Minuten-Intervallen und kann nach Stunden gruppieren', () => {
  const archive = createArchive();
  const firstHour = new Date(2026, 0, 1, 10).getTime();
  archive.updateFuelConsumption(1, 2, 8, firstHour);
  archive.updateFuelConsumption(1.5, 2, 8, firstHour + 5 * 60 * 1000);
  archive.updateFuelConsumption(1.75, 2, 8, firstHour + 25 * 60 * 1000);
  archive.updateFuelConsumption(2, 2, 8, firstHour + 60 * 60 * 1000);

  assert.deepEqual(archive.fuelConsumptionHistory(firstHour, firstHour + 2 * 60 * 60 * 1000, '15min'), [
    { timestamp: firstHour, consumedKg: 3 },
    { timestamp: firstHour + 15 * 60 * 1000, consumedKg: 1.5 },
    { timestamp: firstHour + 60 * 60 * 1000, consumedKg: 1.5 },
  ]);
  assert.deepEqual(archive.fuelConsumptionHistory(firstHour, firstHour + 2 * 60 * 60 * 1000, 'hour'), [
    { timestamp: firstHour, consumedKg: 4.5 },
    { timestamp: firstHour + 60 * 60 * 1000, consumedKg: 1.5 },
  ]);
  for (const interval of ['day', 'month', 'year']) {
    assert.deepEqual(archive.fuelConsumptionHistory(firstHour, firstHour + 2 * 60 * 60 * 1000, interval), [
      { timestamp: firstHour, consumedKg: 6 },
    ]);
  }
});

test('summiert den Verbrauch nach dem Zeitraum für die Bestandsrückrechnung', () => {
  const archive = createArchive();
  const start = new Date(2026, 0, 1, 10).getTime();
  archive.updateFuelConsumption(1, 2, 8, start);
  archive.updateFuelConsumption(1.5, 2, 8, start + 5 * 60 * 1000);
  archive.updateFuelConsumption(2, 2, 8, start + 60 * 60 * 1000);

  assert.equal(archive.fuelConsumptionTotal(start + 15 * 60 * 1000, start + 2 * 60 * 60 * 1000), 3);
  assert.equal(archive.fuelConsumptionTotal(start, start + 2 * 60 * 60 * 1000), 6);
});

test('manuell gesetzter Bestand ersetzt den Nachfüllsaldo und sinkt mit weiterem Verbrauch', () => {
  const archive = createArchive();
  archive.addPelletsRefill(30);
  archive.updateFuelConsumption(1, 2, 8);
  archive.updateFuelConsumption(1.5, 2, 8);

  const adjusted = archive.setPelletStock(12);
  assert.equal(adjusted.remainingStockKg, 12);

  archive.updateFuelConsumption(2, 2, 8);
  assert.equal(archive.getFuelTracking().remainingStockKg, 9);
});

test('manuell gesetzter Bestand von null wird als gültiger Bestand gespeichert', () => {
  const archive = createArchive();

  assert.equal(archive.setPelletStock(0).remainingStockKg, 0);
});

test('speichert E-Mail-Adresse der Asche-Erinnerung und setzt Versandstatus nach Leerung zurück', () => {
  const archive = createArchive();

  const configured = archive.setAshReminder({ thresholdKg: 20, email: 'heizung@example.com' });
  assert.equal(configured.ashEmail, 'heizung@example.com');
  assert.equal(configured.ashEmailSent, false);

  archive.markAshEmailSent();
  assert.equal(archive.getFuelTracking().ashEmailSent, true);

  const cleared = archive.markAshCleared();
  assert.equal(cleared.ashEmailSent, false);
});

test('Änderung von Schwelle oder Empfänger gibt eine neue Benachrichtigung frei', () => {
  const archive = createArchive();
  archive.setAshReminder({ thresholdKg: 20, email: 'heizung@example.com' });
  archive.markAshEmailSent();

  const changed = archive.setAshReminder({ thresholdKg: 25, email: 'heizung@example.com' });

  assert.equal(changed.ashEmailSent, false);
});

test('setzt Förderung bei Einschubzeit und Pausenzeit 0 auf null', () => {
  const archive = createArchive();
  archive.updateFuelConsumption(1, 2, 8);

  const result = archive.updateFuelConsumption(1.5, 0, 0);

  assert.equal(result.dutyCycle, 0);
  assert.equal(result.consumedKg, 0);
  assert.equal(archive.getFuelTracking().totalConsumedKg, 0);
});

test('schätzt ohne kalibrierte Schneckenförderung keinen Verbrauch', () => {
  const archive = createArchive(0);
  archive.updateFuelConsumption(1, 2, 8);

  const result = archive.updateFuelConsumption(1.5, 2, 8);

  assert.equal(result.dutyCycle, 0.2);
  assert.equal(result.consumedKg, 0);
  assert.equal(archive.getFuelTracking().totalConsumedKg, 0);
});

test('überspringt fehlende Einschubwerte, ohne Laufzeit später doppelt anzurechnen', () => {
  const archive = createArchive();
  archive.updateFuelConsumption(1, 2, 8);
  archive.updateFuelConsumption(1.5, null, null);

  const result = archive.updateFuelConsumption(2, 2, 8);

  assert.equal(result.deltaHours, 0.5);
  assert.equal(result.dutyCycle, 0.2);
  assert.equal(result.consumedKg, 3);
  assert.equal(archive.getFuelTracking().totalConsumedKg, 3);
});