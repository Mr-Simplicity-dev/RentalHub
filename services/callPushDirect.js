// Direct call push: FCM v1 (Android) + APNs VoIP (iOS), config-gated.
// Env: FCM_SERVICE_ACCOUNT_JSON (service-account JSON string) or
// FCM_PROJECT_ID+FCM_CLIENT_EMAIL+FCM_PRIVATE_KEY;
// APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY (.p8 PEM), APNS_BUNDLE_ID,
// APNS_ENV=production|sandbox. Unconfigured => {sent:0,skipped:true}, caller
// falls back to Expo.
const crypto = require('crypto');
const http2 = require('http2');
const axios = require('../config/utils/ssrfGuard');
const logger = require('../config/utils/logger');
let fcmToken = null, fcmExpiry = 0, apnsJwt = null, apnsJwtAt = 0;
const b64url = (input) => Buffer.from(input).toString('base64url');
function fcmCreds() {
  try {
    if (process.env.FCM_SERVICE_ACCOUNT_JSON) { const j = JSON.parse(process.env.FCM_SERVICE_ACCOUNT_JSON); return { project: j.project_id, email: j.client_email, key: j.private_key }; }
  } catch { return null; }
  const { FCM_PROJECT_ID: project, FCM_CLIENT_EMAIL: email, FCM_PRIVATE_KEY: key } = process.env;
  return project && email && key ? { project, email, key: key.replace(/\\n/g, '\n') } : null;
}
async function getFcmAccessToken() {
  if (fcmToken && Date.now() < fcmExpiry) return fcmToken;
  const creds = fcmCreds(); if (!creds) return null;
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({ iss: creds.email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }))}`;
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(creds.key, 'base64url');
  const res = await axios.post('https://oauth2.googleapis.com/token', new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${sig}` }), { timeout: 10000 });
  fcmToken = res.data.access_token; fcmExpiry = Date.now() + (res.data.expires_in - 60) * 1000;
  return fcmToken;
}
async function sendFcmCall(token, data, ttl) {
  const creds = fcmCreds(); const access = await getFcmAccessToken();
  if (!creds || !access) return { sent: 0, skipped: true };
  const stringData = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, String(v ?? '')]));
  try {
    await axios.post(`https://fcm.googleapis.com/v1/projects/${creds.project}/messages:send`, {
      message: { token, data: stringData, android: { priority: 'HIGH', ttl: `${Math.max(0, Math.min(45, ttl || 45))}s`, collapse_key: `call-${data.callId}`, direct_boot_ok: true } },
    }, { headers: { Authorization: `Bearer ${access}` }, timeout: 10000 });
    return { sent: 1 };
  } catch (e) { logger.error('FCM call push failed:', e.response?.data?.error?.status || e.message); return { sent: 0, error: e.message }; }
}
function getApnsJwt() {
  const { APNS_KEY_ID, APNS_TEAM_ID, APNS_PRIVATE_KEY } = process.env;
  if (!APNS_KEY_ID || !APNS_TEAM_ID || !APNS_PRIVATE_KEY) return null;
  if (apnsJwt && Date.now() - apnsJwtAt < 50 * 60 * 1000) return apnsJwt;
  const unsigned = `${b64url(JSON.stringify({ alg: 'ES256', kid: APNS_KEY_ID }))}.${b64url(JSON.stringify({ iss: APNS_TEAM_ID, iat: Math.floor(Date.now() / 1000) }))}`;
  const sig = crypto.createSign('SHA256').update(unsigned).sign({ key: APNS_PRIVATE_KEY.replace(/\\n/g, '\n'), dsaEncoding: 'ieee-p1363' }, 'base64url');
  apnsJwt = `${unsigned}.${sig}`; apnsJwtAt = Date.now(); return apnsJwt;
}
function sendApnsVoip(token, data, ttl) {
  const jwt = getApnsJwt(); const bundle = process.env.APNS_BUNDLE_ID || 'com.rentalhubng';
  if (!jwt) return Promise.resolve({ sent: 0, skipped: true });
  const host = process.env.APNS_ENV === 'sandbox' ? 'https://api.sandbox.push.apple.com' : 'https://api.push.apple.com';
  return new Promise((resolve) => {
    const client = http2.connect(host);
    client.on('error', (e) => { logger.error('APNs VoIP failed:', e.message); resolve({ sent: 0, error: e.message }); });
    const req = client.request({ ':method': 'POST', ':path': `/3/device/${token}`, authorization: `bearer ${jwt}`, 'apns-topic': `${bundle}.voip`, 'apns-push-type': 'voip', 'apns-priority': '10', 'apns-expiration': String(Math.floor(Date.now() / 1000) + Math.max(0, Math.min(45, ttl || 45))), 'apns-collapse-id': `call-${data.callId}`.slice(0, 64) });
    let status = 0; req.on('response', (h) => { status = h[':status']; });
    req.on('end', () => { client.close(); resolve(status === 200 ? { sent: 1 } : { sent: 0, error: `APNs ${status}` }); });
    req.end(JSON.stringify(data));
  });
}
module.exports = { sendFcmCall, sendApnsVoip, fcmConfigured: () => !!fcmCreds(), apnsConfigured: () => !!getApnsJwt() };
