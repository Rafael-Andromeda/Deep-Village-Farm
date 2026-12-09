import type { QuestDefinition, QuestProgress } from "@/types/quest.types";
import { LocalGameBackend } from "./LocalGameBackend";
import { StorageService, type StoredSession } from "./StorageService";

export interface ServerProgress {
  level: number;
  currentExp: number;
  expToNextLevel: number;
  currentVillage: "meadow-windmill" | "hidden-oasis";
  gameMinuteElapsed: number;
  lastSavedRealAt: number;
  posX: number;
  posY: number;
}

export interface ServerInventoryItem {
  itemId: string;
  quantity: number;
  slotIndex: number | null;
}

export interface ServerFarmPlot {
  plotId: string;
  tilled: boolean;
  cropId: string | null;
  plantedAtGameMinute: number | null;
  currentStage: number;
  lastWateredAtGameMinute: number | null;
  wateredStagesCount: number;
  status: "empty" | "growing" | "ready_to_harvest" | "withered";
  harvestCountSinceReplant: number;
}

export interface ServerPlayerState {
  progress: ServerProgress;
  inventory: ServerInventoryItem[];
  farmPlots: ServerFarmPlot[];
  quests: QuestProgress[];
  unlockedSeeds: Array<{ seedId: string }>;
  npcRelationships: Array<{ npcId: string; affinity: number }>;
}

export interface CropCatalogEntry {
  id: string;
  displayName: string;
  village: string;
  seedItemId: string;
  harvestItemId: string;
  growthStages: number;
  stageDurationMinutes: number[];
  waterRequiredPerStage: number;
  witherIfNotWateredHours: number;
  regrowable: boolean;
  regrowthDurationMinutes?: number;
  spriteBaseFrame?: number;
}

export interface SeedCatalogEntry {
  id: string;
  cropId: string;
  displayName: string;
  village: string;
  unlockLevel: number;
  spriteFrame: number;
}

export interface ItemCatalogEntry {
  id: string;
  displayName: string;
  kind: "seed" | "crop";
  cropId: string;
  spriteFrame: number;
}

export interface CatalogResponse {
  crops: CropCatalogEntry[];
  seeds: SeedCatalogEntry[];
  items: ItemCatalogEntry[];
}

export interface DialogueEntry {
  questId: string;
  title: string;
  village: string;
  locationAndTrigger: string;
  npcIds: string[];
  script: string[];
}

export interface QuestsResponse {
  definitions: QuestDefinition[];
  progress: QuestProgress[];
}

export interface ActionCompletion {
  questId: string;
  expReward: number;
}

export interface ActionResponse {
  ok: boolean;
  duplicate: boolean;
  completedQuests: ActionCompletion[];
  expAwarded: number;
}

export interface AdminPlayerSummary {
  id: number;
  username: string;
  lastLoginAt: number | null;
  level: number;
  currentExp: number;
  currentVillage: string;
}

export interface AdminPlayerDetail extends ServerPlayerState {
  user: { id: number; username: string; role: string; last_login_at: number | null };
  expLog: Array<{ amount: number; source: string; previousLevel: number; newLevel: number; createdAt: number }>;
}

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  if (configured && configured.trim()) {
    return configured.trim().replace(/\/+$/, "");
  }
  const host = typeof window !== "undefined" && window.location.hostname ? window.location.hostname : "localhost";
  const protocol = typeof window !== "undefined" && window.location.protocol === "https:" ? "https:" : "http:";
  return `${protocol}//${host}:3001`;
}

type UnauthorizedHandler = () => void;

function wrapLocal<T>(fn: () => T): Promise<T> {
  try {
    return Promise.resolve(fn());
  } catch (err) {
    const status = typeof (err as { status?: unknown })?.status === "number"
      ? (err as { status: number }).status
      : 409;
    const message = err instanceof Error ? err.message : "Aksi gagal dijalankan.";
    return Promise.reject(new ApiError(status, message));
  }
}

class ApiClientImpl {
  setUnauthorizedHandler(_handler: UnauthorizedHandler | undefined): void {
    // Standalone browser CBT mode runs locally without requiring login/auth tokens.
  }

  async resetLocalSave(): Promise<ServerPlayerState> {
    return wrapLocal(() => LocalGameBackend.resetSave());
  }

