import type uPlot from 'uplot';
import { nearestDataIdx } from './chartCursor';
import type { MarkedDotSpec } from './chartMarkedDots';

// Pointer handling shared by the visualization charts (metrics, binary
// timeline, events): which click navigates to the telegram list, the cursor
// line over the time ruler, and hovering the current-value band.

/**
 * Width of the band right of the plot that shows each series' current value.
 * Fixed, so the plot's right edge sits in the same column in every chart and
 * the pan & zoom ruler above can line up with it.
 */
export const RIGHT_VALUE_BAND = 160;

export type ChartCursorKind = 'binary' | 'scenes' | 'events' | 'metrics';

/**
 * uPlot cursor group. Each chart type keeps its own crosshair: Scenes does not
 * follow Events, and neither follows Binary or a Metrics unit.
 */
export function chartCursorSyncKey(kind: ChartCursorKind, unit?: string): string {
  return kind === 'metrics' ? `knx-cursor:metrics:${unit ?? ''}` : `knx-cursor:${kind}`;
}

/** Pointer travel in px below which a press and release count as a click. */
export const CLICK_SLOP = 5;
/**
 * Min drag width (px) before a crosshair selection counts as a zoom. Matches
 * {@link CLICK_SLOP} so the first stroke of a double-click cannot commit a
 * ~1 s micro-zoom that the following reset then undoes.
 */
export const MIN_ZOOM_SELECT_PX = CLICK_SLOP;
/**
 * uPlot's default dblclick re-ranges x to the data extent even when
 * `cursor.drag.setScale` is false — that yank is independent of the TimeBrush.
 * Bind this so only our {@link attachChartPointer} reset runs.
 */
export const CURSOR_BIND_NO_DBLCLICK_RESET = {
  dblclick: () => null,
} as const;
/** A click on the time ruler waits this long, so a double-click can cancel it. */
const CLICK_DELAY_MS = 250;
/** How close in px a click must be to a telegram dot to hit it. */
const DOT_RADIUS = 8;

/**
 * Map a horizontal selection (CSS px in the plot) to a time range in ms using
 * an explicit x-scale. Used so crosshair zoom is computed against the scale
 * from drag-start — not a scale that already jumped to the new window.
 */
export function timeRangeFromSelectPx(
  selectLeft: number,
  selectWidth: number,
  plotWidth: number,
  scaleMinSec: number,
  scaleMaxSec: number,
): [number, number] | null {
  if (Math.abs(selectWidth) < MIN_ZOOM_SELECT_PX) return null;
  if (plotWidth <= 0) return null;
  if (!(scaleMaxSec > scaleMinSec) || !Number.isFinite(scaleMinSec) || !Number.isFinite(scaleMaxSec)) {
    return null;
  }
  const a = selectLeft;
  const b = selectLeft + selectWidth;
  const left = Math.max(0, Math.min(plotWidth, Math.min(a, b)));
  const right = Math.max(left, Math.min(plotWidth, Math.max(a, b)));
  const span = scaleMaxSec - scaleMinSec;
  return [
    (scaleMinSec + (left / plotWidth) * span) * 1000,
    (scaleMinSec + (right / plotWidth) * span) * 1000,
  ];
}

/**
 * The drag selection as a time range in ms, clamped to the plot area. Null
 * when nothing is selected (or the drag is still within click slop).
 * Prefer {@link timeRangeFromSelectPx} with a captured drag-start scale when
 * committing a crosshair zoom.
 */
export function selectedTimeRange(u: uPlot): [number, number] | null {
  const min = u.scales.x?.min;
  const max = u.scales.x?.max;
  if (min == null || max == null) return null;
  return timeRangeFromSelectPx(
    u.select.left,
    u.select.width,
    u.over.clientWidth,
    min,
    max,
  );
}

/**
 * Time in ms of the telegram dot under a click at (`x`, `y`) in the plot
 * area, or null when the click hit none. `dotY` gives the y position of a
 * series' dot in data column `idx`, or null when it has no dot there.
 */
export function pickDotTime(
  u: uPlot,
  x: number,
  y: number,
  dotY: (seriesIdx: number, idx: number) => number | null,
): number | null {
  const xs = u.data[0] as number[];
  const idx = nearestDataIdx(xs, u.posToVal(x, 'x'));
  if (idx < 0) return null;
  const dotX = u.valToPos(xs[idx], 'x');
  for (let sIdx = 0; sIdx < u.data.length - 1; sIdx++) {
    const dy = dotY(sIdx, idx);
    if (dy != null && Math.hypot(x - dotX, y - dy) <= DOT_RADIUS) return Math.round(xs[idx] * 1000);
  }
  return null;
}

