-- Restore the columns used by listing creation, approval, rejection and appeals.
-- Existing verified listings retain their approval state; no listing is approved here.
ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS status VARCHAR(32),
  ADD COLUMN IF NOT EXISTS verified_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS rejection_reason TEXT,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ;

UPDATE properties
SET status = CASE WHEN is_verified IS TRUE THEN 'available' ELSE 'pending' END
WHERE status IS NULL;

ALTER TABLE properties ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE properties ALTER COLUMN status SET NOT NULL;
