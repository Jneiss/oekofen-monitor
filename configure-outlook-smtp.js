const fs = require('node:fs');
const path = require('node:path');
const readline = require('node:readline/promises');
const { stdin, stdout } = require('node:process');
const { updateEnvFileValue } = require('./outlook-oauth');

const envPath = path.join(__dirname, '.env');
const exampleEnvPath = path.join(__dirname, '.env.example');
const oauthBaseUrl = 'https://login.microsoftonline.com/consumers/oauth2/v2.0';
const scope = 'https://outlook.office.com/SMTP.Send offline_access';

function readEnvValue(filePath, key) {
  if (!fs.existsSync(filePath)) return '';
  const line = fs.readFileSync(filePath, 'utf8').split(/\r?\n/)
    .find((entry) => new RegExp(`^\\s*${key}\\s*=`).test(entry));
  return line?.slice(line.indexOf('=') + 1).trim() || '';
}

async function postForm(url, parameters) {
  return fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(parameters),
  });
}

function wait(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function configureOutlookSmtp() {
  if (!fs.existsSync(envPath)) fs.copyFileSync(exampleEnvPath, envPath);

  const terminal = readline.createInterface({ input: stdin, output: stdout });
  try {
    let clientId = process.env.SMTP_OAUTH_CLIENT_ID || readEnvValue(envPath, 'SMTP_OAUTH_CLIENT_ID');
    if (!clientId) clientId = (await terminal.question('Microsoft-App (Client)-ID: ')).trim();
    if (!clientId) throw new Error('Die Client-ID darf nicht leer sein.');
    updateEnvFileValue(envPath, 'SMTP_OAUTH_CLIENT_ID', clientId);

    console.log('Fordere eine Microsoft-Geräteanmeldung an …');
    const deviceResponse = await postForm(`${oauthBaseUrl}/devicecode`, { client_id: clientId, scope });
    const deviceInfo = await deviceResponse.json();
    if (!deviceResponse.ok || !deviceInfo.device_code || !deviceInfo.user_code) {
      throw new Error(`Microsoft-Geräteanmeldung fehlgeschlagen (${deviceInfo.error || deviceResponse.status}).`);
    }

    console.log(`Öffne ${deviceInfo.verification_uri} und gib dort diesen Code ein: ${deviceInfo.user_code}`);
    let interval = Math.max(5, Number(deviceInfo.interval) || 5);
    const deadline = Date.now() + Number(deviceInfo.expires_in || 900) * 1000;
    while (Date.now() < deadline) {
      await wait(interval * 1000);
      const tokenResponse = await postForm(`${oauthBaseUrl}/token`, {
        client_id: clientId,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
        device_code: deviceInfo.device_code,
      });
      const tokenInfo = await tokenResponse.json();
      if (tokenResponse.ok) {
        if (!tokenInfo.refresh_token) {
          throw new Error('Microsoft hat kein Refresh-Token geliefert. Prüfe, ob die Berechtigung offline_access erteilt wurde.');
        }
        updateEnvFileValue(envPath, 'SMTP_OAUTH_REFRESH_TOKEN', tokenInfo.refresh_token);
        console.log('Outlook-SMTP ist eingerichtet. Das Refresh-Token wurde lokal in .env gespeichert.');
        return;
      }
      if (tokenInfo.error === 'authorization_pending') continue;
      if (tokenInfo.error === 'slow_down') {
        interval += 5;
        continue;
      }
      throw new Error(`Microsoft-Anmeldung fehlgeschlagen (${tokenInfo.error || tokenResponse.status}).`);
    }

    throw new Error('Der Gerätecode ist abgelaufen. Starte die Einrichtung erneut.');
  } finally {
    terminal.close();
  }
}

configureOutlookSmtp().catch((error) => {
  console.error(error.message || 'Outlook-SMTP konnte nicht eingerichtet werden.');
  process.exitCode = 1;
});