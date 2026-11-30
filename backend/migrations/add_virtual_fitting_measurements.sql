CREATE TABLE IF NOT EXISTS virtual_fitting_measurement_profiles (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  measurements jsonb NOT NULL CHECK (jsonb_typeof(measurements) = 'object')
);
