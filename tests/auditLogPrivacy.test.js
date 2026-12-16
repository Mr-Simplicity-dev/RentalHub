const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const vm = require('vm');
const { EventEmitter } = require('node:events');
const { sanitizeAuditBody, safeAuditRoute, isCredentialRoute } = require('../config/middleware/auditMiddleware');
const {
  batchSize,
  createAuditLogRetentionService,
  retentionDays,
  scrubCutoff,
} = require('../services/auditLogRetentionService');

test('audit bodies lose personal, credential and location values', () => {
  const sanitized = sanitizeAuditBody({
    full_name: 'Ada Okafor',
    Full_Name: 'Ada Okafor',
    property_address: '12 Marina Road',
    date_of_birth: '1990-01-01',
    account_number: '0123456789',
    reason: 'Tenant requested a viewing',
    amount: 250000,
    nested: {
      latitude: 6.5244,
      longitude: 3.3792,
      gps: { accuracy: 10 },
      note: 'Keep this operational note',
    },
    images: [{ url: 'https://example.test/private.jpg' }],
    contact_email: 'ada@example.test',
    'filter[email]': 'ada@example.test',
    'filter[state]': 'Lagos',
  });

  assert.equal(sanitized.full_name, '[REDACTED]');
  assert.equal(sanitized.Full_Name, '[REDACTED]');
  assert.equal(sanitized.property_address, '[REDACTED]');
  assert.equal(sanitized.date_of_birth, '[REDACTED]');
  assert.equal(sanitized.account_number, '[REDACTED]');
  assert.equal(sanitized.reason, 'Tenant requested a viewing');
  assert.equal(sanitized.amount, 250000);
  assert.equal(sanitized.nested.latitude, '[REDACTED]');
  assert.equal(sanitized.nested.longitude, '[REDACTED]');
  assert.equal(sanitized.nested.gps, '[REDACTED]');
  assert.equal(sanitized.nested.note, 'Keep this operational note');
  assert.equal(sanitized.images, '[REDACTED]');
  assert.equal(sanitized.contact_email, '[REDACTED]');
  assert.equal(sanitized['filter[email]'], '[REDACTED]');
  assert.equal(sanitized['filter[state]'], '[REDACTED]');
});

test('password variants and password reset links are masked', () => {
  const value = 'test-secret';
  const input = { loginPassword: value, one_time_password: value, 'profile[current-commission-password]': value,
    nested: [{ newCommissionPassword: value, pwd: value }], amount: 1000 };
  assert.equal(JSON.stringify(sanitizeAuditBody(input)).includes(value), false);
  assert.equal(sanitizeAuditBody(input).amount, 1000);
  assert.equal(safeAuditRoute('/api/auth/reset-password/' + value + '?password=' + value), '/api/auth/reset-password/[REDACTED]');
  assert.equal(isCredentialRoute('/api/auth/login'), true);
  assert.equal(isCredentialRoute('/api/users/commission-password/verify'), true);
  assert.equal(isCredentialRoute('/api/admin/create-admin'), true);
  assert.equal(isCredentialRoute('/api/properties'), false);
});

