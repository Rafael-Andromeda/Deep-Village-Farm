import { MEADOW_FARM_PLOTS } from "@/data/villages/meadow-windmill/meadow-world-layout";
import { getActiveQuestClue } from "@/features/quest/QuestClues";
import { TOOLS } from "@/game/config/constants";
import { ApiClient, ApiError, type CropCatalogEntry, type ServerFarmPlot } from "@/services/ApiClient";
import { GameSessionStore, makeEventId } from "@/services/GameSessionStore";
import { QuestObjectiveType } from "@/types/quest.types";

function cropSpriteBadge(frameIndex: number, sizePx = 28): HTMLDivElement {
  const el = document.createElement("div");
  const scale = sizePx / 16;
  const totalWidth = 25 * 16 * scale;
  Object.assign(el.style, {
    width: `${sizePx}px`,
    height: `${sizePx}px`,
    backgroundImage: "url(/assets/sprites/crops_growth.png)",
    backgroundRepeat: "no-repeat",
    backgroundSize: `${totalWidth}px ${sizePx}px`,
    backgroundPosition: `-${frameIndex * sizePx}px 0px`,
    imageRendering: "pixelated",
    margin: "0 auto",
    flexShrink: "0",
  });
  return el;
}

export class FarmPopupOverlay {
  private root: HTMLDivElement;
  private isOpen = false;
  private loading = false;
  private statusMessage = "";
  private statusIsError = false;
  private unsubscribe?: () => void;
  private pollTimer?: number;

  constructor(
    parent: HTMLElement,
    private readonly onPlotsChanged: () => void,
  ) {
    this.root = document.createElement("div");
    this.root.id = "dvf-farm-overlay";
    Object.assign(this.root.style, {
      position: "fixed",
      inset: "0",
      display: "none",
      alignItems: "center",
      justifyContent: "center",
      background: "rgba(8, 15, 10, 0.58)",
      zIndex: "30",
      fontFamily: "monospace",
      padding: "16px",
    });
    parent.appendChild(this.root);
    this.unsubscribe = GameSessionStore.subscribe(() => {
      if (this.isOpen) this.render();
    });
  }

  get visible(): boolean {
    return this.isOpen;
  }

  open(): void {
    if (this.isOpen) return;
    this.isOpen = true;
    this.statusMessage = "";
    this.statusIsError = false;
    GameSessionStore.setModalOpen(true);
    this.startPolling();
    void GameSessionStore.refreshFromServer().catch(() => {});
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.stopPolling();
    this.root.style.display = "none";
    GameSessionStore.setModalOpen(false);
  }

  private startPolling(): void {
    this.stopPolling();
    this.pollTimer = window.setInterval(() => {
      if (!this.isOpen || this.loading) return;
      const hasGrowing = (GameSessionStore.playerState?.farmPlots ?? []).some((p) => p.status === "growing");
      if (!hasGrowing) return;
      void GameSessionStore.refreshFromServer()
        .then(() => this.onPlotsChanged())
        .catch(() => {});
    }, 2000);
  }

  private stopPolling(): void {
    if (this.pollTimer !== undefined) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
  }

  private formatQuestBanner(completed: Array<{ questId: string; expReward: number }>): string {
    if (completed.length === 0) return "";
    return ` Quest selesai: ${completed.map((q) => `${q.questId} (+${q.expReward} EXP)`).join(", ")}!`;
  }

