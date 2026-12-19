const assert = require('node:assert/strict');
const test = require('node:test');
const createAshTestEmailSender = require('./ash-test-email');

test('sendet eine Testnachricht an die angegebene Adresse', async () => {
  const messages = [];
  const sendTestEmail = createAshTestEmailSender(async (message) => messages.push(message));

  assert.deepEqual(await sendTestEmail('  heizung@example.com  '), { sent: true, to: 'heizung@example.com' });
  assert.equal(messages.length, 1);
  assert.equal(messages[0].to, 'heizung@example.com');
  assert.match(messages[0].subject, /Test/);
  assert.match(messages[0].text, /Test-E-Mail/);
});

test('sendet bei ungültiger Adresse oder fehlender SMTP-Konfiguration keine Nachricht', async () => {
  let attempts = 0;
  const sendTestEmail = createAshTestEmailSender(async () => { attempts += 1; });

  await assert.rejects(sendTestEmail('ungültig'), /gültige E-Mail-Adresse/);
  await assert.rejects(createAshTestEmailSender(null)('heizung@example.com'), /SMTP-Versand ist nicht konfiguriert/);
  assert.equal(attempts, 0);
});