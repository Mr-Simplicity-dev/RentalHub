ALTER TABLE landlord_listing_assistance_requests
  ADD COLUMN IF NOT EXISTS payment_id INTEGER REFERENCES payments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS payment_method VARCHAR(20);

ALTER TABLE landlord_listing_assistance_requests
  DROP CONSTRAINT IF EXISTS chk_listing_assistance_request_status;

ALTER TABLE landlord_listing_assistance_requests
  ADD CONSTRAINT chk_listing_assistance_request_status
  CHECK (status IN ('awaiting_payment', 'awaiting_assignment', 'assigned', 'cancelled'));

ALTER TABLE landlord_listing_assistance_requests
  DROP CONSTRAINT IF EXISTS chk_listing_assistance_request_payment_method;

ALTER TABLE landlord_listing_assistance_requests
  ADD CONSTRAINT chk_listing_assistance_request_payment_method
  CHECK (payment_method IS NULL OR payment_method IN ('paystack', 'bank_transfer'));

CREATE UNIQUE INDEX IF NOT EXISTS idx_listing_assistance_payment_pending
  ON landlord_listing_assistance_requests (
    landlord_user_id,
    state_id,
    lower(lga_name),
    (COALESCE(property_id, 0))
  )
  WHERE status = 'awaiting_payment';

CREATE UNIQUE INDEX IF NOT EXISTS idx_listing_assistance_one_open_request_per_landlord
  ON landlord_listing_assistance_requests (landlord_user_id)
  WHERE status IN ('awaiting_payment', 'awaiting_assignment');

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
  ADD CONSTRAINT bank_transfer_payments_payment_type_check
  CHECK (payment_type IN ('registration', 'wallet_funding', 'agent_access_fee'));
