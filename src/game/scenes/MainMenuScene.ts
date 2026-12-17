import Phaser from "phaser";
import { SCENES, VILLAGES } from "@/game/config/constants";
import { canAccessVillage } from "@/features/village/VillageUnlock";
import { GameSessionStore } from "@/services/GameSessionStore";

export default class MainMenuScene extends Phaser.Scene {
  private startButton?: Phaser.GameObjects.Text;
  private resetButton?: Phaser.GameObjects.Text;
  private statusText?: Phaser.GameObjects.Text;
  private startKeys?: Phaser.Input.Keyboard.Key[];
  private started = false;

  constructor() {
    super(SCENES.MAIN_MENU);
  }

  create(): void {
    this.started = false;
    const { width, height } = this.scale;

    this.add.rectangle(width / 2, height / 2, width, height, 0x1c2b1a);
    this.add.text(width / 2, height * 0.28, "DEEP VILLAGE FARM", {
      fontFamily: "monospace",
      fontSize: "34px",
      color: "#f3f0d5",
      fontStyle: "bold",
    }).setOrigin(0.5);
    this.add.text(width / 2, height * 0.37, "A quiet life begins in Meadow Windmill", {
      fontFamily: "monospace",
      fontSize: "14px",
      color: "#c7d5ad",
    }).setOrigin(0.5);

    this.statusText = this.add.text(width / 2, height * 0.48, "", {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#e6efb7",
    }).setOrigin(0.5);

    this.startButton = this.add.text(width / 2, height * 0.58, "[ START FARMING ]", {
      fontFamily: "monospace",
      fontSize: "20px",
      color: "#ffffff",
      backgroundColor: "#496b3b",
      padding: { x: 20, y: 12 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    this.startButton.on("pointerover", this.handlePointerOver, this);
    this.startButton.on("pointerout", this.handlePointerOut, this);
    this.startButton.on("pointerdown", this.startGame, this);

    this.resetButton = this.add.text(width / 2, height * 0.70, "[ Reset Save (Mulai Baru) ]", {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#f3d5d5",
      backgroundColor: "#452d2f",
      padding: { x: 12, y: 7 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    this.resetButton.on("pointerdown", () => {
      void GameSessionStore.resetLocalProgress().then((state) => {
        this.statusText?.setText(`Save direset: Lv.${state.progress.level} · Siap mulai baru!`);
      });
    });

    this.add.text(width / 2, height * 0.82, "WASD / Arrow Keys: Gerak · E: Bicara NPC · F: Area Ladang · 1/2: Tools", {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#c7d5ad",
    }).setOrigin(0.5);

    void GameSessionStore.initLocalSession().then((state) => {
      this.statusText?.setText(
        `Save Tersedia · Lv.${state.progress.level} (${state.progress.currentExp}/${state.progress.expToNextLevel} EXP) · ${state.quests.filter((q) => q.status === "completed").length} Quest Selesai`,
      );
    });

    const keyboard = this.input.keyboard;
    if (keyboard) {
      keyboard.disableGlobalCapture();
      this.startKeys = [
        keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER, false),
        keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE, false),
      ];
      this.startKeys.forEach((key) => key.on("down", this.startGame, this));
    }

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this);
  }

  private handlePointerOver(): void {
    this.startButton?.setStyle({ backgroundColor: "#648d4d", color: "#ffffff" });
  }

  private handlePointerOut(): void {
    this.startButton?.setStyle({ backgroundColor: "#496b3b", color: "#ffffff" });
  }

  private startGame(): void {
    if (this.started) return;
    this.started = true;
    void GameSessionStore.initLocalSession().then((state) => {
      const targetVillage = state.progress.currentVillage === VILLAGES.HIDDEN_OASIS &&
        canAccessVillage(VILLAGES.HIDDEN_OASIS, state.progress.level)
        ? VILLAGES.HIDDEN_OASIS
        : VILLAGES.MEADOW_WINDMILL;
      if (targetVillage === VILLAGES.HIDDEN_OASIS) {
        this.scene.start(SCENES.WORLD, { village: VILLAGES.HIDDEN_OASIS });
        return;
      }
      this.scene.start(SCENES.WORLD, { village: VILLAGES.MEADOW_WINDMILL });
    });
  }

  private cleanup(): void {
    this.startButton?.removeAllListeners();
    this.startButton = undefined;
    this.resetButton?.removeAllListeners();
    this.resetButton = undefined;
    this.statusText = undefined;
    this.startKeys?.forEach((key) => {
      key.removeAllListeners();
      this.input.keyboard?.removeKey(key);
    });
    this.startKeys = undefined;
  }
}
