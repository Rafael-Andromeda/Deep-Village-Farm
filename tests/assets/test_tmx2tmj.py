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


if __name__ == "__main__":
    unittest.main()
