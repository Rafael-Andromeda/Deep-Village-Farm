import Phaser from "phaser";
import { SCENES } from "@/game/config/constants";

export default class MainMenuScene extends Phaser.Scene {
  constructor() {
    super(SCENES.MAIN_MENU);
  }

  create(): void {
    this.scene.start(SCENES.WORLD, { village: "meadow-windmill" });
  }
}
