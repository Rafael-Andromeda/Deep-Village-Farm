import Phaser from "phaser";
import { PLAYER_SPEED } from "@/game/config/constants";
import PlayerAnimation, { type PlayerDirection } from "./PlayerAnimation";

export default class PlayerController {
  private readonly keys: Record<string, Phaser.Input.Keyboard.Key>;
  private readonly animation: PlayerAnimation;

  constructor(
    private readonly player: Phaser.Physics.Arcade.Sprite,
    private readonly cursors: Phaser.Types.Input.Keyboard.CursorKeys,
    keyboard: Phaser.Input.Keyboard.KeyboardPlugin,
  ) {
    this.keys = keyboard.addKeys("W,A,S,D", false) as Record<string, Phaser.Input.Keyboard.Key>;
    this.animation = new PlayerAnimation(player.scene);
    this.animation.play("south", false, player);
    this.player.setMaxVelocity(PLAYER_SPEED, PLAYER_SPEED);
  }

  update(): void {
    const left = this.cursors.left.isDown || this.keys.A.isDown;
    const right = this.cursors.right.isDown || this.keys.D.isDown;
    const up = this.cursors.up.isDown || this.keys.W.isDown;
    const down = this.cursors.down.isDown || this.keys.S.isDown;
    const x = Number(right) - Number(left);
    const y = Number(down) - Number(up);
    const vector = new Phaser.Math.Vector2(x, y);
    const moving = vector.lengthSq() > 0;

    if (moving) vector.normalize().scale(PLAYER_SPEED);
    this.player.setVelocity(moving ? vector.x : 0, moving ? vector.y : 0);

    if (!moving) {
      this.animation.play(this.animation.facing, false, this.player);
      return;
    }

    const direction: PlayerDirection = Math.abs(x) > Math.abs(y)
      ? (x > 0 ? "east" : "west")
      : (y > 0 ? "south" : "north");
    this.animation.play(direction, true, this.player);
  }
}
