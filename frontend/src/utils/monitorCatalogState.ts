// Pure helpers the App uses to drive the multi-view catalog: per-list /
// per-visu patches, the "send to target" write, and the first-load catalog.
import { focusPowerAfterCount } from './focusPower';
import { getPref } from './prefs';
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  PROTECTED_LIST_ID,
  ensureListQfDelta,
  findView,
  updateView,
  type ListQfDelta,
  type ListViewState,
  type MonitorCatalog,
  type VisuViewState,
} from './monitorViews';
import {
  HISTORY_LIST_ID,
  listPrefKey,
  migrateGlobalColumnPrefsToNamespaces,
  readListColumnConfig,
} from './listColumnPrefs';

/**
 * Focus power follows the address lists: an empty list turns its column power
 * off (the first address does not arm it — see `focusPowerAfterCount`).
 */
export function normalizeListPower(list: ListViewState): ListViewState {
  const sourceOff = focusPowerAfterCount(list.focusFilterDevices.length) === false;
  const targetOff = focusPowerAfterCount(list.focusFilterGas.length) === false;
  if ((!sourceOff || !list.sourceFocusOn) && (!targetOff || !list.targetFocusOn)) return list;
  return {
    ...list,
    sourceFocusOn: sourceOff ? false : list.sourceFocusOn,
    targetFocusOn: targetOff ? false : list.targetFocusOn,
  };
}

/** Applies `fn` to a list view's state; returns the same catalog when nothing changed. */
export function patchListView(
  catalog: MonitorCatalog,
  id: string,
  fn: (list: ListViewState) => ListViewState,
): MonitorCatalog {
  const view = findView(catalog, id);
  if (!view || view.type !== 'list' || !view.list) return catalog;
  const next = normalizeListPower(fn(view.list));
  return next === view.list ? catalog : updateView(catalog, id, { list: next });
}

/** Applies `fn` to a visualization view's state; same catalog when unchanged. */
export function patchVisuView(
  catalog: MonitorCatalog,
  id: string,
  fn: (visu: VisuViewState) => VisuViewState,
): MonitorCatalog {
  const view = findView(catalog, id);
  if (!view || view.type !== 'visualizer' || !view.visu) return catalog;
  const next = fn(view.visu);
  return next === view.visu ? catalog : updateView(catalog, id, { visu: next });
}

const NO_ADDRESSES: string[] = [];

/** GAs / devices currently toggled on for the active target (list Focus-Filter or visu plot). */
export function targetAddressLists(catalog: MonitorCatalog): { gas: string[]; devices: string[] } {
  const view = findView(catalog, catalog.activeTargetId);
  if (view?.type === 'list' && view.list) {
    return { gas: view.list.focusFilterGas, devices: view.list.focusFilterDevices };
  }
  if (view?.type === 'visualizer' && view.visu) {
    return { gas: view.visu.plot, devices: view.visu.visualizedDevices };
  }
  return { gas: NO_ADDRESSES, devices: NO_ADDRESSES };
}

/**
 * Writes `addresses` for `mode` onto the active target: a list's Focus-Filter
 * (turning the column power on when the list was empty, so the target list
 * visibly reacts) or a visualization's plot / visualized devices.
 */
export function setTargetAddresses(
  catalog: MonitorCatalog,
  mode: 'ga' | 'pa',
  addresses: string[],
): MonitorCatalog {
  const view = findView(catalog, catalog.activeTargetId);
  if (!view) return catalog;
  if (view.type === 'list') {
    return patchListView(catalog, view.id, list => (mode === 'ga'
      ? {
        ...list,
        focusFilterGas: addresses,
        targetFocusOn: addresses.length > 0 && list.focusFilterGas.length === 0 ? true : list.targetFocusOn,
      }
      : {
        ...list,
        focusFilterDevices: addresses,
        sourceFocusOn: addresses.length > 0 && list.focusFilterDevices.length === 0 ? true : list.sourceFocusOn,
      }));
  }
  return patchVisuView(catalog, view.id, visu => (mode === 'ga'
    ? { ...visu, plot: addresses }
    : { ...visu, visualizedDevices: addresses }));
}

export interface InitMonitorCatalogInput {
  /** Catalog from the persisted UI state (already sanitized / seeded). */
  catalog: MonitorCatalog;
  /** Restored workspace (URL / HA storage), if any. */
  workspace: {
    activeViewId: string;
    plot: string[];
    lastSeenAddresses: string[];
    lastSeenMode: 'ga' | 'pa';
  } | null;
  /** A shared viz link seeds the plot and always opens the fixed list. */
  sharedPlot?: string[] | null;
  shared?: boolean;
  embedded?: boolean;
  /**
   * Window applied to lists that do not yet own a Quick-Filter Δt window.
   * A workspace URL that carries `qf_*` wins over the last-entered pref.
   */
  qfDeltaFallback?: ListQfDelta;
}

/**
 * The catalog the App starts with:
 *  1. column prefs migrated into `list.<id>.*` namespaces (idempotent),
 *  2. each list's visible columns taken from its namespace when present,
 *  3. legacy `ls` / `lsm` workspace addresses seeded into the protected list's
 *     Focus-Filter (only while it is still empty),
 *  4. the URL / shared plot applied to the fixed visualization,
 *  5. `activeViewId` from the workspace (URL), falling back to the catalog's
 *     own value for embedded (HA) starts and to the fixed list otherwise.
 */
export function initMonitorCatalog(input: InitMonitorCatalogInput): MonitorCatalog {
  let catalog = input.qfDeltaFallback
    ? ensureListQfDelta(input.catalog, input.qfDeltaFallback)
    : input.catalog;
  migrateGlobalColumnPrefsToNamespaces(
    catalog.views.filter(v => v.type === 'list').map(v => v.id),
  );

  for (const view of catalog.views) {
    if (view.type !== 'list' || !view.list) continue;
    if (getPref(listPrefKey(view.id, 'visibleColumns')) === null) continue;
    // Full columnConfig from namespaced prefs is the catalog SoT seed (A1).
    const columnConfig = readListColumnConfig(view.id, view.list.columnConfig.order);
    catalog = patchListView(catalog, view.id, l => ({ ...l, columnConfig }));
  }

  const ws = input.workspace;
  if (ws && ws.lastSeenAddresses.length > 0) {
    catalog = patchListView(catalog, PROTECTED_LIST_ID, list => {
      if (list.focusFilterGas.length > 0 || list.focusFilterDevices.length > 0) return list;
      return ws.lastSeenMode === 'pa'
        ? { ...list, focusFilterDevices: [...ws.lastSeenAddresses], sourceFocusOn: true }
        : { ...list, focusFilterGas: [...ws.lastSeenAddresses], targetFocusOn: true };
    });
  }

  const plot = input.sharedPlot?.length ? input.sharedPlot : ws?.plot.length ? ws.plot : null;
  if (plot) catalog = patchVisuView(catalog, FIXED_VISU_ID, v => ({ ...v, plot: [...plot] }));

  const wanted = input.shared
    ? FIXED_LIST_ID
    : ws
      ? ws.activeViewId
      : input.embedded
        ? catalog.activeViewId
        : FIXED_LIST_ID;
  const activeViewId = findView(catalog, wanted) ? wanted : FIXED_LIST_ID;
  return activeViewId === catalog.activeViewId ? catalog : { ...catalog, activeViewId };
}

/** Visible columns for the History overlay (`list.history.*`), after migration. */
export function readHistoryVisibleColumns(): Record<string, boolean> {
  return readListColumnConfig(HISTORY_LIST_ID, []).visible;
}
