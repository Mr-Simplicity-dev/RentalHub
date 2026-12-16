const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const { PGlite } = require('@electric-sql/pglite');

const migration = name => fs.readFileSync(require.resolve(`../../migrations/${name}`), 'utf8');

test('audit privacy migrations add retention indexes and device network columns', async () => {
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
    CREATE TABLE authentication_sessions (
      id UUID PRIMARY KEY,
      user_id INTEGER NOT NULL,
      revoked_at TIMESTAMPTZ,
      last_used_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE push_device_tokens (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,
      enabled BOOLEAN NOT NULL DEFAULT TRUE,
      last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await pg.exec(migration('2074_audit_log_retention_index.sql'));
  await pg.exec(migration('2075_auth_session_device_metadata.sql'));
  await pg.exec(migration('2076_push_device_network_metadata.sql'));

  const columns = await pg.query(`
    SELECT table_name, column_name
    FROM information_schema.columns
    WHERE table_name IN ('authentication_sessions', 'push_device_tokens')
      AND column_name IN ('ip_address', 'user_agent')
    ORDER BY table_name, column_name
  `);
  assert.deepEqual(columns.rows.map(row => `${row.table_name}.${row.column_name}`), [
    'authentication_sessions.ip_address',
    'authentication_sessions.user_agent',
    'push_device_tokens.ip_address',
    'push_device_tokens.user_agent',
  ]);

  const indexes = await pg.query(`
    SELECT indexname
    FROM pg_indexes
    WHERE indexname IN (
      'idx_audit_logs_request_retention',
      'authentication_sessions_user_last_used',
      'idx_push_device_tokens_user_last_seen'
    )
    ORDER BY indexname
  `);
  assert.deepEqual(indexes.rows.map(row => row.indexname), [
    'authentication_sessions_user_last_used',
    'idx_audit_logs_request_retention',
    'idx_push_device_tokens_user_last_seen',
  ]);

  await pg.exec(migration('2074_audit_log_retention_index.sql'));
  await pg.exec(migration('2075_auth_session_device_metadata.sql'));
  await pg.exec(migration('2076_push_device_network_metadata.sql'));
});
