import type { QuickFilterColumnEnabled, QuickPatterns } from './quickFilter';
import { DEFAULT_QUICK_FILTER_COLUMN_ENABLED, migrateLegacyQuickPatterns } from './quickFilter';
import {
  PROTECTED_LIST_ID,
  sanitizeMonitorCatalog,
  seedMonitorCatalog,
  updateView,
  findView,
  type MonitorCatalog,
  type QuickFilterViewState,
} from './monitorViews';

export interface UiSessionState {
  quickFilter: {
    open: boolean;
    enabled: boolean;
    /** Each column's two quick-filter rows (#309) — e.g. an address pattern
     * and a name regex, or a from/to range. */
    patterns: QuickPatterns;
    /** Per-column filter on/off. Absent keys default to on. */
    columnEnabled: QuickFilterColumnEnabled;
  };
  listFollow: boolean;
  listAnchorKey: string | null;
  /** Quick info bar open/closed state above the telegram list header (#311). */
  infoBarOpen: boolean;
  /** Send/read (write-to-bus) panel open/closed; absent → closed. */
  sendPanelOpen: boolean;
  zoomRange: [number, number] | null;
  statsSearch: string;
  buildingSearch: string;
  lastSeenLimit: number;
  lastSeenLive: boolean;
  /** Master enable/disable of the filter set (#370); absent → enabled. */
  filtersEnabled: boolean;
  /** Right focus pane open; absent → closed. */
  focusOpen: boolean;
  /** Focus list tab. Absent → group addresses. */
  focusTab: 'ga' | 'pa';
  /** Group addresses pinned to the top of Focus. */
  focusGas: string[];
  /** Devices pinned to the top of Focus. */
  focusDevices: string[];
  /** GAs whose Focus filter toggle is on (TT focus-filter subset). */
  focusFilterGas: string[];
  /** Devices whose Focus filter toggle is on. */
  focusFilterDevices: string[];
  /** TT SOURCE column Focus-filter power (on / armed-off). */
  sourceFocusOn: boolean;
  /** TT TARGET column Focus-filter power. */
  targetFocusOn: boolean;
  /** GAs whose Focus visualize toggle is on. */
  focusVisualizedGas: string[];
  /** Devices whose Focus visualize toggle is on. */
  visualizedDevices: string[];
  /** GAs whose Focus last-seen toggle is on. */
  focusLastSeenGas: string[];
  /** Devices whose Focus last-seen toggle is on. */
  focusLastSeenDevices: string[];
  focusGaSearch: string;
  focusDeviceSearch: string;
  /** Compact: only focused / sticky rows. */
  focusGaCompact: boolean;
  focusDeviceCompact: boolean;
  /** Verdichten: only entries with telegrams in the buffer. */
  focusGaVerdichten: boolean;
  focusDeviceVerdichten: boolean;
  /**
   * Multi-view monitor catalog (v3): the views (fixed list / visualization,
   * protected "Last Seen Values" list, user-added ears), their per-instance
   * working state, the active view and the active target.
   *
   * The catalog is the source of truth for per-list state (quick filter,
   * Focus-Filter, follow/anchor, column config) and per-visu state (plot,
   * zoom). On **save** (A2) those concerns are not mirrored into the legacy
   * top-level fields — writers use {@link composeUiSessionState}. On **load**,
   * the top-level fields remain as the migration source for pre-v3 payloads
   * and incomplete v3 blobs. Focus-pane chrome (pins, search, compact) stays
   * top-level. `activeViewId` is also owned by the workspace URL; persisting
   * it in the catalog serves Home Assistant (iframe) restarts.
   */
  monitorCatalog: MonitorCatalog;
}

/**
 * Session fields App owns outside the catalog (Focus-pane chrome, layout
 * toggles, searches). Catalog-owned mirrors are filled from
 * {@link DEFAULT_UI_STATE} so saves do not dual-write live list/visu state.
 */
export type UiSessionPersistInput = Pick<
  UiSessionState,
  | 'infoBarOpen'
  | 'sendPanelOpen'
  | 'statsSearch'
  | 'buildingSearch'
  | 'lastSeenLimit'
  | 'lastSeenLive'
  | 'filtersEnabled'
  | 'focusOpen'
  | 'focusTab'
  | 'focusGas'
  | 'focusDevices'
  | 'focusGaSearch'
  | 'focusDeviceSearch'
  | 'focusGaCompact'
  | 'focusDeviceCompact'
  | 'focusGaVerdichten'
  | 'focusDeviceVerdichten'
  | 'monitorCatalog'
