# Design

## Context

See `proposal.md` — Why. Today monitor ears are a fixed `MainPanel` union
(`list` | `visualizer` | `lastseen`) in `App.tsx` with `LIST_PANEL_TABS` and a
single `activePanel`. Last Seen is `LastSeenOverlay` plus
`lastSeenAddresses` / `lastSeenMode` / `focusLastSeenGas|Devices`. Column layout
is global prefs (`visibleColumns`, `columnOrder`, `columnWidths`,
`telegramTable.*`). Focus-Filter and QF for the live list are single-instance
fields in `uiState.ts`. App-wide Last Seen toggles (`Clock`,
`quick-last-seen-btn`) always navigate/write that one panel via
`handleQuickLastSeen`.

Constraints: keep the shareable URL compact; History Search keeps its own
`TelegramTable` mount and must not fight additional list column namespaces;
no backend changes.

## Goals / Non-Goals

**Goals:**
- Replace the fixed three-ear model with a view catalog (two fixed + N
  additional) and one active target.
- Make list/visu additional ears real `TelegramTable` / `Visualizer` instances
  with per-instance sinks for target writes and per-list column config.
- Migrate legacy Last Seen workspace/UI fields without stranding bookmarks.
- Rename Last Seen toggles to target toggles everywhere with target-name
  tooltips.

**Non-Goals:**
- Turning History Search into a monitor ear.
- Persisting full per-instance state in the URL (catalog working state stays in
  `spectrum-knx-ui` / namespaced prefs; URL holds active view id + target id +
  existing workspace concerns).
- Multi-buffer or per-view live websocket feeds (one shared live buffer).
- Redesigning Focus pane pin UX beyond routing Focus-Filter per list instance.

## Decisions

### Decision 1: View catalog as first-class App state

Introduce `MonitorView` records owned by `App` (or a small `monitorViews.ts`
helper):

```ts
type MonitorViewType = 'list' | 'visualizer';

interface ListViewState {
  columnConfig: {
    visible: Record<string, boolean>;
    order: string[];
    widths: Record<string, number>;
    lineOrder: unknown; // existing telegramTable.columnLineOrder shape
    repeatBlank: boolean;
  };
  quickFilter: UiSessionState['quickFilter']; // per instance
  sortConfig: SortConfig;
  focusFilterGas: string[];
  focusFilterDevices: string[];
  sourceFocusOn: boolean;
  targetFocusOn: boolean;
  listFollow?: boolean;
  listAnchorKey?: string | null;
}

interface VisuViewState {
  plot: string[];          // GA plot (extend with devices if current App does)
  visualizedDevices?: string[];
  zoomRange?: unknown;     // existing Visualizer zoom shape
  targetSearch?: string;
}

interface MonitorView {
  id: string;
  type: MonitorViewType;
  name: string;
  fixed?: boolean;
  protected?: boolean;     // default additional list only
  list?: ListViewState;
  visu?: VisuViewState;
}
```

Plus `activeViewId` and `activeTargetId` (must reference a non-fixed view).

