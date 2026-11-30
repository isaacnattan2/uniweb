BEGIN;

CREATE TABLE IF NOT EXISTS virtual_fitting_stores (
  business_id uuid PRIMARY KEY REFERENCES businesses(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false
);

CREATE TABLE IF NOT EXISTS virtual_fitting_products (
  product_id uuid PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  image_url text NOT NULL,
  category text NOT NULL CHECK (category IN ('tops', 'bottoms', 'one-pieces')),
  photo_type text NOT NULL CHECK (photo_type IN ('flat-lay', 'model')),
  size_chart text NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS virtual_fitting_photos (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  mime_type text NOT NULL,
  saved boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz
);
CREATE INDEX IF NOT EXISTS virtual_fitting_photos_user_idx ON virtual_fitting_photos(user_id);

CREATE TABLE IF NOT EXISTS virtual_fitting_jobs (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  business_id uuid NOT NULL,
  product_id uuid NOT NULL,
  product_name text NOT NULL,
  photo_id uuid NOT NULL,
  request_id uuid NOT NULL,
  measurements jsonb NOT NULL DEFAULT '{}',
  size_chart text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'submitting', 'processing', 'completed', 'failed')),
  remote_id text,
  created_at timestamptz NOT NULL DEFAULT now(),
  next_check_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '24 hours',
  UNIQUE (user_id, request_id)
);
CREATE INDEX IF NOT EXISTS virtual_fitting_jobs_due_idx ON virtual_fitting_jobs(next_check_at) WHERE status IN ('queued', 'submitting', 'processing');
CREATE INDEX IF NOT EXISTS virtual_fitting_jobs_user_idx ON virtual_fitting_jobs(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS virtual_fitting_jobs_store_idx ON virtual_fitting_jobs(business_id, created_at DESC);

COMMIT;
