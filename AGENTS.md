# Contributor entry point

Before making changes, read `NEXT_SESSION.md` for the current state, then `AGENTS.md` for architecture and project invariants.

Keep code and user-facing text in English. Run `npm run check` before considering a code change complete. Preserve the Arena session branch; do not switch branches.

## Toute IA (Hermes, Codex, Gemini, Antigravity)

Les lignes `@...` ci-dessus ne sont interprétées que par Claude Code : les autres outils n'en lisent pas le contenu.
Tout outil lit donc lui-même les fichiers cités, dans l'ordre indiqué, avant d'agir : `NEXT_SESSION.md`
(état présent), puis `AGENTS.md` (règles, architecture, commande de vérification).
Règles communes à tous les projets du coffre : `../METHODE.md` (le projet prime s'il justifie l'écart).

# Project context: Vault Exporter

> Last updated: 2026-10-23 (v2.3.0 release preparation). Keep this file in English.
> `AGENTS.md`, `CLAUDE.md` and `NEXT_SESSION.md` are public contributor docs read by cloud agents (Arena): keep them tracked, in English, with no private rules or local paths (owner decision, 2026-11-04).

## Product

Obsidian desktop plugin that exports a vault, folder, or tagged subset to NotebookLM text, HTML, consolidated Markdown, split files, or a ZIP bundle. TypeScript core; no production npm dependencies. See `README.md` for user instructions and `CHANGELOG.md` for release history.

## Commands

```sh
npm run check    # TypeScript, Vitest, production build, mock-Obsidian smoke test
npm run test     # Vitest only
npm run smoke    # loads main.js against the mock Obsidian API (tools/mock-obsidian)
npm run dev      # esbuild watch mode
```

`npm run check` writes the generated `main.js`, which is intentionally ignored by Git. `npm audit` checks the development dependency tree; the `moment` override keeps Obsidian's pinned development dependency on a patched release.

## Architecture

| Area | Responsibility |
|---|---|
| `src/core/` | Pure data transforms: settings/types, custom extension normalization (`extension.ts`), deep setting value helpers (`settingValue.ts`), changelog parser/filter (`changelog.ts`, synced into `bundledChangelog.ts` via `scripts/sync-changelog.mjs`), output destinations (`outputTarget.ts`), filters, frontmatter, cleaning pipeline, wikilinks, Dataview, Canvas, HTML/Markdown/NotebookLM formatters, ZIP records. |
| `src/obsidian/` | Obsidian and Node boundary: vault reads/writes, tag and file metadata, binary output, reveal-in-file-manager and OS folder picker (`electronBridge.ts`), local declarations for Obsidian internal APIs (`appSetting.ts`). |
| `src/features/` | Export orchestration, consolidated format registry, split exports, history. |
| `src/commands/registry.ts` | Single command registry used by the Command Palette and sidebar; owns run/cancel orchestration. |
| `src/ui/` | Export sidebar, progress panel, path suggestions. |
| `src/settings/SettingsTab.ts` | Obsidian settings UI. |
| `tests/` | Core, feature, cancellation, output-safety, gateway integration, and architecture regression tests. |
| `tools/mock-obsidian/` | Development-only mock of the Obsidian runtime (jsdom DOM helpers, API mock, filesystem-backed vault) used by `npm run smoke` to execute the real bundle. `WorkspaceLeaf.setViewState` calls `view.open()` like Obsidian does, so view-lifecycle mistakes fail the smoke test. |

## Invariants

