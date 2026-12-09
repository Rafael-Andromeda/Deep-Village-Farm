import Phaser from "phaser";
import meadowMapRaw from "../../../public/assets/maps/meadow-windmill/map.tmj?raw";
import oasisMapRaw from "../../../public/assets/maps/hidden-oasis/map.tmj?raw";
import type { TiledMapData } from "@/types/tiled-map";
import { SCENES } from "@/game/config/constants";

const meadowMap = JSON.parse(meadowMapRaw) as TiledMapData;
const oasisMap = JSON.parse(oasisMapRaw) as TiledMapData;

function queueMapAssets(
  scene: Phaser.Scene,
  map: TiledMapData,
  mapUrl: string,
  keyPrefix: string,
): void {
  map.tilesets.forEach((tileset, index) => {
    if (!tileset.image) return;
    const key = `${keyPrefix}-tiles-${index}`;
    const imageUrl = new URL(tileset.image, `${window.location.origin}${mapUrl}`).toString();
    scene.load.image(key, imageUrl);
  });
}

export default class PreloadScene extends Phaser.Scene {
  constructor() {
    super(SCENES.PRELOAD);
  }

  preload(): void {
    this.load.tilemapTiledJSON("meadow-map", "/assets/maps/meadow-windmill/map.tmj");
    this.load.tilemapTiledJSON("oasis-map", "/assets/maps/hidden-oasis/map.tmj");
    queueMapAssets(this, meadowMap, "/assets/maps/meadow-windmill/map.tmj", "meadow");
    queueMapAssets(this, oasisMap, "/assets/maps/hidden-oasis/map.tmj", "oasis");
    this.load.spritesheet("player", "/assets/sprites/player-idle-walking.png", {
      frameWidth: 48,
      frameHeight: 48,
    });
    this.load.spritesheet("npc-cewe-petani", "/assets/sprites/cewe-petani.png", {
      frameWidth: 44,
      frameHeight: 44,
    });
    this.load.spritesheet("npc-cowok-blankonan", "/assets/sprites/cowok-blankonan.png", {
      frameWidth: 48,
      frameHeight: 48,
    });
    this.load.spritesheet("npc-cowopokonya", "/assets/sprites/cowopokonya.png", {
      frameWidth: 48,
      frameHeight: 48,
    });
    this.load.spritesheet("crops-growth", "/assets/sprites/crops_growth.png", {
      frameWidth: 16,
      frameHeight: 16,
    });
    this.load.image("hoe-icon", "/assets/sprites/hoe_icon.png");
    this.load.image("water-can-icon", "/assets/sprites/water_can_icon.png");
  }

  create(): void {
    this.scene.start(SCENES.MAIN_MENU);
  }
}
