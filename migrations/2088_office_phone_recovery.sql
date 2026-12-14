BEGIN;
CREATE TABLE IF NOT EXISTS office_phone_recoveries (
  id uuid PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  staff_id bigint NOT NULL REFERENCES users(id),
  old_phone text,
  new_phone text NOT NULL,
  evidence_note text NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','approved','rejected','expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now()+interval '48 hours',
  otp_hash text, otp_sent_at timestamptz, otp_attempts smallint NOT NULL DEFAULT 0,
  otp_verified_at timestamptz,
  capture_hash text, capture_expires_at timestamptz,
  photo bytea,
  fingerprint_confirmed boolean NOT NULL DEFAULT false,
  fingerprint_template text,
  reviewed_by bigint REFERENCES users(id), reviewed_at timestamptz, review_note text
);
CREATE UNIQUE INDEX IF NOT EXISTS office_phone_recovery_one_open
  ON office_phone_recoveries(user_id) WHERE status='open';
COMMIT;
