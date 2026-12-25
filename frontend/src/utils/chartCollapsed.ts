import { readViewPref, splitViewScopedKey, writeViewPref } from './visuViewScope';

/** Remember which visualization charts the user folded (#export/collapse). */
const CHART_COLLAPSED_PREF = 'chartCollapsed';

function readAll(viewId: string): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(readViewPref(CHART_COLLAPSED_PREF, viewId) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // Ignore a malformed stored value
  }
  return {};
}

/**
 * Whether this chart was folded; unknown keys start expanded. A key from
 * `viewScopedKey` reads that visualization's own fold state (M6).
 */
export function readChartCollapsed(key: string): boolean {
  const scoped = splitViewScopedKey(key);
  return readAll(scoped.viewId)[scoped.key] === true;
}

let collapsedRev = 0;
const collapsedListeners = new Set<() => void>();

/** Bumps when a chart is folded or opened, so the shared gutter can follow. */
export function chartCollapsedRevision(): number {
  return collapsedRev;
}

export function subscribeChartCollapsed(listener: () => void): () => void {
  collapsedListeners.add(listener);
  return () => collapsedListeners.delete(listener);
}

function notifyCollapsed(): void {
  collapsedRev += 1;
  for (const listener of collapsedListeners) listener();
}

/** Remembers fold state for a chart key. */
export function writeChartCollapsed(key: string, collapsed: boolean): void {
  const scoped = splitViewScopedKey(key);
  const all = readAll(scoped.viewId);
  if (!collapsed) delete all[scoped.key];
  else all[scoped.key] = true;
  writeViewPref(CHART_COLLAPSED_PREF, scoped.viewId, JSON.stringify(all));
  notifyCollapsed();
}
