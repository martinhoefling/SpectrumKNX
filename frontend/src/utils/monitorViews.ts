// Multi-view tabs for the monitor: the catalog of views (telegram lists and
// visualizations), which one is shown, and which list receives "send to
// target" actions. Pure data helpers — no React, no storage.
import { DEFAULT_QUICK_FILTER_COLUMN_ENABLED } from './quickFilter';
import type { SortLevel } from './sortConfig';

export type MonitorViewType = 'list' | 'visualizer';

/** The always-present main telegram list (cannot be renamed / deleted / targeted). */
export const FIXED_LIST_ID = 'fixed-list';
/** The always-present main visualization (cannot be renamed / deleted / targeted). */
export const FIXED_VISU_ID = 'fixed-visu';
/** The default additional list ("Last seen values"); seed first-extra, reorderable. */
export const PROTECTED_LIST_ID = 'last-seen-values';
/** Pref namespace for the History overlay's column prefs (`list.history.*`). */
export const HISTORY_LIST_PREF_NS = 'history';

export interface ListColumnConfig {
  visible: Record<string, boolean>;
  /** Empty = default order (consumers normalize against the default columns). */
  order: string[];
  widths: Record<string, number>;
  /** Per-column body-line order; shape owned by TelegramTable. */
  lineOrder: unknown;
  /** ColIds as array for JSON. */
  repeatBlank: string[];
  /**
   * Freeze marker for TelegramTable:
   * - `null` → sort-default (rightmost sorted visible, or rail-only)
   * - `''` (`FIX_COLUMN_RAIL_ONLY`) → no fixed grid column (icon rail only)
   * - column id → freeze through that column
   */
  fixColumn: string | null;
  /** Subtle vertical rules between columns (default on). */
  columnSeparators: boolean;
  /** Minimal horizontal inset for cell content (default on). */
  contentPadding: boolean;
}

/**
 * Quick-Filter Δt window of one telegram list. Absent fields are not owned
 * yet: startup fills them once from the workspace or the last-entered pref.
 * A new list sets them explicitly so it does not inherit another list's window.
 */
export interface ListQfDelta {
  beforeMs: number;
  afterMs: number;
  enabled: boolean;
}

/** A new list starts with an empty window and the power on. */
export const EMPTY_LIST_QF_DELTA: ListQfDelta = { beforeMs: 0, afterMs: 0, enabled: true };

export interface QuickFilterViewState {
  open: boolean;
  enabled: boolean;
  patterns: Record<string, { top: string; bottom: string }>;
  columnEnabled: Record<string, boolean>;
  /** This list's Quick-Filter Δt window (ms before an anchor). Absent until owned. */
  deltaBeforeMs?: number;
  /** This list's Quick-Filter Δt window (ms after an anchor). Absent until owned. */
  deltaAfterMs?: number;
  /** This list's Quick-Filter Δt power. Absent until owned. */
  deltaEnabled?: boolean;
}

/** The window this list applies. Unset fields read as 0 / power on. */
export function listQfDeltaOf(q: QuickFilterViewState): ListQfDelta {
  return {
    beforeMs: q.deltaBeforeMs ?? 0,
    afterMs: q.deltaAfterMs ?? 0,
    enabled: q.deltaEnabled !== false,
  };
}

/**
 * Give every list that does not yet own a Quick-Filter Δt window `fallback`.
 * Lists that already stored the three fields are left alone, so each instance
 * keeps its own window after the first start.
 */
export function ensureListQfDelta(catalog: MonitorCatalog, fallback: ListQfDelta): MonitorCatalog {
  let changed = false;
  const views = catalog.views.map(view => {
    if (view.type !== 'list' || !view.list) return view;
    const q = view.list.quickFilter;
    const owns = typeof q.deltaBeforeMs === 'number'
      && typeof q.deltaAfterMs === 'number'
      && typeof q.deltaEnabled === 'boolean';
    if (owns) return view;
    changed = true;
    return {
      ...view,
      list: {
        ...view.list,
        quickFilter: {
          ...q,
          deltaBeforeMs: typeof q.deltaBeforeMs === 'number' ? q.deltaBeforeMs : Math.max(0, fallback.beforeMs || 0),
          deltaAfterMs: typeof q.deltaAfterMs === 'number' ? q.deltaAfterMs : Math.max(0, fallback.afterMs || 0),
          deltaEnabled: typeof q.deltaEnabled === 'boolean' ? q.deltaEnabled : fallback.enabled,
        },
      },
    };
  });
  return changed ? { ...catalog, views } : catalog;
}

