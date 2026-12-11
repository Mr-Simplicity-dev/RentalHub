CREATE TABLE IF NOT EXISTS property_marketing_videos (
  property_id INTEGER PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  source_video_url TEXT NOT NULL,
  source_snapshot JSONB NOT NULL,
  source_request_version INTEGER NOT NULL CHECK (source_request_version >= 0),
  asset_public_id TEXT NOT NULL UNIQUE,
  bytes INTEGER NOT NULL CHECK (bytes > 0 AND bytes <= 8000000),
  reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
