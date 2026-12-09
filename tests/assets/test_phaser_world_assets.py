import json
import unittest
import zipfile
from pathlib import Path

from PIL import Image


ROOT = Path(__file__).resolve().parents[2]


class PhaserWorldAssetContractTests(unittest.TestCase):
    def load_map(self, relative_path):
        path = ROOT / relative_path
        data = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual((data["width"], data["height"]), (80, 64))
        self.assertEqual((data["tilewidth"], data["tileheight"]), (16, 16))
        gids = [tileset["firstgid"] for tileset in data["tilesets"]]
        self.assertEqual(gids, sorted(gids))
        self.assertEqual(len(gids), len(set(gids)))
        for tileset in data["tilesets"]:
            image = tileset.get("image")
            if image:
                image_path = (path.parent / image).resolve()
                self.assertTrue(image_path.is_file(), f"Missing tileset image: {image_path}")
        return data

    def test_meadow_windmill_is_valid_default_map_asset(self):
        data = self.load_map("public/assets/maps/meadow-windmill/map.tmj")
        self.assertGreater(len(data["tilesets"]), 1)
        self.assertTrue(any(layer["type"] == "tilelayer" for layer in data["layers"]))

    def test_oasis_has_official_exploration_spawn_and_collision_metadata(self):
        data = self.load_map("public/assets/maps/hidden-oasis/map.tmj")
        spawn_layer = next(
            layer for layer in data["layers"]
            if layer["type"] == "objectgroup" and layer["name"] == "8_Doors_Spawn"
        )
        spawn = next(obj for obj in spawn_layer["objects"] if obj.get("name") == "PlayerSpawn")
        self.assertTrue(spawn.get("point"))
        self.assertTrue(0 <= spawn["x"] <= data["width"] * data["tilewidth"])
        self.assertTrue(0 <= spawn["y"] <= data["height"] * data["tileheight"])
        collidable = [
            tile for tileset in data["tilesets"]
            for tile in tileset.get("tiles", [])
            if any(prop.get("name") == "collides" and prop.get("value") is True
                   for prop in tile.get("properties", []))
        ]
        self.assertGreater(len(collidable), 0)

    def test_player_sheet_matches_directional_animation_frame_ranges(self):
        with Image.open(ROOT / "public/assets/sprites/player-idle-walking.png") as image:
            self.assertEqual(image.size, (72 * 48, 48))
            self.assertEqual(image.width // 48, 72)
    def test_official_hoe_icon_is_integrated_and_manifested(self):
        asset_path = ROOT / "public/assets/sprites/hoe_icon.png"
        archive_path = ROOT / "source-assets/ALL-ASSET-YANG-DIPAKAI.zip"
        with zipfile.ZipFile(archive_path) as archive:
            source_name = next(name for name in archive.namelist() if name.endswith("/hoe_icon.png"))
            source_bytes = archive.read(source_name)

        self.assertTrue(asset_path.is_file(), "Official hoe icon is missing from public assets")
        self.assertEqual(asset_path.read_bytes(), source_bytes)
        with Image.open(asset_path) as image:
            self.assertEqual(image.size, (32, 32))
            self.assertEqual(image.mode, "RGBA")
        manifest = json.loads((ROOT / "public/assets/manifest.json").read_text(encoding="utf-8"))
        self.assertIn("sprites/hoe_icon.png", {entry["path"] for entry in manifest["images"]})

    def test_water_can_icon_is_valid_and_manifested(self):
        asset_path = ROOT / "public/assets/sprites/water_can_icon.png"
        self.assertTrue(asset_path.is_file(), "water_can_icon.png is missing from public assets")
        with Image.open(asset_path) as image:
            self.assertEqual(image.size, (32, 32))
            self.assertEqual(image.mode, "RGBA")
        manifest = json.loads((ROOT / "public/assets/manifest.json").read_text(encoding="utf-8"))
        self.assertIn("sprites/water_can_icon.png", {entry["path"] for entry in manifest["images"]})


if __name__ == "__main__":
    unittest.main()