export interface ListViewState {
  columnConfig: ListColumnConfig;
  quickFilter: QuickFilterViewState;
  /** Optional per-view sort levels; absent → global sort preference. */
  sort?: SortLevel[];
  focusFilterGas: string[];
  focusFilterDevices: string[];
  sourceFocusOn: boolean;
  targetFocusOn: boolean;
  listFollow: boolean;
  listAnchorKey: string | null;
}

export interface VisuViewState {
  plot: string[];
  visualizedDevices: string[];
  zoomRange: [number, number] | null;
}

export interface MonitorView {
  id: string;
  type: MonitorViewType;
  name: string;
  fixed?: boolean;
  protected?: boolean;
  list?: ListViewState;
  visu?: VisuViewState;
}

export interface MonitorCatalog {
  views: MonitorView[];
  activeViewId: string;
  activeTargetId: string;
}

export const FIXED_LIST_NAME = 'Telegram List';
export const FIXED_VISU_NAME = 'Visualization';
export const PROTECTED_LIST_NAME = 'Last Seen Values';

// ── Defaults ─────────────────────────────────────────────────────────────────

export function defaultVisibleColumns(): Record<string, boolean> {
  return {
    time: true, delta: true, source: true, sourceName: true,
    target: true, targetName: true, type: true, dpt: true, data: true, value: true,
  };
}

export function defaultColumnConfig(): ListColumnConfig {
  return {
    visible: defaultVisibleColumns(),
    order: [],
    widths: {},
    lineOrder: null,
    repeatBlank: [],
    fixColumn: null,
    columnSeparators: true,
    contentPadding: true,
  };
}

function cloneColumnConfig(c: ListColumnConfig): ListColumnConfig {
  return {
    visible: { ...c.visible },
    order: [...c.order],
    widths: { ...c.widths },
    lineOrder: c.lineOrder === undefined ? null : cloneJson(c.lineOrder),
    repeatBlank: [...c.repeatBlank],
    fixColumn: c.fixColumn ?? null,
    columnSeparators: c.columnSeparators !== false,
    contentPadding: c.contentPadding !== false,
  };
}

function cloneJson<T>(v: T): T {
  if (v === null || v === undefined) return v;
  try {
    return JSON.parse(JSON.stringify(v)) as T;
  } catch {
    return v;
  }
}

function cloneQuickFilter(q: QuickFilterViewState): QuickFilterViewState {
  const patterns: QuickFilterViewState['patterns'] = {};
  for (const [k, v] of Object.entries(q.patterns)) patterns[k] = { top: v.top, bottom: v.bottom };
  const out: QuickFilterViewState = {
    open: q.open,
    enabled: q.enabled,
    patterns,
    columnEnabled: { ...q.columnEnabled },
  };
  if (typeof q.deltaBeforeMs === 'number') out.deltaBeforeMs = q.deltaBeforeMs;
  if (typeof q.deltaAfterMs === 'number') out.deltaAfterMs = q.deltaAfterMs;
  if (typeof q.deltaEnabled === 'boolean') out.deltaEnabled = q.deltaEnabled;
  return out;
}

export function defaultQuickFilterState(): QuickFilterViewState {
  return {
    open: false,
    enabled: true,
    patterns: {},
    columnEnabled: { ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED },
  };
}

export function defaultListViewState(
  columnConfig?: Partial<ListColumnConfig>,
  qfDelta?: ListQfDelta,
): ListViewState {
  const base = defaultColumnConfig();
  const quickFilter = defaultQuickFilterState();
  if (qfDelta) {
    quickFilter.deltaBeforeMs = Math.max(0, qfDelta.beforeMs || 0);
    quickFilter.deltaAfterMs = Math.max(0, qfDelta.afterMs || 0);
    quickFilter.deltaEnabled = qfDelta.enabled;
  }
  return {
    columnConfig: cloneColumnConfig({ ...base, ...(columnConfig ?? {}) }),
    quickFilter,
    focusFilterGas: [],
    focusFilterDevices: [],
    sourceFocusOn: false,
    targetFocusOn: false,
    listFollow: true,
    listAnchorKey: null,
  };
}

