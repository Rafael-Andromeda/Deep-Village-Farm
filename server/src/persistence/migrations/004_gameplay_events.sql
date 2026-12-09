CREATE TABLE IF NOT EXISTS gameplay_action_receipts (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL,
  action_type TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  PRIMARY KEY(user_id, event_id)
);
CREATE INDEX IF NOT EXISTS idx_gameplay_receipts_created ON gameplay_action_receipts(created_at);
