const test = require('node:test');
const assert = require('node:assert/strict');
const {
  appLabel,
  createDeviceSessionService,
  normalizeIp,
  sessionLabel,
} = require('../services/deviceSessionService');

test('device labels are readable and never expose the raw user agent', () => {
  const chromeWindows = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36';
  const safariIphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1';
  assert.equal(sessionLabel(chromeWindows), 'Chrome on Windows');
  assert.equal(sessionLabel(safariIphone), 'Safari on iOS');
  assert.equal(sessionLabel(''), 'Browser on Unknown device');
  assert.equal(appLabel({ platform: 'android', device_id: 'Samsung:SM-S928B:Android 15' }), 'Android app · Samsung:SM-S928B:Android 15');
  assert.equal(normalizeIp('::ffff:102.89.1.20'), '102.89.1.20');
  assert.equal(normalizeIp(''), null);
});

test('user device list marks the current browser and hides impersonation internals', async () => {
  const service = createDeviceSessionService({
    db: {
      query: async sql => {
        if (sql.includes('FROM authentication_sessions')) {
          return {
            rows: [{
              id: '11111111-1111-4111-8111-111111111111',
              client_type: 'web',
              created_at: '2026-12-01T10:00:00.000Z',
              last_used_at: '2026-12-11T10:00:00.000Z',
              expires_at: '2026-12-12T10:00:00.000Z',
              idle_expires_at: '2026-12-11T11:00:00.000Z',
              ip_address: '::ffff:102.89.1.20',
              user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
              impersonation_parent_id: null,
            }],
          };
        }
        return {
          rows: [{
            id: 9,
            platform: 'android',
            device_id: 'Samsung:SM-S928B:Android 15',
            ip_address: '102.89.1.21',
            user_agent: null,
            last_seen_at: '2026-12-11T09:00:00.000Z',
            created_at: '2026-12-01T09:00:00.000Z',
            updated_at: '2026-12-11T09:00:00.000Z',
          }],
        };
      },
    },
  });

  const result = await service.listForUser(7, { currentSessionId: '11111111-1111-4111-8111-111111111111' });
  assert.equal(result.sessions[0].is_current, true);
  assert.equal(result.sessions[0].device_label, 'Chrome on Windows');
  assert.equal(result.sessions[0].ip_address, '102.89.1.20');
  assert.equal(result.sessions[0].impersonation, false);
  assert.equal(result.sessions[0].impersonation_parent_id, undefined);
  assert.equal(result.app_devices[0].ip_address, '102.89.1.21');
  assert.equal(result.app_devices[0].device_label, 'Android app · Samsung:SM-S928B:Android 15');
});

test('current browser cannot be revoked and other browsers must belong to the user', async () => {
  let query = null;
  const service = createDeviceSessionService({
    db: {
      query: async (sql, params) => {
        query = { sql, params };
        return { rows: [{ id: params[0] }] };
      },
    },
  });

  await assert.rejects(
    service.revokeSession(7, '11111111-1111-4111-8111-111111111111', '11111111-1111-4111-8111-111111111111'),
    error => error.statusCode === 400
  );
  await assert.rejects(service.revokeSession(7, 'not-a-session'), error => error.statusCode === 400);
  const result = await service.revokeSession(7, '22222222-2222-4222-8222-222222222222', '11111111-1111-4111-8111-111111111111');
  assert.deepEqual(result, { revoked: true });
  assert.equal(query.params[1], 7);
  assert.match(query.sql, /revocation_reason='user_revoked_device'/);
});

test('super admin security list combines sessions, app devices and fingerprints', async () => {
  const service = createDeviceSessionService({
    db: {
      query: async sql => {
        if (sql.includes('FROM authentication_sessions')) {
          return {
            rows: [{
              id: '11111111-1111-4111-8111-111111111111',
              user_id: 7,
              user_name: 'Ada Okafor',
              email: 'ada@example.test',
              client_type: 'web',
              ip_address: '::ffff:102.89.1.20',
              user_agent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36',
              created_at: '2026-12-01T10:00:00.000Z',
              last_used_at: '2026-12-11T10:00:00.000Z',
              expires_at: '2026-12-12T10:00:00.000Z',
              idle_expires_at: '2026-12-11T11:00:00.000Z',
              revoked_at: null,
              revocation_reason: null,
              parked_at: null,
            }],
          };
        }
        if (sql.includes('FROM push_device_tokens')) {
          return {
            rows: [{
              id: 9,
              user_id: 7,
              user_name: 'Ada Okafor',
              email: 'ada@example.test',
              platform: 'android',
              device_id: 'Samsung:SM-S928B:Android 15',
              ip_address: null,
              user_agent: null,
              enabled: true,
              last_seen_at: '2026-12-11T09:00:00.000Z',
              created_at: '2026-12-01T09:00:00.000Z',
            }],
          };
        }
        return {
          rows: [{
            id: 3,
            user_id: 7,
            user_name: 'Ada Okafor',
            email: 'ada@example.test',
            device_fingerprint: 'a'.repeat(64),
            first_seen: '2026-12-01T09:00:00.000Z',
            last_seen: '2026-12-11T09:00:00.000Z',
          }],
        };
      },
    },
  });

  const result = await service.listAdmin({ q: 'ada', limit: 500 });
  assert.equal(result.limit, 200);
  assert.equal(result.sessions[0].ip_address, '102.89.1.20');
  assert.equal(result.sessions[0].device_label, 'Chrome on Windows');
  assert.equal(result.sessions[0].active, true);
  assert.equal(result.app_devices[0].device_label, 'Android app · Samsung:SM-S928B:Android 15');
  assert.equal(result.device_links[0].device_fingerprint, 'a'.repeat(64));
});

test('admin can revoke any active browser session and remove any app device', async () => {
  const calls = [];
  const service = createDeviceSessionService({
    db: {
      query: async (sql, params) => {
        calls.push({ sql, params });
        if (sql.includes('UPDATE authentication_sessions')) return { rows: [{ id: params[0], user_id: 7 }] };
        if (sql.includes('DELETE FROM push_device_tokens')) return { rows: [{ id: params[0], user_id: 7 }] };
        return { rows: [] };
      },
    },
  });

  assert.deepEqual(await service.adminRevokeSession('22222222-2222-4222-8222-222222222222'), {
    revoked: true,
    session_id: '22222222-2222-4222-8222-222222222222',
    user_id: 7,
  });
  assert.match(calls[0].sql, /revocation_reason='admin_revoked_device'/);
  assert.deepEqual(await service.adminRemoveAppDevice(9), { removed: true, device_id: 9, user_id: 7 });
  assert.match(calls[1].sql, /DELETE FROM push_device_tokens WHERE id=\$1 RETURNING id, user_id/);
  await assert.rejects(service.adminRevokeSession('bad-id'), error => error.statusCode === 400);
  await assert.rejects(service.adminRemoveAppDevice('bad'), error => error.statusCode === 400);
});

test('app device removal requires a numeric id owned by the user', async () => {
  let query = null;
  const service = createDeviceSessionService({
    db: {
      query: async (sql, params) => {
        query = { sql, params };
        return { rows: params[0] === 9 ? [{ id: 9 }] : [] };
      },
    },
  });

  await assert.rejects(service.removeAppDevice(7, 'abc'), error => error.statusCode === 400);
  await assert.rejects(service.removeAppDevice(7, 99), error => error.statusCode === 404);
  assert.deepEqual(await service.removeAppDevice(7, 9), { removed: true });
  assert.equal(query.params[1], 7);
});