**Why:** One model drives ears, persistence, and target routing. Alternatives
considered: keep `MainPanel` union and bolt on extras (doesn't scale); treat
Last Seen as a special overlay forever (rejected by 1B).

Default catalog seed:
1. `{ id: 'fixed-list', type: 'list', name: 'Telegram List', fixed: true, list: … }`
2. `{ id: 'fixed-visu', type: 'visualizer', name: 'Visualization', fixed: true, visu: … }`
3. `{ id: 'last-seen-values', type: 'list', name: 'Last Seen Values', protected: true, list: … }`
   with `activeTargetId = 'last-seen-values'`.

### Decision 2: Render one active instance (unmount others)

Keep the current single-body pattern: mount only `activeViewId`'s
`TelegramTable` or `Visualizer`. Lift all per-instance state into the catalog so
unmount is safe. Shared inputs: `liveTelegrams`, project, filter pane (side
panel) as today; `visibleOpts` / plot derived from the active view's list/visu
slice.

**Why:** Avoid N simultaneous heavy tables/charts. Specs require state to
survive navigation, which lifting already solves.

### Decision 3: Per-instance column prefs via namespaced keys

Replace global `spectrum-knx.visibleColumns` / `columnOrder` / `columnWidths` /
`telegramTable.*` for monitor lists with keys scoped by view id, e.g.
`list.<viewId>.visibleColumns`. On first run, migrate current global prefs into
`fixed-list` (and copy into protected `last-seen-values` as its initial
columns). New list views clone column config from `fixed-list` at creation.

History Search: keep a dedicated namespace `list.history` (or continue reading
today's unprefixed keys after migration copies them to `fixed-list` **and**
`list.history`), so History never tracks the active additional list.

**Why:** Satisfies “Spaltenkonfiguration Teil der Instanz” without coupling
History. Alternative: single shared columns for all lists — rejected by product
decision.

### Decision 4: Target routing replaces Last Seen handlers

- Icon: lucide `Crosshair` (already used elsewhere for time-point load; distinct
  enough from `LineChart` Visualize). CSS class `quick-target-btn` (alias old
  `quick-last-seen-btn` during one release if tests need it — prefer clean
  rename in the same change).
- `handleQuickTarget(addresses, mode, gesture)`:
  - resolve `activeTargetId` view;
  - if `type === 'list'`: `applyAddressGesture` on that view's
    `focusFilterGas` / `focusFilterDevices`; set corresponding Focus power via
    existing `focusPowerAfterCount` rules; optionally arm power on navigate
    gestures as Focus-Filter does today;
  - if `type === 'visualizer'`: gesture against that view's `plot` /
    `visualizedDevices`;
  - if `gesture.navigate`: `goMonitor()` + `setActiveViewId(activeTargetId)`.
- `toggleTitle(action, activeTargetName)` so tooltips name the target ear.
- Remove `LastSeenOverlay` mount path and `MainPanel 'lastseen'`.
- Visualize path (`handleQuickVisualize`) stays bound to `fixed-visu`.

**Why:** Matches locked decision 2A. Alternative: target only for list types —
rejected (2A allows visu targets).

### Decision 5: Ear chrome

- `ListPanelTabs` becomes catalog-driven: fixed ears (no target, no rename),
  additional ears (label editable, target button, optional type icon), then `+`.
- `+` opens a small type menu (List / Visualization); creates id via
  `crypto.randomUUID()` (or short id); default names `Telegram List N` /
  `Visualization N` with N = count of that type among additional views + 1.
- Trash: top-right of additional view header band (same chrome row as today's
  visu/last-seen headers). Confirm with `window.confirm` or existing destructive
  pattern; block protected; block if delete would leave zero additional lists;
  if deleting `activeTargetId`, set target to protected list id; if deleting
  `activeViewId`, activate fixed list.

### Decision 6: Persistence split

| Concern | Store |
|--------|--------|
| Catalog meta + per-instance list/visu working state + `activeTargetId` | `spectrum-knx-ui` (`UiSessionState` bump version) |
| `activeViewId` (and legacy-compatible panel encoding) | workspace URL / HA `localStorage` |
| Column blobs | namespaced prefs |
| Side-panel filters, time delta, etc. | unchanged workspace |

Workspace encoding sketch: `panel=<viewId>` for non-default fixed list; omit for
fixed list; accept legacy `panel=lastseen` → protected list id. Drop writing
`ls` / `lsm` after migration; still read once to seed protected list
Focus-Filter.

Fixed visu plot that today lives in workspace `plot=` continues to map to
`fixed-visu.visu.plot` for shareable links; additional visu plots stay in UI
session unless we later need shareable multi-plot (non-goal).

### Decision 7: Focus pane vs per-instance Focus-Filter

Keep one Focus pane. Pin lists (`focusGas` / `focusDevices`) remain global.

**Superseded (M3=B):** Focus-Filter toggles in the Focus pane **always** read
and write the `fixed-list` Focus-Filter (and its SOURCE/TARGET power), even
when an additional list is the active ear. Additional lists receive Focus-Filter
changes only through their own row/column controls or through the active
**target** routing (`setTargetAddresses` — list target → that list's
Focus-Filter; visu target → that visu's plot). The earlier "edit the active list
/ active target / fixed list" rule no longer applies to the Focus pane.

Focus-pane Clear (Ctrl-click) is split by owner: pins → global; Focus-Filter →
`fixed-list`; plot / visualized devices → the **shown** visualization
(`visuCtxId`, `fixed-visu` when a list is shown); target lists →
`activeTargetId`; plus the colours of the affected addresses. Visualize
toggles in the pane (M2=A) stay bound to `fixed-visu`.
Global last-seen focus lists (`focusLastSeenGas|Devices`) are deleted after
migration into protected list Focus-Filter.

## Risks / Trade-offs

- **[Risk] URL / session size grows with many views** → Mitigation: keep URL to
  ids only; cap is soft (UI only); consider pruning empty unused views later.
- **[Risk] Migration misses edge bookmarks** → Mitigation: tolerant parser;
  unknown `panel=` falls back to fixed list; one-shot migrate flags in uiState
  version bump.
- **[Risk] History column drift after namespacing** → Mitigation: explicit
  `list.history` namespace seeded from pre-migration globals.
- **[Risk] Unmounting inactive visu loses expensive chart setup** → Mitigation:
  acceptable (same as today switching panels); zoom/plot lifted so restore is
  correct.
- **[Trade-off] Single mounted body** vs keeping all instances alive — choose
  single mount for performance; specs allow unmount as long as state restores.

## Migration Plan

1. Ship catalog with seeded fixed + protected list; migrate global column prefs
   → `fixed-list` + copy to protected list + `list.history`.
2. On workspace load: map `lastseen` → protected id; seed Focus-Filter from
   `ls`/`lsm` / `focusLastSeen*`; set `activeTargetId` to protected id if missing.
3. Remove `LastSeenOverlay` UI and last-seen-only session fields in the same
   change (no dual-panel period).
4. Rollback: revert frontend deploy; old URLs with `panel=lastseen` work again on
   old build; new catalog keys in localStorage are ignored by old build
   (versioned uiState).

## Open Questions

None that block specs or tasks. Minor UI polish (confirm dialog vs shift-click
delete) can follow existing destructive patterns at implement time.