>;

/** Builds a full {@link UiSessionState} for `saveUiState` without catalog mirrors (A2). */
export function composeUiSessionState(input: UiSessionPersistInput): UiSessionState {
  return {
    ...DEFAULT_UI_STATE,
    ...input,
    // Always empty: migrated into the protected list's Focus-Filter long ago.
    focusLastSeenGas: [],
    focusLastSeenDevices: [],
  };
}

export const DEFAULT_UI_STATE: UiSessionState = {
  quickFilter: {
    open: false,
    enabled: false,
    patterns: {},
    columnEnabled: { ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED },
  },
  listFollow: true,
  listAnchorKey: null,
  infoBarOpen: false,
  sendPanelOpen: false,
  zoomRange: null,
  statsSearch: '',
  buildingSearch: '',
  lastSeenLimit: 20,
  lastSeenLive: true,
  filtersEnabled: true,
  focusOpen: false,
  focusTab: 'ga',
  focusGas: [],
  focusDevices: [],
  focusFilterGas: [],
  focusFilterDevices: [],
  sourceFocusOn: false,
  targetFocusOn: false,
  focusVisualizedGas: [],
  visualizedDevices: [],
  focusLastSeenGas: [],
  focusLastSeenDevices: [],
  focusGaSearch: '',
  focusDeviceSearch: '',
  focusGaCompact: false,
  focusDeviceCompact: false,
  focusGaVerdichten: false,
  focusDeviceVerdichten: false,
  monitorCatalog: seedMonitorCatalog({ quickFilter: { enabled: false } }),
};

export const UI_STORAGE_KEY = 'spectrum-knx-ui';
/** v2: quick-filter text cells use the `regex:`-prefix syntax (#579). v1 cells
 * are migrated once on load; v2 cells are stored as typed and never rewritten. */
const UI_STATE_VERSION = 3;
/* v3: adds `monitorCatalog` (multi-view tabs). v1/v2 payloads are migrated on load. */

interface StoredUiState extends UiSessionState {
  v: number;
}

