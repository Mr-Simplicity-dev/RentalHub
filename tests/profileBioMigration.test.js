const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');

test('profile bio migration preserves existing records and supports saving and clearing a bio', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE users (id integer PRIMARY KEY, full_name text NOT NULL, phone_verified boolean NOT NULL);
    INSERT INTO users VALUES (1,'Existing landlord',true);
  `);
  const migration = fs.readFileSync(path.join(__dirname, '../migrations/2086_user_profile_bio.sql'), 'utf8');
  await db.exec(migration);
  await db.exec(migration);
  assert.deepEqual((await db.query('SELECT full_name, phone_verified, bio FROM users WHERE id=1')).rows[0],
    { full_name: 'Existing landlord', phone_verified: true, bio: null });
  await db.query('UPDATE users SET bio=$1 WHERE id=$2', ['Example bio', 1]);
  assert.equal((await db.query('SELECT bio FROM users WHERE id=1')).rows[0].bio, 'Example bio');
  await db.query('UPDATE users SET bio=$1 WHERE id=$2', ['', 1]);
  assert.equal((await db.query('SELECT bio FROM users WHERE id=1')).rows[0].bio, '');
});
