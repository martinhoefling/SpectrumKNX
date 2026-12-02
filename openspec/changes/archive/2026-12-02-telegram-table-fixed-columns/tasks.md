# Tasks

## 1. Boundary helper + prefs

- [x] 1.1 Add `resolveFreezeBoundaryColId` (fix → rightmost sorted visible → first visible) in a small util next to column/sort helpers, with unit tests for fix present/hidden, multi-level sort rightmost-in-order, empty sort, and Δt ignored
- [x] 1.2 Extend `ListColumnConfig` / `ListPrefLeaf` with optional `fixColumn`, read/write + `copyListColumnPrefs` wiring; verify migrate/copy tests still pass and missing pref reads as unset

## 2. Table freeze layout

- [x] 2.1 Wire boundary into `TelegramTable` from `fixColumn` state + `sortConfig` + `visibleCols`; compute sticky `left` offsets (icon rail + frozen cols) and verify unit/helper coverage for offset sums from widths
- [x] 2.2 Apply sticky positioning + opaque row backgrounds on frozen cells across body, column header, quick filter, and info bands; verify manually that suffix columns scroll while prefix and rail stay put and bands stay aligned
- [x] 2.3 Keep `syncHScrollRef` / bottom h-bar behavior for the scrollable sheet; verify horizontal overflow still shows the h-bar only when the full sheet exceeds the viewport

## 3. Column settings + persistence in the table

- [x] 3.1 Load/persist `fixColumn` with the list `columnPrefNamespace` (same pattern as order/widths); verify toggle/clear survives remount of that list instance and does not leak to another namespace
- [x] 3.2 Add fix/clear control to column settings UI (single selection); verify setting fix on one column clears another and “use sort default” clears the marker

## 4. Integration check

- [x] 4.1 On a narrow monitor list with default sort (Time), confirm Time (+ rail) stay fixed and later columns scroll; after adding Target to sort, confirm freeze expands through Target; after setting fix on Source, confirm sort no longer moves the boundary