  private async runPlotAction(label: string, fn: () => Promise<void>): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    this.statusMessage = `${label}...`;
    this.statusIsError = false;
    this.render();
    try {
      await fn();
    } catch (err) {
      this.statusMessage = err instanceof ApiError ? err.message : "Aksi farming gagal.";
      this.statusIsError = true;
      GameSessionStore.notify(this.statusMessage, "error");
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private hasActiveTillQuest(): boolean {
    return GameSessionStore.questProgress.some(
      (q) =>
        q.status === "in_progress" &&
        q.objectives.some((o) => o.type === QuestObjectiveType.TILL_SOIL && o.currentCount < o.requiredCount),
    );
  }

  private async handlePlotClick(plotId: string, state?: ServerFarmPlot): Promise<void> {
    const canRetillForQuest = Boolean(state?.tilled && state.status === "empty" && this.hasActiveTillQuest() && GameSessionStore.selectedTool === TOOLS.HOE);
    if (!state || !state.tilled || canRetillForQuest) {
      await this.runPlotAction(`Mencangkul ${plotId}`, async () => {
        const res = await ApiClient.tillSoil(plotId, makeEventId("till"));
        await GameSessionStore.refreshFromServer();
        this.onPlotsChanged();
        this.statusMessage = `${plotId} dicangkul.${this.formatQuestBanner(res.completedQuests)}`;
        this.statusIsError = false;
        GameSessionStore.notify(this.statusMessage, "success");
      });
      return;
    }

    if (state.status === "ready_to_harvest") {
      await this.runPlotAction(`Memanen ${plotId}`, async () => {
        const res = await ApiClient.harvestCrop(plotId, makeEventId("harvest"));
        await GameSessionStore.refreshFromServer();
        this.onPlotsChanged();
        this.statusMessage = `Panen ${res.harvestedItemId} x${res.quantity} (+${res.expAwarded} EXP)!${this.formatQuestBanner(res.completedQuests)}`;
        this.statusIsError = false;
        GameSessionStore.notify(this.statusMessage, "success");
      });
      return;
    }

    if (state.status === "withered") {
      await this.runPlotAction(`Membersihkan ${plotId}`, async () => {
        await ApiClient.clearPlot(plotId, makeEventId("clear"));
        await GameSessionStore.refreshFromServer();
        this.onPlotsChanged();
        this.statusMessage = `${plotId} dibersihkan dan siap ditanami lagi.`;
        this.statusIsError = false;
      });
      return;
    }

    if (state.status === "growing") {
      await this.runPlotAction(`Menyiram ${plotId}`, async () => {
        const res = await ApiClient.waterCrop(plotId, makeEventId("water"));
        await GameSessionStore.refreshFromServer();
        this.onPlotsChanged();
        this.statusMessage = `${plotId} disiram.${this.formatQuestBanner(res.completedQuests)}`;
        this.statusIsError = false;
        GameSessionStore.notify(this.statusMessage, "success");
      });
      return;
    }

    // Empty tilled plot -> plant selected seed
    const seedId = GameSessionStore.selectedSeedId;
    await this.runPlotAction(`Menanam ${seedId} di ${plotId}`, async () => {
      const res = await ApiClient.plantCrop(plotId, seedId, makeEventId("plant"));
      await GameSessionStore.refreshFromServer();
      this.onPlotsChanged();
      this.statusMessage = `${res.cropId} ditanam di ${plotId}.${this.formatQuestBanner(res.completedQuests)}`;
      this.statusIsError = false;
      GameSessionStore.notify(this.statusMessage, "success");
    });
  }

  private async handleBatchAction(mode: "till" | "plant" | "water" | "harvest"): Promise<void> {
    if (this.loading) return;
    const plotMap = new Map((GameSessionStore.playerState?.farmPlots ?? []).map((p) => [p.plotId, p]));
    const cropMap = new Map<string, CropCatalogEntry>(GameSessionStore.catalog.crops.map((c) => [c.id, c]));
    const targets = MEADOW_FARM_PLOTS.filter((spec) => {
      const state = plotMap.get(spec.plotId);
      if (mode === "till") return !state || !state.tilled;
      if (mode === "plant") return Boolean(state?.tilled && state.status === "empty");
      if (mode === "water") {
        if (!state || state.status !== "growing" || !state.cropId) return false;
        const crop = cropMap.get(state.cropId);
        return crop ? state.wateredStagesCount < crop.waterRequiredPerStage : true;
      }
      return state?.status === "ready_to_harvest";
    });
    if (mode === "till" && targets.length === 0 && this.hasActiveTillQuest()) {
      const emptyTilled = MEADOW_FARM_PLOTS.find((spec) => {
        const st = plotMap.get(spec.plotId);
        return st?.tilled && st.status === "empty";
      });
      if (emptyTilled) targets.push(emptyTilled);
    }
    if (targets.length === 0) {
      this.statusMessage = "Tidak ada petak yang cocok untuk aksi massal tersebut.";
      this.statusIsError = false;
      this.render();
      return;
    }

    this.loading = true;
    this.statusIsError = false;
    let done = 0;
    let totalExp = 0;
    try {
      for (const spec of targets) {
        if (mode === "till") {
          const res = await ApiClient.tillSoil(spec.plotId, makeEventId("till"));
          totalExp += res.expAwarded;
        } else if (mode === "plant") {
          const res = await ApiClient.plantCrop(spec.plotId, GameSessionStore.selectedSeedId, makeEventId("plant"));
          totalExp += res.expAwarded;
        } else if (mode === "water") {
          const res = await ApiClient.waterCrop(spec.plotId, makeEventId("water"));
          totalExp += res.expAwarded;
        } else {
          const res = await ApiClient.harvestCrop(spec.plotId, makeEventId("harvest"));
          totalExp += res.expAwarded;
        }
        done += 1;
      }
      await GameSessionStore.refreshFromServer();
      this.onPlotsChanged();
      const expSuffix = totalExp > 0 ? ` (+${totalExp} EXP)` : "";
      this.statusMessage = mode === "harvest"
        ? `Berhasil memanen ${done} petak${expSuffix}!`
        : `Berhasil memproses ${done} petak (${mode})${expSuffix}.`;
      GameSessionStore.notify(this.statusMessage, "success");
    } catch (err) {
      await GameSessionStore.refreshFromServer().catch(() => {});
      this.onPlotsChanged();
      this.statusMessage = err instanceof ApiError ? `${err.message} (${done} petak selesai)` : "Sebagian aksi massal gagal.";
      this.statusIsError = true;
    } finally {
      this.loading = false;
      this.render();
    }
  }

  private async handleRestockSeed(seedId: string): Promise<void> {
    await this.runPlotAction(`Mengambil stok ${seedId}`, async () => {
      await ApiClient.restockSeed(seedId, 5, makeEventId("restock"));
      await GameSessionStore.refreshFromServer();
      GameSessionStore.setSelectedSeedId(seedId);
      this.statusMessage = `+5 ${seedId} ditambahkan ke inventory.`;
      this.statusIsError = false;
      GameSessionStore.notify(this.statusMessage, "success");
    });
  }

  private render(): void {
    if (!this.isOpen) {
      this.root.style.display = "none";
      return;
    }
    this.root.style.display = "flex";
    this.root.innerHTML = "";

    const panel = document.createElement("div");
    Object.assign(panel.style, {
      width: "min(760px, 96vw)",
      maxHeight: "90vh",
      overflowY: "auto",
      background: "rgba(21, 33, 24, 0.97)",
      border: "2px solid #9dc177",
      borderRadius: "10px",
      padding: "16px 18px",
      color: "#f4f1da",
      boxShadow: "0 16px 40px rgba(0, 0, 0, 0.65)",
    });

    const header = document.createElement("div");
    Object.assign(header.style, {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: "10px",
      borderBottom: "1px solid #3c5942",
      paddingBottom: "8px",
    });

    const title = document.createElement("div");
    title.innerHTML = `<strong style="font-size:15px;color:#e7f3ba;">Area Ladang — Meadow Windmill (10 Petak)</strong><br><span style="font-size:11px;color:#b2cfa4;">Cangkul → Tanam Benih → Siram Tiap Tahap → Panen (+10 EXP). Tersimpan ke SQLite.</span>`;
    header.appendChild(title);

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.dataset.testid = "farm-close-btn";
    closeBtn.textContent = "Tutup [F / ESC]";
    Object.assign(closeBtn.style, {
      background: "#36463b",
      color: "#f4f1da",
      border: "1px solid #6b8870",
      borderRadius: "6px",
      padding: "6px 10px",
      cursor: "pointer",
      fontFamily: "monospace",
    });
    closeBtn.onclick = () => this.close();
    header.appendChild(closeBtn);
    panel.appendChild(header);

    const toolBar = document.createElement("div");
    Object.assign(toolBar.style, { display: "flex", gap: "8px", marginBottom: "10px", flexWrap: "wrap" });

    const tools: Array<{ key: typeof TOOLS.HOE | typeof TOOLS.WATER_CAN; label: string; icon: string; note: string }> = [
      { key: TOOLS.HOE, label: "[1] Basic Hoe", icon: "/assets/sprites/hoe_icon.png", note: "Cangkul / Cabut" },
      { key: TOOLS.WATER_CAN, label: "[2] Watering Can", icon: "/assets/sprites/water_can_icon.png", note: "Siram Tanaman" },
    ];

    for (const t of tools) {
      const selected = GameSessionStore.selectedTool === t.key;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.testid = `farm-tool-${t.key}`;
      Object.assign(btn.style, {
        display: "flex",
        alignItems: "center",
        gap: "8px",
        padding: "6px 10px",
        background: selected ? "#47703a" : "#1b2a1f",
        border: `1px solid ${selected ? "#b8e08f" : "#4b6851"}`,
        borderRadius: "6px",
        color: "#f4f1da",
        cursor: "pointer",
        fontFamily: "monospace",
        fontSize: "12px",
      });
      btn.innerHTML = `<img src="${t.icon}" alt="${t.label}" width="24" height="24" style="image-rendering:pixelated;" /><span><strong>${t.label}</strong><br><small style="color:#c4dbb6;">${t.note}</small></span>`;
      btn.onclick = () => GameSessionStore.setSelectedTool(t.key);
      toolBar.appendChild(btn);
    }
    panel.appendChild(toolBar);

    const activeQuest = GameSessionStore.questProgress.find((q) => q.status === "in_progress");
    if (activeQuest) {
      const clueBox = document.createElement("div");
      clueBox.dataset.testid = "farm-quest-clue";
      clueBox.textContent = `Quest ${activeQuest.questId}: ${getActiveQuestClue(activeQuest)}`;
      Object.assign(clueBox.style, {
        padding: "7px 10px",
        borderRadius: "6px",
        marginBottom: "10px",
        fontSize: "11px",
        background: "rgba(62, 86, 40, 0.45)",
        border: "1px solid #9dc177",
        color: "#f6e7a7",
      });
      panel.appendChild(clueBox);
    }

    // Seed selector + CBT restock row
    const invMap = new Map((GameSessionStore.playerState?.inventory ?? []).map((i) => [i.itemId, i.quantity]));
    const unlockedSet = new Set((GameSessionStore.playerState?.unlockedSeeds ?? []).map((s) => s.seedId));
    const playerLevel = GameSessionStore.playerState?.progress.level ?? 1;

    const seedBar = document.createElement("div");
    seedBar.dataset.testid = "farm-seed-bar";
    Object.assign(seedBar.style, {
      display: "flex",
      gap: "6px",
      flexWrap: "wrap",
      marginBottom: "12px",
      padding: "8px",
      background: "rgba(10, 18, 13, 0.65)",
      border: "1px solid #354e3a",
      borderRadius: "6px",
    });

    for (const seed of GameSessionStore.catalog.seeds) {
      const qty = invMap.get(seed.id) ?? 0;
      const unlocked = unlockedSet.has(seed.id) || playerLevel >= seed.unlockLevel;
      const active = GameSessionStore.selectedSeedId === seed.id;
      const wrap = document.createElement("div");
      Object.assign(wrap.style, {
        display: "flex",
        alignItems: "center",
        gap: "6px",
        padding: "5px 8px",
        borderRadius: "6px",
        background: active ? "#355930" : "#1b291f",
        border: `1px solid ${active ? "#b4e08a" : "#405c45"}`,
        opacity: unlocked ? "1" : "0.55",
      });

      const pickBtn = document.createElement("button");
      pickBtn.type = "button";
      pickBtn.dataset.testid = `seed-pick-${seed.id}`;
      pickBtn.disabled = !unlocked;
      Object.assign(pickBtn.style, {
        display: "flex",
        alignItems: "center",
        gap: "6px",
        background: "transparent",
        border: "none",
        color: "#f4f1da",
        cursor: unlocked ? "pointer" : "not-allowed",
        fontFamily: "monospace",
        fontSize: "11px",
        padding: "0",
        textAlign: "left",
      });
      pickBtn.appendChild(cropSpriteBadge(seed.spriteFrame, 22));
      const lbl = document.createElement("span");
      lbl.innerHTML = `<strong>${seed.displayName.replace(" Seed", "")}</strong><br><small style="color:#c2dba8;">${unlocked ? `Stok: x${qty}` : `Buka Lv.${seed.unlockLevel}`}</small>`;
      pickBtn.appendChild(lbl);
      pickBtn.onclick = () => GameSessionStore.setSelectedSeedId(seed.id);
      wrap.appendChild(pickBtn);

      if (unlocked) {
        const restockBtn = document.createElement("button");
        restockBtn.type = "button";
        restockBtn.dataset.testid = `seed-restock-${seed.id}`;
        restockBtn.textContent = "+5";
        restockBtn.title = "Ambil +5 benih gratis untuk Closed Beta";
        restockBtn.disabled = this.loading;
        Object.assign(restockBtn.style, {
          padding: "3px 6px",
          fontSize: "10px",
          background: "#476e3a",
          color: "#ffffff",
          border: "1px solid #84b36d",
          borderRadius: "4px",
          cursor: "pointer",
          fontFamily: "monospace",
        });
        restockBtn.onclick = () => void this.handleRestockSeed(seed.id);
        wrap.appendChild(restockBtn);
      }

      seedBar.appendChild(wrap);
    }
    panel.appendChild(seedBar);

    if (this.statusMessage) {
      const msg = document.createElement("div");
      msg.dataset.testid = "farm-status";
      msg.textContent = this.statusMessage;
      Object.assign(msg.style, {
        padding: "8px 10px",
        borderRadius: "6px",
        marginBottom: "12px",
        fontSize: "12px",
        background: this.statusIsError ? "#4d1f24" : "#213c2a",
        border: `1px solid ${this.statusIsError ? "#d16b73" : "#70a868"}`,
        color: this.statusIsError ? "#ffd8dc" : "#dbf7d3",
      });
      panel.appendChild(msg);
    }

    const plotMap = new Map((GameSessionStore.playerState?.farmPlots ?? []).map((p) => [p.plotId, p]));
    const cropMap = new Map<string, CropCatalogEntry>(GameSessionStore.catalog.crops.map((c) => [c.id, c]));

    const batchBar = document.createElement("div");
    batchBar.dataset.testid = "farm-batch-bar";
    Object.assign(batchBar.style, { display: "flex", gap: "6px", flexWrap: "wrap", marginBottom: "10px" });
    const batches: Array<{ mode: "till" | "plant" | "water" | "harvest"; label: string; bg: string }> = [
      { mode: "till", label: "Cangkul Semua", bg: "#4a6c39" },
      { mode: "plant", label: "Tanam Semua", bg: "#3f6948" },
      { mode: "water", label: "Siram Semua", bg: "#2e6084" },
      { mode: "harvest", label: "Panen Semua", bg: "#9c7420" },
    ];
    for (const b of batches) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.dataset.testid = `farm-batch-${b.mode}`;
      btn.textContent = b.label;
      btn.disabled = this.loading;
      Object.assign(btn.style, {
        padding: "5px 9px",
        fontSize: "11px",
        fontFamily: "monospace",
        background: b.bg,
        color: "#ffffff",
        border: "1px solid rgba(255,255,255,0.22)",
        borderRadius: "5px",
        cursor: "pointer",
      });
      btn.onclick = () => void this.handleBatchAction(b.mode);
      batchBar.appendChild(btn);
    }
    panel.appendChild(batchBar);

    const grid = document.createElement("div");
    grid.dataset.testid = "farm-plots-grid";
    Object.assign(grid.style, {
      display: "grid",
      gridTemplateColumns: "repeat(5, minmax(0, 1fr))",
      gap: "9px",
    });

    for (const spec of MEADOW_FARM_PLOTS) {
      const state = plotMap.get(spec.plotId);
      const tilled = Boolean(state?.tilled);
      const crop = state?.cropId ? cropMap.get(state.cropId) : undefined;
      const status = state?.status ?? "empty";

      const card = document.createElement("div");
      card.dataset.testid = `farm-plot-card-${spec.plotId}`;
      const borderColor = status === "ready_to_harvest"
        ? "#e7cf5c"
        : status === "withered"
          ? "#a35b5b"
          : tilled
            ? "#b7885a"
            : "#6b965d";
      const bgColor = status === "ready_to_harvest"
        ? "#355228"
        : status === "withered"
          ? "#3b2626"
          : tilled
            ? "#4e3622"
            : "#2b4228";
      Object.assign(card.style, {
        background: bgColor,
        border: `2px solid ${borderColor}`,
        borderRadius: "8px",
        padding: "9px 7px",
        textAlign: "center",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        gap: "6px",
        minHeight: "126px",
      });

      const nameEl = document.createElement("div");
      nameEl.textContent = spec.label;
      Object.assign(nameEl.style, { fontWeight: "bold", fontSize: "11px" });
      card.appendChild(nameEl);

      if (crop) {
        const baseFrame = crop.spriteBaseFrame ?? 0;
        const stageOffset = Math.min(Math.max(0, state?.currentStage ?? 0), crop.growthStages - 1);
        const spriteEl = cropSpriteBadge(baseFrame + stageOffset, 32);
        if (status === "withered") spriteEl.style.filter = "grayscale(90%) brightness(55%)";
        card.appendChild(spriteEl);
      }

      const statusEl = document.createElement("div");
      Object.assign(statusEl.style, { fontSize: "10px", color: "#dde8d3", lineHeight: "1.35" });
      if (!tilled) {
        statusEl.textContent = "Tanah Kosong";
      } else if (status === "empty") {
        statusEl.textContent = "Tilled (Siap Tanam)";
      } else if (status === "growing" && crop && state) {
        const watered = state.wateredStagesCount >= crop.waterRequiredPerStage;
        statusEl.textContent = `${crop.displayName} ${state.currentStage}/${crop.growthStages} · ${watered ? "Disiram ✓" : "Perlu Siram"}`;
      } else if (status === "ready_to_harvest" && crop) {
        statusEl.textContent = `${crop.displayName} Siap Panen!`;
        statusEl.style.color = "#f8e88c";
      } else if (status === "withered") {
        statusEl.textContent = "Tanaman Layu";
        statusEl.style.color = "#f2a5a5";
      }
      card.appendChild(statusEl);

      const actionBtn = document.createElement("button");
      actionBtn.type = "button";
      actionBtn.dataset.testid = `farm-plot-btn-${spec.plotId}`;
      actionBtn.disabled = this.loading;
      const showRetill = tilled && status === "empty" && this.hasActiveTillQuest() && GameSessionStore.selectedTool === TOOLS.HOE;
      if (!tilled) {
        actionBtn.textContent = "Cangkul";
        actionBtn.style.background = "#4f7d3e";
      } else if (showRetill) {
        actionBtn.textContent = "Cangkul (MQ-02)";
        actionBtn.style.background = "#4f7d3e";
      } else if (status === "ready_to_harvest") {
        actionBtn.textContent = "Panen";
        actionBtn.style.background = "#b88924";
      } else if (status === "withered") {
        actionBtn.textContent = "Cabut";
        actionBtn.style.background = "#8b3f3f";
      } else if (status === "growing") {
        actionBtn.textContent = "Siram";
        actionBtn.style.background = "#326d96";
      } else {
        const selectedCropName = GameSessionStore.selectedSeedId.replace("seed-", "");
        const seedQty = invMap.get(GameSessionStore.selectedSeedId) ?? 0;
        actionBtn.textContent = seedQty > 0 ? `Tanam (${selectedCropName})` : "Butuh Benih";
        actionBtn.style.background = seedQty > 0 ? "#4f7d3e" : "#5e5344";
      }
      Object.assign(actionBtn.style, {
        padding: "5px 4px",
        fontSize: "10px",
        fontFamily: "monospace",
        borderRadius: "5px",
        border: "none",
        cursor: "pointer",
        color: "#ffffff",
      });
      actionBtn.onclick = () => void this.handlePlotClick(spec.plotId, state);
      card.appendChild(actionBtn);

      grid.appendChild(card);
    }

    panel.appendChild(grid);
    this.root.appendChild(panel);
  }

  destroy(): void {
    this.close();
    this.unsubscribe?.();
    this.unsubscribe = undefined;
    this.root.remove();
  }
}
