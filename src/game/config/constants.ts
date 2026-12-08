export const GAME_TITLE = "Deep Village Farm";

export const TILE_SIZE = 16;

export const SCENES = {
  BOOT: "BootScene",
  PRELOAD: "PreloadScene",
  MAIN_MENU: "MainMenuScene",
  WORLD: "WorldScene",
  UI: "UIScene",
} as const;

// Map 1: the only fully playable map right now. Map 2 (Hidden Oasis / desert)
// and Map 3 (Hot Spring Pine) have raw tilesets staged under
// public/assets/tilesets but are NOT yet wired into a scene — see
// NEXT_STEPS.txt.
export const VILLAGES = {
  MEADOW_WINDMILL: "meadow-windmill",
  HIDDEN_OASIS: "hidden-oasis",
  HOT_SPRING_PINE: "hot-spring-pine",
} as const;

export const ACTIVE_MAP_KEY = VILLAGES.MEADOW_WINDMILL;

export const PLAYER_SPEED = 90; // px/s

export const DEPTH = {
  GROUND: 0,
  CROPS: 5,
  NPC: 8,
  PLAYER: 10,
  OVERLAY: 20,
  UI: 100,
};

export const DIRECTIONS = ["south", "east", "north", "west"] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const TOOLS = {
  HOE: "hoe",
} as const;
