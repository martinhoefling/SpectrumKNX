import { getPref, setPref } from './prefs';
import { clampQfDeltaToMax, type ActiveFilters } from '../types/filters';
import type { ListQfDelta } from './monitorViews';

/**
 * The last Quick-Filter Δt window the user entered (#530). A telegram list
 * that does not yet own a window starts from it. A workspace URL that carries
 * `qf_*` stays authoritative for that first fill. Each list then keeps its
 * own window; later edits here only seed lists that still have none.
 *
 * History Search stores its window separately (`historyDeltaContext`).
 * The side-panel max (`delta*`) belongs to the filter state and is not
 * remembered here.
 */
type DeltaContext = Pick<ActiveFilters, 'qfDeltaBeforeMs' | 'qfDeltaAfterMs' | 'qfDeltaContextEnabled'>;

/** Stored shape; the `delta*` keys are what the cell wrote before the QF window was split off. */
type StoredDeltaContext = Partial<DeltaContext> & {
  deltaBeforeMs?: unknown;
  deltaAfterMs?: unknown;
  deltaContextEnabled?: unknown;
};

const PREF = 'deltaContext';
/** History Search's own Quick-Filter Δt window. Survives leaving the tab. */
const HISTORY_PREF = 'historyDeltaContext';

function parseStoredDelta(raw: string | null): DeltaContext | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as StoredDeltaContext;
    const ms = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
    const enabled = p.qfDeltaContextEnabled ?? p.deltaContextEnabled;
    return {
      qfDeltaBeforeMs: ms(p.qfDeltaBeforeMs ?? p.deltaBeforeMs),
      qfDeltaAfterMs: ms(p.qfDeltaAfterMs ?? p.deltaAfterMs),
      qfDeltaContextEnabled: typeof enabled === 'boolean' ? enabled : true,
    };
  } catch {
    return null;
  }
}

export function loadDeltaContextPref(): DeltaContext | null {
  return parseStoredDelta(getPref(PREF));
}

export function qfDeltaFromFilters(f: Pick<ActiveFilters, 'qfDeltaBeforeMs' | 'qfDeltaAfterMs' | 'qfDeltaContextEnabled'>): ListQfDelta {
  return {
    beforeMs: Math.max(0, f.qfDeltaBeforeMs || 0),
    afterMs: Math.max(0, f.qfDeltaAfterMs || 0),
    enabled: f.qfDeltaContextEnabled !== false,
  };
}

/** Last-entered window, or an empty window with power on. */
export function storedListQfDelta(): ListQfDelta {
  const pref = loadDeltaContextPref();
  return pref ? qfDeltaFromFilters(pref) : { beforeMs: 0, afterMs: 0, enabled: true };
}

/** Remember the last window a list edited, for lists that do not own one yet. */
export function rememberListQfDelta(d: ListQfDelta): void {
  saveDeltaContextPref({
    qfDeltaBeforeMs: Math.max(0, d.beforeMs || 0),
    qfDeltaAfterMs: Math.max(0, d.afterMs || 0),
    qfDeltaContextEnabled: d.enabled,
  });
}

export function loadHistoryQfDelta(): ListQfDelta | null {
  const stored = parseStoredDelta(getPref(HISTORY_PREF));
  return stored ? qfDeltaFromFilters(stored) : null;
}

export function saveHistoryQfDelta(d: ListQfDelta): void {
  setPref(HISTORY_PREF, JSON.stringify({
    qfDeltaBeforeMs: Math.max(0, d.beforeMs || 0),
    qfDeltaAfterMs: Math.max(0, d.afterMs || 0),
    qfDeltaContextEnabled: d.enabled,
  }));
}

function workspaceDeclaresQfDelta(search: string, filters: ActiveFilters): boolean {
  const p = new URLSearchParams(search);
  if (p.get('view') === 'monitor') {
    for (const key of p.keys()) {
      if (key === 'qf_before' || key === 'qf_after' || key === 'delta_off') return true;
      if (key.endsWith('_qf_before') || key.endsWith('_qf_after') || key.endsWith('_delta_off')) return true;
    }
    return false;
  }
  // Stored workspace (Home Assistant), not a monitor URL.
  return filters.qfDeltaBeforeMs > 0 || filters.qfDeltaAfterMs > 0 || filters.qfDeltaContextEnabled === false;
}

/**
 * First fill for monitor lists that do not yet own a window.
 * A monitor URL with `qf_*` (or a stored workspace that has a window) wins
 * over the last-entered pref. A share link is not a monitor workspace.
 */
export function startupListQfDelta(
  workspace: { filters: ActiveFilters } | null,
  search: string,
): ListQfDelta {
  if (workspace && workspaceDeclaresQfDelta(search, workspace.filters)) {
    return qfDeltaFromFilters(workspace.filters);
  }
  return storedListQfDelta();
}

export function saveDeltaContextPref(f: DeltaContext): void {
  const { qfDeltaBeforeMs, qfDeltaAfterMs, qfDeltaContextEnabled } = f;
  setPref(PREF, JSON.stringify({ qfDeltaBeforeMs, qfDeltaAfterMs, qfDeltaContextEnabled }));
}

/** Clamp the Quick-Filter window, remember it, and return the next filters. */
export function withDeltaContextWindow(
  filters: ActiveFilters,
  qfDeltaBeforeMs: number,
  qfDeltaAfterMs: number,
): ActiveFilters {
  const next = clampQfDeltaToMax({ ...filters, qfDeltaBeforeMs, qfDeltaAfterMs });
  saveDeltaContextPref(next);
  return next;
}

/** Remember the Quick-Filter window toggle and return the next filters. */
export function withDeltaContextEnabled(
  filters: ActiveFilters,
  qfDeltaContextEnabled: boolean,
): ActiveFilters {
  const next = { ...filters, qfDeltaContextEnabled };
  saveDeltaContextPref(next);
  return next;
}

/** `filters` with the stored window applied, or unchanged when none is stored. */
export function withStoredDeltaContext(filters: ActiveFilters): ActiveFilters {
  const stored = loadDeltaContextPref();
  return stored ? { ...filters, ...stored } : filters;
}