export function defaultVisuViewState(plot?: string[]): VisuViewState {
  return { plot: [...(plot ?? [])], visualizedDevices: [], zoomRange: null };
}

export interface SeedMonitorCatalogOpts {
  plot?: string[];
  visualizedDevices?: string[];
  focusFilterGas?: string[];
  focusFilterDevices?: string[];
  sourceFocusOn?: boolean;
  targetFocusOn?: boolean;
  quickFilter?: Partial<QuickFilterViewState>;
  listFollow?: boolean;
  listAnchorKey?: string | null;
  zoomRange?: [number, number] | null;
  columnConfig?: Partial<ListColumnConfig>;
  sort?: SortLevel[];
}

/**
 * First-run catalog: fixed list + fixed visualization + the protected
 * "Last Seen Values" list. The fixed list inherits the current App state
 * (`opts`); the protected list starts with empty Focus-Filter and default chrome.
 */
export function seedMonitorCatalog(opts: SeedMonitorCatalogOpts = {}): MonitorCatalog {
  const fixedList = defaultListViewState(opts.columnConfig);
  if (opts.quickFilter) {
    const qf = opts.quickFilter;
    fixedList.quickFilter = cloneQuickFilter({
      open: qf.open ?? false,
      enabled: qf.enabled ?? true,
      patterns: qf.patterns ?? {},
      columnEnabled: { ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED, ...(qf.columnEnabled ?? {}) },
      deltaBeforeMs: qf.deltaBeforeMs,
      deltaAfterMs: qf.deltaAfterMs,
      deltaEnabled: qf.deltaEnabled,
    });
  }
  fixedList.focusFilterGas = [...(opts.focusFilterGas ?? [])];
  fixedList.focusFilterDevices = [...(opts.focusFilterDevices ?? [])];
  fixedList.sourceFocusOn = opts.sourceFocusOn ?? false;
  fixedList.targetFocusOn = opts.targetFocusOn ?? false;
  fixedList.listFollow = opts.listFollow ?? true;
  fixedList.listAnchorKey = opts.listAnchorKey ?? null;
  if (opts.sort) fixedList.sort = opts.sort.map(l => ({ ...l }));

  const fixedVisu = defaultVisuViewState(opts.plot);
  fixedVisu.visualizedDevices = [...(opts.visualizedDevices ?? [])];
  fixedVisu.zoomRange = opts.zoomRange ? [opts.zoomRange[0], opts.zoomRange[1]] : null;

  // Protected list clones the column defaults (not any customised fixed state).
  const protectedList = defaultListViewState(opts.columnConfig);

  return {
    views: [
      { id: FIXED_LIST_ID, type: 'list', name: FIXED_LIST_NAME, fixed: true, list: fixedList },
      { id: FIXED_VISU_ID, type: 'visualizer', name: FIXED_VISU_NAME, fixed: true, visu: fixedVisu },
      { id: PROTECTED_LIST_ID, type: 'list', name: PROTECTED_LIST_NAME, protected: true, list: protectedList },
    ],
    activeViewId: FIXED_LIST_ID,
    activeTargetId: PROTECTED_LIST_ID,
  };
}

// ── Queries ──────────────────────────────────────────────────────────────────

export function findView(catalog: MonitorCatalog, id: string): MonitorView | undefined {
  return catalog.views.find(v => v.id === id);
}

/** Non-fixed lists (the protected list counts). */
export function additionalListCount(catalog: MonitorCatalog): number {
  return catalog.views.filter(v => v.type === 'list' && !v.fixed).length;
}

export type CanDeleteResult = { ok: true } | { ok: false; reason: string };

/** First non-fixed ear in strip order — always undeletable. */
export function firstExtraViewId(catalog: MonitorCatalog): string | undefined {
  return catalog.views.find(v => !v.fixed)?.id;
}

export function canDeleteView(catalog: MonitorCatalog, id: string): CanDeleteResult {
  const view = findView(catalog, id);
  if (!view) return { ok: false, reason: 'View not found' };
  if (view.fixed || view.id === FIXED_LIST_ID || view.id === FIXED_VISU_ID) {
    return { ok: false, reason: 'Fixed views cannot be deleted' };
  }
  // Positional: whichever additional ear sits first cannot be deleted
  // (Last Seen is only special by seed order until the user reorders).
  if (firstExtraViewId(catalog) === id) {
    return { ok: false, reason: 'The first additional view cannot be deleted' };
  }
  if (view.type === 'list' && additionalListCount(catalog) <= 1) {
    return { ok: false, reason: 'At least one additional list must remain' };
  }
  return { ok: true };
}

