import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class MainMenuContractTests(unittest.TestCase):
    def read(self, relative):
        return (ROOT / relative).read_text(encoding="utf-8")

    def test_preload_enters_menu_before_world(self):
        preload = self.read("src/game/scenes/PreloadScene.ts")
        self.assertIn("this.scene.start(SCENES.MAIN_MENU)", preload)
        self.assertNotIn('this.scene.start(SCENES.WORLD, { village: "meadow-windmill" })', preload)

    def test_menu_starts_meadow_through_world_scene(self):
        menu = self.read("src/game/scenes/MainMenuScene.ts")
        self.assertIn('"[ START FARMING ]"', menu)
        self.assertIn("this.scene.start(SCENES.WORLD, { village: VILLAGES.MEADOW_WINDMILL })", menu)
        self.assertIn('this.startButton.on("pointerdown", this.startGame, this)', menu)

    def test_menu_supports_keyboard_and_cleans_up(self):
        menu = self.read("src/game/scenes/MainMenuScene.ts")
        self.assertIn("KeyCodes.ENTER", menu)
        self.assertIn("KeyCodes.SPACE", menu)
        self.assertIn("this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.cleanup, this)", menu)
        self.assertIn("this.input.keyboard?.removeKey(key)", menu)

    def test_start_transition_is_idempotent(self):
        menu = self.read("src/game/scenes/MainMenuScene.ts")
        self.assertIn("if (this.started) return", menu)
        self.assertIn("this.started = true", menu)


if __name__ == "__main__":
    unittest.main()
