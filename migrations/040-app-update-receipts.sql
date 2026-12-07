CREATE TABLE IF NOT EXISTS app_update_receipt (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  update_id text NOT NULL,
  read_at timestamptz,
  push_attempted_at timestamptz,
  PRIMARY KEY (user_id, update_id)
);
