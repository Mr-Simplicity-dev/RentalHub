-- Paid featured listings use their own expiry. A feature purchase must never
-- shorten the property's normal listing lifetime.
BEGIN;

ALTER TABLE properties
  ADD COLUMN IF NOT EXISTS featured_until TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS idx_properties_featured_until
  ON properties (featured_until)
  WHERE featured = TRUE;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS listing_plan_id VARCHAR(50),
  ADD COLUMN IF NOT EXISTS listing_duration_days INTEGER;

DO $$
DECLARE
  existing_check_name TEXT;
BEGIN
  SELECT c.conname
    INTO existing_check_name
  FROM pg_constraint c
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE t.relname = 'bank_transfer_payments'
    AND c.contype = 'c'
    AND pg_get_constraintdef(c.oid) ILIKE '%payment_type%';

  IF existing_check_name IS NOT NULL THEN
    EXECUTE format('ALTER TABLE bank_transfer_payments DROP CONSTRAINT %I', existing_check_name);
  END IF;
END $$;

ALTER TABLE bank_transfer_payments
  DROP CONSTRAINT IF EXISTS bank_transfer_payments_payment_type_check;

ALTER TABLE bank_transfer_payments
  ADD CONSTRAINT bank_transfer_payments_payment_type_check
  CHECK (payment_type IN ('registration', 'wallet_funding', 'agent_access_fee', 'landlord_listing'));

COMMIT;
