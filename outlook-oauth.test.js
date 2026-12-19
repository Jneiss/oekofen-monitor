const assert = require('node:assert/strict');
const test = require('node:test');
const { createMicrosoftTokenProvider } = require('./outlook-oauth');
const createSmtpTransport = require('./smtp-transport');

test('holt ein Outlook-SMTP-Token mit Refresh-Token und speichert eine Rotation', async () => {
  const requests = [];
  const persistedTokens = [];
  const tokenProvider = createMicrosoftTokenProvider({
    clientId: 'client-id',
    refreshToken: 'refresh-old',
    now: () => 1000,
    fetchImpl: async (url, options) => {
      requests.push({ url, body: options.body });
      return {
        ok: true,
        json: async () => ({ access_token: 'access-token', expires_in: 3600, refresh_token: 'refresh-new' }),
      };
    },
    persistRefreshToken: async (refreshToken) => persistedTokens.push(refreshToken),
  });

  assert.deepEqual(await tokenProvider(), { accessToken: 'access-token', expires: 3601000 });
  assert.deepEqual(await tokenProvider(), { accessToken: 'access-token', expires: 3601000 });
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token');
  assert.equal(requests[0].body.get('client_id'), 'client-id');
  assert.equal(requests[0].body.get('refresh_token'), 'refresh-old');
  assert.equal(requests[0].body.get('scope'), 'https://outlook.office.com/SMTP.Send offline_access');
  assert.deepEqual(persistedTokens, ['refresh-new']);
});

test('verwirft Outlook-Passwort-Login, solange OAuth2 nicht vollständig eingerichtet ist', () => {
  const transportOptions = [];
  const fakeNodemailer = { createTransport: (options) => {
    transportOptions.push(options);
    return { set() {} };
  } };

  const outlookPasswordTransport = createSmtpTransport(fakeNodemailer, {
    SMTP_HOST: 'smtp-mail.outlook.com',
    SMTP_USER: 'josefsoekofen@outlook.com',
    SMTP_PASSWORD: 'password',
    SMTP_FROM: 'josefsoekofen@outlook.com',
  });
  const incompleteOAuthTransport = createSmtpTransport(fakeNodemailer, {
    SMTP_HOST: 'smtp-mail.outlook.com',
    SMTP_USER: 'josefsoekofen@outlook.com',
    SMTP_PASSWORD: 'password',
    SMTP_OAUTH_CLIENT_ID: 'client-id',
    SMTP_FROM: 'josefsoekofen@outlook.com',
  });

  assert.equal(outlookPasswordTransport, null);
  assert.equal(incompleteOAuthTransport, null);
  assert.equal(transportOptions.length, 0);
});

test('verwendet OAuth2 für Outlook und behält Passwortauthentifizierung für andere SMTP-Anbieter', () => {
  const created = [];
  const fakeNodemailer = { createTransport: (options) => {
    const transport = { set: (name, callback) => { transport.provision = { name, callback }; } };
    created.push({ options, transport });
    return transport;
  } };
  const oauthTransport = createSmtpTransport(fakeNodemailer, {
    SMTP_HOST: 'smtp-mail.outlook.com',
    SMTP_USER: 'josefsoekofen@outlook.com',
    SMTP_FROM: 'josefsoekofen@outlook.com',
    SMTP_OAUTH_CLIENT_ID: 'client-id',
    SMTP_OAUTH_REFRESH_TOKEN: 'refresh-token',
  });
  const passwordTransport = createSmtpTransport(fakeNodemailer, {
    SMTP_HOST: 'smtp.example.com',
    SMTP_USER: 'heizung@example.com',
    SMTP_PASSWORD: 'password',
    SMTP_FROM: 'heizung@example.com',
  });

  assert.equal(oauthTransport, created[0].transport);
  assert.deepEqual(created[0].options.auth, { type: 'OAuth2', user: 'josefsoekofen@outlook.com' });
  assert.equal(created[0].transport.provision.name, 'oauth2_provision_cb');
  assert.equal(passwordTransport, created[1].transport);
  assert.deepEqual(created[1].options.auth, { user: 'heizung@example.com', pass: 'password' });
});