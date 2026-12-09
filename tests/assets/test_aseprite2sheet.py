import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]

class AsepriteConverterTests(unittest.TestCase):
    def test_all_original_sprites_convert_with_frame_and_tag_metadata(self):
        source = ROOT / 'source-assets' / 'aseprite-source'
        expected = {
            'player-idle-walking': (72, 48, 48, {'Idle-south', 'Walking-west'}),
            'crops_growth': (25, 16, 16, {'carrot', 'potato', 'tomato', 'radish', 'corn'}),
            'cewe-petani': (32, 44, 44, {'Idle-south'}),
            'cowok-blankonan': (20, 48, 48, {'Breathing_Idle-south'}),
            'cowopokonya': (16, 48, 48, {'Idle-south'}),
        }
        with tempfile.TemporaryDirectory() as tmp:
            subprocess.run([
                sys.executable, str(ROOT / 'tools/scripts/aseprite2sheet.py'),
                '--input', str(source), '--out', tmp,
            ], check=True, capture_output=True, text=True)
            for stem, (count, fw, fh, tag_names) in expected.items():
                with self.subTest(sprite=stem):
                    meta = json.loads((Path(tmp) / f'{stem}.json').read_text())
                    self.assertEqual(meta['frameCount'], count)
                    self.assertEqual((meta['frameWidth'], meta['frameHeight']), (fw, fh))
                    self.assertEqual(len(meta['durations']), count)
                    self.assertEqual(len(meta['frames']), count)
                    self.assertTrue(tag_names.issubset({tag['name'] for tag in meta['tags']}))
                    with Image.open(Path(tmp) / f'{stem}.png') as sheet:
                        self.assertEqual(sheet.size, (fw * count, fh))
                        self.assertEqual(sheet.mode, 'RGBA')

if __name__ == '__main__':
    unittest.main()
