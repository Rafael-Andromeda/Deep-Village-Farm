import Phaser from "phaser";
import meadowMapRaw from "../../../public/assets/maps/meadow-windmill/map.tmj?raw";
import oasisMapRaw from "../../../public/assets/maps/hidden-oasis/map.tmj?raw";
import {
  MEADOW_DEFAULT_SPAWN,
  MEADOW_FARM_ENTRANCE_ZONES,
  MEADOW_NPC_PLACEMENTS_PROVISIONAL,
  type ProvisionalNpcPlacement,
} from "@/data/villages/meadow-windmill/meadow-world-layout";
import type { TiledMapData } from "@/types/tiled-map";
import { DEPTH, SCENES, TOOLS, VILLAGES } from "@/game/config/constants";
import { canAccessVillage, getVillageRequiredLevel } from "@/features/village/VillageUnlock";
import Player from "@/game/entities/player/Player";
import PlayerController from "@/game/entities/player/PlayerController";
import { ApiClient } from "@/services/ApiClient";
import { GameSessionStore } from "@/services/GameSessionStore";
import { DialogueOverlay } from "@/ui/dialogue/DialogueOverlay";
import { FarmPopupOverlay } from "@/ui/farming/FarmPopupOverlay";
import { AdminOverlay } from "@/ui/menus/AdminOverlay";

const meadowMapData = JSON.parse(meadowMapRaw) as TiledMapData;
const oasisMapData = JSON.parse(oasisMapRaw) as TiledMapData;

type VillageKey = typeof VILLAGES[keyof typeof VILLAGES];
type SceneData = { village?: VillageKey };

interface SpawnedNpc {
  spec: ProvisionalNpcPlacement;
  sprite: Phaser.Physics.Arcade.Sprite;
  label: Phaser.GameObjects.Text;
  prompt: Phaser.GameObjects.Text;
}

export default class WorldScene extends Phaser.Scene {
  private player?: Player;
  private playerController?: PlayerController;
  private cursors?: Phaser.Types.Input.Keyboard.CursorKeys;
  private mapKeys?: Record<string, Phaser.Input.Keyboard.Key>;
  private activeVillage: VillageKey = VILLAGES.MEADOW_WINDMILL;
  private mapLayers: Phaser.Tilemaps.TilemapLayer[] = [];
  private npcs: SpawnedNpc[] = [];
  private dialogueOverlay?: DialogueOverlay;
  private farmOverlay?: FarmPopupOverlay;
  private adminOverlay?: AdminOverlay;
  private wasInsideFarmZone = false;
  private farmZoneDismissed = false;
  private autosaveTimer?: Phaser.Time.TimerEvent;
  private growthPollTimer?: Phaser.Time.TimerEvent;
  private lastSavedPos = { x: 0, y: 0, village: "" };
  private isLoggingOut = false;

  constructor() {
    super(SCENES.WORLD);
  }

  create(data: SceneData = {}): void {
    this.isLoggingOut = false;
    this.wasInsideFarmZone = false;
    this.farmZoneDismissed = false;
    this.npcs = [];

    if (!GameSessionStore.session || !GameSessionStore.playerState) {
      void GameSessionStore.initLocalSession().then(() => {
        this.scene.restart(data);
      });
      return;
    }

    const requestedVillage = data.village === VILLAGES.HIDDEN_OASIS
      ? VILLAGES.HIDDEN_OASIS
      : VILLAGES.MEADOW_WINDMILL;
    const playerLevel = GameSessionStore.playerState.progress.level;
    this.activeVillage = canAccessVillage(requestedVillage, playerLevel)
      ? requestedVillage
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
      if (!isOasis) {
        // Meadow Windmill collision is strictly on the building layer ("HOUSE") only.
        if (layerData.name === "HOUSE" && layerData.visible !== false) {
          layer.setCollisionByExclusion([-1]);
          // Disable collision on the two plaza entrance lamp posts so players can pass Elder Rowan.
          layer.getTileAt(38, 27)?.setCollision(false);
          layer.getTileAt(41, 27)?.setCollision(false);
          this.mapLayers.push(layer);
        }
      } else if (layerData.visible !== false) {
        layer.setCollisionByProperty({ collides: true });
        this.mapLayers.push(layer);
      }
    }

