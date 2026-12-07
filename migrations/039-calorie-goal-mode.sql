ALTER TABLE "nutrition_preference"
  ADD COLUMN IF NOT EXISTS "goal_mode" text CHECK ("goal_mode" IN ('cut', 'maintain', 'bulk'));
