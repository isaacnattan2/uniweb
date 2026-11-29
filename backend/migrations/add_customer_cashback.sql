BEGIN;

ALTER TABLE orders
  ADD COLUMN IF NOT EXISTS cashback_used_cents BIGINT NOT NULL DEFAULT 0 CHECK (cashback_used_cents >= 0),
  ADD COLUMN IF NOT EXISTS cashback_notified_at TIMESTAMPTZ;

CREATE INDEX IF NOT EXISTS orders_customer_cashback_idx ON orders (user_id, created_at DESC)
  WHERE NOT passenger_ride AND (cashback_cents > 0 OR cashback_used_cents > 0);

COMMIT;