export function saveUiState(state: UiSessionState): void {
  try {
    const stored: StoredUiState = { v: UI_STATE_VERSION, ...state };
    localStorage.setItem(UI_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage unavailable - fallback to in-memory state in App.tsx
  }
}

export function loadUiState(): UiSessionState | null {
  try {
    const raw = localStorage.getItem(UI_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StoredUiState>;
    if (p.v !== 1 && p.v !== 2 && p.v !== UI_STATE_VERSION) return null;
    return sanitize(p, p.v === 1);
  } catch {
    return null;
  }
}

function sanitize(p: Partial<StoredUiState>, legacyQuickText: boolean): UiSessionState {
  const q = (p.quickFilter ?? {}) as Partial<UiSessionState['quickFilter']>;
  const isCell = (v: unknown): v is { top: string; bottom: string } =>
    !!v && typeof v === 'object' && typeof (v as { top?: unknown }).top === 'string' && typeof (v as { bottom?: unknown }).bottom === 'string';
  const patterns: Record<string, { top: string; bottom: string }> = {};
  if (q.patterns && typeof q.patterns === 'object' && !Array.isArray(q.patterns)) {
    // Cells from the pre-#309 single-string shape are dropped (low-stakes UI
    // preference) rather than guessed into top/bottom.
    for (const [key, val] of Object.entries(q.patterns)) {
      if (isCell(val)) patterns[key] = val;
    }
  }

  const columnEnabled: QuickFilterColumnEnabled = { ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED };
  if (q.columnEnabled && typeof q.columnEnabled === 'object' && !Array.isArray(q.columnEnabled)) {
    for (const [key, val] of Object.entries(q.columnEnabled as Record<string, unknown>)) {
      if (typeof key !== 'string' || key.length === 0) continue;
      if (typeof val === 'boolean') columnEnabled[key] = val;
    }
  }

  const zoom = Array.isArray(p.zoomRange) && p.zoomRange.length === 2 && typeof p.zoomRange[0] === 'number' && typeof p.zoomRange[1] === 'number'
    ? (p.zoomRange as [number, number])
    : null;

  const stringList = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

  const quickFilter: UiSessionState['quickFilter'] = {
    open: typeof q.open === 'boolean' ? q.open : false,
    enabled: typeof q.enabled === 'boolean' ? q.enabled : false,
    patterns: legacyQuickText ? migrateLegacyQuickPatterns(patterns) : patterns,
    columnEnabled,
  };
  const legacyFocusLastSeenGas = stringList(p.focusLastSeenGas);
  const legacyFocusLastSeenDevices = stringList(p.focusLastSeenDevices);
  // Seed from the pre-catalog fields: the fixed list inherits the working
  // state; the last-seen addresses become the protected list's Focus-Filter.
  const legacySeed = seedMonitorCatalog({
    plot: stringList(p.focusVisualizedGas),
    visualizedDevices: stringList(p.visualizedDevices),
    focusFilterGas: stringList(p.focusFilterGas),
    focusFilterDevices: stringList(p.focusFilterDevices),
    sourceFocusOn: typeof p.sourceFocusOn === 'boolean' ? p.sourceFocusOn : false,
    targetFocusOn: typeof p.targetFocusOn === 'boolean' ? p.targetFocusOn : false,
    quickFilter: quickFilter as unknown as Partial<QuickFilterViewState>,
    listFollow: typeof p.listFollow === 'boolean' ? p.listFollow : true,
    listAnchorKey: typeof p.listAnchorKey === 'string' ? p.listAnchorKey : null,
    zoomRange: zoom,
  });
  const protectedView = findView(legacySeed, PROTECTED_LIST_ID);
  const seeded = protectedView?.list
    ? updateView(legacySeed, PROTECTED_LIST_ID, {
      list: {
        ...protectedView.list,
        focusFilterGas: legacyFocusLastSeenGas,
        focusFilterDevices: legacyFocusLastSeenDevices,
        targetFocusOn: legacyFocusLastSeenGas.length > 0,
        sourceFocusOn: legacyFocusLastSeenDevices.length > 0,
      },
    })
    : legacySeed;
  const hasCatalog = p.v === UI_STATE_VERSION && p.monitorCatalog != null;
  const monitorCatalog = hasCatalog ? sanitizeMonitorCatalog(p.monitorCatalog, seeded) : seeded;

  return {
    quickFilter,
    monitorCatalog,
    listFollow: typeof p.listFollow === 'boolean' ? p.listFollow : true,
    listAnchorKey: typeof p.listAnchorKey === 'string' ? p.listAnchorKey : null,
    infoBarOpen: typeof p.infoBarOpen === 'boolean' ? p.infoBarOpen : false,
    sendPanelOpen: typeof p.sendPanelOpen === 'boolean' ? p.sendPanelOpen : false,
    zoomRange: zoom,
    statsSearch: typeof p.statsSearch === 'string' ? p.statsSearch : '',
    buildingSearch: typeof p.buildingSearch === 'string' ? p.buildingSearch : '',
    lastSeenLimit: typeof p.lastSeenLimit === 'number' ? p.lastSeenLimit : 20,
    lastSeenLive: typeof p.lastSeenLive === 'boolean' ? p.lastSeenLive : true,
    filtersEnabled: typeof p.filtersEnabled === 'boolean' ? p.filtersEnabled : true,
    focusOpen: typeof p.focusOpen === 'boolean' ? p.focusOpen : false,
    focusTab: p.focusTab === 'pa' ? 'pa' : 'ga',
    focusGas: stringList(p.focusGas),
    focusDevices: stringList(p.focusDevices),
    focusFilterGas: stringList(p.focusFilterGas),
    focusFilterDevices: stringList(p.focusFilterDevices),
    sourceFocusOn: typeof p.sourceFocusOn === 'boolean' ? p.sourceFocusOn : false,
    targetFocusOn: typeof p.targetFocusOn === 'boolean' ? p.targetFocusOn : false,
    focusVisualizedGas: stringList(p.focusVisualizedGas),
    visualizedDevices: stringList(p.visualizedDevices),
    focusLastSeenGas: stringList(p.focusLastSeenGas),
    focusLastSeenDevices: stringList(p.focusLastSeenDevices),
    focusGaSearch: typeof p.focusGaSearch === 'string' ? p.focusGaSearch : '',
    focusDeviceSearch: typeof p.focusDeviceSearch === 'string' ? p.focusDeviceSearch : '',
    focusGaCompact: typeof p.focusGaCompact === 'boolean' ? p.focusGaCompact : false,
    focusDeviceCompact: typeof p.focusDeviceCompact === 'boolean' ? p.focusDeviceCompact : false,
    focusGaVerdichten: typeof p.focusGaVerdichten === 'boolean' ? p.focusGaVerdichten : false,
    focusDeviceVerdichten: typeof p.focusDeviceVerdichten === 'boolean' ? p.focusDeviceVerdichten : false,
  };
}
