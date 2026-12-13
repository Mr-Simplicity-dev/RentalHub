const database = require('../config/middleware/database');
const { retentionDays } = require('./auditLogRetentionService');
const { UUID_PATTERN } = require('./webAuthSessions');

const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

const normalizeIp = value => String(value || '').trim().replace(/^::ffff:/, '').slice(0, 64) || null;

const browserFromUserAgent = userAgent => {
  const value = String(userAgent || '');
  if (/Edg\//.test(value)) return 'Microsoft Edge';
  if (/OPR\//.test(value)) return 'Opera';
  if (/Firefox\//.test(value)) return 'Firefox';
  if (/CriOS\//.test(value)) return 'Chrome';
  if (/Chrome\//.test(value)) return 'Chrome';
  if (/Safari\//.test(value)) return 'Safari';
  return 'Browser';
};

const platformFromUserAgent = userAgent => {
  const value = String(userAgent || '');
  if (/Android/i.test(value)) return 'Android';
  if (/iPhone|iPad|iPod/i.test(value)) return 'iOS';
  if (/Windows/i.test(value)) return 'Windows';
  if (/Macintosh|Mac OS X/i.test(value)) return 'macOS';
  if (/CrOS/i.test(value)) return 'ChromeOS';
  if (/Linux/i.test(value)) return 'Linux';
  return 'Unknown device';
};

const sessionLabel = userAgent => `${browserFromUserAgent(userAgent)} on ${platformFromUserAgent(userAgent)}`;

const appLabel = row => {
  const platform = String(row?.platform || 'App');
  const label = platform.charAt(0).toUpperCase() + platform.slice(1);
  const device = String(row?.device_id || '').trim();
  return device ? `${label} app · ${device}` : `${label} app`;
};

const badRequest = message => Object.assign(new Error(message), { statusCode: 400, code: 'DEVICE_SESSION_INVALID' });
const notFound = message => Object.assign(new Error(message), { statusCode: 404, code: 'DEVICE_SESSION_NOT_FOUND' });

const inventoryRows = `
  SELECT COALESCE('device:' || s.device_fingerprint, 'browser:' || s.id) AS device_key,
         'browser' AS kind, s.id::text AS record_id, s.user_id, u.full_name AS user_name, u.email,
         s.ip_address, s.user_agent, NULL::text AS platform, NULL::text AS device_id,
         s.created_at AS first_seen, s.last_used_at AS last_seen, s.expires_at,
         s.idle_expires_at, s.revoked_at, s.parked_at, s.revocation_reason,
         (s.revoked_at IS NULL AND s.parked_at IS NULL AND s.expires_at > NOW() AND s.idle_expires_at > NOW()) AS active
  FROM authentication_sessions s JOIN users u ON u.id = s.user_id
  UNION ALL
  SELECT 'app:' || COALESCE(p.installation_id::text, p.id::text), 'app', p.id::text, p.user_id, u.full_name, u.email,
         p.ip_address, p.user_agent, p.platform, p.device_id, p.created_at, p.last_seen_at,
         NULL, NULL, NULL, NULL, NULL, p.enabled
  FROM push_device_tokens p JOIN users u ON u.id = p.user_id
  UNION ALL
  SELECT 'device:' || d.device_fingerprint, 'fingerprint', d.id::text, d.user_id, u.full_name, u.email,
         d.ip_address, NULL, NULL, NULL, d.first_seen, d.last_seen, NULL, NULL, NULL, NULL, NULL, NULL
  FROM device_links d JOIN users u ON u.id = d.user_id
`;

const formatInventoryRecord = row => ({
  ...row,
  id: row.record_id,
  ip_address: normalizeIp(row.ip_address),
  device_label: row.kind === 'browser' ? sessionLabel(row.user_agent) :
    row.kind === 'app' ? appLabel(row) : 'Device fingerprint',
});

const createDeviceSessionService = ({ db = database } = {}) => {
  const listForUser = async (userId, { currentSessionId = null } = {}) => {
    const [sessions, devices] = await Promise.all([
      db.query(
        `SELECT id, client_type, created_at, last_used_at, expires_at, idle_expires_at,
                ip_address, user_agent, impersonation_parent_id
         FROM authentication_sessions
         WHERE user_id=$1 AND revoked_at IS NULL AND parked_at IS NULL
           AND expires_at>NOW() AND idle_expires_at>NOW()
         ORDER BY last_used_at DESC
         LIMIT $2`,
        [userId, DEFAULT_LIMIT]
      ),
      db.query(
        `SELECT id, platform, device_id, ip_address, user_agent, last_seen_at, created_at, updated_at
         FROM push_device_tokens
         WHERE user_id=$1 AND enabled=TRUE
         ORDER BY last_seen_at DESC
         LIMIT $2`,
        [userId, DEFAULT_LIMIT]
      ),
    ]);

    return {
      sessions: sessions.rows.map(row => ({
        id: row.id,
        client_type: row.client_type,
        device_label: sessionLabel(row.user_agent),
        ip_address: normalizeIp(row.ip_address),
        user_agent: row.user_agent,
        created_at: row.created_at,
        last_used_at: row.last_used_at,
        expires_at: row.expires_at,
        idle_expires_at: row.idle_expires_at,
        impersonation: Boolean(row.impersonation_parent_id),
        is_current: Boolean(currentSessionId && String(row.id) === String(currentSessionId)),
      })),
      app_devices: devices.rows.map(row => ({
        id: row.id,
        platform: row.platform,
        device_id: row.device_id,
        device_label: appLabel(row),
        ip_address: normalizeIp(row.ip_address),
        user_agent: row.user_agent,
        last_seen_at: row.last_seen_at,
        created_at: row.created_at,
        updated_at: row.updated_at,
      })),
      privacy: {
        ip_retention_days: retentionDays(),
        message: 'IP addresses are approximate network addresses, not GPS locations. Old request logs lose IP and device details after the retention window.',
      },
    };
  };

  const revokeSession = async (userId, sessionId, currentSessionId = null) => {
    const normalizedSessionId = String(sessionId || '').toLowerCase();
    if (!UUID_PATTERN.test(normalizedSessionId)) throw badRequest('Invalid browser session.');
    if (currentSessionId && normalizedSessionId === String(currentSessionId).toLowerCase()) throw badRequest('Use Sign out to end the browser session you are using now.');
    const result = await db.query(
      `UPDATE authentication_sessions
       SET revoked_at=NOW(), revocation_reason='user_revoked_device'
       WHERE id=$1 AND user_id=$2 AND revoked_at IS NULL AND parked_at IS NULL
       RETURNING id`,
      [normalizedSessionId, userId]
    );
    if (!result.rows.length) throw notFound('That browser session is no longer active.');
    return { revoked: true };
  };

  const removeAppDevice = async (userId, deviceId) => {
    const id = Number(deviceId);
    if (!Number.isSafeInteger(id) || id < 1) throw badRequest('Invalid app device.');
    const result = await db.query(
      'DELETE FROM push_device_tokens WHERE id=$1 AND user_id=$2 RETURNING id',
      [id, userId]
    );
    if (!result.rows.length) throw notFound('That app device was not found.');
    return { removed: true };
  };

  const adminRevokeSession = async (sessionId) => {
    const normalizedSessionId = String(sessionId || '').toLowerCase();
    if (!UUID_PATTERN.test(normalizedSessionId)) throw badRequest('Invalid browser session.');
    const result = await db.query(
      `UPDATE authentication_sessions
       SET revoked_at=NOW(), revocation_reason='admin_revoked_device'
       WHERE id=$1 AND revoked_at IS NULL AND parked_at IS NULL
       RETURNING id, user_id`,
      [normalizedSessionId]
    );
    if (!result.rows.length) throw notFound('That browser session is no longer active.');
    return { revoked: true, session_id: result.rows[0].id, user_id: result.rows[0].user_id };
  };

  const adminRemoveAppDevice = async (deviceId) => {
    const id = Number(deviceId);
    if (!Number.isSafeInteger(id) || id < 1) throw badRequest('Invalid app device.');
    const result = await db.query(
      'DELETE FROM push_device_tokens WHERE id=$1 RETURNING id, user_id',
      [id]
    );
    if (!result.rows.length) throw notFound('That app device was not found.');
    return { removed: true, device_id: result.rows[0].id, user_id: result.rows[0].user_id };
  };

  const listAdmin = async ({ q = '', limit = DEFAULT_LIMIT } = {}) => {
    const term = String(q || '').trim().slice(0, 120);
    const pattern = `%${term}%`;
    const safeLimit = Math.max(1, Math.min(Number.parseInt(limit, 10) || DEFAULT_LIMIT, MAX_LIMIT));
    const filter = `($1='' OR u.full_name ILIKE $2 OR u.email ILIKE $2 OR `;
    const [sessions, devices, links] = await Promise.all([
      db.query(
        `SELECT s.id, s.user_id, u.full_name AS user_name, u.email, s.client_type,
                s.ip_address, s.user_agent, s.created_at, s.last_used_at, s.expires_at,
                s.idle_expires_at, s.revoked_at, s.revocation_reason, s.parked_at
         FROM authentication_sessions s
         JOIN users u ON u.id=s.user_id
         WHERE ${filter}COALESCE(s.ip_address,'') ILIKE $2)
         ORDER BY s.last_used_at DESC
         LIMIT $3`,
        [term, pattern, safeLimit]
      ),
      db.query(
        `SELECT p.id, p.user_id, u.full_name AS user_name, u.email, p.platform,
                p.device_id, p.ip_address, p.user_agent, p.enabled, p.last_seen_at, p.created_at
         FROM push_device_tokens p
         JOIN users u ON u.id=p.user_id
         WHERE ${filter}COALESCE(p.device_id,'') ILIKE $2)
         ORDER BY p.last_seen_at DESC
         LIMIT $3`,
        [term, pattern, safeLimit]
      ),
      db.query(
        `SELECT d.id, d.user_id, u.full_name AS user_name, u.email,
                d.device_fingerprint, d.first_seen, d.last_seen
         FROM device_links d
         JOIN users u ON u.id=d.user_id
         WHERE ${filter}d.device_fingerprint ILIKE $2)
         ORDER BY d.last_seen DESC
         LIMIT $3`,
        [term, pattern, safeLimit]
      ),
    ]);

    return {
      query: term,
      limit: safeLimit,
      sessions: sessions.rows.map(row => ({
        ...row,
        ip_address: normalizeIp(row.ip_address),
        device_label: sessionLabel(row.user_agent),
        active: !row.revoked_at && !row.parked_at,
      })),
      app_devices: devices.rows.map(row => ({
        ...row,
        ip_address: normalizeIp(row.ip_address),
        device_label: appLabel(row),
      })),
      device_links: links.rows,
    };
  };

  const listInventory = async ({ q = '', limit = 30, offset = 0, key = null } = {}) => {
    const pageSize = Math.max(1, Math.min(parseInt(limit, 10) || 30, MAX_LIMIT));
    const start = Math.max(0, Math.min(parseInt(offset, 10) || 0, 2147483647));
    let result;
    if (key !== null) {
      if (typeof key !== 'string' || !/^(device:[a-f0-9]{64}|browser:[a-f0-9-]{36}|app:(?:\d+|[a-f0-9-]{36}))$/.test(key)) {
        throw badRequest('Invalid device record.');
      }
      result = await db.query(`WITH records AS (${inventoryRows})
        SELECT * FROM records WHERE device_key = $1
        ORDER BY last_seen DESC, kind, record_id LIMIT $2 OFFSET $3`, [key, pageSize + 1, start]);
    } else {
      const term = String(q || '').trim().slice(0, 120);
      result = await db.query(`WITH records AS (${inventoryRows}), ranked AS (
        SELECT records.*, COUNT(*) OVER device AS record_count,
          BOOL_OR(CONCAT_WS(' ', user_name, email, user_id, ip_address, device_key,
            device_id, platform, user_agent, kind,
            TO_CHAR(last_seen AT TIME ZONE 'Africa/Lagos', 'DD FMMonth YYYY HH24:MI'),
            TO_CHAR(last_seen AT TIME ZONE 'Africa/Lagos', 'YYYY-MM-DD')) ILIKE $1) OVER device AS matches,
          ROW_NUMBER() OVER (PARTITION BY device_key ORDER BY (kind = 'fingerprint'), last_seen DESC, kind, record_id) AS label_order,
          MAX(last_seen) OVER device AS latest_activity
        FROM records WINDOW device AS (PARTITION BY device_key)
      ) SELECT * FROM ranked WHERE matches AND label_order = 1
        ORDER BY latest_activity DESC, device_key LIMIT $2 OFFSET $3`, ['%' + term + '%', pageSize + 1, start]);
    }
    return {
      records: result.rows.slice(0, pageSize).map(formatInventoryRecord),
      next_offset: result.rows.length > pageSize ? start + pageSize : null,
    };
  };
  return { listInventory, listForUser, revokeSession, removeAppDevice, listAdmin, adminRevokeSession, adminRemoveAppDevice };
};

const defaultService = createDeviceSessionService();

module.exports = {
  MAX_LIMIT,
  DEFAULT_LIMIT,
  normalizeIp,
  browserFromUserAgent,
  platformFromUserAgent,
  sessionLabel,
  appLabel,
  createDeviceSessionService,
  ...defaultService,
};
