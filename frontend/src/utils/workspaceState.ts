import {
  DEFAULT_FILTERS,
  DEFAULT_TIME_DELTA_CONTEXT,
  DIRECTIONS,
  emptyActiveFilters,
  pruneDisabled,
  clampQfDeltaToMax,
  sanitizeDisabledCategories,
  createFilterSet,
  defaultFilterSets,
  filterSetsFromFilters,
  pinDefaultFilterSet,
  timeDeltaFromFilters,
  withTimeDelta,
  type ActiveFilters,
  type FilterSet,
  type TimeDeltaContextMax,
} from '../types/filters';
import { compressAddressQuery, decodeAddressList, MONITOR_URL_BUDGET } from './addressListUrl';
import { getBasePath } from './basePath';
import {
  MAX_INDEXED_FILTER_SETS,
  parseIndexedFilterSets,
  readFilterParams,
  writeFilterParams,
  writeIndexedFilterSets,
} from './filterUrl';

export { MAX_INDEXED_FILTER_SETS };
export { MONITOR_URL_BUDGET };

/**
 * Group Monitor workspace persistence (#211).
 *
 * The workspace is the session state lost when the app is torn down: active
 * tab, filters, open panel, visualization targets. Where it is persisted
 * depends on how the app is hosted (#249):
 *
 * - Embedded (Home Assistant dashboard iframe): `localStorage`. HA recreates
 *   the iframe with the original URL on every dashboard switch, so the URL
 *   cannot carry state — the workspace is restored from storage instead.
 * - Regular browser tab: the URL (`view=monitor` query), so reloads and
 *   bookmarks restore the workspace and the address bar stays shareable.
 *
 * Durable UI *preferences* (theme, columns, sort, …) live in `utils/prefs.ts`
 * and are deliberately not part of the workspace.
 */

export type WorkspaceTab = 'live' | 'history' | 'import';
export type WorkspaceView = 'none' | 'visualizer' | 'lastseen' | 'statistics' | 'building' | 'database';

export interface WorkspaceState {
  tab: WorkspaceTab;
  view: WorkspaceView;
  filterOpen: boolean;
  /**
   * Active set's filters (kept in sync with `filterSets` / `activeFilterSetId`
   * for single-set callers and flat URL params).
   */
  filters: ActiveFilters;
  /** Named AND-sets; matching ORs across sets with selections. */
  filterSets: FilterSet[];
  activeFilterSetId: string;
  /**
   * Global SP Time-Delta-Context max (not per filter-set). Mirrored onto every
   * set's `filters.delta*` for matching / URL compat.
   */
  timeDelta: TimeDeltaContextMax;
  /** Group addresses selected for visualization. */
  plot: string[];
  lastSeenAddresses: string[];
  lastSeenMode: 'ga' | 'pa';
}

export const DEFAULT_WORKSPACE: WorkspaceState = {
  tab: 'live',
  view: 'none',
  filterOpen: true,
  filters: DEFAULT_FILTERS,
  filterSets: defaultFilterSets(),
  activeFilterSetId: 'fs-default',
  timeDelta: DEFAULT_TIME_DELTA_CONTEXT,
  plot: [],
  lastSeenAddresses: [],
  lastSeenMode: 'ga',
};

export const WORKSPACE_STORAGE_KEY = 'spectrum-knx-workspace';

const TABS: WorkspaceTab[] = ['live', 'history', 'import'];
const VIEWS: WorkspaceView[] = ['none', 'visualizer', 'lastseen', 'statistics', 'building', 'database'];

/**
 * Whether the app runs inside another page (Home Assistant dashboard iframe /
 * ingress). Cross-origin access to `window.top` may throw — which itself
 * proves we are framed.
 */
export function isEmbedded(): boolean {
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

// ── localStorage (embedded mode) ─────────────────────────────────────────────

interface StoredWorkspace extends WorkspaceState {
  v: number;
}

export function saveWorkspace(state: WorkspaceState): void {
  try {
    const stored: StoredWorkspace = { v: 1, ...state };
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Storage unavailable — the workspace just won't survive the teardown.
  }
}

export function loadWorkspace(): WorkspaceState | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const p = JSON.parse(raw) as Partial<StoredWorkspace>;
    if (p.v !== 1) return null;
    return sanitize(p);
  } catch {
    return null;
  }
}