export interface ChartPointerHandlers {
  /** Time in ms of the telegram dot at (`x`, `y`) in the plot area, or null. */
  pickDot: (x: number, y: number) => number | null;
  /** The mark dot under (`x`, `y`) in the plot area, or null. */
  pickMarkedDot?: (x: number, y: number) => MarkedDotSpec | null;
  /** A click on a mark dot: jump to that telegram, not the time under the cursor. */
  onMarkedDotClick?: (dot: MarkedDotSpec) => void;
  /**
   * Click on a series line in the plot or the value band. Return true when
   * that click selected the GA, so it does not also open a telegram.
   */
  onSeriesClick?: (x: number, y: number, e: MouseEvent) => boolean;
  /** A click on a telegram dot or on the time ruler below the plot. */
  onTimeClick: (ms: number) => void;
  /** A double-click on the plot or the time ruler. */
  onResetZoom: () => void;
  /** The pointer entered or left the current-value band right of the plot. */
  onRightBandHover: (active: boolean) => void;
  /**
   * Crosshair drag-zoom committed on pointer-up. Range is mapped with the
   * x-scale from mousedown so a React scale update cannot shift the window.
   */
  onZoomRange?: (range: [number, number]) => void;
}

/**
 * Wire a chart's pointer behaviour. Returns the function that undoes it; call
 * it before the chart is destroyed.
 *
 * A click on a telegram dot or on the time ruler navigates to the telegram
 * list (#308). A click elsewhere in the plot is left to the caller, which
 * pauses live follow on it.
 */
export function attachChartPointer(u: uPlot, handlers: ChartPointerHandlers): () => void {
  let clickTimer: ReturnType<typeof setTimeout> | null = null;
  let down: { x: number; y: number } | null = null;
  let inRightBand = false;
  /** X-scale at mousedown — zoom maps selection pixels with this, not a post-commit scale. */
  let dragScale: { min: number; max: number } | null = null;

  const cancelClick = () => {
    if (clickTimer === null) return;
    clearTimeout(clickTimer);
    clickTimer = null;
  };

  const setRightBand = (active: boolean) => {
    if (inRightBand === active) return;
    inRightBand = active;
    handlers.onRightBandHover(active);
  };

  const hideCursor = () => {
    if ((u.cursor.left ?? -1) >= 0) u.setCursor({ left: -10, top: -10 });
  };

  /** Where the pointer is relative to the plot area. */
  const locate = (e: MouseEvent) => {
    const root = u.root.getBoundingClientRect();
    const over = u.over.getBoundingClientRect();
    const inColumns = e.clientX >= over.left && e.clientX <= over.right;
    const inRows = e.clientY >= over.top && e.clientY <= over.bottom;
    return {
      over,
      inPlot: inColumns && inRows,
      onRuler: inColumns && e.clientY > over.bottom && e.clientY <= root.bottom,
      inRightBand: inRows && e.clientX > over.right && e.clientX <= root.right,
    };
  };

  const clearSelectNow = () => {
    if (Math.abs(u.select.width) < 0.5 && Math.abs(u.select.height) < 0.5) return;
    u.setSelect({ left: 0, width: 0, top: 0, height: 0 }, false);
  };

  const onMouseDown = (e: MouseEvent) => {
    down = { x: e.clientX, y: e.clientY };
    const min = u.scales.x?.min;
    const max = u.scales.x?.max;
    dragScale = min != null && max != null && max > min ? { min, max } : null;
  };

  const onMouseUp = (e: MouseEvent) => {
    const start = down;
    down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= CLICK_SLOP) return;
    const at = locate(e);
    const x = e.clientX - at.over.left;
    if (at.inPlot || at.inRightBand) {
      const plotX = at.inRightBand ? at.over.width : x;
      const plotY = e.clientY - at.over.top;
      const marked = at.inPlot ? handlers.pickMarkedDot?.(plotX, plotY) : null;
      if (marked) {
        handlers.onMarkedDotClick?.(marked);
        return;
      }
      // A line click selects that GA, the same as a click on its legend row.
      if (handlers.onSeriesClick?.(plotX, plotY, e)) {
        const swallow = (ev: Event) => {
          ev.preventDefault();
          ev.stopPropagation();
        };
        u.root.addEventListener('click', swallow, { capture: true, once: true });
        return;
      }
      if (at.inPlot) {
        const ms = handlers.pickDot(plotX, plotY);
        if (ms !== null) handlers.onTimeClick(ms);
      }
    } else if (at.onRuler) {
      // Delayed past the double-click window, so the first click of a
      // double-click doesn't navigate before the zoom reset cancels it.
      const ms = u.posToVal(x, 'x') * 1000;
      cancelClick();
      clickTimer = setTimeout(() => {
        clickTimer = null;
        handlers.onTimeClick(ms);
      }, CLICK_DELAY_MS);
    }
  };

  // After uPlot's mouseup has painted the selection: commit zoom from the
  // drag-start scale, then clear select before React applies the new x window
  // (otherwise the same pixels remap to a slice that can sit after an event).
  const onWindowMouseUp = () => {
    const scale = dragScale;
    dragScale = null;
    const range = scale
      ? timeRangeFromSelectPx(
        u.select.left,
        u.select.width,
        u.over.clientWidth,
        scale.min,
        scale.max,
      )
      : null;
    clearSelectNow();
    if (range) handlers.onZoomRange?.(range);
  };

  const onDoubleClick = (e: MouseEvent) => {
    const at = locate(e);
    if (!at.inPlot && !at.onRuler) return;
    cancelClick();
    handlers.onResetZoom();
  };

  const onMouseMove = (e: MouseEvent) => {
    const at = locate(e);
    if (at.inRightBand) {
      setRightBand(true);
      // Keep the horizontal crosshair at the mouse Y so the y-scale is readable;
      // park the vertical line on the plot's right edge (band has no time axis).
      const top = Math.max(0, Math.min(at.over.height, e.clientY - at.over.top));
      u.setCursor({ left: at.over.width, top });
      return;
    }
    setRightBand(false);
    // uPlot tracks the cursor in the plot area itself.
    if (at.inPlot) return;
    // Over the time ruler, show the same cursor line as in the plot, pinned to
    // the plot's bottom edge.
    if (at.onRuler) u.setCursor({ left: e.clientX - at.over.left, top: at.over.height });
    else hideCursor();
  };

  const onMouseLeave = () => {
    setRightBand(false);
    hideCursor();
  };

  u.root.addEventListener('mousedown', onMouseDown);
  u.root.addEventListener('mouseup', onMouseUp);
  u.root.addEventListener('dblclick', onDoubleClick);
  u.root.addEventListener('mousemove', onMouseMove);
  u.root.addEventListener('mouseleave', onMouseLeave);
  window.addEventListener('mouseup', onWindowMouseUp);

  return () => {
    cancelClick();
    setRightBand(false);
    dragScale = null;
    u.root.removeEventListener('mousedown', onMouseDown);
    u.root.removeEventListener('mouseup', onMouseUp);
    u.root.removeEventListener('dblclick', onDoubleClick);
    u.root.removeEventListener('mousemove', onMouseMove);
    u.root.removeEventListener('mouseleave', onMouseLeave);
    window.removeEventListener('mouseup', onWindowMouseUp);
  };
}

