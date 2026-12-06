const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const { normalizePropertyPagination } = require('../../config/utils/propertyPagination');

test('normal property browse, featured and search pages keep their existing defaults', () => {
  assert.deepEqual(normalizePropertyPagination(), { page: 1, limit: 20, offset: 0 });
  assert.deepEqual(normalizePropertyPagination({}, { limit: 10 }), { page: 1, limit: 10, offset: 0 });
  assert.deepEqual(normalizePropertyPagination({ page: '3', limit: '20' }), { page: 3, limit: 20, offset: 40 });
});

test('oversized pages are capped and invalid or excessively deep requests are rejected', () => {
  assert.deepEqual(normalizePropertyPagination({ page: '2', limit: '1000000' }), { page: 2, limit: 100, offset: 100 });
  for (const query of [{ page: 'bad' }, { limit: 0 }, { page: 1.5 }, { limit: ['10', '20'] }, { page: 2000000 }, { page: Number.MAX_SAFE_INTEGER }]) {
    assert.throws(() => normalizePropertyPagination(query), { code: 'INVALID_PROPERTY_PAGINATION', statusCode: 400 });
  }
});

test('capacity indexes apply twice on isolated PostgreSQL and preserve listing and notification records', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE TABLE property_photos(id bigint PRIMARY KEY, property_id bigint, is_primary boolean);
      CREATE TABLE notifications(id bigint PRIMARY KEY, user_id bigint, created_at timestamptz, type text, is_read boolean);
      CREATE TABLE properties(id bigint PRIMARY KEY, state_id bigint, featured boolean, created_at timestamptz, is_available boolean, is_verified boolean);
      INSERT INTO property_photos VALUES (1, 1, true);
      INSERT INTO notifications VALUES (1, 1, NOW(), 'message', false), (2, 2, NOW(), 'missed_call', false);
      INSERT INTO properties VALUES (1, 1, true, NOW(), true, true), (2, 1, false, NOW(), true, false);
    `);
    const sql = fs.readFileSync(path.join(__dirname, '../../migrations/2069_read_path_capacity_indexes.sql'), 'utf8');
    await db.exec(sql);
    await db.exec(sql);
    const result = await db.query("SELECT indexname FROM pg_indexes WHERE indexname IN ('idx_property_photos_property_primary','idx_notifications_user_history','idx_notifications_user_unread','idx_properties_market_recent','idx_properties_market_state_recent')");
    assert.equal(result.rows.length, 5);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM notifications WHERE user_id=1 AND is_read=FALSE')).rows[0].count, 1);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM properties WHERE is_available=TRUE AND is_verified=TRUE')).rows[0].count, 1);
    assert.equal((await db.query('SELECT COUNT(*)::int AS count FROM property_photos')).rows[0].count, 1);
  } finally {
    await db.close();
  }
});
