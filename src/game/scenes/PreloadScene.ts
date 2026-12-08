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
  }

  create(): void {
    this.scene.start(SCENES.WORLD, { village: "meadow-windmill" });
  }
}
