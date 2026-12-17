import Phaser from "phaser";
import { SCENES, TOOLS, VILLAGES } from "@/game/config/constants";
import { formatObjectiveLabel, getActiveQuestClue, getStartQuestClue } from "@/features/quest/QuestClues";
import { canAccessVillage, getVillageRequiredLevel } from "@/features/village/VillageUnlock";
import { GameSessionStore } from "@/services/GameSessionStore";

type UiSceneData = { village?: string };

function formatGameClock(totalMinutes: number): string {
  const safe = Math.max(0, Math.floor(totalMinutes));
  const day = Math.floor(safe / 1440) + 1;
  const minuteOfDay = safe % 1440;
  const hh = String(Math.floor(minuteOfDay / 60)).padStart(2, "0");
  const mm = String(minuteOfDay % 60).padStart(2, "0");
  return `Hari ${day} · ${hh}:${mm}`;
}

export default class UIScene extends Phaser.Scene {
  private areaLabel?: Phaser.GameObjects.Text;
  private meadowButton?: Phaser.GameObjects.Text;
  private oasisButton?: Phaser.GameObjects.Text;
  private activeVillage: (typeof VILLAGES)[keyof typeof VILLAGES] = VILLAGES.MEADOW_WINDMILL;
  private hudRoot?: HTMLDivElement;
  private unsubscribeStore?: () => void;

  constructor() {
    super(SCENES.UI);
  }

  create(data: UiSceneData = {}): void {
    this.activeVillage = data.village === VILLAGES.HIDDEN_OASIS
      ? VILLAGES.HIDDEN_OASIS
      : VILLAGES.MEADOW_WINDMILL;

    this.areaLabel = this.add.text(14, 14, this.getAreaName(this.activeVillage), {
      fontFamily: "monospace",
      fontSize: "14px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 9, y: 7 },
    }).setScrollFactor(0).setDepth(1000);

    this.add.text(14, 48, "WASD/Arrow: Gerak · E: Bicara NPC · F: Area Ladang · 1/2: Tools", {
      fontFamily: "monospace",
      fontSize: "11px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 9, y: 6 },
    }).setScrollFactor(0).setDepth(1000);

    this.meadowButton = this.add.text(14, 80, "Meadow [M]", this.navigationStyle())
      .setScrollFactor(0).setDepth(1000).setInteractive({ useHandCursor: true });
    this.oasisButton = this.add.text(120, 80, "Oasis [O]", this.navigationStyle())
      .setScrollFactor(0).setDepth(1000).setInteractive({ useHandCursor: true });
    this.meadowButton.on("pointerdown", () => this.events.emit("area:request", VILLAGES.MEADOW_WINDMILL));
    this.oasisButton.on("pointerdown", () => this.events.emit("area:request", VILLAGES.HIDDEN_OASIS));

    const parent = this.game.canvas.parentElement ?? document.body;
    this.hudRoot = document.createElement("div");
    this.hudRoot.id = "dvf-hud-overlay";
    Object.assign(this.hudRoot.style, {
      position: "fixed",
      inset: "0",
      pointerEvents: "none",
      zIndex: "15",
      fontFamily: "monospace",
    });
    parent.appendChild(this.hudRoot);

    this.unsubscribeStore = GameSessionStore.subscribe(() => this.renderHud());
    this.events.on("area:changed", this.handleAreaChanged, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off("area:changed", this.handleAreaChanged, this);
      this.unsubscribeStore?.();
      this.unsubscribeStore = undefined;
      this.hudRoot?.remove();
      this.hudRoot = undefined;
      this.areaLabel = undefined;
      this.meadowButton?.removeAllListeners();
      this.oasisButton?.removeAllListeners();
      this.meadowButton = undefined;
      this.oasisButton = undefined;
    });

