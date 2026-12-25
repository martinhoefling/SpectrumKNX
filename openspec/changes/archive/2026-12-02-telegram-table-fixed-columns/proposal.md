# Proposal

## Why

On narrow Group Monitor widths the Telegram List already overflows horizontally,
but every column scrolls away together — including Time and the primary sort
keys operators keep reading while scanning. A fixed prefix of columns (with a
clear default before any explicit marker exists) keeps orientation while the
rest of the sheet scrolls.

## What Changes

- **Horizontal freeze zone.** Columns from the left through a freeze boundary stay
  fixed in the Telegram Table viewport; columns to the right of that boundary
  scroll horizontally when the sheet is wider than the available width. The
  vertical icon rail stays with the frozen prefix.
- **Column-config “fix” marker.** Column configuration gains an optional **fix**
  designation on at most one grid column. That column is the freeze boundary:
  it and every visible column to its left are fixed; columns to its right scroll.
- **Default without a fix marker.** Until a column carries **fix** (and for
  layouts that never set one), the freeze boundary is the rightmost visible
  column that currently participates in multi-level sort (`sortConfig`), inclusive.
  Columns to the right of that boundary scroll. Δt’s exclusive snapshot sort does
  not count as a `sortConfig` level for this default.
- **Per list instance.** The fix marker persists with that list instance’s column
  configuration (alongside visibility, order, widths). Changing sort can move the
  *default* boundary when no fix marker is set; an explicit fix marker is stable
  until the user changes column config.
- No **BREAKING** API or URL changes; existing prefs remain valid (missing fix =
  default rule).

## Capabilities

### New Capabilities

- _(none)_

### Modified Capabilities

- `telegram-list`: horizontal freeze boundary driven by an optional column-config
  **fix** marker, with fallback freeze through the last sorted column; scrolling
  region and frozen prefix alignment across header/body chrome bands.

## Impact

- Frontend: `TelegramTable` layout / horizontal scroll sync, `ListColumnConfig` +
  list column prefs, column settings UI, sort→boundary helper, tests.
- Persistence: new optional leaf or field on per-list column prefs; migrate by
  absence = default rule.
- App/catalog: only if fix is surfaced through `ListViewState` the same way as
  visibility; otherwise table-local pref like order/widths.
