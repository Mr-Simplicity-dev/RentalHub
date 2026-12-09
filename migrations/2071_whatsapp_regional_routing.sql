BEGIN;

ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS whatsapp_escalation_stage VARCHAR(20),
  ADD COLUMN IF NOT EXISTS whatsapp_location_prompted_at TIMESTAMPTZ;

UPDATE support_tickets
SET whatsapp_escalation_stage = 'location'
WHERE whatsapp_phone IS NOT NULL AND whatsapp_escalation_stage IS NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'support_tickets_whatsapp_escalation_stage_check'
      AND conrelid = 'support_tickets'::regclass
  ) THEN
    ALTER TABLE support_tickets
      ADD CONSTRAINT support_tickets_whatsapp_escalation_stage_check
      CHECK (whatsapp_escalation_stage IN ('location', 'lga', 'state', 'zonal', 'super_support', 'super_admin'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS support_whatsapp_escalation_waiting
  ON support_tickets(whatsapp_escalation_stage, waiting_customer_since)
  WHERE whatsapp_phone IS NOT NULL AND status IN ('open', 'in_progress');

COMMIT;
