CREATE INDEX IF NOT EXISTS idx_audit_logs_request_retention
  ON audit_logs (created_at)
  WHERE action = 'API Request' AND target_type = 'system';
