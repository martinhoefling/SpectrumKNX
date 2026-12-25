import { readViewPref, splitViewScopedKey, writeViewPref } from './visuViewScope';

// Chart card height in the visualization: same default for metrics, binary
// timeline, scenes, and event dots; draggable at the bottom edge and
// remembered per chart (#185).

export const MIN_CHART_HEIGHT = 120;
export const MAX_CHART_HEIGHT = 1200;
/** Default vertical size shared by every chart type (metrics, binary, …). */
export const DEFAULT_CHART_HEIGHT = 300;

// Resize-handle look lives in index.css (.chart-resize-handle) so Mixed /
// Timeline / EventDots do not each inject a <style> block (A4).

const CHART_HEIGHTS_PREF = 'chartHeights';

export const clampChartHeight = (height: number): number =>
  Math.round(Math.min(MAX_CHART_HEIGHT, Math.max(MIN_CHART_HEIGHT, height)));

function readAll(viewId: string): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(readViewPref(CHART_HEIGHTS_PREF, viewId) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, number>;
  } catch {
    // Ignore a malformed stored value
  }
  return {};
}

/** Clamp into [min, max]. The ends may arrive reversed. */
export function clampChartSpan(height: number, minHeight: number, maxHeight: number): number {
  const lo = Math.min(minHeight, maxHeight);
  const hi = Math.max(minHeight, maxHeight);
  return Math.round(Math.min(hi, Math.max(lo, height)));
}

/**
 * Card viewport. A chart the user has never resized fits its GA stack up to
 * the standard height (shorter when few GAs; never taller than DEFAULT unless
 * one GA itself needs more). `freshContent` overrides the stack used for that
 * default (binary: legend only, while resize may still reach a taller max).
 * A height they set stays between one GA and every GA.
 */
export function resolveChartViewport(
  userHeight: number | null,
  oneGa: number,
  allGas: number,
  freshContent?: number,
): number {
  const one = Math.round(Math.min(oneGa, allGas));
  const all = Math.round(Math.max(oneGa, allGas));
  if (userHeight == null) {
    const fit = Math.round(freshContent != null ? freshContent : all);
    return Math.max(one, Math.min(DEFAULT_CHART_HEIGHT, fit));
  }
  return clampChartSpan(userHeight, oneGa, allGas);
}

/**
 * The height the user gave this chart, or null to use the chart's default.
 * A key from `viewScopedKey` reads that visualization's own heights (M6).
 */
export function readChartHeight(key: string): number | null {
  const scoped = splitViewScopedKey(key);
  const stored = readAll(scoped.viewId)[scoped.key];
  return typeof stored === 'number' && Number.isFinite(stored) ? stored : null;
}

/** Remembers a chart's height; null forgets it, returning the chart to its default.
 *  `bounds` is the one-GA / all-GA span; without it the global card range applies. */
export function writeChartHeight(
  key: string,
  height: number | null,
  bounds?: { min: number; max: number },
): void {
  const scoped = splitViewScopedKey(key);
  const all = readAll(scoped.viewId);
  if (height === null) delete all[scoped.key];
  else all[scoped.key] = bounds
    ? clampChartSpan(height, bounds.min, bounds.max)
    : clampChartHeight(height);
  writeViewPref(CHART_HEIGHTS_PREF, scoped.viewId, JSON.stringify(all));
}
