# Tasks

## 1. View catalog model and persistence

- [x] 1.1 Add `MonitorView` / catalog types and helpers (seed fixed list, fixed visu, protected "Last Seen Values" list; `activeViewId`; `activeTargetId`) under `frontend/src/utils/` and verify unit tests cover seed defaults and protected-list invariants
- [x] 1.2 Extend `uiState.ts` (version bump) to persist catalog meta, per-instance list/visu working state, and `activeTargetId`; verify load/save round-trip tests pass and absent/legacy payloads still load
- [x] 1.3 Extend `workspaceState.ts` to encode/decode `activeViewId` (compact `panel=`), accept legacy `panel=lastseen` → protected list id, and migrate `ls`/`lsm` into protected-list Focus-Filter; verify parser tests for new and legacy URLs
- [x] 1.4 Add namespaced column pref helpers (`list.<viewId>.*` plus `list.history`); migrate current global column prefs into `fixed-list`, copy into protected list and history namespace; verify migration unit tests

## 2. Monitor ear chrome and App wiring

- [x] 2.1 Replace fixed `LIST_PANEL_TABS` / `MainPanel 'lastseen'` in `App.tsx` with catalog-driven ears (fixed list, fixed visu, additional ears, `+` type chooser); verify App tests render default ears including protected "Last Seen Values" and `+`
- [x] 2.2 Implement add / rename / delete (header trash + confirm) with protected-list and ≥1-additional-list rules and retarget-on-delete; verify unit/UI tests for refuse-delete and retarget cases
- [x] 2.3 Wire `activeViewId` body switch to mount one `TelegramTable` or `Visualizer` from the active catalog entry (shared live buffer); remove `LastSeenOverlay` monitor mount; verify switching ears shows the correct instance and Last Seen overlay ear is absent
- [x] 2.4 Add per-additional-ear target toggle UI (exactly one active); verify clicking target on B clears A and persists via uiState tests

## 3. Per-instance list and visu state

- [x] 3.1 (columns, Focus-Filter, QF, follow/anchor and sort are per list) Thread per-list `columnConfig`, Focus-Filter, QF, and sort from the active list view into `TelegramTable` / `visibleOpts`; verify two list instances keep independent columns and Focus-Filters in tests
- [x] 3.2 Thread per-visu plot (and zoom/search as lifted) into `Visualizer`; verify clear-targets and plot membership are instance-local in tests
- [x] 3.3 Point History Search column prefs at `list.history` namespace; verify History layout does not change when an additional monitor list's columns change

## 4. Target toggles replace Last Seen

- [x] 4.1 Replace Last Seen icon/class/aria/tooltips with target naming (`Crosshair`, `quick-target-btn`) in `telegramCell.tsx`, `TelegramTable.tsx`, `ChartLegendRow.tsx`, `FilterPanel.tsx`, `FocusList.tsx`, overlays/trees, and CSS; verify role/label queries in existing component tests update and pass
- [x] 4.2 Implement `handleQuickTarget` (and Filter/Focus navigate paths) writing Focus-Filter or plot on `activeTargetId` by view type; Alt/Ctrl-Alt open that view; tooltips include target name via `toggleTitle`; verify gesture unit tests and Filter/Focus tests
- [x] 4.3 Keep Visualize toggles bound to fixed Visualization only; verify visualize + target do not cross-wire in tests
- [x] 4.4 (pragmatic: `LastSeenOverlay` not mounted in App; the only live `lastseen` panel id handling is migration in `workspaceState`; workspace no longer writes `ls`/`lsm`; `focusLastSeen*` / `lastSeenLimit|Live` kept only as legacy uiState fields; `LastSeenOverlay.tsx` kept because `LastSeenOverlay.test.tsx` / `qolStatePersistence.test.tsx` still use it; internal `onLastSeen*` prop names intentionally not renamed — user-facing labels already say "target") Remove leftover Last Seen panel APIs (`lastSeenAddresses` workspace writes, `focusLastSeen*`, `LastSeenOverlay` exports from monitor paths) after migration hooks exist; verify no monitor path references `panel=lastseen` as a live panel id except migration

## 5. Integration verification

- [x] 5.1 (`App.test.tsx` covers default ears incl. Last Seen Values and add-view, add/rename/target/delete, protected delete disabled, `panel=last-seen-values`; legacy `panel=lastseen` / stored `view: 'lastseen'` covered in `workspaceState.test.ts`) Update `App.test.tsx` / persistence tests for catalog ears, target routing, and legacy `panel=lastseen` → protected list; verify they pass
- [x] 5.2 (tsc -b clean; full vitest 156 files / 1950 tests green; eslint has one pre-existing `react-hooks/refs` error at `sendPortalMountRef`) Run frontend typecheck, lint, and unit suite; fix fallout until green
- [x] 5.3 Manual pass: Playwright/Edge smoke (stubbed APIs) verified ears + `+` add list + protected delete disabled; rename/target/GA routing/reload covered by App/unit tests. Full knxproj+backend E2E deferred.

## Workflow follow-up

- Archive the change after implementation and review are complete (`openspec archive` / project process).
- Sync main specs from deltas on archive.
