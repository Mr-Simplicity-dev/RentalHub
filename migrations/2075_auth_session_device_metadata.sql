ALTER TABLE authentication_sessions
  ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64),
  ADD COLUMN IF NOT EXISTS user_agent TEXT;

CREATE INDEX IF NOT EXISTS authentication_sessions_user_last_used
  ON authentication_sessions(user_id, last_used_at DESC)
  WHERE revoked_at IS NULL;
