# Contributing to Attaclone Dedup

Thanks for considering a contribution. This project is small and easy to hack on.

## Reporting bugs

Open an issue with:

- Your Zotero version (Help → About Zotero) and operating system.
- The plugin version (Tools → Plugins).
- Steps to reproduce, expected behavior, actual behavior.
- Relevant lines from the Zotero debug log (Help → Debug Output Logging). Lines from Attaclone Dedup are prefixed `Attaclone Dedup: `.

## Suggesting features

Open an issue describing the use case. Keep the scope tight — the plugin deliberately handles one job (attachment dedup within an item).

## Development

The plugin is a bootstrapped Zotero 10 and 11 extension. The deterministic XPI builder packages only runtime files.

The prepared 1.0.0 package retains the code from the unpublished 1.0.3
safety build. A higher local version will receive no automatic downgrade.
Use a clean disposable profile and verify the installed version in **Tools →
Plugins**. If an earlier build occupies the output path, use
`tools/build_xpi.py --output` with a fresh XPI path and check that file.

```bash
# Run safety checks and build without overwriting existing archives
node --test tests/*.test.js tests/*.test.cjs
python3 -m unittest discover -s tests -p 'test_*.py'
python3 tools/build_xpi.py
python3 tools/check_xpi.py dist/attaclone-dedup-1.0.0.xpi
```

To load an unpacked plugin in Zotero, point a file named `attaclone-dedup@r-heller.github.io` (no extension) at the source folder and drop it into the test profile's `extensions/` directory. See the [Zotero plugin development docs](https://www.zotero.org/support/dev/client_coding/plugin_development) for details.

### Code style

- Match the surrounding style: 2-space indent, double quotes, semicolons.
- Keep logic in `content/attaclone-dedup.js`; UI in `content/manualResolve.{xhtml,js,css}`; preferences in `content/preferences.xhtml`.
- Localizable strings go in `locale/en-US/attaclone-dedup.properties`.

## Pull requests

1. Fork and create a topic branch.
2. Make focused changes — one concern per PR.
3. Test against a real Zotero 10 or 11 installation with a non-trivial library before opening the PR.
4. Update `CHANGELOG.md` under the `Unreleased` heading.

## Native desktop checks

On macOS or Linux, run the packaged plugin in a new disposable profile.
On macOS, close Zotero before testing and keep it closed during the run.
Zotero shares a temporary directory across profiles. The runner checks for a
running instance and locks out concurrent native tests across these plugins.
Use a fresh output directory for each run. Omit `--locale` for the default
language or choose `en-US` or `de-DE` to verify the selected host language.

```sh
python3 tools/test_zotero.py --zotero /path/to/zotero --xpi /path/to/plugin.xpi --output /tmp/new-evidence --locale de-DE
```

The runner verifies the plugin version, waits for Zotero to exit normally,
then checks the disposable SQLite database for structural errors and broken
foreign keys. A passing fixture alone cannot override a failed shutdown.
Inspect `receipt.json`, `result.json` and `host.log` in the output directory.