test('audit middleware stores a query-free route and redacted request metadata', async () => {
  let inserted = null;
  const module = { exports: {} };
  vm.runInNewContext(fs.readFileSync(require.resolve('../config/middleware/auditMiddleware'), 'utf8'), {
    module,
    exports: module.exports,
    process: { env: {} },
    require: name => {
      if (name === 'crypto') return require('crypto');
      if (name === '../utils/logger') return { info() {}, error() {} };
      if (name === './database') {
        return {
          query: async (sql, params) => {
            if (sql.includes('INSERT INTO audit_logs')) inserted = params;
            return { rows: [] };
          },
        };
      }
      throw new Error(`Unexpected module: ${name}`);
    },
  });

  const req = {
    method: 'POST',
    ip: '102.89.1.20',
    originalUrl: '/api/properties?search=secret&lat=6.5',
    headers: { 'user-agent': 'Chrome test' },
    query: { search: 'secret', lat: '6.5' },
    body: { full_name: 'Ada', lat: 6.5, reason: 'Viewing requested', amount: 1000 },
    params: {},
  };
  const res = new EventEmitter();
  res.statusCode = 201;

  module.exports('API Request', 'system')(req, res, () => {});
  res.emit('finish');
  await new Promise(resolve => setTimeout(resolve, 10));

  assert.ok(inserted);
  assert.equal(inserted[6], '/api/properties');
  const metadata = JSON.parse(inserted[9]);
  assert.equal(metadata.query.search, '[REDACTED]');
  assert.equal(metadata.query.lat, '[REDACTED]');
  assert.equal(metadata.body.full_name, '[REDACTED]');
  assert.equal(metadata.body.lat, '[REDACTED]');
  assert.equal(metadata.body.reason, 'Viewing requested');
  assert.equal(metadata.body.amount, 1000);
  req.originalUrl = '/api/auth/reset-password/test-token?secret=test-value';
  req.body = { details: 'another-test-secret', password: 'test-password' };
  const authResponse = new EventEmitter();
  authResponse.statusCode = 400;
  module.exports('API Request', 'system')(req, authResponse, () => {});
  authResponse.emit('finish');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(inserted[6], '/api/auth/reset-password/[REDACTED]');
  assert.equal('body' in JSON.parse(inserted[9]), false);
  assert.equal('query' in JSON.parse(inserted[9]), false);
});

test('audit retention reads its window and batch from the environment', () => {
  assert.equal(retentionDays({}), 180);
  assert.equal(retentionDays({ AUDIT_LOG_RETENTION_DAYS: '0' }), 0);
  assert.equal(retentionDays({ AUDIT_LOG_RETENTION_DAYS: '90' }), 90);
  assert.equal(retentionDays({ AUDIT_LOG_RETENTION_DAYS: 'not-a-number' }), 180);
  assert.equal(batchSize({}), 500);
  assert.equal(batchSize({ AUDIT_LOG_RETENTION_BATCH_SIZE: '2000' }), 2000);
  assert.equal(batchSize({ AUDIT_LOG_RETENTION_BATCH_SIZE: '99999' }), 5000);
  assert.equal(batchSize({ AUDIT_LOG_RETENTION_BATCH_SIZE: '0' }), 1);
});

test('audit retention cutoff is exact and disabled retention performs no query', async () => {
  const now = new Date('2026-12-11T12:00:00.000Z');
  assert.equal(scrubCutoff(180, now).toISOString(), '2026-06-14T12:00:00.000Z');

  let queried = false;
  const service = createAuditLogRetentionService({ db: { query: async () => { queried = true; return { rows: [] }; } } });
  const result = await service.scrubAuditLogs({ days: 0, now });
  assert.equal(result.skipped, true);
  assert.equal(queried, false);
});

test('audit retention scrubs only the selected request batch', async () => {
  const calls = [];
  const service = createAuditLogRetentionService({
    db: {
      query: async (sql, params) => {
        calls.push({ sql, params });
        return { rows: [{ id: 41 }, { id: 42 }] };
      },
    },
  });

  const result = await service.scrubAuditLogs({ days: 180, limit: 500, now: new Date('2026-12-11T12:00:00.000Z') });

  assert.equal(result.candidates, 2);
  assert.equal(result.scrubbed, 2);
  assert.equal(result.dryRun, false);
  assert.equal(calls.length, 1);
  assert.match(calls[0].sql, /action='API Request' AND target_type='system'/);
  assert.match(calls[0].sql, /FOR UPDATE SKIP LOCKED/);
  assert.match(calls[0].sql, /ip_address=NULL/);
  assert.match(calls[0].sql, /user_agent=NULL/);
  assert.match(calls[0].sql, /route=split_part\(route, '\?', 1\)/);
  assert.equal(calls[0].params[1], 500);
});
