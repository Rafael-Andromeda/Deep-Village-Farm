import Phaser from "phaser";

export type PlayerDirection = "south" | "east" | "north" | "west";

const ANIMATION_FRAMES: Record<PlayerDirection, { idle: [number, number]; walk: [number, number] }> = {
  south: { idle: [8, 15], walk: [40, 47] },
  east: { idle: [16, 23], walk: [48, 55] },
  north: { idle: [24, 31], walk: [56, 63] },
  west: { idle: [32, 39], walk: [64, 71] },
};

export default class PlayerAnimation {
  private direction: PlayerDirection = "south";

  constructor(private readonly scene: Phaser.Scene) {
    for (const [direction, frames] of Object.entries(ANIMATION_FRAMES) as [PlayerDirection, typeof ANIMATION_FRAMES[PlayerDirection]][]) {
      this.create(`player-idle-${direction}`, frames.idle, 4);
      this.create(`player-walk-${direction}`, frames.walk, 10);
    }
  }

  get facing(): PlayerDirection {
    return this.direction;
  }

  play(direction: PlayerDirection, moving: boolean, sprite: Phaser.GameObjects.Sprite): void {
    this.direction = direction;
    sprite.anims.play(`player-${moving ? "walk" : "idle"}-${direction}`, true);
  }

  private create(key: string, range: [number, number], frameRate: number): void {
    if (this.scene.anims.exists(key)) return;
    this.scene.anims.create({
      key,
      frames: this.scene.anims.generateFrameNumbers("player", { start: range[0], end: range[1] }),
      frameRate,
      repeat: -1,
    });
  }
}
