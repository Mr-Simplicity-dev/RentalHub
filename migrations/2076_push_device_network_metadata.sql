ALTER TABLE push_device_tokens
  ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64),
  ADD COLUMN IF NOT EXISTS user_agent TEXT;

CREATE INDEX IF NOT EXISTS idx_push_device_tokens_user_last_seen
  ON push_device_tokens(user_id, last_seen_at DESC)
  WHERE enabled = TRUE;
