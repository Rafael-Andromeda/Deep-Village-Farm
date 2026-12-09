export enum QuestObjectiveType {
  TALK_TO_NPC = "TALK_TO_NPC",
  TILL_SOIL = "TILL_SOIL",
  PLANT_CROP = "PLANT_CROP",
  WATER_CROP = "WATER_CROP",
  HARVEST_CROP = "HARVEST_CROP",
  DELIVER_ITEM = "DELIVER_ITEM",
}

export type QuestType = "main" | "side" | "daily";
export type QuestProgressStatus = "not_started" | "in_progress" | "completed";

export interface QuestObjective {
  type: QuestObjectiveType;
  targetId?: string;
  requiredCount: number;
  currentCount: number;
}

export interface QuestItemReward {
  itemId: string;
  quantity: number;
}

export interface QuestDefinition {
  id: string;
  questType: QuestType;
  village: string;
  npcId: string | null;
  title: string;
  objectives: QuestObjective[];
  expReward?: number;
  itemRewards?: QuestItemReward[];
  unlocksSeedId?: string;
  unlocksVillage?: string;
}

export interface QuestProgress {
  questId: string;
  questType: QuestType;
  npcId: string | null;
  status: QuestProgressStatus;
  objectives: QuestObjective[];
}

export interface CanStartQuestResult {
  allowed: boolean;
  reason?: string;
}
