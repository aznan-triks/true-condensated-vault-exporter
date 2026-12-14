<!-- changelog: en -->
# Changelog

> Release notes since **2.3.0** include both **Plain** (everyday summary) and **Technical** (engineering details) notes — use the **Plain / Technical / All** switch in **Settings → Changelog** to read the level of detail you prefer.

## [2.4.1] - 2026-12-14 — Obsidian Community Plugin Review Compliance

### Fixed

**Plain** :
- **Obsidian Community Plugin compliance**: aligned settings headings, changelog rendering, file deletion, and stylesheets with Obsidian's official plugin review guidelines so the plugin installs cleanly from the Obsidian Community directory.

**Technical** :
- `src/settings/SettingsTab.ts`, `styles.css`: replaced raw HTML headings (`h2`, `h4`) with `new Setting(...).setName(...).setHeading()` and removed `!important` overrides in favor of scoped selectors.
- `src/settings/tabs/changelogTab.ts`, `src/ui/ProgressPanel.ts`: removed all `innerHTML` and `document.createElement` calls, rendering changelog cards and progress rows exclusively via Obsidian DOM helpers (`createDiv`, `createSpan`, `createEl`, `appendText`).
- `src/settings/tabs/{generalTab,htmlAdvancedTab,notebooklmTab,outputTab,scopeTab}.ts`, `src/ui/SidebarView.ts`, `src/main.ts`, `src/obsidian/{appSetting,electronBridge,vaultGateway}.ts`, `src/core/{dataviewEngine,extension,filter,htmlFormatter,markdownClean}.ts`, `src/features/exportSplit.ts`: moved static inline widths to CSS classes (`.ve-input-full`, `.ve-panel__bar--complete`), switched stale vault file deletion to `app.fileManager.trashFile()`, eliminated `globalThis` and control-character regexes, and cleaned up floating promises and redundant TypeScript assertions.

## [2.4.0] - 2026-12-14 — Google Drive → NotebookLM Workflow, Redesigned Settings & Interactive Scope Picker

### Added

**Plain** :
- **No-terminal Google Drive → NotebookLM workflow**: the **NotebookLM & Sync** tab puts the everyday Drive workflow first, with a direct export folder indicator, NotebookLM URL/ID field, and one-click buttons to **Open NotebookLM**, **Open export folder**, or **Choose Google Drive folder…**.
- **Interactive Folder & File Selector**: pick which vault folders and files to include or exclude directly from a searchable checkbox tree in **Settings → Content & Scope**, with a live included-file counter and one-click **Exclude common noise**.
- **Automatic cleanup of stale exports**: optionally remove previously exported files that are no longer produced (when notes or folders are deleted or excluded), keeping external and Google Drive export folders 1:1 with your current scope.
- **Collapsible Advanced CLI Sync**: power users can expand the **Advanced** section in **NotebookLM & Sync** to automate post-export sync via `notebooklm-py` (`--folder`, `--notebook`, `--profile`, `--mirror`, `--dry-run`, `--force`) or a custom shell command.

**Technical** :
- `src/settings/host.ts`, `src/settings/SettingsTab.ts`, `src/settings/tabs/{generalTab,scopeTab,outputTab,notebooklmTab,htmlAdvancedTab,changelogTab}.ts`: modularized settings into 6 focused tabs with card sections, live NotebookLM readiness badge, and `<details>` auto-expansion on settings search.
- `src/core/notebooklmSync.ts`, `src/obsidian/electronBridge.ts`, `src/obsidian/vaultGateway.ts`: added `normalizeNotebooklmNotebookId`, `buildNotebooklmUrl`, `buildNotebooklmSyncCommand`, `notebooklmSyncStatus`, `openExternalUrl`, and `cleanStaleExports`.
- Added `versions.json`, MIT `LICENSE`, and Obsidian-compliant semver release tags (no `v` prefix) in `.github/workflows/release.yml`.

## [2.3.2] - 2026-11-14 — Automatic Multi-Part Chunking for NotebookLM

### Added

**Plain** :
- **Automatic multi-part export chunking**: large exports exceeding NotebookLM's 500,000-word limit are now split into clean numbered parts so uploads succeed without size errors.

**Technical** :
- `src/core/chunker.ts`, `src/core/types.ts`, `src/settings/SettingsTab.ts`: added `maxWordsPerFile` (default 500,000), `Intl.Segmenter` word counting, `effectiveWordLimit` (4% safety buffer), `chunkSingleNote`, and `chunkNotesByWords`.
- `src/features/exportSplit.ts`, `src/features/exportOrchestrator.ts`, `src/core/filter.ts`: wired multi-part plans with continuous document numbering/TOC and extended `isReservedPathMatch` to block re-ingestion.

