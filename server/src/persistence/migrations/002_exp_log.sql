CREATE TABLE IF NOT EXISTS exp_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  amount INTEGER NOT NULL,
  source TEXT NOT NULL,
  previous_level INTEGER NOT NULL CHECK (previous_level >= 1),
  new_level INTEGER NOT NULL CHECK (new_level >= 1),
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_exp_log_user_created ON exp_log(user_id, created_at DESC, id DESC);
