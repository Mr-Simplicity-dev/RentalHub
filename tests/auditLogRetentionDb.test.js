const test = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const { createAuditLogRetentionService } = require('../services/auditLogRetentionService');

test('audit retention scrubs old request rows and leaves business and hash-chain rows intact', async () => {
  const pg = new PGlite();
  await pg.waitReady;
  await pg.exec(`
    CREATE TABLE audit_logs (
      id BIGSERIAL PRIMARY KEY,
      actor_id INTEGER,
      action TEXT,
      target_type TEXT,
      target_id INTEGER,
      ip_address TEXT,
      method TEXT,
      route TEXT,
      status_code INTEGER,
      user_agent TEXT,
      metadata JSONB,
      previous_hash TEXT,
      current_hash TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pg.query(
    `INSERT INTO audit_logs
      (actor_id, action, target_type, target_id, ip_address, method, route, status_code, user_agent, metadata, previous_hash, current_hash, created_at)
     VALUES
      (1, 'API Request', 'system', NULL, '102.89.1.20', 'POST', '/api/properties?search=secret', 201, 'Chrome old', $1, 'hash-1', 'hash-2', '2026-01-01T10:00:00.000Z'),
      (1, 'API Request', 'system', NULL, '102.89.1.21', 'POST', '/api/properties?search=fresh', 201, 'Chrome new', $2, 'hash-2', 'hash-3', '2026-12-01T10:00:00.000Z'),
      (1, 'Property Approved', 'property', 9, '102.89.1.22', 'POST', '/api/admin/properties/9/approve', 200, 'Chrome admin', $3, 'hash-3', 'hash-4', '2026-01-01T11:00:00.000Z')`,
    [
      JSON.stringify({ responseTimeMs: 12, query: { search: 'secret', lat: '6.5' }, body: { full_name: 'Ada' } }),
      JSON.stringify({ responseTimeMs: 10, query: { search: 'fresh' } }),
      JSON.stringify({ responseTimeMs: 40, reason: 'Approved after review' }),
    ]
  );

  const service = createAuditLogRetentionService({
    db: { query: (sql, params) => pg.query(sql, params) },
  });
  const result = await service.scrubAuditLogs({
    days: 180,
    limit: 10,
    now: new Date('2026-12-11T12:00:00.000Z'),
  });
  assert.equal(result.scrubbed, 1);

  const rows = await pg.query(
    `SELECT id, action, ip_address, user_agent, route, metadata, previous_hash, current_hash
     FROM audit_logs
     ORDER BY id`
  );
  const [oldRequest, freshRequest, business] = rows.rows;

  assert.equal(oldRequest.ip_address, null);
  assert.equal(oldRequest.user_agent, null);
  assert.equal(oldRequest.route, '/api/properties');
  assert.deepEqual(oldRequest.metadata, { retention: 'redacted', responseTimeMs: 12 });
  assert.equal(oldRequest.previous_hash, 'hash-1');
  assert.equal(oldRequest.current_hash, 'hash-2');

  assert.equal(freshRequest.ip_address, '102.89.1.21');
  assert.equal(freshRequest.route, '/api/properties?search=fresh');
  assert.equal(freshRequest.metadata.query.search, 'fresh');

  assert.equal(business.ip_address, '102.89.1.22');
  assert.equal(business.user_agent, 'Chrome admin');
  assert.equal(business.route, '/api/admin/properties/9/approve');
  assert.equal(business.metadata.reason, 'Approved after review');
  assert.equal(business.previous_hash, 'hash-3');
  assert.equal(business.current_hash, 'hash-4');
});
