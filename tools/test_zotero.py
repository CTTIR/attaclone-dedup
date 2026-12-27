"""Opt-in native Zotero checks in a new, disposable profile and data directory."""
import argparse
from contextlib import contextmanager
import hashlib
import io
import json
import math
import os
from pathlib import Path
import runpy
import signal
import sqlite3
import subprocess
import sys
import zipfile

REPO = Path(__file__).resolve().parents[1]
PLUGIN = REPO / '.'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def validate_output(output):
    raw = Path(output).expanduser()
    if raw.exists() or raw.is_symlink():
        raise ValueError("Output must be a new directory; existing data is never reused")
    output = raw.resolve()
    home = Path.home().resolve()
    forbidden = [home / "Zotero", home / "Library/Application Support/Zotero",
                 home / ".zotero", home / "AppData/Roaming/Zotero"]
    if any(output == p or p in output.parents for p in forbidden):
        raise ValueError("Output must not be inside a default Zotero profile or data directory")
    # Check filesystem identity as well as spelling (notably on macOS).
    # Marker existence is sufficient: never open an existing user database.
    for ancestor in output.parents:
        for protected in forbidden:
            if protected.exists() and ancestor.exists() and os.path.samefile(ancestor, protected):
                raise ValueError("Output must not be inside a default Zotero profile or data directory")
        if (ancestor / "zotero.sqlite").exists() or (
                (ancestor / "prefs.js").exists() and
                ((ancestor / "compatibility.ini").exists() or
                 (ancestor / "extensions.json").exists())):
            raise ValueError("Output must not be inside an existing Zotero data or application profile directory")
    if output.exists() or output.is_symlink():
        raise ValueError("Output must be a new directory; existing data is never reused")
    if not output.parent.is_dir():
        raise ValueError("Output parent directory must already exist")
    return output


def runtime_files():
    builder = runpy.run_path(str(REPO / "tools" / "build_xpi.py"))
    return set(builder["FILES"])


def validate_artifact(payload):
    expected = runtime_files()
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        names = archive.namelist()
        if len(names) != len(expected) or set(names) != expected:
            raise ValueError("Unexpected, duplicate, or missing XPI entries")
        for entry in archive.infolist():
            name = entry.filename
            source = REPO / "LICENSE" if name == "LICENSE" else PLUGIN / name
            if (source.resolve() != source or not source.is_file()
                    or entry.file_size != source.stat().st_size
                    or archive.read(entry) != source.read_bytes()):
                raise ValueError("XPI member differs from source: " + name)
        manifest = json.loads(archive.read("manifest.json"))
        if not set(manifest["icons"].values()) <= expected:
            raise ValueError("Missing manifest icon in XPI")
        return manifest


@contextmanager
def host_guard():
    # On macOS Zotero uses the same system temp subdirectory for all profiles
    # and removes it on exit, even with separate TMPDIR values. Serialize our
    # three runners and refuse to overlap an already running desktop instance.
    if sys.platform != "darwin":
        yield
        return
    import fcntl
    directory = subprocess.check_output(
        ["/usr/bin/getconf", "DARWIN_USER_TEMP_DIR"], text=True).strip()
    if not Path(directory).is_absolute():
        raise RuntimeError("Cannot determine macOS user temporary directory")
    # Keep one stable inode across invocations. Closing releases the lock,
    # including when the runner is interrupted.
    lock = Path(directory) / "cttir-zotero-native.lock"
    with lock.open("a") as handle:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError as error:
            raise RuntimeError("Another native Zotero test is running") from error
        status = subprocess.run(
            ["/usr/bin/pgrep", "-ix", "-u", str(os.getuid()), "zotero"],
            stdout=subprocess.DEVNULL).returncode
        if status == 0:
            raise RuntimeError("Zotero is already running on macOS; close it before testing")
        if status != 1:
            raise RuntimeError("Could not check for a running Zotero instance")
        yield