### Fixed

**Plain** :
- **Reliable splitting and scan protection**: long soft-wrapped notes divide cleanly within limits, document numbering stays accurate across parts, and exported part files are never re-scanned regardless of filename casing.

**Technical** :
- `src/core/chunker.ts`, `src/features/exportSplit.ts`, `src/core/filter.ts`: added word-boundary `splitLargeText`, anchored `totalOriginalNotes` to expanded length, capped `effectiveWordLimit >= 480000`, and made chunk stem matching case-insensitive.

## [2.3.1] - 2026-11-07

### Improved
- **Plain:** Significantly reduced Obsidian freezes and CPU usage during vault scanning, export execution, and settings navigation. Non-Markdown files and attachments are skipped immediately, and settings search reacts instantly.
- **Technical:** Introduced `CompiledFilter` in `src/core/filter.ts` with early extension rejection and pre-normalized exclusion rules, caching filter sets across file scans in `vaultGateway.ts` and `SidebarView.ts`. Single-pass note prose cleaning via `cleanNoteBody` in `src/core/markdownClean.ts` eliminates up to 4 redundant segmentation passes per note, and Dataview processing is skipped on notes without dataview blocks. Cached frontmatter property scan and autocompletion candidates with a short TTL to prevent UI lockups.

### Fixed
- **Plain:** Prevented typing lag in the settings search bar and removed redundant full-vault rescans when interacting with settings.
- **Technical:** Pre-indexed searchable setting text on DOM rows in `SettingsTab.ts`, memoized parsed changelog cards with a shared DOMParser instance, and normalized cross-platform line endings in release tests and smoke test runners.

## [2.3.0] - 2026-10-23

### Added
- **Plain:** You can now export files using **any file extension you want** (`.md`, `.txt`, `.markdown`, `.mdx`, `.html`, `.org`, `.rst`, `.adoc`, `.tex`, `.json`, `.xml`, compound extensions such as `.llm.txt`, or any custom `.ext`) directly from the **Vault Exporter sidebar** or **Settings → Output Paths & Split Options**. Both consolidated exports, split exports, ZIP archive entries, and single-note clean exports respect your chosen extension automatically.
- **Technical:** Added pure extension helpers in `src/core/extension.ts` (`normalizeExtension`, `replaceFileExtension`, `appendFileStemSuffix`, `effectiveSplitExtension`) and persisted settings `outputExtension` and `splitFileExtension` in `src/core/types.ts`. Integrated deterministic stem collision disambiguation into `resolveConsolidatedExtensionPaths` / `resolveOutputSettings` (`src/core/outputTarget.ts`), extended `reservedOutputPaths` and `isCleanExportArtifact` (`src/core/filter.ts`) to prevent feedback-loop re-ingestion regardless of extension, and wired split naming/planning (`src/features/exportSplit.ts`), active-note clean export (`src/main.ts`), and sidebar controls (`src/ui/SidebarView.ts`).
- **Plain:** Added an interactive **Changelog** tab right inside **Settings → Changelog** where you can browse release history offline, refresh directly from GitHub, switch between **All / Plain / Technical** views, filter by category (**Added**, **Improved**, **Changed**, **Fixed**, **Removed**, **Security**), pick version ranges, and search across releases.
- **Technical:** Added pure changelog parser, voice filter, category/range slicer, and HTML-escaped card builder in `src/core/changelog.ts`, backed by `scripts/sync-changelog.mjs` generating `src/core/bundledChangelog.ts` during builds and `requestUrl` live sync in `src/settings/SettingsTab.ts`.

### Improved
- **Plain:** Redesigned the **Settings** experience inspired by `trello-vault-sync`: a header bar displays live status badges (**Output destination**, **Scope**, **Extensions**, **Split preset**), every modified setting shows a crisp accent border with its default value and a one-click **Reset to default** button, category tabs display modified-setting counters, a summary bar offers **Show only changed** filtering plus **Reset all to defaults**, and dependent sub-options stay tidy until needed.
- **Technical:** Added deep value comparison and dot-path mutation helpers in `src/core/settingValue.ts`, scroll-position preservation across `display()` rebuilds, per-section `"In tab: … — go there →"` search navigation, conditional `.ve-settings__dependent` groups, collapsible `<details>` expert controls, and expanded coverage to **313 Vitest unit tests** and **137 mock-Obsidian smoke assertions**.

## [2.2.1] - 2026-10-23

