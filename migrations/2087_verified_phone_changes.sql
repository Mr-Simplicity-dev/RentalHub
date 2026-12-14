BEGIN;

CREATE TABLE IF NOT EXISTS user_phone_changes (
  user_id bigint PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  challenge_id uuid NOT NULL UNIQUE,
  old_phone text NOT NULL,
  new_phone text NOT NULL,
  stage text NOT NULL CHECK (stage IN ('sending_old', 'old', 'sending_new', 'new', 'complete', 'failed')),
  code_hash text,
  delivery_group_id text,
  attempts smallint NOT NULL DEFAULT 0,
  expires_at timestamptz NOT NULL,
  requested_at timestamptz NOT NULL DEFAULT now()
);

COMMIT;