    this.handleAreaChanged(data.village ?? VILLAGES.MEADOW_WINDMILL);
    this.renderHud();
  }

  private navigationStyle(): Phaser.Types.GameObjects.Text.TextStyle {
    return {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 9, y: 6 },
    };
  }

  private handleAreaChanged(village: string): void {
    this.activeVillage = village === VILLAGES.HIDDEN_OASIS
      ? VILLAGES.HIDDEN_OASIS
      : VILLAGES.MEADOW_WINDMILL;
    this.areaLabel?.setText(this.getAreaName(village));
    this.syncVillageButtons();
    this.renderHud();
  }

  private syncVillageButtons(): void {
    const level = GameSessionStore.playerState?.progress.level ?? 1;
    const oasisUnlocked = canAccessVillage(VILLAGES.HIDDEN_OASIS, level);
    const reqLevel = getVillageRequiredLevel(VILLAGES.HIDDEN_OASIS);
    this.meadowButton?.setAlpha(this.activeVillage === VILLAGES.MEADOW_WINDMILL ? 1 : 0.65);
    if (this.oasisButton) {
      this.oasisButton.setText(oasisUnlocked ? "Oasis [O]" : `Oasis [Lv.${reqLevel}]`);
      this.oasisButton.setAlpha(!oasisUnlocked ? 0.45 : this.activeVillage === VILLAGES.HIDDEN_OASIS ? 1 : 0.65);
    }
  }

  private getAreaName(village?: string): string {
    return village === VILLAGES.HIDDEN_OASIS ? "Hidden Oasis · Exploration" : "Meadow Windmill";
  }

  private renderHud(): void {
    this.syncVillageButtons();
    if (!this.hudRoot) return;
    this.hudRoot.innerHTML = "";
    const session = GameSessionStore.session;
    const state = GameSessionStore.playerState;
    if (!session || !state) return;

    // Top-right HUD card: Level, EXP, Game Time, Area, Quest Progress, Inventory, Logout
    const topRight = document.createElement("div");
    topRight.dataset.testid = "hud-status-card";
    Object.assign(topRight.style, {
      position: "fixed",
      top: "12px",
      right: "12px",
      width: "min(320px, 46vw)",
      background: "rgba(17, 29, 21, 0.90)",
      border: "1px solid #759d5e",
      borderRadius: "8px",
      padding: "10px 12px",
      color: "#f2efda",
      fontSize: "11px",
      lineHeight: "1.45",
      pointerEvents: "auto",
      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.4)",
    });

    const headerRow = document.createElement("div");
    Object.assign(headerRow.style, { display: "flex", justifyContent: "space-between", alignItems: "center", gap: "6px", marginBottom: "6px" });
    headerRow.innerHTML = `<strong style="color:#e7f3ba;">${session.user.username}</strong>`;

    const actionWrap = document.createElement("div");
    Object.assign(actionWrap.style, { display: "flex", gap: "6px" });

    const menuBtn = document.createElement("button");
    menuBtn.type = "button";
    menuBtn.dataset.testid = "hud-menu-btn";
    menuBtn.textContent = "Menu";
    Object.assign(menuBtn.style, {
      padding: "3px 8px",
      fontSize: "10px",
      background: "#2d4334",
      color: "#e6f5de",
      border: "1px solid #6b9670",
      borderRadius: "4px",
      cursor: "pointer",
      fontFamily: "monospace",
    });
    menuBtn.onclick = () => this.events.emit("menu:request");
    actionWrap.appendChild(menuBtn);
    headerRow.appendChild(actionWrap);
    topRight.appendChild(headerRow);

    const stats = document.createElement("div");
    stats.dataset.testid = "hud-stats";
    stats.innerHTML = [
      `<div>Lv. <strong>${state.progress.level}</strong> · EXP: <strong>${state.progress.currentExp}/${state.progress.expToNextLevel}</strong></div>`,
      `<div>Waktu: ${formatGameClock(state.progress.gameMinuteElapsed)}</div>`,
      `<div>Area: ${this.getAreaName(this.activeVillage)}</div>`,
    ].join("");
    topRight.appendChild(stats);

    const questBox = document.createElement("div");
    questBox.dataset.testid = "hud-quests";
    Object.assign(questBox.style, { marginTop: "6px", borderTop: "1px solid #35503b", paddingTop: "6px" });
    const inProgress = GameSessionStore.questProgress.filter((q) => q.status === "in_progress");
    const completedCount = GameSessionStore.questProgress.filter((q) => q.status === "completed").length;
    if (inProgress.length > 0) {
      const lines = inProgress.slice(0, 2).map((q) => {
        const obj = q.objectives.map((o) => `${formatObjectiveLabel(o.type)} ${o.currentCount}/${o.requiredCount}`).join(", ");
        const clue = getActiveQuestClue(q);
        return `<div>• <strong>${q.questId}</strong>: ${obj}</div><div style="color:#f5df96;margin-top:2px;">Clue: ${clue}</div>`;
      }).join("");
      questBox.innerHTML = `<div style="color:#d6e9b6;">Quest Aktif (${completedCount}/${GameSessionStore.questDefinitions.length} selesai):</div>${lines}`;
    } else {
      const doneSet = new Set(GameSessionStore.questProgress.filter((q) => q.status === "completed").map((q) => q.questId));
      const nextDef = GameSessionStore.questDefinitions.find((d) => !doneSet.has(d.id));
      const nextHint = nextDef
        ? `<div style="color:#f0dca0;">Berikutnya: <strong>${nextDef.id}</strong> (${nextDef.title})</div><div style="color:#d8ebb9;margin-top:2px;">Clue: ${getStartQuestClue(nextDef)}</div>`
        : `<div style="color:#b8f0a4;">Semua quest Meadow Windmill selesai!</div>`;
      questBox.innerHTML = `<div style="color:#d6e9b6;">Quest: ${completedCount}/${GameSessionStore.questDefinitions.length} selesai</div>${nextHint}`;
    }
    topRight.appendChild(questBox);

    const invBox = document.createElement("div");
    invBox.dataset.testid = "hud-inventory";
    Object.assign(invBox.style, { marginTop: "6px", borderTop: "1px solid #35503b", paddingTop: "6px" });
    if (state.inventory.length === 0) {
      invBox.innerHTML = `<span style="color:#b8ccb0;">Inventory: Kosong (0 item)</span>`;
    } else {
      invBox.innerHTML = `<span style="color:#b8ccb0;">Inventory:</span> ` +
        state.inventory.map((item) => `${item.itemId} x${item.quantity}`).join(", ");
    }
    topRight.appendChild(invBox);

    if (this.activeVillage === VILLAGES.MEADOW_WINDMILL) {
      const farmBtn = document.createElement("button");
      farmBtn.type = "button";
      farmBtn.dataset.testid = "hud-farm-btn";
      farmBtn.textContent = "Kebun (10 Petak) [F]";
      Object.assign(farmBtn.style, {
        marginTop: "8px",
        width: "100%",
        padding: "5px 8px",
        background: "#3d6332",
        color: "#ffffff",
        border: "1px solid #82b068",
        borderRadius: "5px",
        cursor: "pointer",
        fontFamily: "monospace",
        fontSize: "11px",
      });
      farmBtn.onclick = () => this.events.emit("farm:toggle");
      topRight.appendChild(farmBtn);
    }

    this.hudRoot.appendChild(topRight);

    // Bottom-center Tools Hotbar (Basic Hoe + Basic Watering Can)
    const hotbar = document.createElement("div");
    hotbar.dataset.testid = "hud-tools-hotbar";
    Object.assign(hotbar.style, {
      position: "fixed",
      bottom: "14px",
      left: "50%",
      transform: "translateX(-50%)",
      display: "flex",
      gap: "8px",
      background: "rgba(17, 29, 21, 0.92)",
      border: "1px solid #759d5e",
      borderRadius: "8px",
      padding: "6px 10px",
      pointerEvents: "auto",
      boxShadow: "0 6px 20px rgba(0, 0, 0, 0.45)",
    });

    const toolSpecs = [
      { key: TOOLS.HOE, label: "[1] Hoe", icon: "/assets/sprites/hoe_icon.png", title: "Basic Hoe — Cangkul petak (TILL_SOIL)" },
      { key: TOOLS.WATER_CAN, label: "[2] Water Can", icon: "/assets/sprites/water_can_icon.png", title: "Basic Watering Can — Siram tanaman tumbuh (WATER_CROP)" },
    ];
    for (const tool of toolSpecs) {
      const active = GameSessionStore.selectedTool === tool.key;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.title = tool.title;
      btn.dataset.testid = `hud-tool-${tool.key}`;
      Object.assign(btn.style, {
        display: "flex",
        alignItems: "center",
        gap: "6px",
        padding: "5px 10px",
        background: active ? "#49733c" : "#1f3124",
        color: "#f4f1da",
        border: `2px solid ${active ? "#c3e696" : "#4e6c54"}`,
        borderRadius: "6px",
        cursor: "pointer",
        fontFamily: "monospace",
        fontSize: "11px",
      });
      btn.innerHTML = `<img src="${tool.icon}" alt="${tool.label}" width="24" height="24" style="image-rendering:pixelated;" /><span>${tool.label}</span>`;
      btn.onclick = () => GameSessionStore.setSelectedTool(tool.key);
      hotbar.appendChild(btn);
    }
    this.hudRoot.appendChild(hotbar);

    if (GameSessionStore.statusBanner) {
      const banner = document.createElement("div");
      banner.dataset.testid = "hud-banner";
      banner.textContent = GameSessionStore.statusBanner.text;
      const tone = GameSessionStore.statusBanner.tone;
      Object.assign(banner.style, {
        position: "fixed",
        bottom: "72px",
        left: "50%",
        transform: "translateX(-50%)",
        padding: "7px 14px",
        borderRadius: "6px",
        fontSize: "12px",
        color: tone === "error" ? "#ffd8dc" : "#e8f8dc",
        background: tone === "error" ? "rgba(85, 25, 31, 0.94)" : "rgba(25, 58, 34, 0.94)",
        border: `1px solid ${tone === "error" ? "#d66d76" : "#7dc06e"}`,
      });
      this.hudRoot.appendChild(banner);
    }
  }
}
