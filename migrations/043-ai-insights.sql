CREATE TABLE IF NOT EXISTS ai_insight_preference (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  enabled boolean NOT NULL DEFAULT false,
  insights jsonb NOT NULL DEFAULT '{}'::jsonb
);
