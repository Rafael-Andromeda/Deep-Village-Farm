import Phaser from "phaser";
import { SCENES } from "@/game/config/constants";

export default class BootScene extends Phaser.Scene {
  constructor() {
    super(SCENES.BOOT);
  }

  create(): void {
    this.scene.start(SCENES.PRELOAD);
  }
}