// ── Mutations (all pure) ─────────────────────────────────────────────────────

/**
 * After deleting an additional ear: prefer the non-fixed neighbor to the left,
 * else the one to the right, else the protected additional list.
 */
export function deleteViewFallbackId(catalog: MonitorCatalog, id: string): string {
  const extras = catalog.views.filter(v => !v.fixed);
  const idx = extras.findIndex(v => v.id === id);
  if (idx > 0) return extras[idx - 1]!.id;
  if (idx >= 0 && idx < extras.length - 1) return extras[idx + 1]!.id;
  if (extras.some(v => v.id === PROTECTED_LIST_ID && v.id !== id)) return PROTECTED_LIST_ID;
  return extras.find(v => v.id !== id)?.id ?? PROTECTED_LIST_ID;
}

export function deleteView(catalog: MonitorCatalog, id: string): MonitorCatalog | null {
  if (!canDeleteView(catalog, id).ok) return null;
  const fallbackId = deleteViewFallbackId(catalog, id);
  const views = catalog.views.filter(v => v.id !== id);
  const next: MonitorCatalog = { ...catalog, views };
  // Targeted (and/or shown) additional ear → select + target the neighbor.
  if (catalog.activeViewId === id) next.activeViewId = fallbackId;
  if (catalog.activeTargetId === id) next.activeTargetId = fallbackId;
  return next;
}

export function setActiveTarget(catalog: MonitorCatalog, id: string): MonitorCatalog | null {
  const view = findView(catalog, id);
  if (!view || view.fixed) return null;
  return { ...catalog, activeTargetId: id };
}

export function renameView(catalog: MonitorCatalog, id: string, name: string): MonitorCatalog | null {
  const view = findView(catalog, id);
  if (!view || view.fixed) return null;
  const trimmed = name.trim();
  if (!trimmed) return null;
  return { ...catalog, views: catalog.views.map(v => (v.id === id ? { ...v, name: trimmed } : v)) };
}

export type ReorderSide = 'before' | 'after';

/** Every non-fixed extra can drag-reorder (including Last Seen). */
export function canReorderExtraView(catalog: MonitorCatalog, id: string): boolean {
  const view = findView(catalog, id);
  return !!view && !view.fixed;
}

/**
 * Move an extra relative to another extra. Fixed ears stay first; extras
 * keep relative order otherwise (first extra = undeletable slot).
 */
export function reorderExtraView(
  catalog: MonitorCatalog,
  draggedId: string,
  anchorId: string,
  side: ReorderSide,
): MonitorCatalog | null {
  if (!canReorderExtraView(catalog, draggedId)) return null;
  if (draggedId === anchorId) return null;
  const anchor = findView(catalog, anchorId);
  if (!anchor || anchor.fixed) return null;

  const fixed = catalog.views.filter(v => v.fixed);
  const extras = catalog.views.filter(v => !v.fixed);
  const from = extras.findIndex(v => v.id === draggedId);
  const anchorAt = extras.findIndex(v => v.id === anchorId);
  if (from < 0 || anchorAt < 0) return null;

  const nextExtras = extras.slice();
  const [moved] = nextExtras.splice(from, 1);
  if (!moved) return null;
  let insertAt = nextExtras.findIndex(v => v.id === anchorId);
  if (insertAt < 0) return null;
  if (side === 'after') insertAt += 1;
  nextExtras.splice(insertAt, 0, moved);

  const nextViews = [...fixed, ...nextExtras];
  if (sameViewIds(catalog.views, nextViews)) return catalog;
  return { ...catalog, views: nextViews };
}

function sameViewIds(a: readonly MonitorView[], b: readonly MonitorView[]): boolean {
  return a.length === b.length && a.every((v, i) => v.id === b[i]?.id);
}

