import Phaser from "phaser";
import meadowMapRaw from "../../../public/assets/maps/meadow-windmill/map.tmj?raw";
import oasisMapRaw from "../../../public/assets/maps/hidden-oasis/map.tmj?raw";
import type { TiledMapData } from "@/types/tiled-map";
import { SCENES, VILLAGES } from "@/game/config/constants";
import Player from "@/game/entities/player/Player";
import PlayerController from "@/game/entities/player/PlayerController";

const meadowMapData = JSON.parse(meadowMapRaw) as TiledMapData;
const oasisMapData = JSON.parse(oasisMapRaw) as TiledMapData;

type VillageKey = typeof VILLAGES[keyof typeof VILLAGES];
type SceneData = { village?: VillageKey };

export default class WorldScene extends Phaser.Scene {
  private player?: Player;
  private playerController?: PlayerController;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private mapKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  private activeVillage: VillageKey = VILLAGES.MEADOW_WINDMILL;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];

  constructor() {
    super(SCENES.WORLD);
  }

  create(data: SceneData = {}): void {
    this.activeVillage = data.village === VILLAGES.HIDDEN_OASIS
      ? VILLAGES.HIDDEN_OASIS
      : VILLAGES.MEADOW_WINDMILL;

    const isOasis = this.activeVillage === VILLAGES.HIDDEN_OASIS;
    const mapKey = isOasis ? "oasis-map" : "meadow-map";
    const mapData = isOasis ? oasisMapData : meadowMapData;
    const prefix = isOasis ? "oasis" : "meadow";
    const map = this.make.tilemap({ key: mapKey });

    // Register every Tiled tileset against its loaded texture and original GID.
    const tilesets = mapData.tilesets.map((source, index) => {
      const imageKey = `${prefix}-tiles-${index}`;
      return map.addTilesetImage(
        source.name,
        imageKey,
        source.tilewidth,
        source.tileheight,
        source.margin ?? 0,
        source.spacing ?? 0,
        source.firstgid,
      );
    }).filter((tileset): tileset is Phaser.Tilemaps.Tileset => tileset !== null);

    for (const [index, layerData] of mapData.layers.entries()) {
      if (layerData.type !== "tilelayer") continue;
      const layer = map.createLayer(layerData.name, tilesets, 0, 0);
      if (!layer) {
        console.warn(`[WorldScene] Tile layer could not be created: ${layerData.name}`);
        continue;
      }
      layer.setDepth(index);
      layer.setVisible(layerData.visible !== false);
      // Oasis ships explicit collides tile properties. Meadow's supplied map
      // currently has no collision metadata, so no invented blockers are added.
      if (layerData.visible !== false) {
        layer.setCollisionByProperty({ collides: true });
        this.mapLayers.push(layer);
      }
    }

    const spawn = isOasis
      ? map.getObjectLayer("8_Doors_Spawn")?.objects.find((object) => object.name === "PlayerSpawn")
      : undefined;
    const startX = spawn?.x ?? map.widthInPixels / 2;
    const startY = spawn?.y ?? map.heightInPixels / 2;

    this.player = new Player(this, startX, startY);
    this.mapLayers.forEach((layer) => this.physics.add.collider(this.player!, layer));

    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setZoom(1);
    this.cameras.main.setDeadzone(96, 64);
    this.cameras.main.startFollow(this.player, true, 0.14, 0.14);
    this.cameras.main.roundPixels = true;

    if (!this.input.keyboard) {
      throw new Error("Keyboard input is unavailable; check game input configuration.");
    }
    this.cursors = this.input.keyboard.createCursorKeys();
    this.mapKeys = this.input.keyboard.addKeys("O,M") as Record<string, Phaser.Input.Keyboard.Key>;
    this.playerController = new PlayerController(this.player, this.cursors, this.input.keyboard);

    if (!this.scene.isActive(SCENES.UI)) {
      this.scene.launch(SCENES.UI, { village: this.activeVillage });
    } else {
      this.scene.get(SCENES.UI).events.emit("area:changed", this.activeVillage);
    }
    const uiEvents = this.scene.get(SCENES.UI).events;
    uiEvents.on("area:request", this.handleAreaRequest, this);

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      uiEvents.off("area:request", this.handleAreaRequest, this);
      this.mapLayers = [];
      this.playerController = undefined;
      this.player = undefined;
      this.cursors = undefined;
      this.mapKeys = undefined;
    });
  }

  update(): void {
    this.playerController?.update();
    if (!this.mapKeys) return;
    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.O)) this.switchVillage(VILLAGES.HIDDEN_OASIS);
    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.M)) this.switchVillage(VILLAGES.MEADOW_WINDMILL);
  }

  private handleAreaRequest(village: VillageKey): void {
    if (village === VILLAGES.MEADOW_WINDMILL || village === VILLAGES.HIDDEN_OASIS) {
      this.switchVillage(village);
    }
  }

  private switchVillage(village: VillageKey): void {
    if (village === this.activeVillage) return;
    this.scene.restart({ village });
  }
}
