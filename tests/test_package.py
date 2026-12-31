"""Package reproducibility and preservation without installing a plugin."""
import hashlib
import io
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "tools"))
from build_xpi import FILES, package_bytes


class PackageTests(unittest.TestCase):
    def test_default_archive_name_matches_the_packaged_version(self):
        # Build in an isolated source tree so older local archives stay intact.
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            for name in [*FILES, "tools/build_xpi.py"]:
                target = root / name
                target.parent.mkdir(exist_ok=True, parents=True)
                shutil.copyfile(ROOT / name, target)
            subprocess.run([sys.executable, "tools/build_xpi.py"], cwd=root,
                           capture_output=True, check=True)
            [archive] = (root / "dist").glob("*.xpi")
            with zipfile.ZipFile(archive) as package:
                manifest = json.loads(package.read("manifest.json"))
            self.assertEqual(archive.name, f"attaclone-dedup-{manifest['version']}.xpi")
            self.assertEqual(manifest["name"], "Attaclone Dedup")
            self.assertEqual(manifest["author"], "Raban Heller")

    def test_deterministic_archive_matches_all_runtime_source(self):
        first, second = package_bytes(), package_bytes()
        self.assertEqual(first, second)
        with zipfile.ZipFile(io.BytesIO(first)) as archive:
            self.assertEqual(set(archive.namelist()), set(FILES))
            self.assertEqual(len(archive.namelist()), len(FILES))
            for name in FILES:
                self.assertEqual(archive.read(name), (ROOT / name).read_bytes())

    def test_preexisting_different_archive_is_never_overwritten(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "previous.xpi"
            output.write_bytes(b"previous archive")
            before = hashlib.sha256(output.read_bytes()).hexdigest()
            result = subprocess.run([sys.executable, str(ROOT / "tools/build_xpi.py"), "--output", str(output)],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Refusing to overwrite", result.stderr)
            self.assertEqual(hashlib.sha256(output.read_bytes()).hexdigest(), before)
            self.assertEqual(list(output.parent.iterdir()), [output])

    def test_checker_rejects_added_payload(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "unexpected.xpi"
            output.write_bytes(package_bytes())
            with zipfile.ZipFile(output, "a") as archive:
                archive.writestr("credentials.json", "{}")
            result = subprocess.run([sys.executable, str(ROOT / "tools/check_xpi.py"), str(output)],
                                    capture_output=True, text=True)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("Unexpected", result.stderr)


if __name__ == "__main__":
    unittest.main()
