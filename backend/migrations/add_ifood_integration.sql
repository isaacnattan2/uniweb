BEGIN;

CREATE TABLE IF NOT EXISTS ifood_integrations (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  merchant_id uuid UNIQUE NOT NULL,
  client_id text NOT NULL,
  encrypted_secret text NOT NULL,
  enabled boolean NOT NULL DEFAULT false,
  configuration_id uuid NOT NULL DEFAULT gen_random_uuid(),
  next_poll_at timestamptz NOT NULL DEFAULT now(),
  last_success_at timestamptz,
  last_error text
);

CREATE INDEX IF NOT EXISTS ifood_integrations_due ON ifood_integrations(next_poll_at) WHERE enabled;

CREATE TABLE IF NOT EXISTS ifood_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id uuid NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  external_id uuid NOT NULL,
  created_at timestamptz NOT NULL,
  status text NOT NULL,
  status_at timestamptz NOT NULL,
  details jsonb NOT NULL,
  UNIQUE (business_id, external_id)
);

CREATE INDEX IF NOT EXISTS ifood_orders_by_store ON ifood_orders(business_id, created_at DESC, id);

COMMIT;
