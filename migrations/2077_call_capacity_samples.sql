CREATE TABLE IF NOT EXISTS call_capacity_samples (
  call_id UUID NOT NULL REFERENCES call_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  media_mode VARCHAR(10) NOT NULL CHECK(media_mode IN ('camera','screen','off','hold')),
  relay BOOLEAN,
  outgoing_bitrate INTEGER CHECK(outgoing_bitrate BETWEEN 0 AND 100000000),
  loss_percent NUMERIC(6,2) CHECK(loss_percent BETWEEN 0 AND 100),
  jitter_ms NUMERIC(9,2) CHECK(jitter_ms BETWEEN 0 AND 10000),
  rtt_ms NUMERIC(9,2) CHECK(rtt_ms BETWEEN 0 AND 10000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(call_id,user_id)
);
CREATE INDEX IF NOT EXISTS idx_call_capacity_samples_updated ON call_capacity_samples(updated_at);
