import Phaser from "phaser";
import meadowMapRaw from "../../../public/assets/maps/meadow-windmill/map.tmj?raw";
import oasisMapRaw from "../../../public/assets/maps/hidden-oasis/map.tmj?raw";
import type { TiledMapData } from "@/types/tiled-map";
import { PLAYER_SPEED, SCENES, VILLAGES } from "@/game/config/constants";

const meadowMapData = JSON.parse(meadowMapRaw) as TiledMapData;
const oasisMapData = JSON.parse(oasisMapRaw) as TiledMapData;

type VillageKey = typeof VILLAGES[keyof typeof VILLAGES];
type SceneData = { village?: VillageKey };

const PLAYER_ANIMATIONS = [
  { direction: "south", idle: [8, 15], walk: [40, 47] },
  { direction: "east", idle: [16, 23], walk: [48, 55] },
  { direction: "north", idle: [24, 31], walk: [56, 63] },
  { direction: "west", idle: [32, 39], walk: [64, 71] },
] as const;

export default class WorldScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Sprite;
  private cursors!: Phaser.Types.Input.Keyboard.CursorKeys;
  private keys!: Record<string, Phaser.Input.Keyboard.Key>;
  private activeVillage: VillageKey = VILLAGES.MEADOW_WINDMILL;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];

  constructor() {
    super(SCENES.WORLD);
  }

  create(data: SceneData = {}): void {
    this.activeVillage = data.village ?? VILLAGES.MEADOW_WINDMILL;
    this.createPlayerAnimations();
    const isOasis = this.activeVillage === VILLAGES.HIDDEN_OASIS;
    const mapKey = isOasis ? "oasis-map" : "meadow-map";
    const mapData = isOasis ? oasisMapData : meadowMapData;
    const prefix = isOasis ? "oasis" : "meadow";
    const map = this.make.tilemap({ key: mapKey });

    const tilesets = map.tilesets.map((tileset, index) => {
      const texture = this.textures.get(`${prefix}-tiles-${index}`);
      if (texture) tileset.setImage(texture.getSourceImage());
      return tileset;
    });

    for (const layerData of mapData.layers) {
      if (layerData.type !== "tilelayer") continue;
      const layer = map.createLayer(layerData.name, tilesets, 0, 0);
      if (!layer) continue;
      layer.setCollisionByProperty({ collides: true });
      this.mapLayers.push(layer);
    }

    const spawn = isOasis
      ? map.getObjectLayer("8_Doors_Spawn")?.objects.find((object) => object.name === "PlayerSpawn")
      : undefined;
    const startX = spawn?.x ?? map.widthInPixels / 2;
    const startY = spawn?.y ?? map.heightInPixels / 2;

    this.player = this.physics.add.sprite(startX, startY, "player", 8);
    this.player.setDepth(10);
    this.player.setCollideWorldBounds(true);
    this.player.setSize(18, 16).setOffset(15, 27);
    this.player.setMaxVelocity(PLAYER_SPEED, PLAYER_SPEED);
    this.mapLayers.forEach((layer) => this.physics.add.collider(this.player, layer));

    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.startFollow(this.player, true, 0.12, 0.12);

    this.cursors = this.input.keyboard!.createCursorKeys();
    this.keys = this.input.keyboard!.addKeys("W,A,S,D,O,M") as Record<string, Phaser.Input.Keyboard.Key>;
    this.add.text(12, 12, `${isOasis ? "Hidden Oasis" : "Meadow Windmill"}  |  WASD / Arrow Keys: Move  |  O: Oasis  |  M: Meadow`, {
      fontFamily: "monospace",
      fontSize: "13px",
      color: "#ffffff",
      backgroundColor: "#17251dcc",
      padding: { x: 8, y: 6 },
    }).setScrollFactor(0).setDepth(100);

    this.input.keyboard!.on("keydown-O", () => this.switchVillage(VILLAGES.HIDDEN_OASIS));
    this.input.keyboard!.on("keydown-M", () => this.switchVillage(VILLAGES.MEADOW_WINDMILL));
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      this.mapLayers = [];
    });
  }

  update(): void {
    if (!this.player || !this.cursors || !this.keys) return;
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;
    const up = this.cursors.up.isDown || this.keys.W.isDown;
    const down = this.cursors.down.isDown || this.keys.S.isDown;
    const velocity = new Phaser.Math.Vector2(Number(right) - Number(left), Number(down) - Number(up));
    if (velocity.lengthSq() > 0) velocity.normalize().scale(PLAYER_SPEED);
    this.player.setVelocity(velocity.x, velocity.y);

    if (velocity.lengthSq() === 0) {
      const direction = this.player.anims.currentAnim?.key.split("-").pop() ?? "south";
      this.player.anims.play(`player-idle-${direction}`, true);
      return;
    }
    const direction = Math.abs(velocity.x) > Math.abs(velocity.y)
      ? (velocity.x > 0 ? "east" : "west")
      : (velocity.y > 0 ? "south" : "north");
    this.player.anims.play(`player-walk-${direction}`, true);
  }

  private createPlayerAnimations(): void {
    for (const animation of PLAYER_ANIMATIONS) {
      const idleKey = `player-idle-${animation.direction}`;
      const walkKey = `player-walk-${animation.direction}`;
      if (!this.anims.exists(idleKey)) {
        this.anims.create({ key: idleKey, frames: this.anims.generateFrameNumbers("player", { start: animation.idle[0], end: animation.idle[1] }), frameRate: 4, repeat: -1 });
      }
      if (!this.anims.exists(walkKey)) {
        this.anims.create({ key: walkKey, frames: this.anims.generateFrameNumbers("player", { start: animation.walk[0], end: animation.walk[1] }), frameRate: 10, repeat: -1 });
      }
    }
  }

  private switchVillage(village: VillageKey): void {
    if (village === this.activeVillage) return;
    this.scene.restart({ village });
  }
}
