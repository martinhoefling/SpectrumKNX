import { readViewPref, splitViewScopedKey, writeViewPref } from './visuViewScope';

// Chart card height in the visualization: same default for metrics, binary
// timeline, scenes, and event dots; draggable at the bottom edge and
// remembered per chart (#185).

export const MIN_CHART_HEIGHT = 120;
export const MAX_CHART_HEIGHT = 1200;
/** Default vertical size shared by every chart type (metrics, binary, …). */
export const DEFAULT_CHART_HEIGHT = 300;

/** Bottom-edge drag handle — same look for MixedChart / Timeline / EventDots. */
export const CHART_RESIZE_HANDLE_CSS = `
  .chart-resize-handle {
    position: absolute;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 7px;
    cursor: row-resize;
    z-index: 11;
    user-select: none;
    touch-action: none;
  }
  .chart-resize-handle::after {
    content: '';
    position: absolute;
    left: 0;
    bottom: 0;
    width: 100%;
    height: 2px;
    background: var(--accent-primary);
    opacity: 0;
    transition: opacity 0.15s, background 0.15s;
  }
  .chart-resize-handle.section-sep::after {
    background: var(--border-color);
    opacity: 1;
  }
  .chart-resize-handle:hover::after,
  .chart-resize-handle.dragging::after {
    background: var(--accent-primary);
    opacity: 0.7;
  }
`;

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
 * Card viewport. A chart the user has never resized keeps the standard height
 * (or one GA, when a single row is taller than that). A height they set stays
 * between one GA and every GA.
 */
export function resolveChartViewport(
  userHeight: number | null,
  oneGa: number,
  allGas: number,
): number {
  const one = Math.round(Math.min(oneGa, allGas));
  if (userHeight == null) return Math.max(DEFAULT_CHART_HEIGHT, one);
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
