const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs/promises');
const { PGlite } = require('@electric-sql/pglite');
const Module = require('node:module');

function stubService(file, dependencies) {
  const resolved = require.resolve(file);
  const original = Module._load;
  Module._load = function (request, parent, isMain) {
    if (parent?.filename === resolved && Object.hasOwn(dependencies, request)) return dependencies[request];
    return original.call(this, request, parent, isMain);
  };
  try { return require(resolved); }
  finally { Module._load = original; delete require.cache[resolved]; }
}

test('phone recovery and two-code changes preserve the number until all checks pass', async t => {
  const database = new PGlite();
  const query = async (sql, params) => {
    const result = await database.query(sql, params);
    return { ...result, rowCount: result.rows.length || result.affectedRows };
  };
  const db = { query, connect: async () => ({ query, release() {} }) };
  t.after(() => database.close());
  process.env.JWT_SECRET ||= 'test-only-phone-recovery-signing-secret';
  await database.exec(`
    CREATE TABLE states(id bigint PRIMARY KEY, state_name text);
    CREATE TABLE users(id bigint PRIMARY KEY, full_name text DEFAULT 'Test', user_type text DEFAULT 'tenant',
      phone text UNIQUE, phone_verified boolean DEFAULT true, is_active boolean DEFAULT true,
      deleted_at timestamptz, updated_at timestamptz, preferred_state_id bigint, preferred_lga_name text);
    CREATE FUNCTION rentalhub_phone_key(text) RETURNS text LANGUAGE sql AS 'SELECT $1';
    CREATE TABLE audit_logs(actor_id bigint, action text, target_type text, target_id bigint, metadata jsonb);
    CREATE TABLE office_fingerprint_enrollments(user_id bigint PRIMARY KEY, encrypted_template text,
      engine_version text, enrolled_by bigint);
    INSERT INTO users(id, phone) VALUES (1,'+2348030000001'),(2,'+2348030000002'),(3,'+2348030000003');
  `);
  for (const migration of ['2087_verified_phone_changes.sql', '2088_office_phone_recovery.sql']) {
    await database.exec(await fs.readFile(path.join(__dirname, '../migrations', migration), 'utf8'));
  }
  let code = 100000;
  const sends = [];
  const sms = {
    async sendVerificationCode(phone) { sends.push(phone); return { success: true, code: ++code }; },
    async markVerificationCodeUsed() {}
  };
  const deps = { '../config/middleware/database': db, '../config/utils/smsService': sms };
  const change = stubService('../services/phoneChangeService', deps);
  const phone = async () => (await query('SELECT phone FROM users WHERE id=1')).rows[0].phone;
  const old = await change.start(1, '+2348030000099');
  assert.equal(old.step, 'old');
  await assert.rejects(change.verify(2, old.challengeId, String(code)), /no longer active/);
  await assert.rejects(change.verify(1, old.challengeId, '654321'), /incorrect/);
  const next = await change.verify(1, old.challengeId, String(code));
  assert.equal(next.step, 'new');
  assert.equal(await phone(), '+2348030000001');
  const complete = await change.verify(1, old.challengeId, String(code));
  assert.equal(complete.step, 'complete');
  await assert.rejects(change.verify(1, old.challengeId, String(code)), /no longer active/);
  assert.equal(await phone(), '+2348030000099');
  assert.deepEqual(sends, ['+2348030000001', '+2348030000099']);
  const fingerprint = {
    ENGINE: 'test-engine', settings: () => ({ key: Buffer.alloc(32, 1) }),
    run: async () => ({ matches: true, template: 'test template' }), seal: () => 'encrypted test template'
  };
  const recovery = stubService('../services/officePhoneRecovery', { ...deps, './fingerprintMatcher': fingerprint });
  const staff = { id: 2, user_type: 'super_support_admin' };
  const reviewer = { id: 3, user_type: 'super_admin' };
  const { id } = await recovery.start(staff, {
    accountId: '1', newPhone: '+2348030000098', consentConfirmed: true,
    evidenceNote: 'Compared the customer with an existing identity record.'
  });
  const approval = { decision: 'approve', reviewNote: 'Reviewed the original identity evidence.', evidenceReviewed: true };
  await assert.rejects(recovery.review(staff, id, approval), /Only Super Admin/);
  await assert.rejects(recovery.review(reviewer, id, approval), /complete all recovery checks/);
  await recovery.sendCode(staff, id);
  await recovery.verifyCode(staff, id, { otp: String(code) });
  const session = await recovery.captureSession(staff, id, { consent_confirmed: true });
  const fixture = await require('sharp')({ create: { width: 120, height: 120, channels: 3, background: 'green' } }).jpeg().toBuffer();
  await recovery.savePhoto(staff, id, session.token, fixture);
  await assert.rejects(recovery.savePhoto(staff, id, session.token, fixture), /expired/);
  assert.ok((await recovery.readPhoto(reviewer, id)).length > 0);
  await recovery.fingerprint(staff, id, { image: 'first', confirmation: 'second', consentConfirmed: true });
  assert.equal((await query('SELECT 1 FROM office_fingerprint_enrollments')).rowCount, 0);
  assert.equal(await phone(), '+2348030000099');
  await recovery.review(reviewer, id, approval);
  assert.equal(await phone(), '+2348030000098');
  assert.equal((await query('SELECT 1 FROM office_fingerprint_enrollments')).rowCount, 1);
  assert.equal((await query('SELECT photo FROM office_phone_recoveries')).rows[0].photo, null);
});
