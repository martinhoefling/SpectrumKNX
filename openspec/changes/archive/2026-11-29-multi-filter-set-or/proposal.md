## Why

Cross-category OR was removed (#275) in favour of always-AND within one filter
set. Real monitor sessions still need two complete scenarios at once
(e.g. "Licht-Verkehr OR HVAC-Verkehr"). The deferred #370/#275 plan was
multiple filter instances OR'd together.

## What Changes

- Introduce named **filter sets**. Within a set, matching stays AND.
- Across enabled sets with selections, matching is **OR**.
- Filter pane shows **filter sets as accordion sections** (Power + editable
  name; categories nest inside the open set). `+` below the stack adds an empty set.
  Remove only with two or more sets. Matching across sets remains OR.
- Default remains a single set (one tab; strip still visible).
- Workspace / URL persist multiple sets; legacy single-`filters` loads as one set.
- History load unions per-set AND queries when more than one set is active.

## Capabilities

### Modified Capabilities

- `filter-pane`: multi-set tab strip, add/remove/rename, OR semantics across sets

## Impact

- `frontend/src/types/filters.ts` — `FilterSet` model + OR helpers
- `FilterPanel` — tab strip UI
- `App` / `HistorySearch` / `selectVisibleTelegrams` — OR matching
- `workspaceState` / `viewUrl` — persistence
- `historyLoad` — multi-query union