### Fixed
- Preserve the published v2.2.0 split depth, naming, preset, preview and tabbed-settings features while integrating the technical fixes below.
- Settings text edits now save after a 300 ms pause, with close/unload flushes and visible save-failure feedback. Live settings update immediately; discrete controls remain immediate. Settings/history writes use ordered immutable snapshots instead of overlapping writes.
- Recent history retains five runs with at most 20 output paths each, while preserving exact file counts and byte totals, including migrated legacy entries. The sidebar still reveals the first output; complete export/partial-failure results and exported files are not truncated.
- Dataview now executes only closed top-level query fences. Queries shown inside Markdown/tilde code examples remain literal, while valid long backtick query fences render normally. Inline, unterminated, unsupported and DataviewJS examples retain their contents; literal mixed/CRLF line endings are preserved by block classification.
- The release workflow runs the complete check on the tagged commit under Node 22 before publication. Existing install assets now fail explicitly unless a manual run opts into overwrite; missing assets can still be attached without touching unrelated files.
- Replacing or unloading an export progress panel now releases its elapsed/auto-close timers and DOM. Late progress/completion callbacks on destroyed panels do nothing; failed/cancelled panels retain their existing visible-until-closed behavior.
- Exports render outputs on demand, write plain files before the ZIP, and reuse compressed records instead of re-rendering selected outputs for the archive, reducing simultaneous uncompressed copies. Files and archive contents are unchanged. Failures during later ZIP construction/write retain exact completed-file information; completed outputs are never rolled back. Whole archive ArrayBuffers are reused at the vault boundary, while subviews/shared buffers remain safely copied. The large-vault time target is met in the harness, but the peak-memory target remains unmet; further VE-013 memory work is explicitly deferred by user decision.
- HTML exports recognize tilde and long fences, require matching fence markers/lengths, and render four-space/tab-indented code without turning it into headings. Code headings are also excluded from note navigation. Language-less blocks no longer emit an empty language class; existing list/table/quote rendering is retained.
- Split filenames now sanitize Windows-forbidden/control characters and trailing dots/spaces in generated segments, and prefix reserved device names such as CON. Ambiguous split destinations fail before any output is written, naming both source notes/folders and the target—including case-only or equal-content collisions. Rename a source or choose another split mode; no automatic numbered renaming is performed.
- Consolidated Markdown escapes brackets and backslashes in table-of-contents labels and source hints, so special-character titles keep valid links. Section titles and existing anchor generation remain unchanged.
- Ignored Frontmatter Properties now hides Category, Order, Status and Tags as well as custom metadata in consolidated exports, including case-insensitive/common legacy aliases. With no matching ignored property the metadata is unchanged. The setting now explicitly explains that individual split files preserve raw frontmatter unless Strip Frontmatter is enabled.
- Failed writes now report the failing path and the exact files/bytes already written, including ZIP output. The progress panel, notification and history retain that partial result. Completed files are deliberately kept—there is no automatic deletion or rollback.
- Each export now uses a deep settings snapshot, so editing settings or list properties during a run cannot mix rendering rules or redirect that run’s destinations. Saved/live settings remain editable and are not modified by the export.
- Dataview keeps `WITHOUT ID` inside quoted literals, folder names and column labels unchanged. Unsupported link/function/union sources now retain the original query block instead of showing a misleading empty result. Source names containing syntax such as parentheses must be quoted; `FROM ""` remains unsupported and visible.
- Path filters and wikilink resolution now compare canonically equivalent NFC/NFD Unicode names, preventing missed accent-containing scopes, exclusions and reserved outputs. Original disk names and link destinations are preserved. Distinct Linux names that differ only in Unicode composition intentionally share the same comparison key.
- Wikilinks now handle current-note anchors, empty heading/alias suffixes, and escaped table pipes consistently in extraction and export. Resized embeds display the attachment name rather than numeric dimensions; standard Markdown output intentionally omits those dimensions. Empty or malformed links are preserved.
- Split exports now index output ancestors instead of comparing every pair of paths, and append grouped notes without copying each group on every note. Output order and overlap errors are preserved. Writing yields to the UI in batches using the existing yield setting, while cancellation is checked between every file. Cancellation snapshots are built only when needed, avoiding growing copies after every file; the measured 16,000-note split run now meets the <2s gate in the Node harness.
- External split destinations inside the vault are now reserved exactly as resolved for the export, including a blank split destination. Repeated runs no longer re-read their own mirrors, and the sidebar preview uses the same exclusions. Existing nested exports are left untouched; no files are deleted automatically.
- Exports now reject any destination that would overwrite a loaded source note, before writing any file or building the ZIP. The error names both paths, including absolute destinations inside the vault. Case-only differences are rejected for portable safety, even on case-sensitive systems. Choose a distinct output folder or file name instead.

