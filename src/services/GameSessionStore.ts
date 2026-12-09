import { TOOLS, VILLAGES, type ToolKey } from "@/game/config/constants";
import type { QuestDefinition, QuestProgress } from "@/types/quest.types";
import { ApiClient, type CatalogResponse, type ServerPlayerState } from "./ApiClient";
import type { StoredSession } from "./StorageService";

type VillageKey = typeof VILLAGES[keyof typeof VILLAGES];

export type SessionListener = () => void;

export function makeEventId(prefix: string): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Holds the latest server-loaded snapshot in memory for active Phaser scenes and overlays.
 * Never persists gameplay state locally; all mutations come from backend responses + reload.
 */
class GameSessionStoreImpl {
  session: StoredSession | null = null;
  playerState: ServerPlayerState | null = null;
  questDefinitions: QuestDefinition[] = [];
  questProgress: QuestProgress[] = [];
  catalog: CatalogResponse = { crops: [], seeds: [], items: [] };
  selectedTool: ToolKey = TOOLS.HOE;
  selectedSeedId = "seed-carrot";
  statusBanner: { text: string; tone: "info" | "success" | "error" } | null = null;
  modalOpen = false;

  private lastVillagePositions: Partial<Record<VillageKey, { x: number; y: number }>> = {};
  private listeners = new Set<SessionListener>();
  private bannerTimer?: number;

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    this.listeners.forEach((listener) => listener());
  }

  setSession(session: StoredSession | null): void {
    this.session = session;
    if (!session) {
      this.playerState = null;
      this.questDefinitions = [];
      this.questProgress = [];
      this.catalog = { crops: [], seeds: [], items: [] };
      this.lastVillagePositions = {};
      this.modalOpen = false;
    }
    this.emit();
  }

  setSelectedTool(tool: ToolKey): void {
    this.selectedTool = tool;
    this.emit();
  }

  setSelectedSeedId(seedId: string): void {
    this.selectedSeedId = seedId;
    this.emit();
  }

  setModalOpen(open: boolean): void {
    this.modalOpen = open;
    this.emit();
  }

  notify(text: string, tone: "info" | "success" | "error" = "info"): void {
    this.statusBanner = { text, tone };
    if (this.bannerTimer) {
      window.clearTimeout(this.bannerTimer);
    }
    this.bannerTimer = window.setTimeout(() => {
      this.statusBanner = null;
      this.emit();
    }, 4500);
    this.emit();
  }

  recordVillagePosition(village: VillageKey, x: number, y: number): void {
    if (Number.isFinite(x) && Number.isFinite(y) && (x !== 0 || y !== 0)) {
      this.lastVillagePositions[village] = { x, y };
    }
  }

  getSpawnForVillage(village: VillageKey): { x: number; y: number } | null {
    const cached = this.lastVillagePositions[village];
    if (cached) return cached;
    const progress = this.playerState?.progress;
    if (
      progress &&
      progress.currentVillage === village &&
      Number.isFinite(progress.posX) &&
      Number.isFinite(progress.posY) &&
      (progress.posX !== 0 || progress.posY !== 0)
    ) {
      return { x: progress.posX, y: progress.posY };
    }
    return null;
  }

  async initLocalSession(): Promise<ServerPlayerState> {
    if (!this.session) {
      this.session = {
        token: "local-cbt",
        expiresAt: Number.MAX_SAFE_INTEGER,
        user: { id: 1, username: "Petani CBT", role: "user" },
      };
    }
    return this.refreshFromServer();
  }

  async resetLocalProgress(): Promise<ServerPlayerState> {
    await ApiClient.resetLocalSave();
    this.lastVillagePositions = {};
    this.selectedTool = TOOLS.HOE;
    this.selectedSeedId = "seed-carrot";
    return this.initLocalSession();
  }

  async refreshFromServer(): Promise<ServerPlayerState> {
    const needCatalog = this.catalog.crops.length === 0;
    const [state, quests, catalog] = await Promise.all([
      ApiClient.loadPlayer(),
      ApiClient.getQuests(),
      needCatalog ? ApiClient.getCatalog() : Promise.resolve(this.catalog),
    ]);
    this.playerState = state;
    this.questDefinitions = quests.definitions;
    this.questProgress = quests.progress;
    this.catalog = catalog;
    if (state.progress.posX !== 0 || state.progress.posY !== 0) {
      this.lastVillagePositions[state.progress.currentVillage] = {
        x: state.progress.posX,
        y: state.progress.posY,
      };
    }
    this.emit();
    return state;
  }
}

export const GameSessionStore = new GameSessionStoreImpl();
