import json
import pathlib
import unittest

ROOT = pathlib.Path(__file__).resolve().parents[2]


class PhaserRuntimeContractTests(unittest.TestCase):
    def read(self, relative):
        return (ROOT / relative).read_text(encoding="utf-8")

    def test_v12_world_scene_is_extended_not_replaced_with_map_rebuild(self):
        source = self.read("src/game/scenes/WorldScene.ts")
        self.assertIn('this.make.tilemap({ key: mapKey })', source)
        self.assertIn('map.createLayer(layerData.name, tilesets, 0, 0)', source)
        self.assertIn('map.getObjectLayer("8_Doors_Spawn")', source)
        self.assertIn('this.scene.restart({ village })', source)

    def test_tilesets_use_original_firstgid_and_phaser_registration(self):
        source = self.read("src/game/scenes/WorldScene.ts")
        self.assertIn("map.addTilesetImage(", source)
        self.assertIn("source.firstgid", source)
        self.assertNotIn("tileset.setImage", source)

    def test_player_runtime_and_ui_are_wired(self):
        world = self.read("src/game/scenes/WorldScene.ts")
        controller = self.read("src/game/entities/player/PlayerController.ts")
        animation = self.read("src/game/entities/player/PlayerAnimation.ts")
        ui = self.read("src/game/scenes/UIScene.ts")
        self.assertIn("new PlayerController", world)
        self.assertIn("this.playerController?.update()", world)
        self.assertIn("vector.normalize().scale(PLAYER_SPEED)", controller)
        self.assertIn('"walk" : "idle"', animation)
        self.assertIn('this.scene.launch(SCENES.UI', world)
        self.assertIn('area:changed', ui)

    def test_oasis_is_exploration_map_and_meadow_remains_default(self):
        world = self.read("src/game/scenes/WorldScene.ts")
        preload = self.read("src/game/scenes/PreloadScene.ts")
        self.assertIn("VILLAGES.MEADOW_WINDMILL", world)
        self.assertIn('VILLAGES.MEADOW_WINDMILL', world)
        oasis = json.loads((ROOT / "public/assets/maps/hidden-oasis/map.tmj").read_text())
        spawn_layer = next(layer for layer in oasis["layers"] if layer["name"] == "8_Doors_Spawn")
        self.assertTrue(any(obj.get("name") == "PlayerSpawn" for obj in spawn_layer["objects"]))
        self.assertEqual(sum(1 for layer in oasis["layers"] if layer["type"] == "objectgroup"), 2)

    def test_meadow_collision_metadata_gap_is_not_fabricated(self):
        meadow = json.loads((ROOT / "public/assets/maps/meadow-windmill/map.tmj").read_text())
        has_collision_property = any(
            prop.get("name") == "collides"
            for tileset in meadow["tilesets"]
            for tile in tileset.get("tiles", [])
            for prop in tile.get("properties", [])
        )
        self.assertFalse(has_collision_property)

    def test_v22_meadow_layout_colliders_npcs_and_ten_plots(self):
        layout = self.read("src/data/villages/meadow-windmill/meadow-world-layout.ts")
        npcs = json.loads((ROOT / "src/data/villages/meadow-windmill/npcs.json").read_text(encoding="utf-8"))
        for npc in npcs:
            self.assertIn(f'npcId: "{npc["id"]}"', layout)
        self.assertIn("provisional: true", layout)
        self.assertIn("MEADOW_BUILDING_COLLIDERS", layout)
        self.assertEqual(layout.count('plotId: "meadow:plot:'), 10)

    def test_v22_ui_tools_dialogue_and_session_storage_boundary(self):
        ui = self.read("src/game/scenes/UIScene.ts")
        storage = self.read("src/services/StorageService.ts")
        world = self.read("src/game/scenes/WorldScene.ts")
        self.assertIn("hoe_icon.png", ui)
        self.assertIn("water_can_icon.png", ui)
        self.assertIn("dvf_auth_session", storage)
        self.assertNotIn("farmPlots", storage)
        self.assertIn("createMeadowCollisions", world)
        self.assertIn('layerData.name === "HOUSE"', world)
        self.assertIn("setCollisionByExclusion([-1])", world)
        self.assertIn("createMeadowNpcs", world)
        self.assertIn("createMeadowFarmPlots", world)
        self.assertIn("canAccessVillage", world)
        self.assertIn("VILLAGE_UNLOCK_LEVELS", self.read("src/game/config/constants.ts"))
        dialogue = self.read("src/ui/dialogue/DialogueOverlay.ts")
        self.assertIn("parseScriptToSteps", dialogue)
        self.assertIn("dialogue-reply-btn", dialogue)
        self.assertIn("dialogue-next-btn", dialogue)
        self.assertIn("canReportToNpc", dialogue)
        self.assertIn("getQuestLockReason", dialogue)
        ui = self.read("src/game/scenes/UIScene.ts")
        self.assertIn("getActiveQuestClue", ui)
        self.assertIn("getStartQuestClue", ui)


if __name__ == "__main__":
    unittest.main()
