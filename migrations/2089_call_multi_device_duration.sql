-- Multi-device call claim + persisted duration (web/APK/iOS same account).
ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_at TIMESTAMPTZ;
ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS duration_seconds INTEGER;
ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS caller_device_id VARCHAR(128);
ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_by_device_id VARCHAR(128);
ALTER TABLE call_sessions ADD COLUMN IF NOT EXISTS answered_by_socket_id VARCHAR(128);
UPDATE call_sessions SET answered_at = started_at WHERE answered_at IS NULL AND started_at IS NOT NULL;
UPDATE call_sessions
SET duration_seconds = GREATEST(0, ROUND(EXTRACT(EPOCH FROM (ended_at - answered_at)))::int)
WHERE duration_seconds IS NULL AND answered_at IS NOT NULL AND ended_at IS NOT NULL;
