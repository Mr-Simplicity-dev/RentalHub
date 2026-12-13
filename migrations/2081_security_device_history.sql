ALTER TABLE authentication_sessions ADD COLUMN IF NOT EXISTS device_fingerprint VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_auth_sessions_device_fingerprint
  ON authentication_sessions(device_fingerprint, last_used_at DESC) WHERE device_fingerprint IS NOT NULL;
ALTER TABLE device_links ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64);
ALTER TABLE push_device_tokens ADD COLUMN IF NOT EXISTS installation_id UUID;
CREATE INDEX IF NOT EXISTS idx_push_device_installation_id ON push_device_tokens(installation_id) WHERE installation_id IS NOT NULL;
