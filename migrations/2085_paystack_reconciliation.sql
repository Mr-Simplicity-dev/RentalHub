BEGIN;

CREATE TABLE paystack_payment_reconciliation (
  payment_id INTEGER PRIMARY KEY REFERENCES payments(id) ON DELETE CASCADE,
  outcome TEXT NOT NULL CHECK (outcome IN ('waiting','applied','review','retry')),
  reason TEXT NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE paystack_property_request_checks (
  transaction_reference TEXT PRIMARY KEY,
  outcome TEXT NOT NULL CHECK (outcome IN ('waiting','applied','review','retry')),
  reason TEXT NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE paystack_settlement_checks (
  settlement_id TEXT PRIMARY KEY,
  settlement_date TIMESTAMPTZ NOT NULL,
  currency TEXT NOT NULL,
  provider_status TEXT NOT NULL,
  total_processed_kobo BIGINT NOT NULL,
  fees_kobo BIGINT NOT NULL,
  net_kobo BIGINT NOT NULL,
  transaction_count INTEGER NOT NULL,
  exception_count INTEGER NOT NULL,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE paystack_settlement_exceptions (
  settlement_id TEXT NOT NULL REFERENCES paystack_settlement_checks(settlement_id) ON DELETE CASCADE,
  transaction_reference TEXT NOT NULL,
  reason TEXT NOT NULL,
  amount_kobo BIGINT,
  currency TEXT,
  PRIMARY KEY (settlement_id, transaction_reference, reason)
);

COMMIT;
