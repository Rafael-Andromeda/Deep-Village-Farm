PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at INTEGER NOT NULL,
  last_login_at INTEGER
);

CREATE TABLE IF NOT EXISTS player_progress (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  level INTEGER NOT NULL DEFAULT 1 CHECK (level >= 1),
  current_exp INTEGER NOT NULL DEFAULT 0 CHECK (current_exp >= 0),
  exp_to_next_level INTEGER NOT NULL DEFAULT 100 CHECK (exp_to_next_level >= 1),
  current_village TEXT NOT NULL DEFAULT 'meadow-windmill',
  game_minute_elapsed INTEGER NOT NULL DEFAULT 0 CHECK (game_minute_elapsed >= 0),
  last_saved_real_at INTEGER NOT NULL,
  pos_x REAL NOT NULL DEFAULT 0,
  pos_y REAL NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS inventory_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  item_id TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 0 CHECK (quantity >= 0),
  slot_index INTEGER,
  UNIQUE(user_id, item_id)
);

CREATE TABLE IF NOT EXISTS farm_plots (
  plot_id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tilled INTEGER NOT NULL DEFAULT 0 CHECK (tilled IN (0, 1)),
  crop_id TEXT,
  planted_at_game_minute INTEGER,
  current_stage INTEGER NOT NULL DEFAULT 0 CHECK (current_stage >= 0),
  last_watered_at_game_minute INTEGER,
  watered_stages_count INTEGER NOT NULL DEFAULT 0 CHECK (watered_stages_count >= 0),
  status TEXT NOT NULL DEFAULT 'empty' CHECK (status IN ('empty', 'growing', 'ready_to_harvest', 'withered')),
  harvest_count_since_replant INTEGER NOT NULL DEFAULT 0 CHECK (harvest_count_since_replant >= 0)
);

CREATE TABLE IF NOT EXISTS quest_progress (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  quest_id TEXT NOT NULL,
  quest_type TEXT NOT NULL CHECK (quest_type IN ('main', 'side', 'daily')),
  npc_id TEXT,
  status TEXT NOT NULL DEFAULT 'not_started' CHECK (status IN ('not_started', 'in_progress', 'completed')),
  progress_data TEXT,
  started_at INTEGER,
  completed_at INTEGER,
  UNIQUE(user_id, quest_id)
);

CREATE TABLE IF NOT EXISTS unlocked_seeds (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seed_id TEXT NOT NULL,
  unlocked_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, seed_id)
);

CREATE TABLE IF NOT EXISTS npc_relationship (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  npc_id TEXT NOT NULL,
  affinity INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, npc_id)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL CHECK (expires_at > created_at)
);

CREATE INDEX IF NOT EXISTS idx_inventory_user ON inventory_items(user_id);
CREATE INDEX IF NOT EXISTS idx_farm_plots_user ON farm_plots(user_id);
CREATE INDEX IF NOT EXISTS idx_quest_progress_user_status ON quest_progress(user_id, status);
CREATE INDEX IF NOT EXISTS idx_quest_progress_user_npc_status ON quest_progress(user_id, npc_id, status);
CREATE INDEX IF NOT EXISTS idx_sessions_user_expiry ON sessions(user_id, expires_at);