function newViewId(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `view-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function addView(catalog: MonitorCatalog, type: MonitorViewType): MonitorCatalog {
  const n = catalog.views.filter(v => v.type === type && !v.fixed).length + 1;
  let id = newViewId();
  while (findView(catalog, id)) id = newViewId();
  let view: MonitorView;
  if (type === 'list') {
    const source = findView(catalog, FIXED_LIST_ID)?.list?.columnConfig;
    view = { id, type, name: `Telegram List ${n}`, list: defaultListViewState(source, EMPTY_LIST_QF_DELTA) };
  } else {
    view = { id, type, name: `Visualization ${n}`, visu: defaultVisuViewState() };
  }
  return { ...catalog, views: [...catalog.views, view], activeViewId: id, activeTargetId: id };
}

/** Shallow-merge `patch` into the view (id cannot be changed). */
export function updateView(
  catalog: MonitorCatalog,
  id: string,
  patch: Partial<Omit<MonitorView, 'id'>>,
): MonitorCatalog {
  if (!findView(catalog, id)) return catalog;
  return { ...catalog, views: catalog.views.map(v => (v.id === id ? { ...v, ...patch, id } : v)) };
}

// ── Sanitize (persisted / untrusted input) ───────────────────────────────────

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

const strArray = (v: unknown): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function boolRecord(v: unknown, base: Record<string, boolean>): Record<string, boolean> {
  const out = { ...base };
  if (isRecord(v)) for (const [k, b] of Object.entries(v)) if (typeof b === 'boolean') out[k] = b;
  return out;
}

function sanitizeColumnConfig(v: unknown): ListColumnConfig {
  const base = defaultColumnConfig();
  if (!isRecord(v)) return base;
  const widths: Record<string, number> = {};
  if (isRecord(v.widths)) {
    for (const [k, w] of Object.entries(v.widths)) {
      if (typeof w === 'number' && Number.isFinite(w) && w > 0) widths[k] = w;
    }
  }
  const fixColumn = v.fixColumn === ''
    ? ''
    : (typeof v.fixColumn === 'string' && v.fixColumn ? v.fixColumn : null);
  return {
    visible: boolRecord(v.visible, base.visible),
    order: strArray(v.order),
    widths,
    lineOrder: v.lineOrder === undefined ? null : cloneJson(v.lineOrder),
    repeatBlank: strArray(v.repeatBlank),
    fixColumn,
    columnSeparators: typeof v.columnSeparators === 'boolean' ? v.columnSeparators : base.columnSeparators,
    contentPadding: typeof v.contentPadding === 'boolean' ? v.contentPadding : base.contentPadding,
  };
}

function sanitizeQuickFilter(v: unknown): QuickFilterViewState {
  const base = defaultQuickFilterState();
  if (!isRecord(v)) return base;
  const patterns: QuickFilterViewState['patterns'] = {};
  if (isRecord(v.patterns)) {
    for (const [k, p] of Object.entries(v.patterns)) {
      if (isRecord(p) && typeof p.top === 'string' && typeof p.bottom === 'string') {
        patterns[k] = { top: p.top, bottom: p.bottom };
      }
    }
  }
  const ms = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, x) : undefined);
  const before = ms(v.deltaBeforeMs);
  const after = ms(v.deltaAfterMs);
  const out: QuickFilterViewState = {
    open: typeof v.open === 'boolean' ? v.open : base.open,
    enabled: typeof v.enabled === 'boolean' ? v.enabled : base.enabled,
    patterns,
    columnEnabled: boolRecord(v.columnEnabled, base.columnEnabled),
  };
  if (before !== undefined) out.deltaBeforeMs = before;
  if (after !== undefined) out.deltaAfterMs = after;
  if (typeof v.deltaEnabled === 'boolean') out.deltaEnabled = v.deltaEnabled;
  return out;
}

function sanitizeListState(v: unknown): ListViewState {
  const base = defaultListViewState();
  if (!isRecord(v)) return base;
  const out: ListViewState = {
    columnConfig: sanitizeColumnConfig(v.columnConfig),
    quickFilter: sanitizeQuickFilter(v.quickFilter),
    focusFilterGas: strArray(v.focusFilterGas),
    focusFilterDevices: strArray(v.focusFilterDevices),
    sourceFocusOn: typeof v.sourceFocusOn === 'boolean' ? v.sourceFocusOn : false,
    targetFocusOn: typeof v.targetFocusOn === 'boolean' ? v.targetFocusOn : false,
    listFollow: typeof v.listFollow === 'boolean' ? v.listFollow : true,
    listAnchorKey: typeof v.listAnchorKey === 'string' ? v.listAnchorKey : null,
  };
  if (Array.isArray(v.sort)) out.sort = cloneJson(v.sort) as SortLevel[];
  return out;
}

function sanitizeVisuState(v: unknown): VisuViewState {
  const base = defaultVisuViewState();
  if (!isRecord(v)) return base;
  const z = v.zoomRange;
  const zoomRange: [number, number] | null =
    Array.isArray(z) && z.length === 2 && z.every(n => typeof n === 'number' && Number.isFinite(n))
      ? [z[0] as number, z[1] as number]
      : null;
  return {
    plot: strArray(v.plot),
    visualizedDevices: strArray(v.visualizedDevices),
    zoomRange,
  };
}

function sanitizeView(raw: unknown): MonitorView | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id) return null;
  if (raw.type !== 'list' && raw.type !== 'visualizer') return null;
  const id = raw.id;
  // Reserved ids dictate type and flags regardless of what was stored.
  const type: MonitorViewType = id === FIXED_LIST_ID || id === PROTECTED_LIST_ID ? 'list'
    : id === FIXED_VISU_ID ? 'visualizer' : raw.type;
  const fixed = id === FIXED_LIST_ID || id === FIXED_VISU_ID;
  const prot = id === PROTECTED_LIST_ID;
  const fallbackName = id === FIXED_LIST_ID ? FIXED_LIST_NAME
    : id === FIXED_VISU_ID ? FIXED_VISU_NAME
      : id === PROTECTED_LIST_ID ? PROTECTED_LIST_NAME
        : type === 'list' ? 'Telegram List' : 'Visualization';
  const storedName = typeof raw.name === 'string' ? raw.name.trim() : '';
  // Fixed view names are not user-editable.
  const name = fixed || !storedName ? fallbackName : storedName;
  const view: MonitorView = { id, type, name };
  if (fixed) view.fixed = true;
  if (prot) view.protected = true;
  if (type === 'list') view.list = sanitizeListState(raw.list);
  else view.visu = sanitizeVisuState(raw.visu);
  return view;
}

/**
 * Validate a persisted catalog: drops malformed/duplicate views, guarantees the
 * fixed + protected views exist, keeps `activeViewId` valid and
 * `activeTargetId` on a non-fixed existing view, and ensures ≥1 additional list.
 */
export function sanitizeMonitorCatalog(raw: unknown, fallbackSeed?: MonitorCatalog): MonitorCatalog {
  const seed = fallbackSeed ?? seedMonitorCatalog();
  const seen = new Set<string>();
  const parsed: MonitorView[] = [];
  const rawViews = isRecord(raw) && Array.isArray(raw.views) ? raw.views : [];
  for (const rv of rawViews) {
    const v = sanitizeView(rv);
    if (!v || seen.has(v.id)) continue;
    seen.add(v.id);
    parsed.push(v);
  }
  const ensure = (id: string): MonitorView => {
    const existing = parsed.find(v => v.id === id);
    if (existing) return existing;
    const fromSeed = seed.views.find(v => v.id === id)
      ?? seedMonitorCatalog().views.find(v => v.id === id)!;
    return cloneJson(fromSeed);
  };
  const fixedList = ensure(FIXED_LIST_ID);
  const fixedVisu = ensure(FIXED_VISU_ID);
  const protectedList = ensure(PROTECTED_LIST_ID);
  // Preserve stored extra order (incl. Last Seen anywhere among them).
  const extras: MonitorView[] = [];
  const seenExtra = new Set<string>();
  for (const v of parsed) {
    if (v.id === FIXED_LIST_ID || v.id === FIXED_VISU_ID) continue;
    extras.push(v);
    seenExtra.add(v.id);
  }
  // Restore Last Seen only when no additional list remains (seed identity).
  if (!seenExtra.has(PROTECTED_LIST_ID) && !extras.some(v => v.type === 'list')) {
    extras.unshift(protectedList);
  }
  const views = [fixedList, fixedVisu, ...extras];

  const storedActive = isRecord(raw) && typeof raw.activeViewId === 'string' ? raw.activeViewId : '';
  const activeViewId = views.some(v => v.id === storedActive) ? storedActive : FIXED_LIST_ID;
  const storedTarget = isRecord(raw) && typeof raw.activeTargetId === 'string' ? raw.activeTargetId : '';
  const target = views.find(v => v.id === storedTarget);
  const fallbackTarget = views.find(v => !v.fixed)?.id ?? PROTECTED_LIST_ID;
  const activeTargetId = target && !target.fixed ? target.id : fallbackTarget;
  return { views, activeViewId, activeTargetId };
}
