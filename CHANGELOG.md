# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

- Candidate 1.0.3 requires review for linked files, unrecognized storage
  modes and differing access dates. The dialog identifies storage and shows
  access dates. Revalidation covers changes to paths, tags and notes during
  the last file read.
- Preserve pending edits by loading only missing data. Skip file reads and
  note searches for parents with fewer than two PDF candidates.
- Verify persisted and cached annotation parents before trashing a source.
  Roll back incomplete transfers, including those involving trashed annotations.

- Candidate 1.0.2 shows PDF titles and source URLs during review. Differing
  values require a choice and edits invalidate the reviewed selection.

- Restore the manual review controls and require consent before an apply scan.
- Keep annotated copies unless explicitly transferring to a single keeper.
- Preserve pending edits on validation failure and support retry after rollback.
- Support Zotero 11, check the active second library tab in desktop tests, and
  reject incomplete or unexpected XPI members before temporary installation.

### Maintenance integration (2026-11-03)
- Preserve the Zotero 10 PDF/SHA-256 safety design while integrating compatible audit repairs.
- Import IOUtils explicitly, release the scan lock after preference failures, and label manual dry-run previews.
- Require known matching storage modes and PDF types for automatic removal.
- Protect packaging destinations, retain one deterministic builder, and combine regression coverage in one CI workflow.

### 1.0.1 safety revision (2026-10-30)
- Target Zotero 10.0.x; update library-scan API usage and remove the unavailable update feed.
- Verify SHA-256 equality only; missing/unreadable/empty files are never inferred duplicates.
- Default new installations to dry run and remove permanent erase support.
- Guard metadata, permissions, pending edits and content at the mutation boundary.
- Transfer annotations with native identity-preserving operations and trash in one transaction.
- Restrict matching to PDFs; preserve related/referenced attachments and external annotations.
- Reload annotation caches after rollback and block further changes if cache recovery fails.
- Make dry run write-free, keep manual copies by default, report failures accurately, and serialize scans.
- Keep preview mode fixed for the scan; cancel pending writes on shutdown or enabling dry run.
- Add synthetic regression tests, deterministic package construction/verification, and safety CI.
- Document Workbench handoff and distinguish historical archive citation from this unpublished revision.

## [1.0.0] - 2026-05-28

### Added
- Content-hash based detection of duplicate file attachments within Zotero items, with filename + size fallback.
- Automatic resolution of byte-identical bare duplicates (no annotations, notes, or tags).
- Manual-resolve dialog for ambiguous duplicate sets, with an optional annotation-merge step that transfers annotations from discarded PDFs onto the kept PDF.
- Three scan scopes: selected items, current collection, and entire library.
- Preferences pane: dry-run mode, keep-strategy (oldest / newest), move-to-trash vs. permanent erase.
- Localization scaffold (`en-US`).

[Unreleased]: https://github.com/CTTIR/attaclone-dedup/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/CTTIR/attaclone-dedup/releases/tag/v1.0.0
