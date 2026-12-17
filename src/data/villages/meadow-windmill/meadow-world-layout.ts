export interface TileColliderRect {
  id: string;
  label: string;
  tileX: number;
  tileY: number;
  tileWidth: number;
  tileHeight: number;
}

export interface ProvisionalNpcPlacement {
  npcId: string;
  name: string;
  role: string;
  spriteKey: "npc-cewe-petani" | "npc-cowok-blankonan" | "npc-cowopokonya";
  idleFrame: number;
  x: number;
  y: number;
  provisional: true;
  note: string;
}

export interface MeadowFarmPlotSpec {
  plotId: string;
  label: string;
  x: number;
  y: number;
}

export const MEADOW_DEFAULT_SPAWN = {
  x: 40 * 16,
  y: 29 * 16 + 8,
};

/**
 * Building, stall, plaza fixture, fence, and water obstacle colliders derived
 * from the visible footprints in `public/assets/maps/meadow-windmill/map.tmj`.
 * Keeps map.tmj untouched so TMJ metadata provenance stays accurate.
 */
export const MEADOW_BUILDING_COLLIDERS: TileColliderRect[] = [
  { id: "cottage-nw-1", label: "North-West Cottage 1", tileX: 0, tileY: 1, tileWidth: 7, tileHeight: 7 },
  { id: "cottage-nw-2", label: "North-West Cottage 2", tileX: 9, tileY: 1, tileWidth: 9, tileHeight: 7 },
  { id: "cottage-mw-3", label: "Mid-West Cottage 3", tileX: 0, tileY: 11, tileWidth: 7, tileHeight: 7 },
  { id: "cottage-mw-4", label: "Mid-West Cottage 4", tileX: 9, tileY: 11, tileWidth: 9, tileHeight: 7 },
  { id: "town-hall", label: "Town Hall", tileX: 4, tileY: 20, tileWidth: 10, tileHeight: 8 },
  { id: "big-coop", label: "Big Coop", tileX: 1, tileY: 31, tileWidth: 6, tileHeight: 6 },
  { id: "animal-pen", label: "Animal Pen", tileX: 1, tileY: 38, tileWidth: 6, tileHeight: 6 },
  { id: "barn", label: "Barn", tileX: 7, tileY: 32, tileWidth: 8, tileHeight: 7 },
  { id: "silo", label: "Silo", tileX: 15, tileY: 31, tileWidth: 3, tileHeight: 6 },
  { id: "stable", label: "Stable", tileX: 19, tileY: 32, tileWidth: 4, tileHeight: 5 },
  { id: "windmill", label: "Windmill", tileX: 31, tileY: 31, tileWidth: 4, tileHeight: 8 },
  { id: "fountain-pool", label: "Plaza Fountain Pool", tileX: 31, tileY: 0, tileWidth: 18, tileHeight: 11 },
  { id: "plaza-bench-w", label: "Plaza West Bench", tileX: 33, tileY: 12, tileWidth: 3, tileHeight: 1 },
  { id: "plaza-bench-e", label: "Plaza East Bench", tileX: 43, tileY: 12, tileWidth: 3, tileHeight: 1 },
  { id: "plaza-food-stall", label: "Plaza Food Stall", tileX: 28, tileY: 13, tileWidth: 4, tileHeight: 4 },
  { id: "plaza-grill", label: "Plaza Grill", tileX: 33, tileY: 15, tileWidth: 2, tileHeight: 2 },
  { id: "plaza-market-stalls", label: "Plaza Market Stalls", tileX: 42, tileY: 14, tileWidth: 7, tileHeight: 3 },
  { id: "plaza-east-crates", label: "Plaza Produce Crates", tileX: 50, tileY: 14, tileWidth: 2, tileHeight: 4 },
  { id: "plaza-table-nw", label: "Plaza Table NW", tileX: 28, tileY: 20, tileWidth: 4, tileHeight: 2 },
  { id: "plaza-table-ne", label: "Plaza Table NE", tileX: 33, tileY: 20, tileWidth: 4, tileHeight: 2 },
  { id: "plaza-table-sw", label: "Plaza Table SW", tileX: 29, tileY: 24, tileWidth: 4, tileHeight: 2 },
  { id: "plaza-table-se", label: "Plaza Table SE", tileX: 33, tileY: 24, tileWidth: 4, tileHeight: 2 },
  { id: "plaza-fish-counter", label: "Plaza Fish Counter", tileX: 42, tileY: 22, tileWidth: 3, tileHeight: 3 },
  { id: "plaza-blacksmith", label: "Blacksmith Counter", tileX: 46, tileY: 22, tileWidth: 5, tileHeight: 3 },
  { id: "plaza-anvil", label: "Blacksmith Anvil", tileX: 49, tileY: 25, tileWidth: 2, tileHeight: 2 },
  { id: "plaza-hedge-west", label: "Plaza West Hedge", tileX: 26, tileY: 11, tileWidth: 2, tileHeight: 17 },
  { id: "plaza-hedge-east", label: "Plaza East Hedge", tileX: 52, tileY: 11, tileWidth: 2, tileHeight: 17 },
  { id: "plaza-hedge-sw", label: "Plaza South-West Hedge", tileX: 28, tileY: 27, tileWidth: 10, tileHeight: 1 },
  { id: "plaza-hedge-se", label: "Plaza South-East Hedge", tileX: 42, tileY: 27, tileWidth: 10, tileHeight: 1 },
  { id: "east-garden-n-top", label: "East Garden North Fence", tileX: 62, tileY: 0, tileWidth: 18, tileHeight: 2 },
  { id: "east-garden-n-nw-post", label: "East Garden North Gate Post N", tileX: 62, tileY: 2, tileWidth: 1, tileHeight: 2 },
  { id: "east-garden-n-sw-post", label: "East Garden North Gate Post S", tileX: 62, tileY: 10, tileWidth: 1, tileHeight: 4 },
  { id: "east-garden-n-bottom", label: "East Garden North Bottom Fence", tileX: 63, tileY: 12, tileWidth: 17, tileHeight: 2 },
  { id: "east-garden-s-top", label: "East Garden South Top Fence", tileX: 62, tileY: 16, tileWidth: 18, tileHeight: 2 },
  { id: "east-garden-s-nw-post", label: "East Garden South Gate Post N", tileX: 62, tileY: 18, tileWidth: 1, tileHeight: 2 },
  { id: "east-garden-s-sw-post", label: "East Garden South Gate Post S", tileX: 62, tileY: 25, tileWidth: 1, tileHeight: 4 },
  { id: "east-garden-s-bottom", label: "East Garden South Bottom Fence", tileX: 63, tileY: 27, tileWidth: 17, tileHeight: 2 },
  { id: "meadow-lake", label: "Meadow Lake", tileX: 50, tileY: 41, tileWidth: 20, tileHeight: 15 },
];