function sanitizeActiveFilters(raw: unknown): ActiveFilters {
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const f = (raw && typeof raw === 'object' ? raw : {}) as Partial<ActiveFilters>;
  // Fresh arrays every time — never alias `DEFAULT_FILTERS` leaf lists.
  return {
    ...emptyActiveFilters(),
    sources: strings(f.sources),
    targets: strings(f.targets),
    types: strings(f.types),
    directions: strings(f.directions).filter(d => DIRECTIONS.includes(d)),
    dpts: strings(f.dpts).filter(d => /^\d+(\.\d+)?$/.test(d)),
    deltaBeforeMs: Math.max(0, Number(f.deltaBeforeMs) || 0),
    deltaAfterMs: Math.max(0, Number(f.deltaAfterMs) || 0),
    qfDeltaBeforeMs: f.qfDeltaBeforeMs != null
      ? Math.max(0, Number(f.qfDeltaBeforeMs) || 0)
      : Math.max(0, Number(f.deltaBeforeMs) || 0),
    qfDeltaAfterMs: f.qfDeltaAfterMs != null
      ? Math.max(0, Number(f.qfDeltaAfterMs) || 0)
      : Math.max(0, Number(f.deltaAfterMs) || 0),
    deltaContextEnabled: typeof f.deltaContextEnabled === 'boolean' ? f.deltaContextEnabled : true,
    // Legacy workspaces only stored deltaContextEnabled; that flag gated the
    // applied window, so fall back to it when qfDeltaContextEnabled is absent.
    qfDeltaContextEnabled: typeof f.qfDeltaContextEnabled === 'boolean'
      ? f.qfDeltaContextEnabled
      : (typeof f.deltaContextEnabled === 'boolean' ? f.deltaContextEnabled : true),
    sourceTargetRelation: f.sourceTargetRelation === 'OR' ? 'OR' : 'AND',
    disabled: strings(f.disabled),
    disabledCategories: sanitizeDisabledCategories(f.disabledCategories),
  };
}

function sanitizeFilterSets(
  rawSets: unknown,
  legacyFilters: ActiveFilters,
  activeIdHint?: unknown,
): { filterSets: FilterSet[]; activeFilterSetId: string; filters: ActiveFilters } {
  const list = Array.isArray(rawSets)
    ? rawSets
      .map((entry, i) => {
        if (!entry || typeof entry !== 'object') return null;
        const e = entry as Partial<FilterSet>;
        const id = typeof e.id === 'string' && e.id ? e.id : `fs-${i}`;
        const name = typeof e.name === 'string' ? e.name : String(i + 1);
        const enabled = e.enabled !== false;
        return createFilterSet({ id, name, enabled, filters: sanitizeActiveFilters(e.filters) });
      })
      .filter((s): s is FilterSet => s != null)
    : [];
  const filterSets = pinDefaultFilterSet(list.length > 0 ? list : filterSetsFromFilters(legacyFilters));
  const hint = typeof activeIdHint === 'string' ? activeIdHint : '';
  const activeFilterSetId = filterSets.some(s => s.id === hint)
    ? hint
    : filterSets[0]!.id;
  const active = filterSets.find(s => s.id === activeFilterSetId) ?? filterSets[0]!;
  return { filterSets, activeFilterSetId, filters: active.filters };
}

function sanitizeTimeDelta(
  raw: unknown,
  fallbackFilters: ActiveFilters,
): TimeDeltaContextMax {
  if (raw && typeof raw === 'object') {
    const t = raw as Partial<TimeDeltaContextMax>;
    return {
      beforeMs: Math.max(0, Number(t.beforeMs) || 0),
      afterMs: Math.max(0, Number(t.afterMs) || 0),
      enabled: typeof t.enabled === 'boolean' ? t.enabled : true,
    };
  }
  return timeDeltaFromFilters(fallbackFilters);
}

/** Validates a stored/parsed candidate field-by-field, defaulting the rest. */
function sanitize(p: Partial<WorkspaceState> & { filterSets?: unknown; activeFilterSetId?: unknown }): WorkspaceState {
  const strings = (v: unknown): string[] =>
    Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  const legacyFilters = sanitizeActiveFilters(p.filters);
  const { filterSets, activeFilterSetId, filters } = sanitizeFilterSets(
    p.filterSets,
    legacyFilters,
    p.activeFilterSetId,
  );
  const timeDelta = sanitizeTimeDelta(
    (p as { timeDelta?: unknown }).timeDelta,
    filters,
  );
  return withPrunedFilters({
    tab: TABS.includes(p.tab as WorkspaceTab) ? (p.tab as WorkspaceTab) : 'live',
    view: VIEWS.includes(p.view as WorkspaceView) ? (p.view as WorkspaceView) : 'none',
    filterOpen: typeof p.filterOpen === 'boolean' ? p.filterOpen : true,
    filters,
    filterSets,
    activeFilterSetId,
    timeDelta,
    plot: strings(p.plot),
    lastSeenAddresses: strings(p.lastSeenAddresses),
    lastSeenMode: p.lastSeenMode === 'pa' ? 'pa' : 'ga',
  });
}

/** A hand-edited URL may switch off entries that are not selected; drop those. */
const withPrunedFilters = (ws: WorkspaceState): WorkspaceState => {
  const td = ws.timeDelta ?? timeDeltaFromFilters(ws.filters);
  const filterSets = ws.filterSets.map(s => ({
    ...s,
    filters: clampQfDeltaToMax(withTimeDelta(pruneDisabled(s.filters), td)),
  }));
  const active = filterSets.find(s => s.id === ws.activeFilterSetId) ?? filterSets[0]!;
  return {
    ...ws,
    timeDelta: td,
    filterSets,
    activeFilterSetId: active.id,
    filters: active.filters,
  };
};