def stop_owned(process):
    # start_new_session gives this child its own group. Never stop
    # another Zotero instance; terminate only the group created by this runner.
    try:
        os.killpg(process.pid, signal.SIGTERM)
    except ProcessLookupError:
        pass
    try:
        process.wait(timeout=10)
    except subprocess.TimeoutExpired:
        try:
            os.killpg(process.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        process.wait(timeout=10)


def check_database(data):
    # Only inspect the disposable database, after the host has exited cleanly.
    db = data / "zotero.sqlite"
    if db.resolve() != db or not db.is_file():
        raise RuntimeError("Missing or redirected fixture database")
    connection = sqlite3.connect(db.as_uri() + "?mode=ro", uri=True)
    try:
        connection.execute("SELECT itemID FROM items LIMIT 0")
        if connection.execute("PRAGMA quick_check").fetchall() != [("ok",)]:
            raise RuntimeError("Fixture database failed quick_check")
        if connection.execute("PRAGMA foreign_key_check").fetchone() is not None:
            raise RuntimeError("Fixture database contains a foreign key violation")
    finally:
        connection.close()


def run(args):
    if os.name != "posix":
        raise ValueError("This runner currently supports macOS and Linux only")
    if not math.isfinite(args.timeout) or not 5 <= args.timeout <= 600:
        raise ValueError("Timeout must be finite and between 5 and 600 seconds")
    executable = Path(args.zotero).expanduser().resolve()
    if not executable.is_file() or not os.access(executable, os.X_OK):
        raise ValueError("--zotero must name an executable Zotero binary")
    artifact = Path(args.xpi).expanduser().resolve()
    payload = artifact.read_bytes()
    manifest = validate_artifact(payload)
    output = validate_output(args.output)
    with host_guard():
        run_isolated(args, executable, payload, manifest, output)


def run_isolated(args, executable, payload, manifest, output):
    output.mkdir(mode=0o700)
    profile, data = output / "profile", output / "data"
    profile.mkdir(); data.mkdir()
    temporary = output / "temporary"
    temporary.mkdir()
    prefs = {
        "extensions.zotero.dataDir": str(data), "extensions.zotero.useDataDir": True,
        "extensions.zotero.httpServer.enabled": False,
        "extensions.zotero.zeroconf.server.enabled": False,
        "extensions.zotero.sync.autoSync": False,
        "extensions.zotero.streaming.enabled": False,
        "extensions.zotero.automaticScraperUpdates": False,
        "extensions.zotero.retractions.enabled": False,
        "extensions.zotero.firstRun2": False,
        "extensions.zotero.firstRunGuidance": False,
        "extensions.zoteroMacWordIntegration.skipInstallation": True,
        "extensions.zoteroOpenOfficeIntegration.skipInstallation": True,
        "extensions.update.enabled": False, "extensions.autoDisableScopes": 0,
        "extensions.enabledScopes": 15, "extensions.startupScanScopes": 15,
        "extensions.sideloadScopes": 15, "extensions.logging.enabled": True,
        "app.update.auto": False, "app.update.enabled": False,
        "browser.shell.checkDefaultBrowser": False,
        "browser.startup.homepage_override.mstone": "ignore",
    }
    if args.locale:
        prefs["intl.locale.requested"] = args.locale
    (profile / "user.js").write_text("\n".join(
        "user_pref(" + json.dumps(k) + ", " + json.dumps(v) + ");" for k, v in prefs.items()) + "\n")
    fixture = REPO / "tests/native/fixture.js"
    fixture_bytes = fixture.read_bytes()
    (output / "fixture.js").write_bytes(fixture_bytes)
    (output / "plugin.xpi").write_bytes(payload)
    harness = output / "harness"
    harness.mkdir()
    harness_id = "native-fixture@local.invalid"
    (harness / "manifest.json").write_text(json.dumps({
        "manifest_version": 2, "name": "Disposable native fixture", "version": "0.0.1",
        "applications": {"zotero": {"id": harness_id, "strict_min_version": "9.0",
            "strict_max_version": "11.*", "update_url": "https://example.invalid/no-updates.json"}}}, indent=2))
    settings = {"profile": str(profile), "data": str(data), "root": str(output),
                "artifact": str(output / "plugin.xpi"), "fixture": (output / "fixture.js").as_uri(),
                "pluginVersion": manifest["version"], "locale": args.locale,
                "result": str(output / "result.json"), "pluginID": manifest["applications"]["zotero"]["id"]}
    bootstrap_bytes = (REPO / "tests/native/bootstrap.js").read_bytes()
    bootstrap = bootstrap_bytes.decode("utf-8").replace("__SETTINGS__", json.dumps(settings))
    (harness / "bootstrap.js").write_text(bootstrap)
    (profile / "extensions").mkdir()
    (profile / "extensions" / harness_id).write_text(str(harness))
    receipt = {"artifact_sha256": digest(payload), "fixture_sha256": digest(fixture_bytes),
               "runner_sha256": digest(Path(__file__).read_bytes()),
               "bootstrap_sha256": digest(bootstrap_bytes), "executable": str(executable),
               "settings": settings, "timeout_seconds": args.timeout}
    env = dict(os.environ); env["MOZ_NO_REMOTE"] = "1"
    env["TMPDIR"] = str(temporary)
    env["TMP"] = str(temporary)
    env["TEMP"] = str(temporary)
    command = [str(executable), "-no-remote", "-profile", str(profile), "-datadir", str(data), "-ZoteroDebugText"]
    process = None
    try:
        with (output / "host.log").open("w") as log:
            process = subprocess.Popen(command, stdout=log, stderr=subprocess.STDOUT,
                                       env=env, start_new_session=True)
            receipt["owned_pid"] = process.pid
            try:
                status = process.wait(timeout=args.timeout)
            except subprocess.TimeoutExpired as error:
                raise RuntimeError("Native fixture timed out; see host.log") from error
            if status != 0:
                raise RuntimeError(f"Disposable Zotero exited with status {status}; see host.log")
            if not (output / "result.json").is_file():
                raise RuntimeError("Disposable Zotero exited before fixture evidence")
            result = json.loads((output / "result.json").read_text())
            if result.get("profile") != str(profile) or result.get("data") != str(data):
                raise RuntimeError("Actual host profile/data isolation did not match")
            if not result.get("passed") or not result.get("checks"):
                raise RuntimeError("Native fixture failed: " + str(result.get("error")))
            if result.get("pluginVersion") != settings["pluginVersion"]:
                raise RuntimeError("Unexpected plugin version")
            receipt["host_locale"] = result["locale"]
            if args.locale and result["locale"].split("-")[0] != args.locale.split("-")[0]:
                raise RuntimeError("Unexpected host language: " + result["locale"])
            check_database(data)
            receipt["database_checks"] = ["quick_check", "foreign_key_check"]
            receipt["passed"] = True
            receipt["host_version"] = result["version"]
            receipt["assertions"] = len(result["checks"])
    finally:
        if process:
            if process.poll() is None:
                stop_owned(process)
            receipt["owned_process_exit"] = process.poll()
        (output / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print("PASS:", receipt["assertions"], "native assertions on Zotero", receipt["host_version"])
    print("Evidence:", output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zotero", required=True, help="Explicit desktop executable; no running instance is reused")
    parser.add_argument("--xpi", required=True, help="Built XPI matching every packaged source file in this checkout")
    parser.add_argument("--output", required=True, help="New evidence directory; must not already exist")
    parser.add_argument("--timeout", type=float, default=90)
    parser.add_argument("--locale", choices=["en-US", "de-DE"], help="Request and verify the host language")
    args = parser.parse_args()
    try:
        run(args)
    except Exception as error:
        print("FAIL:", error, file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
