import { getPref, setPref } from './prefs';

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

function readAll(): Record<string, number> {
  try {
    const parsed: unknown = JSON.parse(getPref(CHART_HEIGHTS_PREF) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed as Record<string, number>;
  } catch {
    // Ignore a malformed stored value
  }
  return {};
}

/** The height the user gave this chart, or null to use the chart's default. */
export function readChartHeight(key: string): number | null {
  const stored = readAll()[key];
  return typeof stored === 'number' && Number.isFinite(stored) ? clampChartHeight(stored) : null;
}

/** Remembers a chart's height; null forgets it, returning the chart to its default. */
export function writeChartHeight(key: string, height: number | null): void {
  const all = readAll();
  if (height === null) delete all[key];
  else all[key] = clampChartHeight(height);
  setPref(CHART_HEIGHTS_PREF, JSON.stringify(all));
}
