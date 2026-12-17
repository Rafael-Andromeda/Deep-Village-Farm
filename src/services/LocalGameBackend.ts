import cropsData from "@/data/crops/crops.json";
import itemsData from "@/data/items/items.json";
import seedsData from "@/data/seeds/seeds.json";
import meadowDialogueData from "@/data/dialogue/meadow-windmill-map1.json";
import meadowNpcsData from "@/data/villages/meadow-windmill/npcs.json";
import meadowQuestsData from "@/data/villages/meadow-windmill/quests.json";
import { updateCropGrowth } from "@/features/farming/CropGrowth";
import { clearWitheredPlot, harvestCrop, plantCrop, tillSoil, waterCrop } from "@/features/farming/FarmingActions";
import { addItem, removeItem } from "@/features/inventory/InventoryManager";
import { expForAction } from "@/features/progression/ExperienceSystem";
import { grantExp } from "@/features/progression/LevelSystem";
import { applyQuestAction, canStartQuest, createQuestProgress, getPreviousMainQuestId, type QuestActionEvent } from "@/features/quest/QuestManager";
import { canAccessVillage, getVillageRequiredLevel } from "@/features/village/VillageUnlock";
import type { CropDefinition, FarmPlotState } from "@/types/crop.types";
import { QuestObjectiveType, type QuestDefinition, type QuestProgress } from "@/types/quest.types";
import { SeededRandom } from "@/utils/random";
import type {
  ActionCompletion,
  ActionResponse,
  CatalogResponse,
  CropCatalogEntry,
  DialogueEntry,
  ItemCatalogEntry,
  QuestsResponse,
  SeedCatalogEntry,
  ServerPlayerState,
} from "./ApiClient";

const STORAGE_KEY = "dvf_cbt_save_v1";
const GAME_MINUTES_PER_REAL_SECOND = 10;

const CROPS = cropsData as CropCatalogEntry[];
const SEEDS = seedsData as SeedCatalogEntry[];
const ITEMS = itemsData as ItemCatalogEntry[];
const QUESTS = meadowQuestsData as QuestDefinition[];
const NPCS = meadowNpcsData as Array<{ id: string; name: string; role: string }>;
const DIALOGUE = meadowDialogueData as { source: string; map: string; dialogues: DialogueEntry[] };

class LocalConflictError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface LocalSaveEnvelope {
  state: ServerPlayerState;
  rngState: number;
}

function createInitialState(): LocalSaveEnvelope {
  return {
    rngState: 0x5eed1234,
    state: {
      progress: {
        level: 1,
        currentExp: 0,
        expToNextLevel: 100,
        currentVillage: "meadow-windmill",
        gameMinuteElapsed: 480,
        lastSavedRealAt: Date.now(),
        posX: 0,
        posY: 0,
      },
      inventory: [],
      farmPlots: [],
      quests: [],
      unlockedSeeds: [{ seedId: "seed-carrot" }],
      npcRelationships: [],
    },
  };
}

function clonePlotToDomain(plot: ServerPlayerState["farmPlots"][number]): FarmPlotState {
  return {
    plotId: plot.plotId,
    tilled: plot.tilled,
    cropId: plot.cropId,
    plantedAtGameMinute: plot.plantedAtGameMinute ?? 0,
    currentStage: plot.currentStage,
    lastWateredAtGameMinute: plot.lastWateredAtGameMinute,
    wateredStagesCount: plot.wateredStagesCount,
    status: plot.status,
    harvestCountSinceReplant: plot.harvestCountSinceReplant,
  };
}

function syncUnlockedSeeds(state: ServerPlayerState): void {
  const existing = new Set(state.unlockedSeeds.map((s) => s.seedId));
  for (const seed of SEEDS) {
    if (state.progress.level >= seed.unlockLevel && !existing.has(seed.id)) {
      state.unlockedSeeds.push({ seedId: seed.id });
      existing.add(seed.id);
    }
  }
}

