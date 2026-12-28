"""Check the archival metadata against the actual plugin and its repository."""
import json
from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[1]


class SoftwareMetadataTests(unittest.TestCase):
    def test_zenodo_describes_the_packaged_version(self):
        manifest = json.loads((ROOT / "manifest.json").read_text(encoding="utf-8"))
        record = json.loads((ROOT / ".zenodo.json").read_text(encoding="utf-8"))
        self.assertEqual(record["version"], manifest["version"])
        self.assertEqual(record["upload_type"], "software")
        self.assertIn(manifest["name"], record["title"])
        self.assertTrue(record["creators"])
        self.assertTrue(record["description"].strip())
        self.assertEqual(record["license"].lower(), "mit")
        self.assertTrue((ROOT / "LICENSE").read_text(encoding="utf-8").startswith("MIT License"))
        self.assertIn("https://github.com/CTTIR/attaclone-dedup", [
            link["identifier"] for link in record["related_identifiers"]
        ])
