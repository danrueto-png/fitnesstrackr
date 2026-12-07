CREATE TABLE IF NOT EXISTS meal_gallery_share (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS meal_gallery_share_user_idx ON meal_gallery_share (user_id, created_at);

CREATE TABLE IF NOT EXISTS meal_gallery_share_photo (
  token text NOT NULL REFERENCES meal_gallery_share(token) ON DELETE CASCADE,
  meal_id text NOT NULL REFERENCES meal(id) ON DELETE CASCADE,
  PRIMARY KEY (token, meal_id)
);
CREATE INDEX IF NOT EXISTS meal_gallery_share_photo_meal_idx ON meal_gallery_share_photo (meal_id);

CREATE OR REPLACE FUNCTION unlink_replaced_meal_photo() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM meal_gallery_share_photo WHERE meal_id = OLD.id;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS unlink_replaced_meal_photo ON meal;
CREATE TRIGGER unlink_replaced_meal_photo AFTER UPDATE OF photo_data ON meal
FOR EACH ROW WHEN (OLD.photo_data IS DISTINCT FROM NEW.photo_data)
EXECUTE FUNCTION unlink_replaced_meal_photo();
