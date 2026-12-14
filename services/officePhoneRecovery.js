const crypto = require('node:crypto');
const db = require('../config/middleware/database');
const sms = require('../config/utils/smsService');
const matcher = require('./fingerprintMatcher');
const { fail, phoneKey, otpHash, requireScope } = require('./assistedRegistrationPolicy');

const digest = value => crypto.createHash('sha256').update(value).digest('hex');
const cleanNote = value => {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 15 || text.length > 1000) throw fail(400, 'Enter a review note of 15 to 1,000 characters.');
  return text;
};
const validId = value => typeof value === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
async function cleanExpired() {
  await db.query(`UPDATE office_phone_recoveries SET status='expired', otp_hash=NULL,
   fingerprint_template=NULL, capture_hash=NULL, photo=NULL WHERE status='open' AND expires_at<=now()`);
}
async function getCase(actor, id, intakeOnly = false) {
  if (!validId(id)) throw fail(400, 'Select a valid recovery case.');
  const { rows: [row] } = await db.query(`SELECT r.*, e.engine_version, e.encrypted_template
    FROM office_phone_recoveries r LEFT JOIN office_fingerprint_enrollments e ON e.user_id=r.user_id
    WHERE r.id=$1 AND r.status='open' AND r.expires_at>now()
      AND (r.staff_id=$2 OR $3)`, [id, actor.id, !intakeOnly && actor.user_type === 'super_admin']);
  if (!row) throw fail(404, 'This recovery case is unavailable.');
  return row;
}
async function start(actor, body) {
  if (!/^[1-9]\d{0,18}$/.test(String(body.accountId)) || BigInt(body.accountId) > 9223372036854775807n) {
    throw fail(400, 'Enter the customer’s account ID.');
  }
  const phone = phoneKey(body.newPhone);
  const note = cleanNote(body.evidenceNote);
  if (!phone || body.consentConfirmed !== true) throw fail(400, 'Enter a valid new phone number and record the customer’s consent.');
  await cleanExpired();
  const { rows: [user] } = await db.query(`SELECT u.id, u.phone, s.state_name, u.preferred_lga_name AS lga_name
    FROM users u LEFT JOIN states s ON s.id=u.preferred_state_id
    WHERE u.id=$1 AND u.deleted_at IS NULL AND u.is_active IS TRUE AND u.user_type IN ('tenant','landlord')`, [body.accountId]);
  if (!user) throw fail(404, 'The customer account is unavailable.');
  requireScope(actor, user);
  if (phone === phoneKey(user.phone)) throw fail(400, 'Use a different phone number.');
  const duplicate = await db.query('SELECT 1 FROM users WHERE deleted_at IS NULL AND rentalhub_phone_key(phone)=$1', [phone]);
  if (duplicate.rowCount) throw fail(409, 'This number is already registered.');
  try {
    const id = crypto.randomUUID();
    await db.query(`INSERT INTO office_phone_recoveries(id,user_id,staff_id,old_phone,new_phone,evidence_note)
      VALUES($1,$2,$3,$4,$5,$6)`, [id, user.id, actor.id, user.phone, phone, note]);
    return { id };
  } catch (error) {
    if (error.code === '23505') throw fail(409, 'An office recovery is already open for this customer.');
    throw error;
  }
}
async function list(actor) {
  await cleanExpired();
  const { rows } = await db.query(`SELECT r.id,r.user_id,r.staff_id,u.full_name,r.evidence_note,r.created_at,
    r.otp_verified_at IS NOT NULL AS phone_verified,r.photo IS NOT NULL AS photo_captured,r.fingerprint_confirmed,
    r.fingerprint_template IS NOT NULL AS first_enrollment, e.user_id IS NOT NULL AS enrolled
    FROM office_phone_recoveries r JOIN users u ON u.id=r.user_id
    LEFT JOIN office_fingerprint_enrollments e ON e.user_id=r.user_id
    WHERE r.status='open' AND r.expires_at>now() AND (r.staff_id=$1 OR $2)
    ORDER BY r.created_at DESC LIMIT 100`, [actor.id, actor.user_type === 'super_admin']);
  return rows;
}
async function sendCode(actor, id) {
  const row = await getCase(actor, id, true);
  const reserved = await db.query(`UPDATE office_phone_recoveries SET otp_sent_at=now(),otp_hash=NULL,otp_attempts=0
    WHERE id=$1 AND status='open' AND otp_verified_at IS NULL
    AND (otp_sent_at IS NULL OR otp_sent_at<now()-interval '1 minute') RETURNING id`, [id]);
  if (!reserved.rowCount) throw fail(429, 'Wait one minute before requesting another code.');
  const result = await sms.sendVerificationCode(row.new_phone, { purpose: 'office_phone_recovery' });
  if (!result.success) throw fail(502, 'The SMS provider could not accept the request.');
  await db.query("UPDATE office_phone_recoveries SET otp_hash=$2 WHERE id=$1 AND status='open'", [id, otpHash(id, result.code)]);
  return { requested: true };
}
async function verifyCode(actor, id, body) {
  const row = await getCase(actor, id, true);
  if (typeof body.otp !== 'string' || !/^\d{6}$/.test(body.otp)) throw fail(400, 'Enter the six-digit code.');
  const { rows: [attempt] } = await db.query(`UPDATE office_phone_recoveries SET otp_attempts=otp_attempts+1
    WHERE id=$1 AND status='open' AND otp_attempts<5 AND otp_verified_at IS NULL AND otp_hash IS NOT NULL
    AND otp_sent_at>now()-interval '10 minutes' RETURNING otp_hash`, [id]);
  if (!attempt || !crypto.timingSafeEqual(Buffer.from(attempt.otp_hash), Buffer.from(otpHash(id, body.otp)))) {
    throw fail(400, 'That code is incorrect or has expired.');
  }
  const updated = await db.query(`UPDATE office_phone_recoveries SET otp_verified_at=now(),otp_hash=NULL
    WHERE id=$1 AND otp_hash=$2 AND status='open' AND expires_at>now() RETURNING id`, [id, attempt.otp_hash]);
  if (!updated.rowCount) throw fail(409, 'Request a fresh code.');
  await sms.markVerificationCodeUsed(row.new_phone, Number(body.otp));
  return { verified: true };
}
async function captureSession(actor, id, body) {
  await getCase(actor, id, true);
  if (body.consent_confirmed !== true) throw fail(400, 'Obtain consent for the live photo.');
  const token = crypto.randomBytes(32).toString('hex');
  await db.query(`UPDATE office_phone_recoveries SET capture_hash=$2,capture_expires_at=now()+interval '10 minutes'
    WHERE id=$1 AND status='open' AND expires_at>now()`, [id, digest(token)]);
  return { token };
}
async function savePhoto(actor, id, token, image) {
  const row = await getCase(actor, id, true);
  if (!image || typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw fail(400, 'Start a new live capture.');
  let jpeg;
  try { jpeg = await require('sharp')(image, { limitInputPixels: 8000000 }).rotate().resize(900, 900, { fit: 'inside' }).jpeg().toBuffer(); }
  catch { throw fail(400, 'Capture a valid photo.'); }
  // Separate the temporary case photo key from the permanent fingerprint key.
  const key = crypto.createHmac('sha256', matcher.settings().key).update('office-recovery-photo').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(row.id));
  const encrypted = Buffer.concat([iv, cipher.update(jpeg), cipher.final(), cipher.getAuthTag()]);
  const update = await db.query(`UPDATE office_phone_recoveries SET photo=$2,capture_hash=NULL
    WHERE id=$1 AND capture_hash=$3 AND capture_expires_at>now() AND expires_at>now()
    AND status='open' RETURNING id`, [id, encrypted, digest(token)]);
  if (!update.rowCount) throw fail(409, 'The photo session expired. Capture again.');
  return { captured: true };
}
async function readPhoto(actor, id) {
  const row = await getCase(actor, id);
  if (!row.photo) throw fail(404, 'No photo was captured.');
  const key = crypto.createHmac('sha256', matcher.settings().key).update('office-recovery-photo').digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, row.photo.subarray(0, 12));
  decipher.setAAD(Buffer.from(row.id));
  decipher.setAuthTag(row.photo.subarray(-16));
  return Buffer.concat([decipher.update(row.photo.subarray(12, -16)), decipher.final()]);
}
async function fingerprint(actor, id, body) {
  const row = await getCase(actor, id, true);
  if (!row.photo || !row.otp_verified_at) throw fail(409, 'Capture the face photo and verify the new number first.');
  if (row.encrypted_template && row.engine_version !== matcher.ENGINE) throw fail(409, 'Existing fingerprint requires an office supervisor to review.');
  if (!row.encrypted_template && body.consentConfirmed !== true) throw fail(400, 'Obtain consent for first enrollment.');
  const result = row.encrypted_template
    ? await matcher.run('verify', { image: body.image, template: matcher.unseal(row.user_id, row.encrypted_template) })
    : await matcher.run('enroll', { image: body.image, confirmation: body.confirmation });
  if (!result.matches) throw fail(422, 'The fingerprints did not match. Scan the same finger again.');
  const template = row.encrypted_template ? null : matcher.seal(row.user_id, result.template);
  await db.query(`UPDATE office_phone_recoveries SET fingerprint_confirmed=TRUE, fingerprint_template=$2
    WHERE id=$1 AND status='open' AND expires_at>now()`, [id, template]);
  return { verified: true, firstEnrollment: Boolean(template) };
}
async function review(actor, id, body) {
  if (actor.user_type !== 'super_admin') throw fail(403, 'Only Super Admin can decide an office recovery.');
  const row = await getCase(actor, id);
  if (String(row.staff_id) === String(actor.id)) throw fail(403, 'Another Super Admin must review a case you opened.');
  const note = cleanNote(body.reviewNote);
  const approved = body.decision === 'approve';
  if (!approved && body.decision !== 'reject') throw fail(400, 'Choose approve or reject.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows: [locked] } = await client.query(
      "SELECT * FROM office_phone_recoveries WHERE id=$1 AND status='open' AND expires_at>now() FOR UPDATE", [id]
    );
    if (!locked) throw fail(409, 'The case has already been decided or expired.');
    if (approved) {
      if (!locked.photo || !locked.otp_verified_at || !locked.fingerprint_confirmed || body.evidenceReviewed !== true) {
        throw fail(409, 'Review the existing identity evidence and complete all recovery checks before approving.');
      }
      const changed = await client.query(`UPDATE users SET phone=$2,phone_verified=TRUE,updated_at=now()
        WHERE id=$1 AND phone IS NOT DISTINCT FROM $3 AND deleted_at IS NULL AND is_active IS TRUE
        AND user_type IN ('tenant','landlord') RETURNING id`, [locked.user_id, locked.new_phone, locked.old_phone]);
      if (!changed.rowCount) throw fail(409, 'The customer’s phone or account changed while this case was open.');
      if (locked.fingerprint_template) {
        await client.query(`INSERT INTO office_fingerprint_enrollments(user_id,encrypted_template,engine_version,enrolled_by)
          VALUES($1,$2,$3,$4)`, [locked.user_id, locked.fingerprint_template, matcher.ENGINE, locked.staff_id]);
      } else {
        const enrolled = await client.query('SELECT 1 FROM office_fingerprint_enrollments WHERE user_id=$1 FOR SHARE', [locked.user_id]);
        if (!enrolled.rowCount) throw fail(409, 'The enrolled fingerprint is no longer available.');
      }
    }
    await client.query(`UPDATE office_phone_recoveries SET status=$2,reviewed_by=$3,reviewed_at=now(),review_note=$4,
      photo=NULL,fingerprint_template=NULL,otp_hash=NULL,capture_hash=NULL WHERE id=$1`,
      [id, approved ? 'approved' : 'rejected', actor.id, note]);
    await client.query(`INSERT INTO audit_logs(actor_id,action,target_type,target_id,metadata)
      VALUES($1,$2,'user',$3,jsonb_build_object('caseId',$4::text))`,
      [actor.id, approved ? 'OFFICE_PHONE_RECOVERY_APPROVED' : 'OFFICE_PHONE_RECOVERY_REJECTED', locked.user_id, id]);
    await client.query('COMMIT');
    return { approved };
  } catch (error) {
    await client.query('ROLLBACK');
    if (error.code === '23505') throw fail(409, 'The phone number or fingerprint enrollment changed. Review the account again.');
    throw error;
  } finally { client.release(); }
}
module.exports = { start, list, sendCode, verifyCode, captureSession, savePhoto, readPhoto, fingerprint, review, cleanExpired };
