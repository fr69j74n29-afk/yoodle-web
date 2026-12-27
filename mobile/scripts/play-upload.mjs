// Upload a signed .aab to a Google Play track (android-play.yml). No third-party packages: Node's own crypto signs the
// service-account token, and the Google Play Developer API is called directly.
//
// Usage: node scripts/play-upload.mjs <file.aab> [track] [status]
//   track:  internal (default) | alpha | beta | production
//   status: completed (default) | draft  (draft = uploaded but not rolled out; you press the button in Play Console)
// Env: PLAY_SERVICE_ACCOUNT_JSON (the whole JSON key of a service account invited in Play Console with
//      "Release apps to testing tracks"; "Release to production" too if you ever use the production track).
// The repo is public, so logs are public: this script never prints the key or the token.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const PACKAGE = 'ca.yoodle.app';
const [file, track = 'internal', status = 'completed'] = process.argv.slice(2);
if (!file) { console.error('usage: play-upload.mjs <file.aab> [track] [status]'); process.exit(2); }
const sa = JSON.parse(process.env.PLAY_SERVICE_ACCOUNT_JSON || '{}');
if (!sa.client_email || !sa.private_key) { console.error('PLAY_SERVICE_ACCOUNT_JSON is missing or not a service-account key'); process.exit(2); }

const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function token() {
  const t = Math.floor(Date.now() / 1000);
  const unsigned = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' + b64url(JSON.stringify({
    iss: sa.client_email, scope: 'https://www.googleapis.com/auth/androidpublisher',
    aud: 'https://oauth2.googleapis.com/token', iat: t, exp: t + 3600 }));
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + b64url(sig) }) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`Google token ${r.status}: ${j.error || ''} ${j.error_description || ''}`);
  return j.access_token;
}

const API = `https://androidpublisher.googleapis.com/androidpublisher/v3/applications/${PACKAGE}`;
const UPLOAD = `https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/${PACKAGE}`;
async function call(tok, url, opts = {}) {
  const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${tok}`, ...(opts.headers || {}) } });
  const text = await r.text();
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${url.replace(/^https:\/\/[^/]+/, '')} → ${r.status}: ${text.slice(0, 500)}`);
  return text ? JSON.parse(text) : {};
}

const tok = await token();
const edit = await call(tok, `${API}/edits`, { method: 'POST' });
const bundle = await call(tok, `${UPLOAD}/edits/${edit.id}/bundles?uploadType=media`, {
  method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: readFileSync(file) });
console.log(`Uploaded versionCode ${bundle.versionCode}`);
try {
  await call(tok, `${API}/edits/${edit.id}/tracks/${track}`, {
    method: 'PUT', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ track, releases: [{ versionCodes: [String(bundle.versionCode)], status }] }) });
  await call(tok, `${API}/edits/${edit.id}:commit`, { method: 'POST' });
} catch (e) {
  // Google's answer while the app has never been rolled out to any track ("draft app")
  if (/draft app/i.test(e.message)) console.error('Google only takes draft releases until the first release is rolled out: '
    + 'roll out the hand-uploaded build in Play Console (Test and release → Internal testing), or run this with status draft.');
  throw e;
}
console.log(`Committed to the ${track} track (${status}).`);
