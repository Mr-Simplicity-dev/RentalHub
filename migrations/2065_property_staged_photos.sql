ALTER TABLE property_capture_tickets
  ADD COLUMN IF NOT EXISTS staged_photo_url TEXT,
  ADD COLUMN IF NOT EXISTS staged_photo_public_id TEXT;
