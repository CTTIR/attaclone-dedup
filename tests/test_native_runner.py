"""Safety boundaries of the opt-in native host launcher; never starts Zotero."""
import argparse
from contextlib import closing, nullcontext
import json
import sqlite3
import io
import warnings
import zipfile
import importlib.util
from pathlib import Path
import tempfile
import subprocess
import sys
import os
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location("native_runner", ROOT / "tools/test_zotero.py")
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)


class NativeRunnerTests(unittest.TestCase):
    def test_only_complete_source_matching_archives_are_accepted(self):
        def bundle(problem=None):
            data = io.BytesIO()
            with zipfile.ZipFile(data, "w") as archive:
                for name in runner.runtime_files():
                    if name == "bootstrap.js" and problem == "missing":
                        continue
                    source = ROOT / name if name == "LICENSE" else runner.PLUGIN / name
                    archive.writestr(name, b"changed" if problem == "changed" and name == "LICENSE"
                                     else source.read_bytes())
                if problem == "extra":
                    archive.writestr("private.txt", b"unreviewed")
                if problem == "duplicate":
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore", UserWarning)
                        archive.writestr("LICENSE", b"duplicate")
            return data.getvalue()

        self.assertIn("applications", runner.validate_artifact(bundle()))
        for problem in ("missing", "extra", "duplicate", "changed"):
            with self.subTest(problem=problem), self.assertRaises(ValueError):
                runner.validate_artifact(bundle(problem))

    def test_existing_directory_and_contents_are_preserved(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory)
            marker = output / "existing"
            marker.write_bytes(b"preserve this data")
            with self.assertRaisesRegex(ValueError, "new directory"):
                runner.validate_output(output)
            self.assertEqual(marker.read_bytes(), b"preserve this data")

    def test_dangling_output_symlink_is_preserved_and_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            parent = Path(directory)
            alias = parent / "existing-link"
            alias.symlink_to(parent / "missing-target", target_is_directory=True)
            with self.assertRaisesRegex(ValueError, "new directory"):
                runner.validate_output(alias)
            self.assertTrue(alias.is_symlink())
            self.assertFalse((parent / "missing-target").exists())

    def test_default_data_and_profile_paths_are_refused(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory).resolve()
            with patch.object(runner.Path, "home", return_value=home):
                for relative in ["Zotero/new", "Library/Application Support/Zotero/new",
                                 ".zotero/new", "AppData/Roaming/Zotero/new"]:
                    with self.assertRaisesRegex(ValueError, "default Zotero"):
                        runner.validate_output(home / relative)
            self.assertEqual(list(home.iterdir()), [])

    def test_symlink_cannot_route_output_into_default_library(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory).resolve()
            (home / "Zotero").mkdir()
            (home / "alias").symlink_to(home / "Zotero", target_is_directory=True)
            with patch.object(runner.Path, "home", return_value=home):
                with self.assertRaisesRegex(ValueError, "default Zotero"):
                    runner.validate_output(home / "alias/new")
            self.assertFalse((home / "Zotero/new").exists())

    def test_custom_data_and_profile_markers_are_preserved_and_refused(self):
        for markers in [("zotero.sqlite",), ("prefs.js", "compatibility.ini"),
                        ("prefs.js", "extensions.json")]:
            with tempfile.TemporaryDirectory() as directory:
                parent = Path(directory)
                for marker in markers:
                    (parent / marker).write_bytes(b"do not inspect or alter")
                child = parent / "nested"
                child.mkdir()
                with self.assertRaisesRegex(ValueError, "existing Zotero"):
                    runner.validate_output(child / "new")
                self.assertFalse((child / "new").exists())
                for marker in markers:
                    self.assertEqual((parent / marker).read_bytes(), b"do not inspect or alter")

    def test_default_directory_filesystem_identity_is_checked(self):
        with tempfile.TemporaryDirectory() as directory:
            home = Path(directory).resolve()
            protected, alias = home / "Zotero", home / "alternate-spelling"
            protected.mkdir(); alias.mkdir()
            real_samefile = os.path.samefile
            def samefile(first, second):
                if first == alias and second == protected:
                    return True
                return real_samefile(first, second)
            with patch.object(runner.Path, "home", return_value=home), \
                    patch.object(runner.os.path, "samefile", side_effect=samefile):
                with self.assertRaisesRegex(ValueError, "default Zotero"):
                    runner.validate_output(alias / "new")
            self.assertEqual(list(alias.iterdir()), [])

    def test_invalid_timeouts_cannot_launch_a_process(self):
        with patch.object(runner.subprocess, "Popen", side_effect=AssertionError("must not launch")):
            for timeout in [0, -1, float("inf"), float("nan"), 601]:
                with self.assertRaisesRegex(ValueError, "Timeout"):
                    runner.run(argparse.Namespace(timeout=timeout))

    @unittest.skipUnless(os.name == "posix", "POSIX process-group cleanup")
    def test_cleanup_stops_only_the_created_process_group(self):
        owned = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(30)"],
                                 start_new_session=True)
        try:
            runner.stop_owned(owned)
            self.assertIsNotNone(owned.poll())
        finally:
            if owned.poll() is None:
                owned.kill(); owned.wait()

    @unittest.skipUnless(os.name == "posix", "POSIX file locks")
    def test_macos_rejects_live_hosts_and_overlapping_runners(self):
        with tempfile.TemporaryDirectory() as directory, \
                patch.object(runner.sys, "platform", "darwin"), \
                patch.object(runner.subprocess, "check_output", return_value=directory), \
                patch.object(runner.subprocess, "run") as probe:
            for status, error in [(0, "already running"), (2, "Could not check")]:
                probe.return_value.returncode = status
                with self.assertRaisesRegex(RuntimeError, error), runner.host_guard():
                    self.fail("overlap was allowed")
            probe.return_value.returncode = 1
            with runner.host_guard():
                with self.assertRaisesRegex(RuntimeError, "Another native"), runner.host_guard():
                    self.fail("second runner acquired the same lock")
            with runner.host_guard():
                pass  # The first context released its lock.

    def simulate_exit(self, status, *, language="de", version="2", db="valid"):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory).resolve()
            xpi = root / "example.xpi"
            xpi.write_bytes(b"fixture")
            manifest = {"applications": {"zotero": {"id": "test@example.invalid"}}, "version": "2"}
            output = root / "check"
            args = argparse.Namespace(timeout=10, locale="de-DE", zotero=sys.executable,
                                      xpi=xpi, output=output)
            def finish(timeout):
                data = output / "data"
                if db != "missing":
                    with closing(sqlite3.connect(data / "zotero.sqlite")) as connection:
                        connection.executescript("""
                            CREATE TABLE items (itemID INTEGER PRIMARY KEY);
                            CREATE TABLE links (itemID INTEGER REFERENCES items(itemID));
                        """)
                        if db == "orphan":
                            connection.executescript("PRAGMA foreign_keys=OFF; INSERT INTO links VALUES (1);")
                result = dict(profile=str(output / "profile"), data=str(data), version="10.0",
                              checks=["loaded"], passed=True, locale=language, pluginVersion=version)
                (output / "result.json").write_text(json.dumps(result))
                if status is None:
                    raise subprocess.TimeoutExpired("zotero", timeout)
                return status

            with patch.object(runner, "host_guard", return_value=nullcontext()), \
                    patch.object(runner, "validate_artifact", return_value=manifest), \
                    patch.object(runner.subprocess, "Popen") as start, \
                    patch.object(runner, "stop_owned") as stop:
                child = start.return_value
                child.pid = 1234
                child.poll.return_value = status
                child.wait.side_effect = finish
                try:
                    with patch("builtins.print"):
                        runner.run(args)
                finally:
                    self.assertEqual(stop.call_count, int(status is None))
                    receipt = json.loads((output / "receipt.json").read_text())
                    if sys.exc_info()[0]:
                        self.assertFalse(receipt.get("passed"))
                return receipt

    def test_native_pass_requires_clean_exit_and_consistent_database(self):
        receipt = self.simulate_exit(0)
        self.assertTrue(receipt["passed"])
        self.assertEqual(receipt["owned_process_exit"], 0)
        self.assertEqual(receipt["host_locale"], "de")
        self.assertEqual(receipt["database_checks"], ["quick_check", "foreign_key_check"])

    def test_positive_fixture_cannot_mask_host_failure(self):
        for status, message in [(-15, "status -15"), (1, "status 1"), (None, "timed out")]:
            with self.subTest(status=status), self.assertRaisesRegex(RuntimeError, message):
                self.simulate_exit(status)

    def test_wrong_version_language_or_database_fails(self):
        for options, message in [({"language": "en-US"}, "language"), ({"version": "1"}, "version"),
                                 ({"db": "orphan"}, "foreign key"), ({"db": "missing"}, "Missing")]:
            with self.subTest(options=options), self.assertRaisesRegex(RuntimeError, message):
                self.simulate_exit(0, **options)

    def test_validation_does_not_create_a_new_output_directory(self):
        with tempfile.TemporaryDirectory() as directory:
            output = Path(directory) / "new-evidence"
            self.assertEqual(runner.validate_output(output), output.resolve())
            self.assertFalse(output.exists())


if __name__ == "__main__":
    unittest.main()
