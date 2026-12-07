CREATE TABLE IF NOT EXISTS dashboard_widget_layout (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  tab text NOT NULL CHECK (tab IN ('body', 'training')),
  items jsonb NOT NULL,
  PRIMARY KEY (user_id, tab)
);
