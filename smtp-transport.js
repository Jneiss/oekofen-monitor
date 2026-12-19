const { createMicrosoftTokenProvider } = require('./outlook-oauth');

function createSmtpTransport(nodemailer, env, { fetchImpl, persistRefreshToken } = {}) {
  const host = env.SMTP_HOST?.trim();
  const username = env.SMTP_USER?.trim() || '';
  const password = env.SMTP_PASSWORD || '';
  const from = env.SMTP_FROM?.trim() || username;
  const clientId = env.SMTP_OAUTH_CLIENT_ID?.trim() || '';
  const refreshToken = env.SMTP_OAUTH_REFRESH_TOKEN?.trim() || '';
  const oauthConfigured = Boolean(clientId && refreshToken && username);
  const hasPartialOAuthSettings = Boolean(clientId || refreshToken) && !oauthConfigured;
  const microsoftSmtpHost = ['smtp-mail.outlook.com', 'smtp.office365.com'].includes(host?.toLowerCase());
  const authIncomplete = Boolean(username) !== Boolean(password);

  if (!host || !from || hasPartialOAuthSettings || (microsoftSmtpHost && !oauthConfigured)
    || (!oauthConfigured && authIncomplete)) return null;

  const port = Number(env.SMTP_PORT) || 587;
  const secure = env.SMTP_SECURE === undefined
    ? port === 465
    : /^(true|1|yes)$/i.test(env.SMTP_SECURE);
  const auth = oauthConfigured
    ? { type: 'OAuth2', user: username }
    : username
      ? { user: username, pass: password }
      : undefined;
  const transport = nodemailer.createTransport({ host, port, secure, auth });

  if (oauthConfigured) {
    const getAccessToken = createMicrosoftTokenProvider({
      clientId,
      refreshToken,
      fetchImpl,
      persistRefreshToken,
    });
    transport.set('oauth2_provision_cb', (user, renew, callback) => {
      getAccessToken({ renew }).then(
        ({ accessToken, expires }) => callback(null, accessToken, expires),
        callback,
      );
    });
  }

  return transport;
}

module.exports = createSmtpTransport;