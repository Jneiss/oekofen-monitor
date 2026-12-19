const fs = require('node:fs');

const tokenUrl = 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token';
const smtpScope = 'https://outlook.office.com/SMTP.Send offline_access';

function createMicrosoftTokenProvider({
  clientId,
  refreshToken,
  fetchImpl = globalThis.fetch,
  now = Date.now,
  persistRefreshToken = async () => {},
}) {
  let currentRefreshToken = refreshToken;
  let cachedToken = null;
  let pendingRequest = null;

  return async function getAccessToken({ renew = false } = {}) {
    if (!renew && cachedToken && cachedToken.expires > now() + 60000) return cachedToken;
    if (pendingRequest) return pendingRequest;

    pendingRequest = (async () => {
      const body = new URLSearchParams({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: currentRefreshToken,
        scope: smtpScope,
      });
      const response = await fetchImpl(tokenUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body,
      });
      const result = await response.json();
      if (!response.ok || !result.access_token) {
        throw new Error(`Microsoft OAuth2-Token konnte nicht erneuert werden (${result.error || response.status}).`);
      }

      if (result.refresh_token && result.refresh_token !== currentRefreshToken) {
        await persistRefreshToken(result.refresh_token);
        currentRefreshToken = result.refresh_token;
      }

      cachedToken = {
        accessToken: result.access_token,
        expires: now() + Math.max(0, Number(result.expires_in) || 3600) * 1000,
      };
      return cachedToken;
    })();

    try {
      return await pendingRequest;
    } finally {
      pendingRequest = null;
    }
  };
}

function updateEnvFileValue(filePath, key, value) {
  const contents = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
  const newline = contents.includes('\r\n') ? '\r\n' : '\n';
  const hasTrailingNewline = /\r?\n$/.test(contents);
  const lines = contents.split(/\r?\n/);
  if (hasTrailingNewline) lines.pop();

  const setting = `${key}=${value}`;
  const settingIndex = lines.findIndex((line) => new RegExp(`^\\s*${key}\\s*=`).test(line));
  if (settingIndex >= 0) lines[settingIndex] = setting;
  else lines.push(setting);

  const updatedContents = lines.join(newline) + (hasTrailingNewline || contents.length === 0 ? newline : '');
  fs.writeFileSync(filePath, updatedContents, { mode: 0o600 });
}

module.exports = { createMicrosoftTokenProvider, updateEnvFileValue };