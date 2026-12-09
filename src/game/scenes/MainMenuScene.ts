import Phaser from "phaser";
import { SCENES, VILLAGES } from "@/game/config/constants";

export default class MainMenuScene extends Phaser.Scene {
  private startButton?: Phaser.GameObjects.Text;
  private startKeys?: Phaser.Input.Keyboard.Key[];
  private started = false;

  constructor() {
    super(SCENES.MAIN_MENU);
  }

  create(): void {
    this.started = false;
    const { width, height } = this.scale;

    this.add.rectangle(width / 2, height / 2, width, height, 0x1c2b1a);
    this.add.text(width / 2, height * 0.34, "DEEP VILLAGE FARM", {
      fontFamily: "monospace",
      fontSize: "32px",
      color: "#f3f0d5",
      fontStyle: "bold",
    }).setOrigin(0.5);
    this.add.text(width / 2, height * 0.43, "A quiet life begins in Meadow Windmill", {
      fontFamily: "monospace",
      fontSize: "14px",
      color: "#c7d5ad",
    }).setOrigin(0.5);

    this.startButton = this.add.text(width / 2, height * 0.58, "[ START FARMING ]", {
      fontFamily: "monospace",
      fontSize: "18px",
      color: "#ffffff",
      backgroundColor: "#496b3b",
      padding: { x: 18, y: 12 },
    }).setOrigin(0.5).setInteractive({ useHandCursor: true });
    this.startButton.on("pointerover", this.handlePointerOver, this);
    this.startButton.on("pointerout", this.handlePointerOut, this);
    this.startButton.on("pointerdown", this.startGame, this);

    this.add.text(width / 2, height * 0.70, "WASD / Arrow Keys to move after starting", {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#c7d5ad",
    }).setOrigin(0.5);

    const keyboard = this.input.keyboard;
    if (keyboard) {
      this.startKeys = [keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.ENTER), keyboard.addKey(Phaser.Input.Keyboard.KeyCodes.SPACE)];
      this.startKeys.forEach((key) => key.once("down", this.startGame, this));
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
    this.scene.start(SCENES.WORLD, { village: VILLAGES.MEADOW_WINDMILL });
  }

  private cleanup(): void {
    this.startButton?.removeAllListeners();
    this.startButton = undefined;
    this.startKeys?.forEach((key) => {
      key.removeAllListeners();
      this.input.keyboard?.removeKey(key);
    });
    this.startKeys = undefined;
  }
}
