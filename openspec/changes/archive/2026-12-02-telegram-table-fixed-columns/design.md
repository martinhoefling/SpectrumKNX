# Design

## Context

See proposal.md for motivation. Today `TelegramTable` lays out all grid columns
in one `gridTemplate` sheet; horizontal overflow scrolls the whole sheet via
`parentRef` / synced chrome bands (`syncHScrollRef`). Column prefs already cover
visibility, order, widths, line-order, and repeat-blank per list namespace
(`list.<viewId>.*`). There is no column freeze field and no sticky-left columns.
`sortConfig` is multi-level (`SortKey` ↔ `ColumnDef.sortKey`); Δt uses a separate
exclusive snapshot sort.

## Goals / Non-Goals

**Goals:**

- Resolve a single freeze boundary col id from optional **fix** or sort fallback.
- Keep icon rail + columns ≤ boundary visually fixed; scroll only the suffix.
  The icon rail is the constant left freeze floor (rail-only when no boundary).
- Keep header / QF / info / body / bottom h-bar aligned.
- Persist at most one fix col id per list column-pref namespace.
- Ship a pure helper for boundary resolution with unit tests before UI polish.

**Non-Goals:**

- Freezing arbitrary non-prefix sets or multiple disjoint frozen columns.
- Changing vertical sticky-pin / pause geometry (`stickyPinKeyRef`, spacers).
- Making Δt snapshot sort participate in the default freeze rule.
- Redesigning column settings beyond choosing/clearing **fix**.
- Forcing window min-width from the frozen prefix (ears/overflow already own
  center floors).

## Decisions

### 1. Boundary resolution (pure helper)

`resolveFreezeBoundaryColId({ visibleColIds, fixColId, sortConfig, colSortKeys })`:

1. If `fixColId` is set and still in `visibleColIds` → that id.
2. Else rightmost `visibleColIds[i]` whose `colSortKeys[id]` appears in
   `sortConfig` (any level; order of levels does not matter for “last” —
   **last** means rightmost in **visible column order**).
3. Else `visibleColIds[0]`.

Hidden fix → treat as unset (fall through to sort default). Moving a fixed
column via reorder keeps the same col id as boundary (prefix is whatever is
left of it in the new order).

**Alternative considered:** freeze through primary sort only — rejected; user
asked for “letztes Feld mit Sortierung” in the visible sense (rightmost sorted).

### 2. Persistence shape

Add optional `fixColumn: string | null` to `ListColumnConfig` and a pref leaf
`list.<viewId>.fixColumn` (JSON string or empty). Mirror order/widths: owned by
`TelegramTable` local state when `columnPrefNamespace` is set; include in
`copyListColumnPrefs` / migrate helpers. Absence = `null` = default rule.

**Alternative considered:** store on `ListViewState` in the catalog like
visibility — deferred; visibility is App-owned for historical reasons; fix is
layout chrome like widths.

### 3. Layout approach: sticky left offsets

Keep a single horizontal sheet (one grid per band) so row virtualization and
existing sync stay intact. Apply `position: sticky` + cumulative `left` on:

- icon rail (left = 0),
- each frozen column cell/header (left = rail + sum of prior frozen widths).

Scrollable columns stay in normal flow. Sticky backgrounds must be opaque
(zebra / mark colors) so scrolled cells do not show through. Bottom h-bar
scrollbar still reflects full `scrollWidth`; frozen cells do not move with
`scrollLeft`.

**Alternative considered:** split DOM into frozen pane + scrolling pane —
stronger isolation but doubles row structure and complicates virtualization /
selection hit-testing; deferred unless sticky painting fails.

### 4. Column settings UI

In `ColumnSettingsDialog` / table column settings: radio or “Fix through here”
control per grid column (not for name-only visibility flags). Choosing one
clears any other. Explicit “clear fix / use sort default” action.

### 5. Sheet min-width vs center floor

Frozen prefix does not change `onSheetMinWidthChange` semantics (full sheet
still reports total columns). Horizontal scroll appears inside the table when
the center is narrower than the sheet; that is intended.

## Risks / Trade-offs

- **[Risk] Sticky + zebra/mark backgrounds bleed** → Mitigation: solid
  background on sticky cells matching row state; z-index stack rail < frozen
  cols < overlays.
- **[Risk] Wheel/sync on chrome bands** → Mitigation: keep forwarding `deltaX` to
  `parentRef`; sticky columns ignore transform of scrollLeft by design.
- **[Risk] Resize of a frozen column** → Mitigation: recompute sticky `left`
  from live widths on the same path as `widthFor` / resize.
- **[Trade-off] Sort-driven default moves the boundary while working** → Accept
  per product rule; explicit **fix** locks it.

## Migration Plan

1. Deploy with missing `fixColumn` pref → default sort rule immediately.
2. No URL/workspace migration.
3. Rollback: ignore `fixColumn` and remove sticky styles; prefs harmless.

## Open Questions

- Whether the column-settings control is labeled “Fix”, “Freeze”, or localized
  German copy — product/UI string pass during implement.
- Whether History Search’s table opts into the same freeze helper in the same
  change (same component → yes by default unless History passes a flag).
