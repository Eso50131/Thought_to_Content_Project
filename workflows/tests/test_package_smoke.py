import json
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

class P4PackageSmokeTest(unittest.TestCase):
    def test_manifest_skill_list_matches_directories(self):
        manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
        dirs = {p.name for p in (ROOT / "skills").iterdir() if p.is_dir()}
        self.assertEqual(set(manifest["groups"]["knowledge"] + manifest["groups"]["content"]), dirs)
        self.assertEqual(len(dirs), 11)

    def test_sample_deck_is_mobile_first_and_has_alt(self):
        deck = json.loads((ROOT / "templates" / "sample-deck.json").read_text(encoding="utf-8"))
        self.assertGreaterEqual(len(deck["slides"]), 4)
        self.assertLessEqual(len(deck["slides"]), 10)
        for slide in deck["slides"]:
            self.assertTrue(slide.get("alt"))
        flow = next(s for s in deck["slides"] if s.get("diagram"))
        self.assertEqual(flow["diagram"]["kind"], "flow")
        self.assertGreaterEqual(len(flow["diagram"]["nodes"]), 2)

    def test_mobile_spec_has_preview_widths(self):
        spec = (ROOT / "mobile-design.md").read_text(encoding="utf-8")
        self.assertIn("360px", spec)
        self.assertIn("390px", spec)
        self.assertIn("1080×1440", spec)

if __name__ == "__main__":
    unittest.main()
