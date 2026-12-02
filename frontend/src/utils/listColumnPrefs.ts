// Per-list namespaced column prefs (`list.<viewId>.<leaf>`), so each telegram
// list (and the History overlay) keeps its own columns, order, widths, line
// order and "repeat blank" setting. Replaces the global, un-namespaced keys
// (`visibleColumns`, `columnOrder`, `columnWidths`, ...), which are copied
// once into every namespace by `migrateGlobalColumnPrefsToNamespaces`.
import { normalizeColumnOrder } from './columnOrder';
import { parseFixColumnPref } from './freezeBoundary';
import { getPref, setPref } from './prefs';
import {
  FIXED_LIST_ID,
  HISTORY_LIST_PREF_NS,
  defaultVisibleColumns,
  type ListColumnConfig,
} from './monitorViews';

/** Namespace used by the History overlay's list (`list.history.*`). */
export const HISTORY_LIST_ID = HISTORY_LIST_PREF_NS;

export type ListPrefLeaf =
  | 'visibleColumns'
  | 'columnOrder'
  | 'columnWidths'
  | 'columnLineOrder'
  | 'repeatBlank'
  | 'fixColumn'
  | 'columnSeparators'
  | 'contentPadding';

const LEAVES: readonly ListPrefLeaf[] = [
  'visibleColumns', 'columnOrder', 'columnWidths', 'columnLineOrder', 'repeatBlank', 'fixColumn',
  'columnSeparators', 'contentPadding',
];

/** Legacy global pref names, per leaf. `fixColumn` has no legacy global. */
const GLOBAL_PREF: Partial<Record<ListPrefLeaf, string>> = {
  visibleColumns: 'visibleColumns',
  columnOrder: 'columnOrder',
  columnWidths: 'columnWidths',
  columnLineOrder: 'telegramTable.columnLineOrder',
  repeatBlank: 'telegramTable.repeatBlank',
};

export function listPrefKey(viewId: string, leaf: ListPrefLeaf): string {
  return `list.${viewId}.${leaf}`;
}

function parseJson(raw: string | null): unknown {
  if (raw === null || raw === '') return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function readListColumnConfig(viewId: string, defaultOrder: readonly string[]): ListColumnConfig {
  const visible = defaultVisibleColumns();
  const storedVisible = parseJson(getPref(listPrefKey(viewId, 'visibleColumns')));
  if (isRecord(storedVisible)) {
    for (const [k, v] of Object.entries(storedVisible)) if (typeof v === 'boolean') visible[k] = v;
  }

  const order = normalizeColumnOrder(parseJson(getPref(listPrefKey(viewId, 'columnOrder'))), defaultOrder);

  const widths: Record<string, number> = {};
  const storedWidths = parseJson(getPref(listPrefKey(viewId, 'columnWidths')));
  if (isRecord(storedWidths)) {
    for (const [k, w] of Object.entries(storedWidths)) {
      if (typeof w === 'number' && Number.isFinite(w) && w > 0) widths[k] = w;
    }
  }

  const lineOrderRaw = parseJson(getPref(listPrefKey(viewId, 'columnLineOrder')));
  const storedRepeat = parseJson(getPref(listPrefKey(viewId, 'repeatBlank')));
  const repeatBlank = Array.isArray(storedRepeat)
    ? storedRepeat.filter((x): x is string => typeof x === 'string')
    : [];

  const fixRaw = parseJson(getPref(listPrefKey(viewId, 'fixColumn')));
  const fixColumn = parseFixColumnPref(fixRaw);

  const sepRaw = parseJson(getPref(listPrefKey(viewId, 'columnSeparators')));
  const padRaw = parseJson(getPref(listPrefKey(viewId, 'contentPadding')));

  return {
    visible,
    order,
    widths,
    lineOrder: lineOrderRaw === undefined ? null : lineOrderRaw,
    repeatBlank,
    fixColumn,
    columnSeparators: typeof sepRaw === 'boolean' ? sepRaw : true,
    contentPadding: typeof padRaw === 'boolean' ? padRaw : true,
  };
}

export function writeListColumnConfig(viewId: string, config: ListColumnConfig): void {
  setPref(listPrefKey(viewId, 'visibleColumns'), JSON.stringify(config.visible));
  setPref(listPrefKey(viewId, 'columnOrder'), JSON.stringify(config.order));
  setPref(listPrefKey(viewId, 'columnWidths'), JSON.stringify(config.widths));
  setPref(listPrefKey(viewId, 'columnLineOrder'), JSON.stringify(config.lineOrder ?? null));
  setPref(listPrefKey(viewId, 'repeatBlank'), JSON.stringify(config.repeatBlank));
  setPref(listPrefKey(viewId, 'fixColumn'), JSON.stringify(config.fixColumn ?? null));
  setPref(listPrefKey(viewId, 'columnSeparators'), JSON.stringify(config.columnSeparators !== false));
  setPref(listPrefKey(viewId, 'contentPadding'), JSON.stringify(config.contentPadding !== false));
}

/** Copies every stored column pref of `fromId` to `toId` (a new list starts like the fixed one). */
export function copyListColumnPrefs(fromId: string, toId: string): void {
  for (const leaf of LEAVES) {
    const value = getPref(listPrefKey(fromId, leaf));
    if (value !== null) setPref(listPrefKey(toId, leaf), value);
  }
}

/**
 * One-time copy of the legacy global column prefs into `list.<id>.*` for each
 * of `viewIds` and for the History namespace. No-op once
 * `list.fixed-list.visibleColumns` exists, so it is safe to call on every
 * start. Existing namespaced keys are never overwritten.
 */
export function migrateGlobalColumnPrefsToNamespaces(viewIds: string[]): void {
  if (getPref(listPrefKey(FIXED_LIST_ID, 'visibleColumns')) !== null) return;

  const values: Partial<Record<ListPrefLeaf, string>> = {};
  for (const leaf of LEAVES) {
    const globalKey = GLOBAL_PREF[leaf];
    if (!globalKey) continue;
    const raw = getPref(globalKey);
    if (raw === null) continue;
    const parsed = parseJson(raw);
    if (parsed === undefined) continue;
    if (leaf === 'columnOrder') {
      if (!Array.isArray(parsed)) continue;
      const ids = parsed.filter((x): x is string => typeof x === 'string');
      // Dedupe / drop non-strings; consumers re-normalize against the live columns.
      values[leaf] = JSON.stringify(normalizeColumnOrder(ids, [...new Set(ids)]));
    } else {
      values[leaf] = raw;
    }
  }
  // Marker key: always written so a second call is a no-op.
  if (values.visibleColumns === undefined) values.visibleColumns = JSON.stringify(defaultVisibleColumns());

  const targets = [...new Set([FIXED_LIST_ID, ...viewIds, HISTORY_LIST_ID])];
  for (const id of targets) {
    for (const leaf of LEAVES) {
      const value = values[leaf];
      if (value === undefined) continue;
      const key = listPrefKey(id, leaf);
      if (getPref(key) !== null) continue;
      setPref(key, value);
    }
  }
}
