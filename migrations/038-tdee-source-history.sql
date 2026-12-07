CREATE TABLE IF NOT EXISTS tdee_source_preference (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  effective_from date NOT NULL,
  mode text NOT NULL CHECK (mode IN ('manual', 'wearable')),
  PRIMARY KEY (user_id, effective_from)
);