function applyExpAndLevel(envelope: LocalSaveEnvelope, amount: number): void {
  if (amount <= 0) return;
  const rng = new SeededRandom(envelope.rngState);
  const result = grantExp(
    {
      level: envelope.state.progress.level,
      currentExp: envelope.state.progress.currentExp,
      expToNextLevel: envelope.state.progress.expToNextLevel,
    },
    amount,
    (min, max) => rng.intInclusive(min, max),
  );
  envelope.state.progress.level = result.state.level;
  envelope.state.progress.currentExp = result.state.currentExp;
  envelope.state.progress.expToNextLevel = result.state.expToNextLevel;
  envelope.rngState = Math.floor(rng.next() * 0xffffffff) || 1;
  syncUnlockedSeeds(envelope.state);
}

function advanceClockAndCrops(envelope: LocalSaveEnvelope): number {
  const now = Date.now();
  const elapsedRealSec = Math.max(0, (now - envelope.state.progress.lastSavedRealAt) / 1000);
  const elapsedGame = Math.floor(elapsedRealSec * GAME_MINUTES_PER_REAL_SECOND);
  const nextMinute = envelope.state.progress.gameMinuteElapsed + elapsedGame;
  const cropById = new Map(CROPS.map((c) => [c.id, c as CropDefinition]));

  envelope.state.farmPlots = envelope.state.farmPlots.map((plot) => {
    if (plot.status !== "growing" || !plot.cropId) return plot;
    const crop = cropById.get(plot.cropId);
    if (!crop) return plot;
    return updateCropGrowth(clonePlotToDomain(plot), nextMinute, crop);
  });

  envelope.state.progress.gameMinuteElapsed = nextMinute;
  envelope.state.progress.lastSavedRealAt = now;
  return nextMinute;
}

function progressQuests(
  envelope: LocalSaveEnvelope,
  action: QuestActionEvent,
): { completedQuests: ActionCompletion[]; expAwarded: number } {
  const completedQuests: ActionCompletion[] = [];
  let expAwarded = 0;
  const defMap = new Map(QUESTS.map((q) => [q.id, q]));

  envelope.state.quests = envelope.state.quests.map((qp) => {
    if (qp.status !== "in_progress") return qp;
    const def = defMap.get(qp.questId);
    if (!def) return qp;
    const applied = applyQuestAction(qp.objectives, qp.status, action);
    if (!applied.changed) return qp;
    const updated: QuestProgress = {
      ...qp,
      objectives: applied.objectives,
      status: applied.status,
    };
    if (applied.status === "completed") {
      const reward = def.expReward ?? 0;
      if (reward > 0) {
        applyExpAndLevel(envelope, reward);
        expAwarded += reward;
      }
      completedQuests.push({ questId: qp.questId, expReward: reward });
    }
    return updated;
  });

  return { completedQuests, expAwarded };
}

