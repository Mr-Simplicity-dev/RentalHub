-- NULL identifies legacy submissions that do not declare their separate clip uploads.
ALTER TABLE properties ADD COLUMN IF NOT EXISTS tour_expected_clip_count SMALLINT
  CHECK (tour_expected_clip_count BETWEEN 0 AND 4);
