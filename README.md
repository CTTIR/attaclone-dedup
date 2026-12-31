<picture class="cttir-readme-logo"><source class="cttir-logo-dark-source" media="(prefers-color-scheme: dark)" srcset="assets/branding/logo-with-name-dark.png" /><img src="assets/branding/logo-with-name.png" alt="Attaclone Dedup logo" align="right" width="120" height="120" /></picture>

# Attaclone Dedup

[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.21889978.svg)](https://doi.org/10.5281/zenodo.21889978)

A Zotero plugin for reviewing byte-identical PDF attachments within one parent
item. Version 1.0.0 supports Zotero 10 and 11.
New installations preview changes by default. Applying a selection moves
attachments to Zotero Trash. Permanent deletion is unavailable.

## Install

1. [Download Attaclone Dedup 1.0.0 for Zotero (.xpi)](https://zenodo.org/records/21889978/files/attaclone-dedup-1.0.0.xpi?download=1). Save the file without extracting it.
2. In Zotero, open **Tools → Plugins**, click the gear icon and choose **Install Plugin From File…**.
3. Select `attaclone-dedup-1.0.0.xpi` and restart Zotero if prompted.

The [Zenodo record](https://zenodo.org/records/21889978) includes the source archive and
[SHA-256 checksums](https://zenodo.org/records/21889978/files/SHA256SUMS?download=1).
Start in a fresh disposable profile with **Dry run** enabled. Version 1.0.0
includes the fixes from development build 1.0.3. The [update feed](updates.json)
is empty, so a higher local build will receive no automatic downgrade.

## What it checks

- For parents with at least two PDF candidates, SHA-256 of existing, nonempty
  files. Names and file sizes alone never establish a duplicate. Failed reads
  are reported and the affected copies are kept.
- Annotations (including trashed annotations), notes, tags, current permissions,
  pending edits, and parent/library identity before changing anything.
- Current file content and metadata again when applying a reviewed selection.
- Native annotation transfer and trash operations in one Zotero transaction.
  Before trashing a source, the plugin checks that no annotations remain on it
  and that every transferred annotation belongs to the keeper in both the
  database and the cache. An incomplete transfer triggers rollback.
- PDFs with incoming/outgoing relations, note references, or external annotations
  are kept. Other file types, including multi-file HTML snapshots, are excluded.

Automatic resolution is restricted to verified identical PDFs in Zotero storage
with no annotations, notes or tags. Import mode, attachment title, source URL
and access date must match. **Linked files always require review**, even when
two distinct paths currently point to identical files.

The review dialog shows the storage mode and path, title, source URL and
access date when available. It initially keeps every copy. To discard an
annotated copy, select exactly one keeper and enable annotation transfer.
Notes and tags stay with their original attachments. Retain any copy whose
metadata you need.
If rollback cannot reload cached items, further changes are blocked until Zotero
restarts. Note references are checked across the library, including trashed notes.

## Build from source

No dependency installation is needed to build. Use Python 3.10+ and Node.js 18+
for package and regression checks:

```bash
node --test tests/*.test.js tests/*.test.cjs
python3 -m unittest discover -s tests -p 'test_*.py'
python3 tools/build_xpi.py
python3 tools/check_xpi.py dist/attaclone-dedup-1.0.0.xpi
```

The builder uses an explicit runtime-file list, fixed ZIP metadata, and refuses
to overwrite a different existing archive. `python3 _repack.py` remains a
compatible entry point, as does `python3 tools/build.py`. Build into `dist/` or
a separate directory; source paths, historical root archives, and symlink
destinations are protected. Previous archives are preserved.

Earlier Linux desktop tests covered review
controls, preview, Trash, restoration and annotation rollback on Zotero 10 and
11. Test this package separately before using it on your main library.
Restoring a trashed source does not reverse an annotation transfer.

## First use

1. Keep a full backup of your Zotero data directory, including attachment storage.
2. Confirm **Dry run** is enabled in Zotero's Attaclone Dedup settings. Existing
   saved preferences are retained, so an earlier disabled value stays disabled.
3. Scan a small selection with **Check for duplicate attachments**. Review the
   warnings and the preview count; dry run does not even transfer annotations.
4. For manual groups, all copies are kept initially. Choose removals explicitly.
5. Disable dry run when ready. Each apply scan asks for confirmation before moving bare duplicates automatically. Restore
   mistaken removals from Trash; do not empty Trash before checking the results.

Collection and whole-library scans are also available. Another scan cannot start
while one is running. Read-only libraries and items with unsaved changes are kept.
Each scan retains its initial preview mode. Enabling dry run or disabling the
plugin cancels further writes; a later apply requires another scan.

## Using this with Zotero Library Workbench

Run Workbench backup/extraction/audit with Zotero closed. Close Workbench operations
before running live plugin changes. After deduplication, run Workbench extraction
and audit again: the previous manifest describes the old attachment set. Workbench
snapshots cover the database only; full recovery needs the attachment files too.

## Documentation

See [the walkthrough](docs/vignette.qmd) and [the local safety audit](docs/audit/2026-10-30.md).
The [integration record](docs/integration-2026-11-03.md) distinguishes the merged
checks from historical audit results.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Bug reports and feature requests welcome on the [issue tracker](https://github.com/CTTIR/attaclone-dedup/issues).

## License

Licensed under the [MIT License](LICENSE).

## Software citation

> Raban Heller (2026). *Attaclone Dedup: Detecting and managing duplicate file attachments in Zotero* (Version 1.0.0) [Computer software]. Zenodo. <https://doi.org/10.5281/zenodo.21889978>

## Use of LLM tools

Where applicable, LLM tools were used for narrowly defined, non-authorial tasks:
copyediting, prose refinement, Markdown/LaTeX formatting, boilerplate scaffolding
(such as CI configurations and build scripts), and code refactoring. Tools included
[Chat AI](https://kisski.gwdg.de/leistungen/2-02-llm-service/), the KISSKI
(GWDG) service, and self-hosted **Mistral Small (24B, Apache-2.0)** served through
a local **vLLM architecture** on an Ubuntu Linux workstation with Intel
processors and NVIDIA GPUs. Self-hosted use also includes models that were
further trained (fine-tuned) or weight-edited in-house for specific tasks.
All self-hosted models ran locally, with no data sent to third parties.

All scientific claims, methodological choices, analyses, interpretations and
conclusions remain the authors' own. Where applicable, LLM-generated material
must be reviewed and revised before inclusion, and references must be verified
against their DOI, arXiv ID or ISBN.

Local software setup: vLLM with Python/PyTorch, plus R and RStudio.

## Branding

The supplied CTTIR Coder Edition v5 artwork and its editable R source are in
[`tools/branding`](tools/branding/README.md). Use that renderer to reproduce
the primary badge, alternate editions, and platform icons.

## Optional native Zotero qualification

After building an XPI, run the explicit desktop check against an installed host:

```sh
python3 tools/test_zotero.py --zotero /Applications/Zotero.app/Contents/MacOS/zotero \
  --xpi /absolute/path/to/the-built-plugin.xpi --output /tmp/new-plugin-evidence
```

On macOS, close Zotero first and run one native check at a time. All profiles share a temporary directory. The output directory must be new. The runner checks packaged bytes against this checkout, creates a fresh profile and synthetic data directory, verifies those actual paths inside Zotero, exercises real database operations and addon lifecycle, then verifies clean shutdown and SQLite integrity. Forced cleanup is limited to the child process group it started. Existing/default profiles are refused. Logs, exact host version, source/artifact hashes and fixture results remain in the output directory. No release is created and normal tests never launch or install the plugin.

Bundled Word/LibreOffice installers, automatic sync, connector server, update checks, streaming, translator updates and retraction checks are disabled in the disposable profile. Fixture provider responses are local; these settings are not an operating-system network sandbox. The launcher supports macOS and Linux; Linux requires a display such as a separately managed Xvfb session. Actual host support must be qualified on each target version; the Linux checks included Zotero 10.0.10 and 11.0. Python/Node unit tests remain separate from this opt-in desktop check.