  async logout(position?: { posX: number; posY: number; currentVillage?: "meadow-windmill" | "hidden-oasis" }): Promise<void> {
    if (position) {
      await this.savePosition(position.posX, position.posY, position.currentVillage ?? "meadow-windmill");
    }
    StorageService.clearSession();
  }

  async loadPlayer(): Promise<ServerPlayerState> {
    return wrapLocal(() => LocalGameBackend.loadPlayer());
  }

  async savePosition(posX: number, posY: number, currentVillage: "meadow-windmill" | "hidden-oasis"): Promise<{ ok: boolean; savedAt: number }> {
    return wrapLocal(() => LocalGameBackend.savePosition(posX, posY, currentVillage));
  }

  async getCatalog(): Promise<CatalogResponse> {
    return wrapLocal(() => LocalGameBackend.getCatalog());
  }

  async getDialogue(params?: { npcId?: string; questId?: string }): Promise<{ source: string; map: string; dialogues: DialogueEntry[] }> {
    return wrapLocal(() => LocalGameBackend.getDialogue(params));
  }

  async getQuests(): Promise<QuestsResponse> {
    return wrapLocal(() => LocalGameBackend.getQuests());
  }

  async startQuest(questId: string): Promise<{ ok: boolean; questId: string; alreadyStarted: boolean }> {
    return wrapLocal(() => LocalGameBackend.startQuest(questId));
  }

  async talkToNpc(npcId: string, _eventId: string): Promise<ActionResponse> {
    return wrapLocal(() => LocalGameBackend.talkToNpc(npcId));
  }

  async tillSoil(plotId: string, _eventId: string): Promise<ActionResponse> {
    return wrapLocal(() => LocalGameBackend.tillSoil(plotId));
  }

  async plantCrop(plotId: string, seedId: string, _eventId: string): Promise<ActionResponse & { cropId: string }> {
    return wrapLocal(() => LocalGameBackend.plantCrop(plotId, seedId));
  }

  async waterCrop(plotId: string, _eventId: string): Promise<ActionResponse> {
    return wrapLocal(() => LocalGameBackend.waterCrop(plotId));
  }

  async harvestCrop(plotId: string, _eventId: string): Promise<ActionResponse & { harvestedItemId: string; quantity: number }> {
    return wrapLocal(() => LocalGameBackend.harvestCrop(plotId));
  }

  async clearPlot(plotId: string, _eventId: string): Promise<ActionResponse> {
    return wrapLocal(() => LocalGameBackend.clearPlot(plotId));
  }

  async deliverItem(npcId: string, itemId: string, quantity: number, _eventId: string): Promise<ActionResponse & { deliveredQuantity: number; itemId: string }> {
    return wrapLocal(() => LocalGameBackend.deliverItem(npcId, itemId, quantity));
  }

  async restockSeed(seedId: string, quantity: number, _eventId: string): Promise<{ ok: boolean; seedId: string; quantity: number }> {
    return wrapLocal(() => LocalGameBackend.restockSeed(seedId, quantity));
  }

  async register(_username: string, _password: string): Promise<{ user: StoredSession["user"] }> {
    return Promise.resolve({ user: { id: 1, username: "Petani CBT", role: "user" } });
  }

  async login(_username: string, _password: string): Promise<StoredSession> {
    return Promise.resolve({ token: "local-cbt", expiresAt: Number.MAX_SAFE_INTEGER, user: { id: 1, username: "Petani CBT", role: "user" } });
  }

  async adminListPlayers(): Promise<{ players: AdminPlayerSummary[] }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminGetPlayer(_id: number): Promise<AdminPlayerDetail> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminSpawnItem(_id: number, _itemId: string, _quantity: number): Promise<{ ok: boolean }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminSetLevel(_id: number, _level: number): Promise<{ ok: boolean }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminSetExp(_id: number, _exp: number): Promise<{ ok: boolean }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminUnlockSeed(_id: number, _seedId: string): Promise<{ ok: boolean }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }

  async adminResetQuest(_id: number, _questId: string): Promise<{ ok: boolean }> {
    return Promise.reject(new ApiError(403, "Admin endpoint hanya tersedia saat server backend aktif."));
  }
}

export const ApiClient = new ApiClientImpl();