/**
 * PROVISIONAL NPC placements & sprite-sheet assignments for Meadow Windmill ONLY.
 * Meadow TMJ contains no NPC object layer, and npc.zip contains 3 sprite sheets
 * for 5 DOCX NPCs; coordinates & sheet mappings remain PROVISIONAL.
 */
export const MEADOW_NPC_PLACEMENTS_PROVISIONAL: ProvisionalNpcPlacement[] = [
  {
    npcId: "elder-rowan",
    name: "Elder Rowan",
    role: "Village Elder",
    spriteKey: "npc-cowopokonya",
    idleFrame: 0,
    x: 39 * 16 + 8,
    y: 25 * 16 + 8,
    provisional: true,
    note: "PROVISIONAL placement in Alun-alun plaza matching MQ-01 narrative location.",
  },
  {
    npcId: "lily",
    name: "Lily",
    role: "Young Farmer",
    spriteKey: "npc-cewe-petani",
    idleFrame: 0,
    x: 61 * 16 + 8,
    y: 14 * 16 + 8,
    provisional: true,
    note: "PROVISIONAL placement beside the East Garden entrance matching MQ-02/MQ-03.",
  },
  {
    npcId: "bram",
    name: "Bram",
    role: "Blacksmith",
    spriteKey: "npc-cowopokonya",
    idleFrame: 0,
    x: 47 * 16 + 8,
    y: 26 * 16 + 8,
    provisional: true,
    note: "PROVISIONAL placement at plaza blacksmith anvil matching MQ-06/MQ-07.",
  },
  {
    npcId: "mira",
    name: "Mira",
    role: "Traveling Merchant",
    spriteKey: "npc-cewe-petani",
    idleFrame: 0,
    x: 44 * 16 + 8,
    y: 19 * 16 + 8,
    provisional: true,
    note: "PROVISIONAL placement at plaza market stalls matching MQ-08.",
  },
  {
    npcId: "the-wanderer",
    name: "The Wanderer",
    role: "Karakter Penghubung",
    spriteKey: "npc-cowok-blankonan",
    idleFrame: 0,
    x: 27 * 16 + 8,
    y: 46 * 16 + 8,
    provisional: true,
    note: "PROVISIONAL placement on road south of farm fence matching MQ-07 appearance.",
  },
];

export interface FarmEntranceZone {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

// Entrances (fence openings) into the East Garden crop fields in Meadow Windmill.
export const MEADOW_FARM_ENTRANCE_ZONES: FarmEntranceZone[] = [
  {
    id: "east-garden-north-gate",
    x: 60 * 16 + 4,
    y: 4 * 16,
    width: 4 * 16,
    height: 6 * 16,
  },
  {
    id: "east-garden-south-gate",
    x: 60 * 16 + 4,
    y: 20 * 16,
    width: 4 * 16,
    height: 5 * 16,
  },
];

export const MEADOW_FARM_ZONE = MEADOW_FARM_ENTRANCE_ZONES[0];

export const MEADOW_FARM_PLOTS: MeadowFarmPlotSpec[] = [
  { plotId: "meadow:plot:1", label: "Petak 1", x: 726, y: 586 },
  { plotId: "meadow:plot:2", label: "Petak 2", x: 748, y: 586 },
  { plotId: "meadow:plot:3", label: "Petak 3", x: 770, y: 586 },
  { plotId: "meadow:plot:4", label: "Petak 4", x: 792, y: 586 },
  { plotId: "meadow:plot:5", label: "Petak 5", x: 814, y: 586 },
  { plotId: "meadow:plot:6", label: "Petak 6", x: 726, y: 610 },
  { plotId: "meadow:plot:7", label: "Petak 7", x: 748, y: 610 },
  { plotId: "meadow:plot:8", label: "Petak 8", x: 770, y: 610 },
  { plotId: "meadow:plot:9", label: "Petak 9", x: 792, y: 610 },
  { plotId: "meadow:plot:10", label: "Petak 10", x: 814, y: 610 },
];
