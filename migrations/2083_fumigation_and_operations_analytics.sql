ALTER TABLE support_tickets
  ADD COLUMN IF NOT EXISTS fumigation_national_escalated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS fumigation_national_note TEXT;

ALTER TABLE tenancy_agreements ADD COLUMN IF NOT EXISTS move_in_confirmed_at TIMESTAMPTZ;
CREATE INDEX IF NOT EXISTS idx_tenancy_move_in_confirmed ON tenancy_agreements(move_in_confirmed_at) WHERE move_in_confirmed_at IS NOT NULL;

ALTER TABLE users ADD COLUMN IF NOT EXISTS suspension_category VARCHAR(30)
  CHECK (suspension_category IN ('policy_violation','other'));

CREATE TABLE IF NOT EXISTS account_suspension_history (
  id BIGSERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL,
  user_type TEXT NOT NULL,
  category VARCHAR(30),
  suspended_at TIMESTAMP NOT NULL,
  UNIQUE (user_id, suspended_at)
);
CREATE INDEX IF NOT EXISTS idx_suspension_history_period ON account_suspension_history(category, suspended_at, user_type);
INSERT INTO account_suspension_history (user_id, user_type, category, suspended_at)
SELECT id, user_type, suspension_category, account_suspended_at FROM users
WHERE user_type IN ('tenant','landlord') AND account_suspended_at IS NOT NULL
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION track_customer_suspension() RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.user_type IN ('tenant','landlord') AND NEW.account_suspended_at IS NOT NULL
    AND (NEW.account_suspended_at IS DISTINCT FROM OLD.account_suspended_at OR NEW.suspension_category IS DISTINCT FROM OLD.suspension_category) THEN
    INSERT INTO account_suspension_history (user_id,user_type,category,suspended_at)
    VALUES (NEW.id,NEW.user_type,NEW.suspension_category,NEW.account_suspended_at)
    ON CONFLICT (user_id,suspended_at) DO UPDATE SET category=EXCLUDED.category;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS track_customer_suspension ON users;
CREATE TRIGGER track_customer_suspension AFTER UPDATE OF account_suspended_at,suspension_category ON users
FOR EACH ROW EXECUTE FUNCTION track_customer_suspension();

CREATE TABLE IF NOT EXISTS fumigator_roster (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  team_id INTEGER NOT NULL REFERENCES fumigation_team_profiles(id) ON DELETE CASCADE,
  recorded_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