/**
 * Pointer handling for a time axis drawn under a scrolling lane plot.
 * Clicks and double-clicks match the in-chart ruler; the cursor line is
 * drawn on the lane plot, pinned to its bottom edge.
 */
export function attachPinnedTimeAxis(
  axis: uPlot,
  plot: () => uPlot | null,
  handlers: { onTimeClick: (ms: number) => void; onResetZoom: () => void },
): () => void {
  let clickTimer: ReturnType<typeof setTimeout> | null = null;
  let down: { x: number; y: number } | null = null;

  const cancelClick = () => {
    if (clickTimer === null) return;
    clearTimeout(clickTimer);
    clickTimer = null;
  };

  const columnX = (e: MouseEvent): number | null => {
    const over = axis.over.getBoundingClientRect();
    if (e.clientX < over.left || e.clientX > over.right) return null;
    return e.clientX - over.left;
  };

  const onMouseDown = (e: MouseEvent) => {
    down = { x: e.clientX, y: e.clientY };
  };

  const onMouseUp = (e: MouseEvent) => {
    const start = down;
    down = null;
    if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) >= CLICK_SLOP) return;
    const x = columnX(e);
    if (x == null) return;
    const ms = axis.posToVal(x, 'x') * 1000;
    if (!Number.isFinite(ms)) return;
    cancelClick();
    clickTimer = setTimeout(() => {
      clickTimer = null;
      handlers.onTimeClick(ms);
    }, CLICK_DELAY_MS);
  };

  const onDoubleClick = (e: MouseEvent) => {
    if (columnX(e) == null) return;
    cancelClick();
    handlers.onResetZoom();
  };

  const onMouseMove = (e: MouseEvent) => {
    const main = plot();
    if (!main?.over) return;
    const x = columnX(e);
    if (x == null) {
      main.setCursor({ left: -10, top: -10 });
      return;
    }
    main.setCursor({ left: x, top: main.over.clientHeight });
  };

  const onMouseLeave = () => {
    const main = plot();
    if ((main?.cursor.left ?? -1) >= 0) main?.setCursor({ left: -10, top: -10 });
  };

  axis.root.addEventListener('mousedown', onMouseDown);
  axis.root.addEventListener('mouseup', onMouseUp);
  axis.root.addEventListener('dblclick', onDoubleClick);
  axis.root.addEventListener('mousemove', onMouseMove);
  axis.root.addEventListener('mouseleave', onMouseLeave);

  return () => {
    cancelClick();
    axis.root.removeEventListener('mousedown', onMouseDown);
    axis.root.removeEventListener('mouseup', onMouseUp);
    axis.root.removeEventListener('dblclick', onDoubleClick);
    axis.root.removeEventListener('mousemove', onMouseMove);
    axis.root.removeEventListener('mouseleave', onMouseLeave);
  };
}
