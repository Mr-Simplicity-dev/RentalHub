const axios = require('./ssrfGuard');
const { randomUUID } = require('node:crypto');
const db = require('../middleware/database');
const logger = require('./logger');

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';
const EXPO_TOKEN_PATTERN = /^(ExponentPushToken|ExpoPushToken)\[[A-Za-z0-9_-]+\]$/;
let schemaReady = false;

const ensurePushSchema = async () => {
  if (schemaReady) return;

  await db.query(`
    CREATE TABLE IF NOT EXISTS push_device_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expo_push_token VARCHAR(255) NOT NULL UNIQUE,
      platform VARCHAR(20) NOT NULL,
      device_id VARCHAR(255),
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_push_device_tokens_user
      ON push_device_tokens(user_id, enabled);
  `);
  await db.query(`
    ALTER TABLE push_device_tokens
      ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64),
      ADD COLUMN IF NOT EXISTS user_agent TEXT,
      ADD COLUMN IF NOT EXISTS installation_id UUID,
      ADD COLUMN IF NOT EXISTS fcm_token TEXT,
      ADD COLUMN IF NOT EXISTS voip_token TEXT;
  `);
  schemaReady = true;
};

const isExpoPushToken = (token) => {
  const normalized = String(token || '').trim();
  return normalized.length <= 255 && EXPO_TOKEN_PATTERN.test(normalized);
};

const registerDevice = async ({ userId, token, platform, deviceId = null, ipAddress = null, userAgent = null, installationId = null, fcmToken = null, voipToken = null }) => {
  await ensurePushSchema();
  const resolvedInstallationId = typeof installationId === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(installationId) ? installationId : randomUUID();
  const normalizedToken = String(token || '').trim();
  const normalizedIp = String(ipAddress || '').trim().replace(/^::ffff:/, '').slice(0, 64) || null;
  const normalizedUserAgent = String(userAgent || '').trim().slice(0, 500) || null;
  if (!isExpoPushToken(normalizedToken)) {
    const error = new Error('Invalid Expo push token');
    error.statusCode = 400;
    throw error;
  }

  const normalizedPlatform = String(platform || '').toLowerCase();
  if (!['android', 'ios'].includes(normalizedPlatform)) {
    const error = new Error('Platform must be android or ios');
    error.statusCode = 400;
    throw error;
  }

  const result = await db.query(
    `INSERT INTO push_device_tokens (
       user_id, expo_push_token, platform, device_id, ip_address, user_agent, installation_id, enabled, last_seen_at, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, NOW(), NOW())
     ON CONFLICT (expo_push_token) DO UPDATE SET
       user_id = EXCLUDED.user_id,
       platform = EXCLUDED.platform,
       device_id = EXCLUDED.device_id,
       ip_address = COALESCE(EXCLUDED.ip_address, push_device_tokens.ip_address),
       installation_id = COALESCE(push_device_tokens.installation_id, EXCLUDED.installation_id),
       user_agent = EXCLUDED.user_agent,
       enabled = TRUE,
       last_seen_at = NOW(),
       updated_at = NOW()
     RETURNING id, platform, device_id, ip_address, user_agent, last_seen_at, installation_id`,
    [
      userId,
      normalizedToken,
      normalizedPlatform,
      deviceId ? String(deviceId).slice(0, 255) : null,
      normalizedIp,
      normalizedUserAgent,
      resolvedInstallationId,
    ]
  );
  if (fcmToken || voipToken) {
    await db.query('UPDATE push_device_tokens SET fcm_token=COALESCE($2,fcm_token), voip_token=COALESCE($3,voip_token) WHERE id=$1',
      [result.rows[0].id, fcmToken ? String(fcmToken).slice(0, 512) : null, voipToken ? String(voipToken).slice(0, 512) : null]);
  }
  return result.rows[0];
};

const unregisterDevice = async ({ userId, token }) => {
  await ensurePushSchema();
  await db.query(
    `UPDATE push_device_tokens
     SET enabled = FALSE, updated_at = NOW()
     WHERE user_id = $1 AND expo_push_token = $2`,
    [userId, String(token || '').trim()]
  );
};

