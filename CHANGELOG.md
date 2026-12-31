# Changelog

## Unreleased

## 1.0.0 · 2026-12-31

Published on [Zenodo](https://doi.org/10.5281/zenodo.21889978) with the installable XPI, source archive and SHA-256 checksums.

Versions 1.0.1 through 1.0.3 were development labels. The release includes
the 1.0.3 safety changes. Test in a fresh disposable profile because a higher
local build will receive no automatic downgrade.

- Rename the plugin to Attaclone Dedup. The Zotero add-on ID, stored
  preferences and update URL stay the same.
- Align the plugin manifest, software citation, build instructions and
  package checks for version 1.0.0. Use the full author name, Raban Heller.
- Derive the archive name in CI from the manifest and verify the default
  package name against the version inside the XPI.

### Included functionality

- Scan selected items, a collection or an entire library on Zotero 10 and 11.
  Compare SHA-256 digests of nonempty PDF files under the same parent.
  Missing or unreadable files stay in place.
- Preview by default, require confirmation before applying and move discarded
  attachments to Zotero Trash. Permanent deletion is unavailable.
- Keep the oldest or newest eligible copy in Zotero storage. Linked files,
  unknown storage modes, enriched attachments and differences in title,
  source URL or access date require review. The dialog keeps every copy
  initially and displays paths and descriptive metadata.
- Preserve related and referenced attachments, external annotations and
  pending edits. Load only missing data and skip file reads and note searches
  for parents with fewer than two PDF candidates.
- Recheck file contents, paths, metadata, permissions and parent identity
  before writing. Serialize scans and cancel pending writes on shutdown or
  when dry run is enabled.
- Require explicit transfer to a single keeper before discarding an annotated
  copy. Verify annotation identities and parents in the database and cache,
  including trashed annotations. Roll back incomplete transfers and block
  further writes if cache recovery fails.
- Build reproducible XPIs from an explicit runtime file list. Preserve
  existing archives and reject unexpected files before desktop testing.

### Development history

The early prototype allowed filename and size matching and permanent deletion.
The [safety audit](docs/audit/2026-10-30.md) and
[maintenance integration](docs/integration-2026-11-03.md) document how those
behaviours were removed. The dated reports refer to development builds.
