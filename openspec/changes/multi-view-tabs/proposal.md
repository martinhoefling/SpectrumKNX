# Proposal

## Why

The Group Monitor hard-codes three ears — Telegram List, Visualization, and Last
Seen Values — and every “last seen” toggle in the app funnels into that single
Last Seen panel. Operators need several named working views (extra list and chart
instances) and a single redirectable **target** for address toggles, instead of a
fixed Last Seen destination and a panel that cannot be duplicated or renamed.

## What Changes

- **Fixed two ears + dynamic additional views.** Telegram List and Visualization
  remain fixed. The dedicated Last Seen Values ear and `LastSeenOverlay` go away
  (**BREAKING** for `panel=lastseen` / Last Seen–specific UI). Users add any number
  of additional named ears via a trailing `+` tab, choosing type **Telegram List**
  or **Visualization** at creation. Default: one additional Telegram List named
  **Last Seen Values** (renameable, not deletable). At least one additional list
  view must always exist.
- **Real instances.** Additional list ears mount `TelegramTable` instances over the
  shared live buffer; additional visualization ears mount `Visualizer` instances
  with their own plot selection. Column configuration (visibility, order, widths,
  line-order, repeat-blank) becomes **per Telegram List instance** (fixed + each
  additional list). Focus-Filter, quick-filter, and sort are per list instance;
  Focus pane pin lists stay global. History Search keeps its own table and does
  not become a monitor ear.
- **Target ear.** Each additional ear shows a target toggle; exactly one additional
  view is the active target. App-wide Last Seen toggles become **target** toggles
  (new icon/class/tooltips). Plain/Ctrl/Alt/Ctrl-Alt gestures are unchanged, but
  writes and Alt-navigation address the active target: list-target → that
  instance’s Focus-Filter; visu-target → that instance’s plot. Tooltips include
  the active target’s name. The existing Visualize toggle still addresses the
  **fixed** Visualization ear.
- **Chrome.** Additional ears support inline rename. A trash control in the
  content-header top-right deletes an additional view after confirmation; the
  protected default list cannot be deleted; deleting the active target retargets
  the protected list.
- **Persistence / migration.** View catalog, target id, and per-instance state
  persist in UI session storage; active view (+ target) encode in workspace
  URL/HA storage. Legacy `panel=lastseen`, `ls`, `lsm`, and last-seen focus lists
  migrate onto the protected additional list’s Focus-Filter and selection.

## Capabilities

### New Capabilities
- `monitor-views`: catalog of fixed and additional monitor views, `+` creation with
  type choice, rename/delete rules, active-target selection, and app-wide target
  toggle routing (replacing Last Seen as a fixed destination).

### Modified Capabilities
- `app-shell`: replace the five-panel / Last Seen ear model with fixed List + Visu
  ears, dynamic additional views, and updated close/header rules for additional
  views.
- `telegram-list`: multi-instance list views; per-instance column configuration and
  Focus-Filter as the sink for list-type targets.
- `visualization-panel-actions`: close/clear behavior for additional Visualization
  instances (alongside the fixed Visualization).
- `ui-state-persistence`: persist view catalog, active target, per-instance list
  columns/filters/QF/sort and visu plots; migrate Last Seen–specific persistence
  requirements onto the protected additional list view.

## Impact

- **Frontend only.** No backend or API change.
- Primary: `frontend/src/App.tsx` (panel switch → view catalog),
  `TelegramTable.tsx` / column prefs, `Visualizer.tsx`, remove or stop mounting
  `LastSeenOverlay.tsx`.
- Target rename surfaces: `telegramCell.tsx`, `FilterPanel.tsx`, `FocusList.tsx`,
  `ChartLegendRow.tsx` / `legendListActions.ts`, Building/tree overlays, CSS
  (`quick-last-seen-btn` → target naming), `toggleClick.ts` tooltips.
- Persistence: `utils/uiState.ts`, `utils/workspaceState.ts`, `utils/prefs.ts` /
  `columnOrder.ts` (namespaced per list instance id).
- Specs: new `monitor-views`; deltas for `app-shell`, `telegram-list`,
  `visualization-panel-actions`, `ui-state-persistence`.
- Tests: App panel/tab tests, last-seen → target gesture tests, persistence /
  migration coverage.