const sendPushToUser = async (userId, notification = {}, { q = db } = {}) => {
  if (q === db) await ensurePushSchema();
  const tokenResult = await q.query(
    `SELECT expo_push_token, platform, device_id, fcm_token, voip_token
     FROM push_device_tokens
     WHERE user_id = $1 AND enabled = TRUE`,
    [userId]
  );
  if (!tokenResult.rows.length) return { sent: 0 };
  let directSent = 0;
  if (notification.data?.type === 'incoming_call') {
    try {
      const direct = require('../../services/callPushDirect');
      for (const row of tokenResult.rows) {
        const data = { ...(notification.data || {}), receiverId: Number(userId) };
        if (row.platform === 'android' && row.fcm_token) directSent += (await direct.sendFcmCall(row.fcm_token, data, notification.ttl)).sent || 0;
        if (row.platform === 'ios' && row.voip_token) directSent += (await direct.sendApnsVoip(row.voip_token, data, notification.ttl)).sent || 0;
      }
    } catch (error) { logger.error('Direct call push failed:', error.message); }
    if (directSent > 0) return { sent: directSent, direct: true };
  }

  const messages = tokenResult.rows.filter(row => !notification.nativeCallOnly || (row.platform === 'android' && row.device_id?.endsWith(':incoming-v1'))).map(({ expo_push_token: to, platform, device_id }) => ({
    to,
    ...((notification.dataOnly || (platform === 'android' && device_id?.endsWith(':incoming-v1') && notification.data?.type === 'incoming_call')) ? {} : { sound: notification.sound === null ? null : (notification.sound || 'default'), title: String(notification.title || 'Amana RentalHub NG').slice(0,255), body: String(notification.body || '').slice(0,1000), channelId: platform === 'android' && device_id?.endsWith(':incoming-v1') && notification.channelId === 'general' ? 'activity-v2' : notification.channelId || 'messages' }),
    ...(Number.isInteger(notification.ttl) ? { ttl: Math.max(0, Math.min(45, notification.ttl)) } : {}),
    data: { ...(notification.data || {}), receiverId: Number(userId) },
    priority: 'high',
    ...(notification.badge !== undefined ? { badge: Number(notification.badge || 0) } : {}),
  }));

  if (!messages.length) return { sent: 0 };
  try {
    const response = await axios.post(EXPO_PUSH_URL, messages, {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      timeout: 12000,
    });
    const tickets = Array.isArray(response.data?.data)
      ? response.data.data
      : [response.data?.data].filter(Boolean);
    const invalidTokens = tickets
      .map((ticket, index) =>
        ticket?.details?.error === 'DeviceNotRegistered'
          ? messages[index]?.to
          : null
      )
      .filter(Boolean);

    if (invalidTokens.length) {
      await q.query(
        `UPDATE push_device_tokens
         SET enabled = FALSE, updated_at = NOW()
         WHERE expo_push_token = ANY($1::text[])`,
        [invalidTokens]
      );
    }
    const accepted = tickets.filter(ticket => ticket?.status === 'ok').length;
    const rejected = tickets.filter(ticket => ticket?.status === 'error').map(ticket => ticket.details?.error || 'provider-rejected');
    return { sent: accepted, invalid: invalidTokens.length, ...(rejected.length ? { error: [...new Set(rejected)].join(', ') } : {}) };
  } catch (error) {
    logger.error('Expo push delivery failed:', error.message);
    return { sent: 0, error: error.message };
  }
};

const sendExpoMessages = async (messages) => {
  if (!messages.length) return { sent: 0, invalid: 0 };

  try {
    const response = await axios.post(EXPO_PUSH_URL, messages, {
      headers: {
        Accept: 'application/json',
        'Accept-Encoding': 'gzip, deflate',
        'Content-Type': 'application/json',
      },
      timeout: 12000,
    });
    const tickets = Array.isArray(response.data?.data)
      ? response.data.data
      : [response.data?.data].filter(Boolean);
    const invalidTokens = tickets
      .map((ticket, index) =>
        ticket?.details?.error === 'DeviceNotRegistered'
          ? messages[index]?.to
          : null
      )
      .filter(Boolean);

    if (invalidTokens.length) {
      await db.query(
        `UPDATE push_device_tokens
         SET enabled = FALSE, updated_at = NOW()
         WHERE expo_push_token = ANY($1::text[])`,
        [invalidTokens]
      );
    }
    const accepted = tickets.filter(ticket => ticket?.status === 'ok').length;
    const rejected = tickets.filter(ticket => ticket?.status === 'error').map(ticket => ticket.details?.error || 'provider-rejected');
    return { sent: accepted, invalid: invalidTokens.length, ...(rejected.length ? { error: [...new Set(rejected)].join(', ') } : {}) };
  } catch (error) {
    logger.error('Expo push delivery failed:', error.message);
    return { sent: 0, invalid: 0, error: error.message };
  }
};

const sendPushToAll = async (notification = {}, filters = {}) => {
  await ensurePushSchema();
  const params = [];
  const where = ['pdt.enabled = TRUE'];

  if (filters.platform) {
    params.push(String(filters.platform).toLowerCase());
    where.push(`pdt.platform = $${params.length}`);
  }

  if (filters.respectUpdateAlerts !== false) {
    where.push(`COALESCE((unp.preferences->>'updateAlerts')::boolean, TRUE) = TRUE`);
  }

  const tokenResult = await db.query(
    `SELECT DISTINCT pdt.expo_push_token, pdt.platform, pdt.device_id, pdt.user_id
     FROM push_device_tokens pdt
     LEFT JOIN user_notification_preferences unp ON unp.user_id = pdt.user_id
     WHERE ${where.join(' AND ')}`,
    params
  );

  const messages = tokenResult.rows.filter(row => row.expo_push_token).map(({ expo_push_token: to, platform, device_id, user_id }) => ({
    to,
    sound: 'default',
    title: String(notification.title || 'Amana RentalHub NG').slice(0, 255),
    body: String(notification.body || '').slice(0, 1000),
    data: { ...(notification.data || {}), receiverId: Number(user_id) },
    channelId: platform === 'android' && device_id?.endsWith(':incoming-v1') && (!notification.channelId || notification.channelId === 'general') ? 'activity-v2' : notification.channelId || 'general',
    priority: 'high',
    badge: Number(notification.badge || 1),
  }));

  let totalSent = 0;
  let totalInvalid = 0;
  const errors = [];
  for (let index = 0; index < messages.length; index += 100) {
    const chunk = messages.slice(index, index + 100);
    const result = await sendExpoMessages(chunk);
    totalSent += result.sent || 0;
    totalInvalid += result.invalid || 0;
    if (result.error) errors.push(result.error);
  }

  return {
    sent: totalSent,
    invalid: totalInvalid,
    errors,
    targeted: messages.length,
  };
};

module.exports = {
  ensurePushSchema,
  isExpoPushToken,
  registerDevice,
  sendPushToAll,
  sendPushToUser,
  unregisterDevice,
};
