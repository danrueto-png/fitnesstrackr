ALTER TABLE daily_workout
  ADD COLUMN IF NOT EXISTS active_duration_seconds integer,
  ADD COLUMN IF NOT EXISTS elevation_gain_meters double precision,
  ADD COLUMN IF NOT EXISTS avg_speed_mps double precision,
  ADD COLUMN IF NOT EXISTS avg_pace_sec_per_km double precision,
  ADD COLUMN IF NOT EXISTS max_hr_bpm double precision,
  ADD COLUMN IF NOT EXISTS avg_cadence_spm double precision,
  ADD COLUMN IF NOT EXISTS avg_stride_length_m double precision,
  ADD COLUMN IF NOT EXISTS avg_vertical_oscillation_mm double precision,
  ADD COLUMN IF NOT EXISTS avg_ground_contact_ms double precision,
  ADD COLUMN IF NOT EXISTS splits_json jsonb,
  ADD COLUMN IF NOT EXISTS events_json jsonb,
  ADD COLUMN IF NOT EXISTS telemetry_json jsonb,
  ADD COLUMN IF NOT EXISTS telemetry_synced_at timestamptz,
  ADD COLUMN IF NOT EXISTS athlete_notes jsonb;

CREATE TABLE IF NOT EXISTS workout_marker (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  source text NOT NULL,
  session_id text NOT NULL,
  offset_seconds integer NOT NULL,
  distance_meters double precision,
  category text NOT NULL,
  note text NOT NULL DEFAULT '',
  discomfort_severity integer CHECK (discomfort_severity IS NULL OR (discomfort_severity >= 0 AND discomfort_severity <= 10)),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workout_marker_session_idx
  ON workout_marker (user_id, source, session_id, offset_seconds);

CREATE TABLE IF NOT EXISTS workout_share (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  source text NOT NULL,
  session_id text NOT NULL,
  label text NOT NULL DEFAULT '',
  permissions_json jsonb NOT NULL,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workout_share_user_session_idx
  ON workout_share (user_id, source, session_id);
