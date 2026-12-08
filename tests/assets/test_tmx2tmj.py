import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SPEC = importlib.util.spec_from_file_location("tmx2tmj", ROOT / "tools/scripts/tmx2tmj.py")
tmx2tmj = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(tmx2tmj)


class MeadowConversionTests(unittest.TestCase):
    def test_meadow_map_is_converted_with_expected_dimensions_layers_and_tilesets(self):
        archive = ROOT / "source-assets/meadow-map-lengkap.zip"
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            output_map = tmp_path / "maps/meadow-windmill/map.tmj"
            output_assets = tmp_path / "tilesets/meadow-windmill"
            result = tmx2tmj.convert(archive, "meadow map/meadow map.tmx", output_map, output_assets)
            self.assertEqual((result["width"], result["height"], result["tilewidth"], result["tileheight"]), (80, 64, 16, 16))
            self.assertEqual([layer["name"] for layer in result["layers"]], ["BASE", "PATH", "TERRAIN", "HOUSE", "DETAIL", "DETAIL2"])
            self.assertTrue(all(len(layer["data"]) == 80 * 64 for layer in result["layers"]))
            self.assertEqual(len(result["tilesets"]), 34)
            for tileset in result["tilesets"]:
                image = tileset.get("image")
                if image:
                    resolved = (output_map.parent / image).resolve()
                    self.assertTrue(resolved.exists(), f"Missing image for {tileset['name']}: {resolved}")
            self.assertEqual(json.loads(output_map.read_text())["type"], "map")


class OasisConversionTests(unittest.TestCase):
    def test_official_nested_oasis_archive_converts_layers_objects_and_tileset_image(self):
        source = ROOT / "source-assets/ALL-ASSET-YANG-DIPAKAI.zip"
        with tempfile.TemporaryDirectory() as tmp:
            output_map = Path(tmp) / "public/assets/maps/hidden-oasis/map.tmj"
            output_assets = Path(tmp) / "public/assets/tilesets/hidden-oasis"
            result = tmx2tmj.convert(
                source,
                "desert_oasis_80x64.tmx",
                output_map,
                output_assets,
                "ALL ASSET YANG DIPAKAI/oasis map new.zip",
            )
            self.assertEqual((result["width"], result["height"], result["tilewidth"], result["tileheight"]), (80, 64, 16, 16))
            self.assertEqual(len([layer for layer in result["layers"] if layer["type"] == "tilelayer"]), 6)
            object_layers = [layer for layer in result["layers"] if layer["type"] == "objectgroup"]
            self.assertEqual([len(layer["objects"]) for layer in object_layers], [8, 18])
            spawn = next(obj for obj in object_layers[1]["objects"] if obj["name"] == "PlayerSpawn")
            self.assertTrue(spawn["point"])
            image = (output_map.parent / result["tilesets"][0]["image"]).resolve()
            self.assertTrue(image.is_file())
            self.assertEqual(image.name, "desert_master_16x16.png")

    def test_integrated_oasis_map_and_all_tileset_dependencies_exist(self):
        map_path = ROOT / "public/assets/maps/hidden-oasis/map.tmj"
        self.assertTrue(map_path.is_file())
        result = json.loads(map_path.read_text(encoding="utf-8"))
        self.assertEqual((result["width"], result["height"]), (80, 64))
        spawn_objects = [obj for layer in result["layers"] for obj in layer.get("objects", []) if obj.get("name") == "PlayerSpawn"]
        self.assertEqual(len(spawn_objects), 1)
        for tileset in result["tilesets"]:
            self.assertTrue((map_path.parent / tileset["image"]).resolve().is_file())


if __name__ == "__main__":
    unittest.main()
