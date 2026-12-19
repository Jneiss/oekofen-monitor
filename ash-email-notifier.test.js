const assert = require('node:assert/strict');
const test = require('node:test');
const createAshEmailNotifier = require('./ash-email-notifier');
const MeasurementArchive = require('./measurement-archive');

function createDueArchive() {
  const archive = new MeasurementArchive(':memory:', 1024 * 1024);
  archive.setFuelParameters({
    heatingValueKwhPerKg: 4.8,
    efficiencyPercent: 90,
    kgPerRunningMinute: 0.5,
    ashThresholdKg: 0,
  });
  archive.setAshReminder({ thresholdKg: 5, email: 'heizung@example.com' });
  archive.updateFuelConsumption(1, 2, 8);
  archive.updateFuelConsumption(2, 2, 8);
  return archive;
}

test('sendet bei erreichter Schwelle genau eine E-Mail bis zur nächsten Leerung', async () => {
  const archive = createDueArchive();
  const messages = [];
  const notify = createAshEmailNotifier({ archive, sendMail: async (message) => messages.push(message) });

  assert.deepEqual(await notify(), { sent: true });
  assert.deepEqual(await notify(), { sent: false });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, 'heizung@example.com');
  assert.match(messages[0].text, /Schwelle: 5 kg/);
  assert.equal(archive.getFuelTracking().ashEmailSent, true);

  archive.markAshCleared();
  archive.updateFuelConsumption(2, 2, 8);
  archive.updateFuelConsumption(3, 2, 8);
  assert.deepEqual(await notify(), { sent: true });
  assert.equal(messages.length, 2);
});

test('versucht nach einem SMTP-Fehler beim nächsten Aufruf erneut zu senden', async () => {
  const archive = createDueArchive();
  let attempts = 0;
  const notify = createAshEmailNotifier({
    archive,
    sendMail: async () => {
      attempts += 1;
      if (attempts === 1) throw new Error('SMTP nicht erreichbar');
    },
  });

  assert.match((await notify()).error.message, /SMTP nicht erreichbar/);
  assert.equal(archive.getFuelTracking().ashEmailSent, false);
  assert.deepEqual(await notify(), { sent: true });
  assert.equal(attempts, 2);
});