// ── URL (regular mode) ───────────────────────────────────────────────────────
// Filter params reuse the share-link vocabulary from viewUrl.ts (#150) so the
// two URL formats stay consistent.

/** Builds the query string for a workspace; empty when everything is default. */
export function buildMonitorSearch(state: WorkspaceState): string {
  const p = new URLSearchParams();
  if (state.tab !== 'live') p.set('tab', state.tab);
  if (state.view !== 'none') p.set('panel', state.view);
  if (!state.filterOpen) p.set('fp', '0');
  // Keep the active set's filters field as the source of truth for encoding
  // (callers often patch `filters` alone on a DEFAULT_WORKSPACE spread).
  const rawSets = state.filterSets.length > 0
    ? state.filterSets
    : filterSetsFromFilters(state.filters);
  const sets = rawSets.map(s =>
    s.id === state.activeFilterSetId || rawSets.length === 1
      ? { ...s, filters: state.filters }
      : s,
  );
  if (sets.length <= 1) {
    // Single set: flat params (backward compatible share links).
    writeFilterParams(p, sets[0]?.filters ?? state.filters);
  } else {
    writeIndexedFilterSets(p, sets, state.activeFilterSetId);
  }
  // `rel_st` is no longer written — within a set filters combine with AND (#275).
  if (state.plot.length > 0) p.set('plot', state.plot.join(','));
  if (state.lastSeenAddresses.length > 0) p.set('ls', state.lastSeenAddresses.join(','));
  if (state.lastSeenMode !== 'ga') p.set('lsm', state.lastSeenMode);
  if ([...p.keys()].length === 0) return '';
  p.set('view', 'monitor');
  // Literal lists until the query would exceed what Node accepts on reload.
  compressAddressQuery(p);
  return p.toString();
}

const list = decodeAddressList;

/** Parses a `view=monitor` workspace URL; null for any other query. */
export function parseMonitorSearch(search: string): WorkspaceState | null {
  const p = new URLSearchParams(search);
  if (p.get('view') !== 'monitor') return null;
  const indexed = parseIndexedFilterSets(p);
  const legacyFilters = readFilterParams(p);
  const filterSets = indexed.length > 0 ? indexed : undefined;
  const factive = Number(p.get('factive'));
  const activeFilterSetId = filterSets
    && Number.isFinite(factive)
    && factive >= 0
    && factive < filterSets.length
    ? filterSets[factive]!.id
    : undefined;
  return sanitize({
    tab: p.get('tab') as WorkspaceTab,
    view: p.get('panel') as WorkspaceView,
    filterOpen: p.get('fp') !== '0',
    filters: legacyFilters,
    filterSets,
    activeFilterSetId,
    plot: list(p.get('plot')),
    lastSeenAddresses: list(p.get('ls')),
    lastSeenMode: (p.get('lsm') as 'ga' | 'pa') ?? 'ga',
  });
}

/**
 * Reflects the workspace into the address bar.
 *
 * `push` adds a browser-history entry, so Back/Forward step through earlier
 * workspaces — a filter change, a panel switch — instead of leaving the app.
 * `replace` rewrites the current entry and is for changes the user did not
 * make: normalising the URL the app was opened with.
 */
export function applyWorkspaceUrl(state: WorkspaceState, mode: 'push' | 'replace' = 'replace'): boolean {
  const search = buildMonitorSearch(state);
  // Packed and still too long: leave the last URL a reload can open.
  if (search.length > MONITOR_URL_BUDGET) return false;
  const url = `${getBasePath()}/${search ? '?' + search : ''}`;
  try {
    if (mode === 'push') window.history.pushState(null, '', url);
    else window.history.replaceState(null, '', url);
  } catch {
    // Sandboxed contexts may forbid history access — the workspace is simply
    // not reflected.
    return false;
  }
  return true;
}

/** The workspace an address-bar query describes; the default one for a bare URL. */
export function workspaceFromSearch(search: string): WorkspaceState {
  return parseMonitorSearch(search) ?? DEFAULT_WORKSPACE;
}

/**
 * Whether two workspace queries differ only in layout (the filter pane being
 * open or closed). Such a change updates the address bar but is not worth a
 * browser-history entry of its own.
 */
export function sameWorkspaceApartFromLayout(a: string, b: string): boolean {
  const strip = (search: string) => {
    const p = new URLSearchParams(search);
    p.delete('fp');
    // A workspace that is default apart from the pane serialises to just the marker.
    if ([...p.keys()].every(k => k === 'view')) return '';
    p.sort();
    return p.toString();
  };
  return strip(a) === strip(b);
}
