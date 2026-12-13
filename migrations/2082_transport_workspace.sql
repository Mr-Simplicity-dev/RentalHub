ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS transport_national_escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS transport_national_note TEXT;

CREATE TABLE IF NOT EXISTS transport_workspace_reads (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_key VARCHAR(180) NOT NULL,
  PRIMARY KEY (user_id, event_key)
);