- `core/` must not import Obsidian or `features/`. `features/` must not import Obsidian. Keep vault access in `src/obsidian/vaultGateway.ts`.
- `ExporterSettings` and `DEFAULT_SETTINGS` in `src/core/types.ts` are the settings source of truth. Add settings in all three places: type/default, settings UI, and validation/merge tests. Renaming a saved key needs a migration.
- Validate output paths before writing. Use `reservedOutputPaths()` through `isFileIncluded()` to prevent re-export loops. Do not duplicate output filtering in the orchestrator.
- External output is resolved once per run by `resolveOutputSettings()` (in `runExports`, before validation, ZIP naming and writes). Never resolve paths at write time in the gateway. Pass `vaultBasePath` to `reservedOutputPaths()` so absolute outputs that live inside the vault stay protected; the gateway and sidebar both do this.
- Check the abort signal and yield to the UI in long loops. Cancellation must preserve and report files already written.
- ZIP output is binary: use the gateway's `writeBinary`, not a text writer. The archive is ZIP32; reject values beyond its supported limits.
- Keep Node/Electron APIs (`fs`, `path`, `zlib`, shell integration) behind the existing platform boundary. Keep casts for undocumented Obsidian APIs in `src/obsidian/` and guard desktop-only APIs.
- `onlyFile`, `onlyPath`, and command `settingsOverride` are temporary in-memory scope overrides; never persist them.
- User-facing strings and project documentation are English. `parseFrontmatter` recognizes legacy property aliases for existing vaults.
- Add or update regression tests for fixes. The `architecture` suite in `tests/core.test.ts` enforces import boundaries.
- Never name a class *field* after an Obsidian lifecycle member (`open`, `load`, `unload`, `display`, `getState`, …) on a class that extends `Plugin`, `ItemView`/`View`, `PluginSettingTab`, or `AbstractInputSuggest`: instance fields shadow the base-class method and Obsidian fails at runtime (`Failed to open view: e.open is not a function`). `npm run smoke` and the `architecture` suite both guard this.
- The `obsidian` devDependency is pinned to `manifest.json`'s `minAppVersion` so the type-check and the mock API only expose what the oldest supported app version provides. Bump both together.

## Important behavior and limitations

- Published split subfolder depth/naming/preset options and searchable category tabs are retained alongside the audit fixes. History stores at most 20 sampled paths per run with exact aggregate counts/bytes; text persistence is debounced, snapshotted and serialized.
- Dataview support is intentionally a subset. Unsupported or malformed blocks remain in the note; do not silently interpret them as matching all files.
- Tag scoping excludes Canvas files. The sidebar's live count is path-based while a tag filter is active and displays a warning.
- Markdown wikilinks point to vault-root-relative paths, not paths relative to each exported file. Consolidated outputs in a subfolder and split mirrors may need their links adjusted.
- Individual split files that cannot be read are skipped and included in the export result.
- The sidebar remembers selected export targets by default, but context commands remain in-memory-only. It summarizes selected targets in an `aria-live` status region and updates controls in place so keyboard focus is preserved. Clearing recent export history never deletes output files; history reveal targets the first written file.
- The sidebar settings button and the `open-settings` command use `openSettingsTab()` in `src/obsidian/appSetting.ts`. It must keep working without `app.setting.tabs` carrying our tab id and while `app.setting.open()` is asynchronous (retry, never throw). The plugin sets its own settings tab's `id` via `withSettingsTabId()`.
- Export feedback preferences control completed-panel auto-close (`0` means keep open) and optional automatic reveal of the first output. Keep the duration choices synchronized between `PROGRESS_PANEL_AUTO_CLOSE_OPTIONS`, settings UI, and tests. The progress panel and history expose elapsed time; success feedback includes written-file count, bytes, and skipped files.
- HTML has system/light/dark themes, configurable accent color, typography, reading width, optional navigation/search/paths/metadata/footer, responsive layout, print support, and custom CSS. Validate user colors before interpolating them into CSS; verify visual changes in a browser.
- The progress panel and sidebar include narrow/short-window and touch-target styles in `styles.css`; these still need a visual check inside Obsidian.

## Manual UI checklist

`npm run smoke` covers load, sidebar, settings, exports, cancellation, auto-reveal, reveal shortcuts, the settings shortcut landing on the plugin tab, and an external-folder export against a mock API; it does not prove visual layout or theme integration. When an Obsidian instance is available, still verify the sidebar, the Settings button (and `open-settings` command) landing on the plugin's settings tab, the native folder picker plus external-folder exports, remembered target selection and live selection summary, history actions/duration, progress/cancel panel and elapsed time, auto-close/auto-reveal preferences, responsive layouts, output files, and HTML system/light/dark styles and live preview. The README preview assets are illustrative mock-ups, **not** evidence of a live Obsidian test.
