import Phaser from "phaser";
import { SCENES, VILLAGES } from "@/game/config/constants";

type UiSceneData = { village?: string };

export default class UIScene extends Phaser.Scene {
  private areaLabel?: Phaser.GameObjects.Text;
  private meadowButton?: Phaser.GameObjects.Text;
  private oasisButton?: Phaser.GameObjects.Text;

  constructor() {
    super(SCENES.UI);
  }

  create(data: UiSceneData = {}): void {
    this.areaLabel = this.add.text(14, 14, this.getAreaName(data.village), {
      fontFamily: "monospace",
      fontSize: "14px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 9, y: 7 },
    }).setScrollFactor(0).setDepth(1000);

    this.add.text(14, 48, "WASD / Arrow Keys: Move", {
      fontFamily: "monospace",
      fontSize: "12px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 9, y: 6 },
    }).setScrollFactor(0).setDepth(1000);

    this.meadowButton = this.add.text(14, 84, "Meadow [M]", this.navigationStyle())
      .setScrollFactor(0).setDepth(1000).setInteractive({ useHandCursor: true });
    this.oasisButton = this.add.text(132, 84, "Oasis [O]", this.navigationStyle())
      .setScrollFactor(0).setDepth(1000).setInteractive({ useHandCursor: true });
    this.meadowButton.on("pointerdown", () => this.events.emit("area:request", VILLAGES.MEADOW_WINDMILL));
    this.oasisButton.on("pointerdown", () => this.events.emit("area:request", VILLAGES.HIDDEN_OASIS));

    this.events.on("area:changed", this.handleAreaChanged, this);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.events.off("area:changed", this.handleAreaChanged, this);
      this.areaLabel = undefined;
      this.meadowButton?.removeAllListeners();
      this.oasisButton?.removeAllListeners();
      this.meadowButton = undefined;
      this.oasisButton = undefined;
    });
    this.handleAreaChanged(data.village ?? VILLAGES.MEADOW_WINDMILL);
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
    this.areaLabel?.setText(this.getAreaName(village));
    this.meadowButton?.setAlpha(village === VILLAGES.MEADOW_WINDMILL ? 1 : 0.65);
    this.oasisButton?.setAlpha(village === VILLAGES.HIDDEN_OASIS ? 1 : 0.65);
  }

  private getAreaName(village?: string): string {
    return village === VILLAGES.HIDDEN_OASIS ? "Hidden Oasis · Exploration" : "Meadow Windmill";
  }
}
