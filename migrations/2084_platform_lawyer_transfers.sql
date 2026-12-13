CREATE TABLE IF NOT EXISTS platform_lawyer_transfer_requests (
  id SERIAL PRIMARY KEY,
  client_user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  client_state TEXT,
  from_authorization_id INTEGER REFERENCES legal_authorizations(id) ON DELETE SET NULL,
  from_lawyer_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  to_lawyer_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  requested_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
  decision_note TEXT,
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  reviewed_at TIMESTAMPTZ
);
CREATE UNIQUE INDEX IF NOT EXISTS platform_lawyer_transfer_one_pending
ON platform_lawyer_transfer_requests(client_user_id) WHERE status='pending';
CREATE INDEX IF NOT EXISTS platform_lawyer_transfer_queue
ON platform_lawyer_transfer_requests(status,created_at DESC);
