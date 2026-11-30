ALTER TABLE virtual_fitting_jobs
  ADD COLUMN IF NOT EXISTS notification_next_at timestamptz,
  ADD COLUMN IF NOT EXISTS notification_attempts smallint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS virtual_fitting_notification_due_idx
  ON virtual_fitting_jobs(notification_next_at)
  WHERE notification_next_at IS NOT NULL;