## [2.2.0] - 2026-10-07

### Added
- **Split Subfolders, Naming Styles, Depth Modes & Presets.** Folder-grouped split exports can now produce one `.txt` file per subfolder as well:
  - **Split Subfolder Naming (`splitSubfolderStyle`):** choose between *Flat with parent prefix* (`Parent - Subfolder.txt`, default and recommended for NotebookLM), *Flat with subfolder name only* (`Subfolder.txt`, with automatic disambiguation on collision), *Flat with underscore path* (`Parent_Subfolder.txt`), and *Mirrored subfolder tree* (`Parent/Subfolder.txt`).
  - **Split Subfolder Depth (`splitSubfolderDepth`) & per-folder overrides:** choose 1-level direct subfolders or recursive nested subfolders for selected folders in `Split Subfolders`, or enable 2-level or full recursive splitting across the entire scope automatically. Each folder in `Split Subfolders` also has a button to cycle between Default, `1 level (/*)`, and `Recursive (/**)`.
  - **Split Presets (`SPLIT_PRESETS`) & Live Output Preview:** 7 one-click presets in both Settings and the Sidebar (*Top-level only*, *Selected subfolders (NotebookLM)*, *All 2 levels (flat)*, *All subfolders (flat)*, *Short names*, *Folder tree*, and *1 .md per note*), quick-add folder buttons (*Quick add folder* and *+ All parent folders*), and a live preview of the resulting split file paths.

## [2.1.1] - 2026-10-05

### Added
- **Tabbed settings navigation.** Vault Exporter settings are organized into focused categories, with a global search that lists matching controls. Clicking a result switches to the right category, scrolls to the setting, focuses its control, and briefly highlights it. Category tabs also support keyboard navigation.

## [2.1.0] - 2026-10-05

### Added
- **Export to an external folder.** A new *External Output Folder* settings section can redirect every output (all consolidated formats, the ZIP bundle, and split files) into an absolute folder outside the vault, keeping the configured names and subfolders. Vault-relative paths keep their structure; absolute paths keep only their file or folder name, so nothing is ever written outside the selected folder. The native system folder picker chooses the destination, an extra button opens it in the file manager, and the sidebar reports where outputs go. While the option is on without a usable absolute folder, the setting explains that exports still go into the vault.
- **Open Vault Exporter settings** command, so the settings page can be reached from the Command Palette (and assigned a hotkey).
- A blank split destination now means “the output root”: the vault root normally, the external folder while external output is enabled.

### Fixed
- **The sidebar’s Settings button no longer opens Obsidian’s settings on the wrong tab.** The shortcut only called `app.setting.openTabById()` when `app.setting.tabs` happened to list a tab whose `id` matched, and it fired that internal call before an asynchronous `open()` had rendered the modal — several app versions ignore the call in that window. It now assigns the plugin id to its own settings tab, waits for `open()` when it returns a promise, retries briefly while the plugin tab is demonstrably inactive, and opens the modal even when tab selection is unavailable.
- Outputs written back inside the vault are protected from re-export again, even when they come from an absolute path or an external folder that lives under the vault root. Previously only vault-relative output paths were reserved.
- ZIP archives created with an external output folder store entry names relative to that folder instead of embedding its path.

## [2.0.4] - 2026-10-04

### Added
- Grouped and searchable settings, plus standalone HTML personalization for theme, accent color, typography, reading width, optional navigation and metadata, footer attribution, and a live appearance preview.
- Optional memory for the sidebar’s selected targets, with history actions to reveal an output or clear history without deleting exported files.
- Export feedback preferences: keep successful progress panels open or choose an auto-close delay, and optionally reveal the first output automatically after success. Cancelled and failed panels remain visible for review.
- Elapsed-time feedback in the progress panel, completion summary, and export history. The sidebar reports the count and names of selected targets.

### Improved
- Sidebar target selection updates in place, retains keyboard focus, and is announced accessibly. The sidebar and progress panel adapt to narrow and short windows, with larger touch controls.
- Expanded unit and mock-Obsidian smoke coverage for settings persistence, automatic reveal, progress timing, accessible status, and target selection.

## [2.0.3] - 2026-10-04

