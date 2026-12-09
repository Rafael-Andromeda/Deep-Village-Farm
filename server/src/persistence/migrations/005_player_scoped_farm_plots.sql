-- Plot coordinates are local to each player's farm, not globally owned.
-- Rebuild the table to replace the legacy global plot_id primary key with
-- a per-player composite key while preserving all saved plot state.
CREATE TABLE farm_plots_new (
  plot_id TEXT NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tilled INTEGER NOT NULL DEFAULT 0 CHECK (tilled IN (0, 1)),
  crop_id TEXT,
  planted_at_game_minute INTEGER,
  current_stage INTEGER NOT NULL DEFAULT 0 CHECK (current_stage >= 0),
  last_watered_at_game_minute INTEGER,
  watered_stages_count INTEGER NOT NULL DEFAULT 0 CHECK (watered_stages_count >= 0),
  status TEXT NOT NULL DEFAULT 'empty' CHECK (status IN ('empty', 'growing', 'ready_to_harvest', 'withered')),
  harvest_count_since_replant INTEGER NOT NULL DEFAULT 0 CHECK (harvest_count_since_replant >= 0),
  PRIMARY KEY (user_id, plot_id)
);

INSERT INTO farm_plots_new (
  plot_id, user_id, tilled, crop_id, planted_at_game_minute, current_stage,
  last_watered_at_game_minute, watered_stages_count, status,
  harvest_count_since_replant
)
SELECT
  plot_id, user_id, tilled, crop_id, planted_at_game_minute, current_stage,
  last_watered_at_game_minute, watered_stages_count, status,
  harvest_count_since_replant
FROM farm_plots;

DROP TABLE farm_plots;
ALTER TABLE farm_plots_new RENAME TO farm_plots;
CREATE INDEX idx_farm_plots_user ON farm_plots(user_id);
