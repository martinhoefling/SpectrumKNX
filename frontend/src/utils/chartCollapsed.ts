import { getPref, setPref } from './prefs';

/** Remember which visualization charts the user folded (#export/collapse). */
const CHART_COLLAPSED_PREF = 'chartCollapsed';

function readAll(): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(getPref(CHART_COLLAPSED_PREF) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, boolean>;
    }
  } catch {
    // Ignore a malformed stored value
  }
  return {};
}

/** Whether this chart was folded; unknown keys start expanded. */
export function readChartCollapsed(key: string): boolean {
  return readAll()[key] === true;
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
  const all = readAll();
  if (!collapsed) delete all[key];
  else all[key] = true;
  setPref(CHART_COLLAPSED_PREF, JSON.stringify(all));
  notifyCollapsed();
}
