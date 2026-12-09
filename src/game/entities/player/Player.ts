import Phaser from "phaser";
import { DEPTH } from "@/game/config/constants";

/** Lightweight Phaser player entity; gameplay state remains owned by server/domain systems. */
export default class Player extends Phaser.Physics.Arcade.Sprite {
  constructor(scene: Phaser.Scene, x: number, y: number) {
    super(scene, x, y, "player", 8);
    scene.add.existing(this);
    scene.physics.add.existing(this);
    this.setDepth(DEPTH.PLAYER);
    this.setCollideWorldBounds(true);
    this.setSize(18, 16).setOffset(15, 27);
  }
}