    const spawn = isOasis
      ? map.getObjectLayer("8_Doors_Spawn")?.objects.find((object) => object.name === "PlayerSpawn")
      : undefined;
    const saved = GameSessionStore.getSpawnForVillage(this.activeVillage);
    const defaultX = isOasis ? (spawn?.x ?? map.widthInPixels / 2) : MEADOW_DEFAULT_SPAWN.x;
    const defaultY = isOasis ? (spawn?.y ?? map.heightInPixels / 2) : MEADOW_DEFAULT_SPAWN.y;
    const startX = saved && saved.x > 0 && saved.x < map.widthInPixels ? saved.x : defaultX;
    const startY = saved && saved.y > 0 && saved.y < map.heightInPixels ? saved.y : defaultY;

    this.player = new Player(this, startX, startY);
    this.lastSavedPos = { x: startX, y: startY, village: this.activeVillage };

    if (isOasis) {
      this.mapLayers.forEach((layer) => this.physics.add.collider(this.player!, layer));
    } else {
      this.createMeadowCollisions();
      this.createMeadowFarmPlots();
      this.createMeadowNpcs();
    }

    this.physics.world.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setBounds(0, 0, map.widthInPixels, map.heightInPixels);
    this.cameras.main.setZoom(1);
    this.cameras.main.setDeadzone(96, 64);
    this.cameras.main.startFollow(this.player, true, 0.14, 0.14);
    this.cameras.main.roundPixels = true;