class LocalGameBackendImpl {
  private readEnvelope(): LocalSaveEnvelope {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<LocalSaveEnvelope>;
        if (parsed?.state?.progress) {
          return {
            rngState: typeof parsed.rngState === "number" ? parsed.rngState : 0x5eed1234,
            state: parsed.state,
          };
        }
      }
    } catch {
      // Ignore malformed storage and recreate clean state.
    }
    const fresh = createInitialState();
    this.writeEnvelope(fresh);
    return fresh;
  }

  private writeEnvelope(envelope: LocalSaveEnvelope): void {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(envelope));
    } catch {
      // Ignore storage quota errors in restricted browser modes.
    }
  }

  resetSave(): ServerPlayerState {
    const fresh = createInitialState();
    this.writeEnvelope(fresh);
    return fresh.state;
  }

  loadPlayer(): ServerPlayerState {
    const env = this.readEnvelope();
    advanceClockAndCrops(env);
    syncUnlockedSeeds(env.state);
    if (!canAccessVillage(env.state.progress.currentVillage, env.state.progress.level)) {
      env.state.progress.currentVillage = "meadow-windmill";
      env.state.progress.posX = 0;
      env.state.progress.posY = 0;
    }
    this.writeEnvelope(env);
    return structuredClone(env.state);
  }

  savePosition(posX: number, posY: number, currentVillage: "meadow-windmill" | "hidden-oasis"): { ok: boolean; savedAt: number } {
    const env = this.readEnvelope();
    if (!canAccessVillage(currentVillage, env.state.progress.level)) {
      throw new LocalConflictError(409, `Hidden Oasis terbuka pada Level ${getVillageRequiredLevel(currentVillage)}`);
    }
    advanceClockAndCrops(env);
    env.state.progress.posX = posX;
    env.state.progress.posY = posY;
    env.state.progress.currentVillage = currentVillage;
    this.writeEnvelope(env);
    return { ok: true, savedAt: Date.now() };
  }

  getCatalog(): CatalogResponse {
    return { crops: CROPS, seeds: SEEDS, items: ITEMS };
  }

  getDialogue(params?: { npcId?: string; questId?: string }): { source: string; map: string; dialogues: DialogueEntry[] } {
    let dialogues = DIALOGUE.dialogues;
    if (params?.questId) {
      dialogues = dialogues.filter((d) => d.questId.split("/").includes(params.questId!));
    }
    if (params?.npcId) {
      dialogues = dialogues.filter((d) => d.npcIds.includes(params.npcId!));
    }
    return { source: DIALOGUE.source, map: DIALOGUE.map, dialogues };
  }

  getQuests(): QuestsResponse {
    const env = this.readEnvelope();
    return { definitions: QUESTS, progress: structuredClone(env.state.quests) };
  }

  startQuest(questId: string): { ok: boolean; questId: string; alreadyStarted: boolean } {
    const def = QUESTS.find((q) => q.id === questId);
    if (!def) throw new LocalConflictError(404, "Quest tidak ditemukan.");

    const env = this.readEnvelope();
    if (def.id === "MQ-10" && env.state.progress.level < 10) {
      throw new LocalConflictError(409, "MQ-10 requires player level 10");
    }

    const existing = env.state.quests.find((q) => q.questId === questId);
    if (existing?.status === "completed") {
      throw new LocalConflictError(409, "Quest already completed");
    }
    if (existing?.status === "in_progress") {
      return { ok: true, questId, alreadyStarted: true };
    }

    const otherActive = env.state.quests.find((q) => q.status === "in_progress" && q.questId !== questId);
    if (otherActive) {
      throw new LocalConflictError(409, `Selesaikan quest aktif "${otherActive.questId}" terlebih dahulu sebelum menerima quest lain.`);
    }

    const prevId = getPreviousMainQuestId(def.id);
    if (prevId && env.state.quests.find((q) => q.questId === prevId)?.status !== "completed") {
      throw new LocalConflictError(409, `Harus menyelesaikan ${prevId} terlebih dahulu sebelum mengambil ${def.id}.`);
    }

    const lockCheck = canStartQuest(def, env.state.quests);
    if (!lockCheck.allowed) {
      throw new LocalConflictError(409, lockCheck.reason ?? "Quest terkunci oleh quest aktif NPC.");
    }

    const nextProgress: QuestProgress = {
      ...createQuestProgress(def),
      status: "in_progress",
    };
    if (existing) {
      env.state.quests = env.state.quests.map((q) => (q.questId === questId ? nextProgress : q));
    } else {
      env.state.quests.push(nextProgress);
    }

    // MQ-02 grants Lily's starter seeds on first start.
    if (def.id === "MQ-02" && !existing) {
      syncUnlockedSeeds(env.state);
      const hasSeed = env.state.inventory.some((i) => i.itemId === "seed-carrot");
      if (!hasSeed) {
        env.state.inventory = addItem(env.state.inventory, "seed-carrot", 5).inventory;
      }
    }

    this.writeEnvelope(env);
    return { ok: true, questId, alreadyStarted: false };
  }

  talkToNpc(npcId: string): ActionResponse {
    if (!NPCS.some((n) => n.id === npcId)) {
      throw new LocalConflictError(404, "NPC tidak tersedia di Meadow Windmill.");
    }
    const env = this.readEnvelope();
    const readyToReport = env.state.quests.some(
      (q) =>
        q.status === "in_progress" &&
        q.objectives.every((o) => o.type === QuestObjectiveType.TALK_TO_NPC || o.currentCount >= o.requiredCount) &&
        q.objectives.some(
          (o) => o.type === QuestObjectiveType.TALK_TO_NPC && (!o.targetId || o.targetId === npcId) && o.currentCount < o.requiredCount,
        ),
    );
    if (!readyToReport) {
      throw new LocalConflictError(409, "Belum ada quest aktif yang siap dilaporkan kepada NPC ini.");
    }
    const { completedQuests, expAwarded } = progressQuests(env, {
      type: QuestObjectiveType.TALK_TO_NPC,
      targetId: npcId,
    });
    const rel = env.state.npcRelationships.find((r) => r.npcId === npcId);
    if (rel) rel.affinity += 1;
    else env.state.npcRelationships.push({ npcId, affinity: 1 });
    this.writeEnvelope(env);
    return { ok: true, duplicate: false, completedQuests, expAwarded };
  }

  tillSoil(plotId: string): ActionResponse {
    const env = this.readEnvelope();
    const existing = env.state.farmPlots.find((p) => p.plotId === plotId);
    const hasActiveTillQuest = env.state.quests.some(
      (q) => q.status === "in_progress" && q.objectives.some((o) => o.type === QuestObjectiveType.TILL_SOIL && o.currentCount < o.requiredCount),
    );
    if (existing?.tilled && !(hasActiveTillQuest && existing.status === "empty")) {
      throw new LocalConflictError(409, "Plot is already tilled");
    }
    const nextPlot = tillSoil(
      existing
        ? clonePlotToDomain(existing)
        : {
            plotId,
            tilled: false,
            cropId: null,
            plantedAtGameMinute: 0,
            currentStage: 0,
            lastWateredAtGameMinute: null,
            wateredStagesCount: 0,
            status: "empty",
            harvestCountSinceReplant: 0,
          },
    );
    if (existing) {
      env.state.farmPlots = env.state.farmPlots.map((p) => (p.plotId === plotId ? nextPlot : p));
    } else {
      env.state.farmPlots.push(nextPlot);
    }
    const { completedQuests, expAwarded } = progressQuests(env, { type: QuestObjectiveType.TILL_SOIL });
    this.writeEnvelope(env);
    return { ok: true, duplicate: false, completedQuests, expAwarded };
  }

  plantCrop(plotId: string, seedId: string): ActionResponse & { cropId: string } {
    const seed = SEEDS.find((s) => s.id === seedId);
    if (!seed) throw new LocalConflictError(409, "Seed definition not found");
    const crop = CROPS.find((c) => c.id === seed.cropId);
    if (!crop) throw new LocalConflictError(409, "Crop definition not found");

    const env = this.readEnvelope();
    const currentMinute = advanceClockAndCrops(env);
    const existing = env.state.farmPlots.find((p) => p.plotId === plotId);
    if (!existing) throw new LocalConflictError(409, "Petak harus dicangkul dulu sebelum ditanam.");

    const invStack = env.state.inventory.find((i) => i.itemId === seedId);
    if (!invStack || invStack.quantity < 1) {
      throw new LocalConflictError(409, `Stok ${seed.displayName} habis. Tekan tombol +5 untuk mengambil benih.`);
    }

    let planted: FarmPlotState;
    try {
      planted = plantCrop(clonePlotToDomain(existing), crop as CropDefinition, currentMinute);
    } catch (err) {
      throw new LocalConflictError(409, err instanceof Error ? err.message : "Tidak bisa menanam di petak ini.");
    }

    env.state.inventory = removeItem(env.state.inventory, seedId, 1).inventory;
    env.state.farmPlots = env.state.farmPlots.map((p) => (p.plotId === plotId ? planted : p));
    const { completedQuests, expAwarded } = progressQuests(env, {
      type: QuestObjectiveType.PLANT_CROP,
      targetId: crop.id,
    });
    this.writeEnvelope(env);
    return { ok: true, duplicate: false, cropId: crop.id, completedQuests, expAwarded };
  }

  waterCrop(plotId: string): ActionResponse {
    const env = this.readEnvelope();
    const currentMinute = advanceClockAndCrops(env);
    const existing = env.state.farmPlots.find((p) => p.plotId === plotId);
    if (!existing || !existing.cropId) throw new LocalConflictError(409, "Belum ada tanaman di petak ini.");
    const crop = CROPS.find((c) => c.id === existing.cropId);
    if (!crop) throw new LocalConflictError(409, "Definisi tanaman tidak ditemukan.");

    let watered: FarmPlotState;
    try {
      watered = waterCrop(clonePlotToDomain(existing), currentMinute);
    } catch (err) {
      throw new LocalConflictError(409, err instanceof Error ? err.message : "Tidak bisa menyiram petak ini.");
    }
    const synced = updateCropGrowth(watered, currentMinute, crop as CropDefinition);
    env.state.farmPlots = env.state.farmPlots.map((p) => (p.plotId === plotId ? synced : p));
    const { completedQuests, expAwarded } = progressQuests(env, {
      type: QuestObjectiveType.WATER_CROP,
      targetId: crop.id,
    });
    this.writeEnvelope(env);
    return { ok: true, duplicate: false, completedQuests, expAwarded };
  }

  harvestCrop(plotId: string): ActionResponse & { harvestedItemId: string; quantity: number } {
    const env = this.readEnvelope();
    const currentMinute = advanceClockAndCrops(env);
    const existing = env.state.farmPlots.find((p) => p.plotId === plotId);
    if (!existing || !existing.cropId) throw new LocalConflictError(409, "Belum ada tanaman di petak ini.");
    const crop = CROPS.find((c) => c.id === existing.cropId);
    if (!crop) throw new LocalConflictError(409, "Definisi tanaman tidak ditemukan.");

    let result: ReturnType<typeof harvestCrop>;
    try {
      result = harvestCrop(clonePlotToDomain(existing), crop as CropDefinition, currentMinute);
    } catch (err) {
      throw new LocalConflictError(409, err instanceof Error ? err.message : "Tanaman belum siap dipanen.");
    }

    const harvestExp = expForAction("HARVEST_CROP", 1);
    env.state.farmPlots = env.state.farmPlots.map((p) => (p.plotId === plotId ? result.plot : p));
    env.state.inventory = addItem(env.state.inventory, result.harvestedItemId, result.quantity).inventory;
    applyExpAndLevel(env, harvestExp);
    const { completedQuests, expAwarded: questExp } = progressQuests(env, {
      type: QuestObjectiveType.HARVEST_CROP,
      targetId: crop.id,
    });
    this.writeEnvelope(env);
    return {
      ok: true,
      duplicate: false,
      harvestedItemId: result.harvestedItemId,
      quantity: result.quantity,
      completedQuests,
      expAwarded: harvestExp + questExp,
    };
  }

  clearPlot(plotId: string): ActionResponse {
    const env = this.readEnvelope();
    const existing = env.state.farmPlots.find((p) => p.plotId === plotId);
    if (!existing) throw new LocalConflictError(409, "Petak tidak ditemukan.");
    let cleared: FarmPlotState;
    try {
      cleared = clearWitheredPlot(clonePlotToDomain(existing));
    } catch (err) {
      throw new LocalConflictError(409, err instanceof Error ? err.message : "Hanya tanaman layu yang bisa dicabut.");
    }
    env.state.farmPlots = env.state.farmPlots.map((p) => (p.plotId === plotId ? cleared : p));
    this.writeEnvelope(env);
    return { ok: true, duplicate: false, completedQuests: [], expAwarded: 0 };
  }

  deliverItem(npcId: string, itemId: string, quantity: number): ActionResponse & { deliveredQuantity: number; itemId: string } {
    const item = ITEMS.find((i) => i.id === itemId && i.kind === "crop");
    if (!item) throw new LocalConflictError(409, "Hanya hasil panen yang dapat diserahkan.");
    const env = this.readEnvelope();

    let maxRemaining = 0;
    let blockedByFarmingStep = false;
    for (const q of env.state.quests) {
      if (q.status !== "in_progress") continue;
      const hasMatchingDelivery = q.objectives.some(
        (obj) => obj.type === QuestObjectiveType.DELIVER_ITEM && (!obj.targetId || obj.targetId === npcId) && obj.currentCount < obj.requiredCount,
      );
      if (!hasMatchingDelivery) continue;
      const unfinishedPrerequisite = q.objectives.some(
        (obj) => obj.type !== QuestObjectiveType.DELIVER_ITEM && obj.currentCount < obj.requiredCount,
      );
      if (unfinishedPrerequisite) {
        blockedByFarmingStep = true;
        continue;
      }
      for (const obj of q.objectives) {
        if (obj.type === QuestObjectiveType.DELIVER_ITEM && (!obj.targetId || obj.targetId === npcId)) {
          maxRemaining = Math.max(maxRemaining, Math.max(0, obj.requiredCount - obj.currentCount));
        }
      }
    }
    if (maxRemaining <= 0) {
      throw new LocalConflictError(
        409,
        blockedByFarmingStep
          ? "Selesaikan tahap tanam dan panen pada quest aktif terlebih dahulu sebelum menyerahkan hasil panen."
          : "Tidak ada quest pengiriman aktif untuk NPC ini.",
      );
    }

    const deliverQty = Math.min(quantity, maxRemaining);
    const owned = env.state.inventory.find((i) => i.itemId === itemId)?.quantity ?? 0;
    if (owned < deliverQty) throw new LocalConflictError(409, `Stok ${itemId} tidak mencukupi.`);

    env.state.inventory = removeItem(env.state.inventory, itemId, deliverQty).inventory;
    let remaining = deliverQty;
    const completedQuests: ActionCompletion[] = [];
    let expAwarded = 0;
    const defMap = new Map(QUESTS.map((q) => [q.id, q]));

    env.state.quests = env.state.quests.map((qp) => {
      if (qp.status !== "in_progress" || remaining <= 0) return qp;
      const def = defMap.get(qp.questId);
      if (!def) return qp;
      let changed = false;
      const nextObjs = qp.objectives.map((o) => {
        if (o.type !== QuestObjectiveType.DELIVER_ITEM || (o.targetId && o.targetId !== npcId)) return o;
        const need = Math.max(0, o.requiredCount - o.currentCount);
        const take = Math.min(need, remaining);
        if (take <= 0) return o;
        remaining -= take;
        changed = true;
        return { ...o, currentCount: o.currentCount + take };
      });
      if (!changed) return qp;
      const done = nextObjs.every((o) => o.currentCount >= o.requiredCount);
      const updated: QuestProgress = {
        ...qp,
        objectives: nextObjs,
        status: done ? "completed" : "in_progress",
      };
      if (done) {
        const reward = def.expReward ?? 0;
        if (reward > 0) {
          applyExpAndLevel(env, reward);
          expAwarded += reward;
        }
        completedQuests.push({ questId: qp.questId, expReward: reward });
      }
      return updated;
    });

    this.writeEnvelope(env);
    return { ok: true, duplicate: false, deliveredQuantity: deliverQty, itemId, completedQuests, expAwarded };
  }

  restockSeed(seedId: string, quantity: number): { ok: boolean; seedId: string; quantity: number } {
    const seed = SEEDS.find((s) => s.id === seedId);
    if (!seed) throw new LocalConflictError(409, "Seed definition not found");
    const env = this.readEnvelope();
    syncUnlockedSeeds(env.state);
    const unlocked = env.state.unlockedSeeds.some((s) => s.seedId === seedId) || env.state.progress.level >= seed.unlockLevel;
    if (!unlocked) {
      throw new LocalConflictError(409, `Benih ${seed.displayName} terbuka pada Level ${seed.unlockLevel}`);
    }
    env.state.inventory = addItem(env.state.inventory, seedId, quantity).inventory;
    this.writeEnvelope(env);
    return { ok: true, seedId, quantity };
  }
}

export const LocalGameBackend = new LocalGameBackendImpl();
