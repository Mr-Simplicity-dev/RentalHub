const crypto = require('node:crypto');
const db = require('../config/middleware/database');
const sms = require('../config/utils/smsService');
const { fail, phoneKey, otpHash } = require('./assistedRegistrationPolicy');

const invalid = () => fail(409, 'This request is no longer active. Start a new phone change.');
const mask = phone => '••••' + phone.slice(-4);

async function sendStep(row, step) {
  const phone = step === 'old' ? row.old_phone : row.new_phone;
  const result = await sms.sendVerificationCode(phone, { purpose: 'phone_change_' + step });
  if (!result.success) {
    await db.query("UPDATE user_phone_changes SET stage='failed' WHERE challenge_id=$1 AND stage=$2", [row.challenge_id, 'sending_' + step]);
    throw fail(502, 'The SMS provider could not accept the code. Please try again later.');
  }
  const updated = await db.query(
    `UPDATE user_phone_changes SET stage=$2, code_hash=$3, delivery_group_id=$4, attempts=0,
     expires_at=now()+interval '10 minutes'
     WHERE challenge_id=$1 AND stage=$5 RETURNING challenge_id`,
    [row.challenge_id, step, otpHash(row.challenge_id, step + ':' + result.code),
      result.delivery_group_id || null, 'sending_' + step]
  );
  if (!updated.rowCount) throw invalid();
  return { challengeId: row.challenge_id, step, phoneHint: mask(phone) };
}

async function start(userId, input) {
  const nextPhone = phoneKey(input);
  if (!nextPhone) throw fail(400, 'Enter a valid phone number with its country code.');
  const { rows: [user] } = await db.query(
    'SELECT phone, phone_verified FROM users WHERE id=$1 AND deleted_at IS NULL AND is_active IS TRUE', [userId]
  );
  const oldPhone = phoneKey(user?.phone);
  if (!oldPhone || !user.phone_verified) throw fail(409, 'Verify your current number first or contact Support for office recovery.');
  if (oldPhone === nextPhone) throw fail(400, 'Enter a different phone number.');
  const duplicate = await db.query('SELECT 1 FROM users WHERE id<>$1 AND deleted_at IS NULL AND rentalhub_phone_key(phone)=$2', [userId, nextPhone]);
  if (duplicate.rowCount) throw fail(409, 'This number is already registered.');
  const { rows: [row] } = await db.query(
    `INSERT INTO user_phone_changes (user_id,challenge_id,old_phone,new_phone,stage,expires_at)
     VALUES ($1,$2,$3,$4,'sending_old',now()+interval '2 minutes')
     ON CONFLICT (user_id) DO UPDATE SET challenge_id=EXCLUDED.challenge_id, old_phone=EXCLUDED.old_phone,
       new_phone=EXCLUDED.new_phone, stage=EXCLUDED.stage, expires_at=EXCLUDED.expires_at,
       code_hash=NULL, delivery_group_id=NULL, attempts=0, requested_at=now()
     WHERE user_phone_changes.requested_at < now()-interval '1 minute'
     RETURNING challenge_id, old_phone, new_phone`,
    [userId, crypto.randomUUID(), oldPhone, nextPhone]
  );
  if (!row) throw fail(429, 'Wait one minute before starting another phone change.');
  return sendStep(row, 'old');
}

async function verify(userId, id, code) {
  if (typeof id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(id)
    || typeof code !== 'string' || !/^\d{6}$/.test(code)) throw fail(400, 'Enter the six-digit code.');
  const { rows: [row] } = await db.query(
    `UPDATE user_phone_changes SET attempts=attempts+1 WHERE user_id=$1 AND challenge_id=$2
     AND stage IN ('old','new') AND expires_at>now() AND attempts<5 RETURNING *`, [userId, id]
  );
  if (!row) throw invalid();
  const expected = otpHash(id, row.stage + ':' + code);
  if (!row.code_hash || !crypto.timingSafeEqual(Buffer.from(row.code_hash), Buffer.from(expected))) {
    throw fail(400, 'That code is incorrect.');
  }
  if (row.stage === 'old') {
    const updated = await db.query(
      "UPDATE user_phone_changes SET stage='sending_new', code_hash=NULL WHERE challenge_id=$1 AND stage='old' AND expires_at>now() RETURNING challenge_id",
      [id]
    );
    if (!updated.rowCount) throw invalid();
    await sms.markVerificationCodeUsed(row.old_phone, Number(code));
    return sendStep(row, 'new');
  }

  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const locked = await client.query(
      "UPDATE user_phone_changes SET stage='complete', code_hash=NULL WHERE user_id=$1 AND challenge_id=$2 AND stage='new' AND expires_at>now() RETURNING challenge_id",
      [userId, id]
    );
    if (!locked.rowCount) throw invalid();
    const changed = await client.query(
      `UPDATE users SET phone=$2, phone_verified=TRUE, updated_at=now() WHERE id=$1
       AND rentalhub_phone_key(phone)=$3 AND phone_verified IS TRUE AND deleted_at IS NULL
       AND is_active IS TRUE RETURNING id, phone, phone_verified`, [userId, row.new_phone, row.old_phone]
    );
    if (!changed.rowCount) throw invalid();
    await client.query(
      "INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata) VALUES($1,'PHONE_CHANGE_VERIFIED','user',$2,'{}')",
      [userId, userId]
    );
    await client.query('COMMIT');
    await sms.markVerificationCodeUsed(row.new_phone, Number(code));
    return { step: 'complete', user: changed.rows[0] };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') throw fail(409, 'This number is already registered.');
    throw error;
  } finally { client.release(); }
}

module.exports = { start, verify };
