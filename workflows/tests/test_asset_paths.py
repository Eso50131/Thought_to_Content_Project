from pathlib import Path
import unittest

ROOT = Path(__file__).resolve().parents[1]


class AssetPaths(unittest.TestCase):
    def test_installed_examples_follow_sync_layout(self):
        contracts = list((ROOT/'skills').glob('*/references/p4-artifact-contract.md'))
        self.assertEqual(len(contracts), 2)
        for doc in contracts:
            self.assertIn('![[90_Artifacts/ContentAssets/<task_id>/slides/slide_01.png]]',
                          doc.read_text(encoding='utf-8'))
        script = (ROOT/'scripts/sync_assets_to_vault.ps1').read_text(encoding='utf-8')
        self.assertIn('/slides/slide_01.png', script)
