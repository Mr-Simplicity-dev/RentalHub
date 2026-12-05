CREATE TABLE IF NOT EXISTS property_listing_drafts (
  actor_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  landlord_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  submission_key VARCHAR(80) NOT NULL,
  revision INTEGER NOT NULL DEFAULT 1,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (actor_id, landlord_id)
);

CREATE TABLE IF NOT EXISTS property_listing_draft_media (
  actor_id INTEGER NOT NULL,
  landlord_id INTEGER NOT NULL,
  media_id VARCHAR(80) NOT NULL,
  mime_type VARCHAR(50) NOT NULL,
  content BYTEA NOT NULL CHECK (octet_length(content) <= 26214400),
  PRIMARY KEY (actor_id, landlord_id, media_id),
  FOREIGN KEY (actor_id, landlord_id) REFERENCES property_listing_drafts(actor_id, landlord_id) ON DELETE CASCADE
);
