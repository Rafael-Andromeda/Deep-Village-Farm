import Phaser from "phaser";
import BootScene from "@/game/scenes/BootScene";
import PreloadScene from "@/game/scenes/PreloadScene";
import MainMenuScene from "@/game/scenes/MainMenuScene";
import WorldScene from "@/game/scenes/WorldScene";
import UIScene from "@/game/scenes/UIScene";

export const gameConfig: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: "app",
  width: 960,
  height: 640,
  backgroundColor: "#1c2b1a",
  pixelArt: true,
  roundPixels: true,
  physics: {
    default: "arcade",
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  scene: [BootScene, PreloadScene, MainMenuScene, WorldScene, UIScene],
};
