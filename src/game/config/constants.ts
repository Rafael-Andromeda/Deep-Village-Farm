export const GAME_TITLE = "Deep Village Farm";

export const TILE_SIZE = 16;

export const SCENES = {
  BOOT: "BootScene",
  PRELOAD: "PreloadScene",
  MAIN_MENU: "MainMenuScene",
  WORLD: "WorldScene",
  UI: "UIScene",
} as const;

// Meadow Windmill is the default world; Hidden Oasis is an exploration map.
export const VILLAGES = {
  MEADOW_WINDMILL: "meadow-windmill",
  HIDDEN_OASIS: "hidden-oasis",
} as const;

export const VILLAGE_UNLOCK_LEVELS: Record<(typeof VILLAGES)[keyof typeof VILLAGES], number> = {
  [VILLAGES.MEADOW_WINDMILL]: 1,
  [VILLAGES.HIDDEN_OASIS]: 10,
};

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
  WATER_CAN: "water_can",
} as const;

export type ToolKey = (typeof TOOLS)[keyof typeof TOOLS];
