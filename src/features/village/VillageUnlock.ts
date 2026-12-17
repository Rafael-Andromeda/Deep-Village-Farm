import { VILLAGES, VILLAGE_UNLOCK_LEVELS } from "../../game/config/constants";

export type VillageId = (typeof VILLAGES)[keyof typeof VILLAGES];

export function getVillageRequiredLevel(village: string): number {
  if (village === VILLAGES.HIDDEN_OASIS) return VILLAGE_UNLOCK_LEVELS[VILLAGES.HIDDEN_OASIS];
  return VILLAGE_UNLOCK_LEVELS[VILLAGES.MEADOW_WINDMILL];
}

export function canAccessVillage(village: string, playerLevel: number): boolean {
  if (!Number.isFinite(playerLevel) || playerLevel < 1) return false;
  return playerLevel >= getVillageRequiredLevel(village);
}
