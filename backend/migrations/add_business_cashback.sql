BEGIN;

CREATE TABLE IF NOT EXISTS business_cashback_rules (
  business_id UUID NOT NULL REFERENCES businesses(id) ON DELETE CASCADE,
  scope TEXT NOT NULL,
  target TEXT NOT NULL,
  rate INTEGER NOT NULL CHECK (rate BETWEEN 1 AND 10000),
  PRIMARY KEY (business_id, scope, target),
  CHECK ((scope = 'store' AND target = '') OR
         (scope = 'category' AND char_length(target) BETWEEN 1 AND 100) OR
         (scope = 'product' AND target ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'))
);

ALTER TABLE orders ADD COLUMN IF NOT EXISTS cashback_cents BIGINT NOT NULL DEFAULT 0 CHECK (cashback_cents >= 0);

COMMIT;
