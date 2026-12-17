import { QuestObjectiveType } from "../../types/quest.types";
import type { CanStartQuestResult, QuestDefinition, QuestObjective, QuestProgress, QuestProgressStatus } from "../../types/quest.types";

export function getPreviousMainQuestId(questId: string): string | null {
  const match = /^MQ-(\d+)$/.exec(questId);
  if (!match) return null;
  const num = Number(match[1]);
  if (!Number.isInteger(num) || num <= 1) return null;
  return `MQ-${String(num - 1).padStart(2, "0")}`;
}

/**
 * NPC quest-slot policy from GAME_LOGIC_SPEC section 5 plus sequential MQ-01..MQ-10 order.
 * Main quests must be completed in order (MQ-01 -> MQ-02 -> ... -> MQ-10) and
 * cannot run concurrently with another active main quest.
 */
export function canStartQuest(
  questDef: Pick<QuestDefinition, "id" | "questType" | "npcId">,
  playerQuestProgress: readonly QuestProgress[],
): CanStartQuestResult {
  if (questDef.questType === "main") {
    const activeMainGlobal = playerQuestProgress.find(
      (progress) => progress.status === "in_progress" && progress.questType === "main" && progress.questId !== questDef.id,
    );
    if (activeMainGlobal) {
      return {
        allowed: false,
        reason: `Selesaikan quest aktif "${activeMainGlobal.questId}" terlebih dahulu sebelum mengambil quest lain.`,
      };
    }

    const prevId = getPreviousMainQuestId(questDef.id);
    if (prevId) {
      const prevStatus = playerQuestProgress.find((progress) => progress.questId === prevId)?.status;
      if (prevStatus !== "completed") {
        return {
          allowed: false,
          reason: `Selesaikan "${prevId}" terlebih dahulu sebelum mengambil "${questDef.id}".`,
        };
      }
    }
  }

  if (questDef.questType === "daily" || !questDef.npcId) return { allowed: true };

  const activeForNpc = playerQuestProgress.filter(
    (progress) => progress.status === "in_progress" && progress.npcId === questDef.npcId,
  );

  const activeMain = activeForNpc.find((progress) => progress.questType === "main" && progress.questId !== questDef.id);
  if (activeMain) {
    return {
      allowed: false,
      reason: `NPC ini sedang menjalankan main quest "${activeMain.questId}". Selesaikan dulu sebelum mengambil quest lain dari NPC ini.`,
    };
  }

  if (questDef.questType === "side") {
    const activeSide = activeForNpc.find((progress) => progress.questType === "side" && progress.questId !== questDef.id);
    if (activeSide) {
      return {
        allowed: false,
        reason: `NPC ini sedang menjalankan side quest "${activeSide.questId}". Selesaikan dulu sebelum mengambil side quest lain dari NPC ini.`,
      };
    }
  }

  // Main quests are intentionally not blocked by an active side quest.
  return { allowed: true };
}

export function validateQuestDefinition(quest: QuestDefinition): void {
  if (!quest.id.trim()) throw new Error("Quest id must not be empty");
  if (!quest.village.trim()) throw new Error(`Quest ${quest.id} must have a village`);
  if (!quest.title.trim()) throw new Error(`Quest ${quest.id} must have a title`);
  if (quest.expReward !== undefined && (!Number.isInteger(quest.expReward) || quest.expReward < 0)) throw new RangeError(`Quest ${quest.id} has invalid expReward`);
  if (!Array.isArray(quest.objectives) || quest.objectives.length === 0) throw new Error(`Quest ${quest.id} must have at least one objective`);
  for (const objective of quest.objectives) {
    if (!Number.isInteger(objective.requiredCount) || objective.requiredCount < 1) throw new RangeError(`Quest ${quest.id} has invalid requiredCount`);
    if (!Number.isInteger(objective.currentCount) || objective.currentCount < 0 || objective.currentCount > objective.requiredCount) {
      throw new RangeError(`Quest ${quest.id} has invalid currentCount`);
    }
  }
}


export interface QuestActionEvent {
  type: QuestObjectiveType;
  targetId?: string;
  quantity?: number;
}

export interface QuestObjectiveProgressResult {
  objectives: QuestObjective[];
  status: QuestProgressStatus;
  changed: boolean;
}

/** Apply one authoritative gameplay action to a quest's matching objectives. */
export function applyQuestAction(
  objectives: readonly QuestObjective[],
  currentStatus: QuestProgressStatus,
  action: QuestActionEvent,
): QuestObjectiveProgressResult {
  if (currentStatus !== "in_progress") return { objectives: objectives.map((objective) => ({ ...objective })), status: currentStatus, changed: false };
  const quantity = action.quantity ?? 1;
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError("action quantity must be a positive safe integer");

  let changed = false;
  const nextObjectives = objectives.map((objective) => {
    const targetMatches = objective.targetId === undefined || objective.targetId === action.targetId;
    if (objective.type !== action.type || !targetMatches || objective.currentCount >= objective.requiredCount) return { ...objective };
    const currentCount = Math.min(objective.requiredCount, objective.currentCount + quantity);
    if (currentCount !== objective.currentCount) changed = true;
    return { ...objective, currentCount };
  });
  const completed = nextObjectives.length > 0 && nextObjectives.every((objective) => objective.currentCount >= objective.requiredCount);
  return { objectives: nextObjectives, status: completed ? "completed" : currentStatus, changed };
}

export function createQuestProgress(quest: QuestDefinition): QuestProgress {
  validateQuestDefinition(quest);
  return {
    questId: quest.id,
    questType: quest.questType,
    npcId: quest.npcId,
    status: "not_started",
    objectives: quest.objectives.map((objective) => ({ ...objective, currentCount: 0 })),
  };
}