### Fixed
- **The sidebar could not open in desktop Obsidian.** `ExporterSidebarView` declared a private field named `open`, which replaced Obsidian's internal `View.open()` lifecycle method on every instance. Opening the view therefore failed with `Failed to open view — TypeError: e.open is not a function`, making the ribbon icon, the sidebar, and the sidebar-driven exports unusable. The field is now `isViewOpen`, and the mock-Obsidian smoke test reproduces Obsidian's `view.open()` call so this class of shadowing cannot return unnoticed.
- The **Open folder** shortcut no longer calls a non-existent Obsidian API (`Shell.revealInFileExplorer`), which threw inside the click handler on desktop. It now uses Electron's `shell.showItemInFolder` and logs a single warning when the shell is unavailable.
- Embedded wikilinks (`![[Note]]`) keep their display text instead of being silently deleted from exports; in Markdown mode an embedded note becomes a link (`[Note](Note.md)`) while images, PDFs, and other attachments keep image syntax.
- The project now type-checks against the declared `minAppVersion` (Obsidian 1.7.2 typings) instead of the newest published typings, so APIs newer than the minimum supported app version fail the build. This removed an `override` on `Plugin.settings` and an unchecked access to the internal `app.setting.tabs` shape.

### Added
- A source-level regression test that fails when a view, plugin, or settings-tab class declares an instance field shadowing an Obsidian lifecycle member (`open`, `load`, `display`, …).
- `npm run smoke`: loads the production bundle against a mock Obsidian API in jsdom and a real temporary vault, then verifies plugin load, the workspace view lifecycle, sidebar rendering, the settings tab, every export target, content transformations, cancellation, ZIP integrity, and the reveal shortcut. It runs as the last step of `npm run check`.

## [2.0.2] - 2026-10-04

### Fixed
- Export cancellation now stays responsive during vault reads, and cancelled runs report files already written.
- Read failures are included in the export summary instead of disappearing before the result is built.
- Conflicting, empty, overlapping, or vault-escaping output paths are rejected before any output is written.
- Split exports now handle a blank destination and nested grouping folders correctly.
- Saved settings are type-checked and normalized on load; malformed values fall back to safe defaults.
- Context commands now clear a saved tag filter while exporting the active folder or note, without changing persisted settings.
- Tag-scoped exports exclude Canvas files and normalize body/frontmatter tags consistently.
- Empty and BOM-prefixed frontmatter is parsed correctly. Each Markdown note's frontmatter is parsed once per run.
- Dataview `file.ctime` and `file.day` now use creation time and ISO dates in note names. Unsupported or malformed queries remain visible instead of broadening results.
- HTML exports now block unsafe link schemes, keep custom CSS inside the style element, and generate unique anchors for repeated or non-Latin headings.
- ZIP paths are protected from archive traversal; unsupported ZIP32 size limits now produce a clear error.
- Markdown links resolve explicit file extensions and encode spaces. The sidebar uses real icons and keyboard-accessible target controls, refreshes history immediately, and displays progress logs in the correct order.

### Changed
- All plugin UI, export labels, project documentation, and helper-script messages are in English.
- The README is shorter and includes illustrative UI previews; these are clearly identified as mock-ups, not live Obsidian captures.
- Updated the development-only Moment dependency to a patched version.

## [2.0.1] - 2026-10-02

### Changed
- Removed completed refactoring notes and unused format-label code.
- Replaced dated local-backup ignore rules with the general `_backup_*/` pattern.
- Corrected the documented unit-test count.

## [2.0.0] - 2026-10-02

### Added
- ZIP bundles containing the consolidated formats and split files.
- Multi-target exports, live scope preview, and a five-run export history.
- Context commands for exporting the active note's folder or creating a clean Markdown copy.
- Client-side search, dark/light theming, a two-level table of contents, print styles, and mobile layout in HTML exports.
- Tag scoping, in-memory Dataview rendering, Canvas extraction in visual order, and advanced settings for custom CSS and UI yielding.

### Changed
- Shared frontmatter and link indexes reduce repeated parsing. Vault reads run in batches of eight.
- Read failures are skipped instead of stopping the entire export.
- Export settings and history use a backward-compatible persisted format.

### Fixed
- Prevented exporter outputs from being re-imported on later runs.
- Corrected quoted Dataview tag sources, Canvas group headings, duplicate HTML anchors, and synchronous absolute-path writes.

## [1.1.0] - 2026-09-29

### Added
- Cancellable exports, configurable titles, and configurable split grouping.

### Changed
- All output formats now use the same note-cleaning pipeline. Defaults no longer depend on a personal vault, and split files can be written inside or outside the vault.

### Removed
- The advertised-but-unimplemented PDF export and external Python execution mode.

### Fixed
- Inline code at the start of a line no longer breaks HTML layout.
