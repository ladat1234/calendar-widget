const { app, shell, safeStorage } = require('electron');
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const SCOPES = ['https://www.googleapis.com/auth/calendar.events', 'https://www.googleapis.com/auth/calendar.readonly'];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

class AuthError extends Error {
  constructor(message, code) { super(message); this.code = code; }
}

const userFile = (name) => path.join(app.getPath('userData'), name);
const b64url = (buf) => buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function parseClient(json) {
  const c = json && (json.installed || json.web);
  return c && c.client_id && c.client_secret ? c : null;
}
// The distributor's OAuth client ships inside the app (assets/google-client.json), so end users
// only approve access in the browser. A file picked in the widget (userData/credentials.json) overrides it.
const BUNDLED_CLIENT = path.join(__dirname, '..', 'assets', 'google-client.json');
function readCredentials() {
  for (const file of [userFile('credentials.json'), BUNDLED_CLIENT]) {
    try {
      const c = parseClient(JSON.parse(fs.readFileSync(file, 'utf8')));
      if (c) return c;
    } catch { /* try the next location */ }
  }
  return null;
}
const hasCredentials = () => !!readCredentials();
function importCredentials(srcPath) {
  let json;
  try { json = JSON.parse(fs.readFileSync(srcPath, 'utf8')); } catch { throw new Error('לא הצלחתי לקרוא את הקובץ כ-JSON'); }
  if (!parseClient(json)) throw new Error('זה לא קובץ OAuth client של גוגל (צריך סוג "Desktop app")');
  fs.mkdirSync(app.getPath('userData'), { recursive: true });
  fs.writeFileSync(userFile('credentials.json'), JSON.stringify(json));
}

let token;
function loadToken() {
  if (token !== undefined) return token;
  try { token = JSON.parse(safeStorage.decryptString(fs.readFileSync(userFile('token.bin')))); } catch { token = null; }
  return token;
}
function saveToken(t) {
  token = t;
  fs.writeFileSync(userFile('token.bin'), safeStorage.encryptString(JSON.stringify(t)));
}
function clearToken() {
  token = null;
  try { fs.unlinkSync(userFile('token.bin')); } catch { /* already gone */ }
}
const isLoggedIn = () => !!(loadToken() && loadToken().refresh_token);

async function postToken(params) {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error_description || data.error || `token HTTP ${res.status}`);
    err.oauthError = data.error;
    throw err;
  }
  return data;
}

const resultPage = (ok) => `<!doctype html><html dir="rtl" lang="he"><meta charset="utf-8"><body style="font-family:Segoe UI,sans-serif;text-align:center;padding:60px">
<h2>${ok ? 'ההתחברות הצליחה ✓' : 'ההתחברות נכשלה'}</h2><p>אפשר לסגור את החלון ולחזור לווידג'ט.</p></body></html>`;

function login() {
  const creds = readCredentials();
  if (!creds) return Promise.reject(new AuthError('חסר קובץ הרשאות', 'needsSetup'));
  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash('sha256').update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));
  return new Promise((resolve, reject) => {
    let redirectUri;
    let timer;
    const server = http.createServer(async (req, res) => {
      const url = new URL(req.url, 'http://127.0.0.1');
      if (url.pathname !== '/') { res.writeHead(404); res.end(); return; }
      const code = url.searchParams.get('code');
      const ok = !!code && url.searchParams.get('state') === state;
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end(resultPage(ok));
      clearTimeout(timer);
      server.close();
      if (!ok) return reject(new Error(url.searchParams.get('error') || 'state mismatch'));
      try {
        const t = await postToken({
          code, client_id: creds.client_id, client_secret: creds.client_secret,
          code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: redirectUri,
        });
        saveToken({ access_token: t.access_token, refresh_token: t.refresh_token, expiry: Date.now() + t.expires_in * 1000 });
        resolve();
      } catch (e) { reject(e); }
    });
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      redirectUri = `http://127.0.0.1:${server.address().port}`;
      const params = new URLSearchParams({
        client_id: creds.client_id, redirect_uri: redirectUri, response_type: 'code', scope: SCOPES.join(' '),
        code_challenge: challenge, code_challenge_method: 'S256', state, access_type: 'offline', prompt: 'consent',
      });
      shell.openExternal(`https://accounts.google.com/o/oauth2/v2/auth?${params}`);
      timer = setTimeout(() => { server.close(); reject(new Error('תם הזמן להתחברות')); }, 5 * 60 * 1000);
    });
  });
}

async function getAccessToken(force = false) {
  const creds = readCredentials();
  if (!creds) throw new AuthError('חסר קובץ הרשאות', 'needsSetup');
  const t = loadToken();
  if (!t || !t.refresh_token) throw new AuthError('לא מחובר', 'needsAuth');
  if (!force && t.access_token && t.expiry - 60000 > Date.now()) return t.access_token;
  try {
    const r = await postToken({ client_id: creds.client_id, client_secret: creds.client_secret, refresh_token: t.refresh_token, grant_type: 'refresh_token' });
    saveToken({ ...t, access_token: r.access_token, expiry: Date.now() + r.expires_in * 1000 });
    return r.access_token;
  } catch (e) {
    if (['invalid_grant', 'invalid_client', 'unauthorized_client'].includes(e.oauthError)) {
      clearToken();
      throw new AuthError('ההתחברות פגה, צריך להתחבר מחדש', 'needsAuth');
    }
    throw e;
  }
}

async function logout() {
  const t = loadToken();
  clearToken();
  if (t && t.refresh_token) {
    fetch('https://oauth2.googleapis.com/revoke', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: t.refresh_token }),
    }).catch(() => {});
  }
}

module.exports = { AuthError, hasCredentials, importCredentials, isLoggedIn, login, logout, getAccessToken };