    if (!this.input.keyboard) {
      throw new Error("Keyboard input is unavailable; check game input configuration.");
    }
    this.input.keyboard.disableGlobalCapture();
    this.cursors = this.input.keyboard.createCursorKeys();
    this.mapKeys = this.input.keyboard.addKeys("O,M,E,F,ONE,TWO,ESC", false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.playerController = new PlayerController(this.player, this.cursors, this.input.keyboard);

    const parent = this.game.canvas.parentElement ?? document.body;
    this.dialogueOverlay = new DialogueOverlay(parent);
    this.farmOverlay = new FarmPopupOverlay(parent, () => { });
    this.adminOverlay = new AdminOverlay(parent);

    ApiClient.setUnauthorizedHandler(() => {
      if (this.isLoggingOut) return;
      this.isLoggingOut = true;
      GameSessionStore.setSession(null);
      if (this.scene.isActive(SCENES.UI)) {
        this.scene.stop(SCENES.UI);
      }
      this.scene.start(SCENES.MAIN_MENU, { notice: "Sesi berakhir atau tidak valid. Silakan login ulang." });
    });

    if (!this.scene.isActive(SCENES.UI)) {
      this.scene.launch(SCENES.UI, { village: this.activeVillage });
    } else {
      this.scene.get(SCENES.UI).events.emit("area:changed", this.activeVillage);
    }
    const uiEvents = this.scene.get(SCENES.UI).events;
    uiEvents.on("area:request", this.handleAreaRequest, this);
    uiEvents.on("farm:toggle", this.handleFarmToggle, this);
    uiEvents.on("admin:toggle", this.handleAdminToggle, this);
    uiEvents.on("menu:request", this.handleMenuRequest, this);
    uiEvents.on("logout:request", this.handleMenuRequest, this);

    this.autosaveTimer = this.time.addEvent({
      delay: 10000,
      loop: true,
      callback: () => {
        void this.persistPositionIfMoved();
      },
    });
    this.growthPollTimer = this.time.addEvent({
      delay: 4000,
      loop: true,
      callback: () => {
        if (this.activeVillage !== VILLAGES.MEADOW_WINDMILL) return;
        const hasGrowing = (GameSessionStore.playerState?.farmPlots ?? []).some((p) => p.status === "growing");
        if (hasGrowing) {
          void GameSessionStore.refreshFromServer().catch(() => { });
        }
      },
    });

    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      ApiClient.setUnauthorizedHandler(undefined);
      uiEvents.off("area:request", this.handleAreaRequest, this);
      uiEvents.off("farm:toggle", this.handleFarmToggle, this);
      uiEvents.off("admin:toggle", this.handleAdminToggle, this);
      uiEvents.off("menu:request", this.handleMenuRequest, this);
      uiEvents.off("logout:request", this.handleMenuRequest, this);
      this.autosaveTimer?.remove(false);
      this.autosaveTimer = undefined;
      this.growthPollTimer?.remove(false);
      this.growthPollTimer = undefined;
      this.dialogueOverlay?.destroy();
      this.dialogueOverlay = undefined;
      this.farmOverlay?.destroy();
      this.farmOverlay = undefined;
      this.adminOverlay?.destroy();
      this.adminOverlay = undefined;
      this.npcs = [];
      this.mapLayers = [];
      this.playerController = undefined;
      this.player = undefined;
      this.cursors = undefined;
      this.mapKeys = undefined;
    });
  }

  private createMeadowCollisions(): void {
    if (!this.player) return;
    // Collide exclusively with the Tiled "HOUSE" building layer.
    this.mapLayers.forEach((layer) => this.physics.add.collider(this.player!, layer));
  }

  private createMeadowFarmPlots(): void {
    // No overlay rectangles or squares are drawn on the map itself;
    // approaching the East Garden entrance gates triggers the 10-plot popup.
  }

  private createMeadowNpcs(): void {
    if (!this.player) return;
    for (const spec of MEADOW_NPC_PLACEMENTS_PROVISIONAL) {
      const sprite = this.physics.add.sprite(spec.x, spec.y, spec.spriteKey, spec.idleFrame)
        .setDepth(DEPTH.NPC)
        .setImmovable(true)
        .setInteractive({ useHandCursor: true });
      sprite.setSize(22, 20).setOffset(12, 22);
      this.physics.add.collider(this.player, sprite);

      const label = this.add.text(spec.x, spec.y - 26, spec.name, {
        fontFamily: "monospace",
        fontSize: "10px",
        color: "#f8f4d4",
        backgroundColor: "#16241acc",
        padding: { x: 4, y: 2 },
      }).setOrigin(0.5).setDepth(DEPTH.OVERLAY);

      const prompt = this.add.text(spec.x, spec.y - 40, "[E] Bicara", {
        fontFamily: "monospace",
        fontSize: "9px",
        color: "#d4f5b4",
        backgroundColor: "#2f5728ee",
        padding: { x: 4, y: 2 },
      }).setOrigin(0.5).setDepth(DEPTH.OVERLAY + 1).setVisible(false);

      sprite.on("pointerdown", () => {
        if (!this.player) return;
        const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, spec.x, spec.y);
        if (dist <= 96) {
          void this.dialogueOverlay?.open(spec.npcId, spec.name, spec.role);
        } else {
          GameSessionStore.notify(`Dekati ${spec.name} untuk berbicara.`, "info");
        }
      });

      this.npcs.push({ spec, sprite, label, prompt });
    }
  }

  update(): void {
    const activeTag = document.activeElement?.tagName;
    const typingInDom = activeTag === "INPUT" || activeTag === "TEXTAREA";

    if (this.mapKeys && Phaser.Input.Keyboard.JustDown(this.mapKeys.ESC)) {
      if (this.adminOverlay?.visible) this.adminOverlay.close();
      if (this.dialogueOverlay?.visible) this.dialogueOverlay.close();
      if (this.farmOverlay?.visible) {
        this.farmOverlay.close();
        this.farmZoneDismissed = true;
      }
    }

    if (GameSessionStore.modalOpen || typingInDom) {
      this.player?.setVelocity(0, 0);
      return;
    }

    this.playerController?.update();
    if (!this.mapKeys || !this.player) return;

    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.O)) this.switchVillage(VILLAGES.HIDDEN_OASIS);
    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.M)) this.switchVillage(VILLAGES.MEADOW_WINDMILL);
    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.ONE)) GameSessionStore.setSelectedTool(TOOLS.HOE);
    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.TWO)) GameSessionStore.setSelectedTool(TOOLS.WATER_CAN);

    if (this.activeVillage === VILLAGES.MEADOW_WINDMILL) {
      this.updateNpcProximity();
      this.updateFarmZoneTrigger();
    }
  }

  private updateNpcProximity(): void {
    if (!this.player || !this.mapKeys) return;
    let nearest: SpawnedNpc | null = null;
    let nearestDist = 56;
    for (const npc of this.npcs) {
      const dist = Phaser.Math.Distance.Between(this.player.x, this.player.y, npc.spec.x, npc.spec.y);
      const close = dist <= 56;
      npc.prompt.setVisible(close);
      if (close && dist < nearestDist) {
        nearest = npc;
        nearestDist = dist;
      }
    }
    if (nearest && Phaser.Input.Keyboard.JustDown(this.mapKeys.E)) {
      void this.dialogueOverlay?.open(nearest.spec.npcId, nearest.spec.name, nearest.spec.role);
    }
  }

  private updateFarmZoneTrigger(): void {
    if (!this.player || !this.mapKeys) return;
    const px = this.player.x;
    const py = this.player.y;
    const inside = MEADOW_FARM_ENTRANCE_ZONES.some(
      (zone) =>
        px >= zone.x &&
        px <= zone.x + zone.width &&
        py >= zone.y &&
        py <= zone.y + zone.height,
    );

    if (inside && !this.wasInsideFarmZone) {
      this.farmZoneDismissed = false;
      this.farmOverlay?.open();
    } else if (!inside && this.wasInsideFarmZone) {
      this.farmZoneDismissed = false;
      this.farmOverlay?.close();
    }
    this.wasInsideFarmZone = inside;

    if (Phaser.Input.Keyboard.JustDown(this.mapKeys.F)) {
      this.handleFarmToggle();
    }
  }

  private handleAdminToggle(): void {
    if (this.adminOverlay?.visible) {
      this.adminOverlay.close();
    } else {
      void this.adminOverlay?.open();
    }
  }

  private handleFarmToggle(): void {
    if (this.activeVillage !== VILLAGES.MEADOW_WINDMILL) {
      GameSessionStore.notify("Area Ladang hanya tersedia di Meadow Windmill.", "info");
      return;
    }
    if (this.farmOverlay?.visible) {
      this.farmOverlay.close();
      this.farmZoneDismissed = true;
    } else {
      this.farmOverlay?.open();
    }
  }

  private async persistPositionIfMoved(force = false): Promise<void> {
    if (!this.player || !GameSessionStore.session || this.isLoggingOut) return;
    const posX = Math.round(this.player.x * 10) / 10;
    const posY = Math.round(this.player.y * 10) / 10;
    if (
      !force &&
      Math.abs(posX - this.lastSavedPos.x) < 1 &&
      Math.abs(posY - this.lastSavedPos.y) < 1 &&
      this.lastSavedPos.village === this.activeVillage
    ) {
      return;
    }
    GameSessionStore.recordVillagePosition(this.activeVillage, posX, posY);
    try {
      await ApiClient.savePosition(posX, posY, this.activeVillage);
      this.lastSavedPos = { x: posX, y: posY, village: this.activeVillage };
    } catch {
      // Unauthorized errors are handled by ApiClient's unauthorized handler.
    }
  }

  private handleAreaRequest(village: VillageKey): void {
    if (village === VILLAGES.MEADOW_WINDMILL || village === VILLAGES.HIDDEN_OASIS) {
      this.switchVillage(village);
    }
  }

  private switchVillage(village: VillageKey): void {
    if (village === this.activeVillage) return;
    const playerLevel = GameSessionStore.playerState?.progress.level ?? 1;
    if (!canAccessVillage(village, playerLevel)) {
      const requiredLevel = getVillageRequiredLevel(village);
      GameSessionStore.notify(
        `Hidden Oasis terbuka pada Level ${requiredLevel} (Level kamu saat ini: ${playerLevel}).`,
        "error",
      );
      return;
    }
    if (this.player) {
      GameSessionStore.recordVillagePosition(this.activeVillage, this.player.x, this.player.y);
    }
    const nextSpawn = GameSessionStore.getSpawnForVillage(village) ??
      (village === VILLAGES.MEADOW_WINDMILL ? MEADOW_DEFAULT_SPAWN : { x: 0, y: 0 });
    if (GameSessionStore.session) {
      void ApiClient.savePosition(nextSpawn.x, nextSpawn.y, village).catch(() => { });
    }
    this.scene.restart({ village });
  }

  private async handleMenuRequest(): Promise<void> {
    if (this.isLoggingOut) return;
    this.isLoggingOut = true;
    const posX = this.player ? Math.round(this.player.x * 10) / 10 : this.lastSavedPos.x;
    const posY = this.player ? Math.round(this.player.y * 10) / 10 : this.lastSavedPos.y;
    await ApiClient.savePosition(posX, posY, this.activeVillage);
    if (this.scene.isActive(SCENES.UI)) {
      this.scene.stop(SCENES.UI);
    }
    this.scene.start(SCENES.MAIN_MENU);
  }
}
