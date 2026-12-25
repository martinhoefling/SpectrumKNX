import uPlot from 'uplot';
import { floorDataIdx } from './chartCursor';
import {
  MARKED_DOT_RADIUS_CSS,
  type MarkedDotSpec,
} from './chartMarkedDots';
import { eventDotRadiusCss } from './chartSeriesStyle';

/**
 * Last column with a real receipt at or before `xVal` (seconds), or -1.
 * Matches hover legend floor semantics: the event that precedes the cursor.
 */
export function precedingRealColumnIdx(
  real: readonly boolean[],
  xs: readonly number[],
  xVal: number,
): number {
  let best = -1;
  const n = Math.min(real.length, xs.length);
  for (let i = 0; i < n; i++) {
    if (xs[i]! > xVal) break;
    if (real[i]) best = i;
  }
  return best;
}

/**
 * Exact mark time (seconds) for a chart column, matching
 * {@link drawMarkedDotsFromSpecs} placement — not the matrix column time.
 */
export function markedDotTimeSecAtColumn(
  address: string,
  colIdx: number,
  xs: ArrayLike<number>,
  timestampsMs: readonly number[],
  key: string | null | undefined,
  markedDots: readonly MarkedDotSpec[],
): number | null {
  if (key != null) {
    for (const d of markedDots) {
      if (d.key === key) return d.timeMs / 1000;
    }
  }
  const colMs = timestampsMs[colIdx] ?? Math.round((xs[colIdx] ?? 0) * 1000);
  for (const d of markedDots) {
    if (d.address !== address) continue;
    if (Math.abs(d.timeMs - colMs) < 1) return d.timeMs / 1000;
    if (floorDataIdx(xs, d.timeMs / 1000) === colIdx) return d.timeMs / 1000;
  }
  return null;
}

export interface PrecedingEventHoverArgs {
  seriesCount: number;
  realAt: (sIdx: number) => readonly boolean[] | undefined;
  skipSeries?: (sIdx: number) => boolean;
  /** When false, only marked columns are highlighted (mark dots stay visible). */
  showNormalDots: boolean;
  isMarked?: (sIdx: number, colIdx: number) => boolean;
  /**
   * Canvas-pixel center of the visible dot (same coords as the drawn mark /
   * event / uPlot point). Required for the ring to stay concentric.
   */
  centerAt: (sIdx: number, colIdx: number, marked: boolean) => { x: number; y: number } | null;
  strokeOf?: (sIdx: number) => string;
  scenes?: boolean;
  colored?: (sIdx: number) => boolean;
  /**
   * Metric uPlot `points.size` is diameter 5 → radius 2.5. Lane charts use
   * {@link eventDotRadiusCss}; marked dots use {@link MARKED_DOT_RADIUS_CSS}.
   */
  metricPointRadiusCss?: number;
  /** Lane charts: size ring with eventDotRadiusCss instead of metric radius. */
  laneDots?: boolean;
}

/**
 * Ring around each series' last real event at or before the cursor, when that
 * event is in the visible x window. Marked or normal — same highlight, always
 * centered on the visible dot via {@link PrecedingEventHoverArgs.centerAt}.
 */
export function paintPrecedingEventHover(
  u: uPlot,
  ctx: CanvasRenderingContext2D,
  args: PrecedingEventHoverArgs,
): void {
  const cursorLeft = u.cursor?.left ?? -1;
  if (cursorLeft < 0 || !u.over) return;
  const xs = u.data[0] as number[] | undefined;
  if (!xs?.length) return;
  const xVal = u.posToVal(cursorLeft, 'x');
  const px = uPlot.pxRatio || 1;
  const { left, top, width, height } = u.bbox;
  const metricR = args.metricPointRadiusCss ?? 2.5;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();

  for (let sIdx = 0; sIdx < args.seriesCount; sIdx++) {
    if (args.skipSeries?.(sIdx)) continue;
    const real = args.realAt(sIdx);
    if (!real) continue;
    const col = precedingRealColumnIdx(real, xs, xVal);
    if (col < 0) continue;
    const marked = args.isMarked?.(sIdx, col) ?? false;
    if (!marked && !args.showNormalDots) continue;

    const center = args.centerAt(sIdx, col, marked);
    if (!center) continue;
    const { x, y } = center;
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    if (x < left || x > left + width || y < top || y > top + height) continue;

    const baseR = marked
      ? MARKED_DOT_RADIUS_CSS
      : args.laneDots
        ? eventDotRadiusCss(args.colored?.(sIdx) ?? false, args.scenes ?? false)
        : metricR;
    const r = baseR * px;
    const color = args.strokeOf?.(sIdx) ?? '#fff';

    // Stroke is centered on (x, y) — same origin as the filled event/mark dot.
    ctx.beginPath();
    ctx.arc(x, y, r + 2.5 * px, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 * px;
    ctx.globalAlpha = 0.95;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, r + 2.5 * px, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255,255,255,0.9)';
    ctx.lineWidth = 0.75 * px;
    ctx.globalAlpha = 1;
    ctx.stroke();
  }
  ctx.restore();
}

/** Compact key of preceding real columns per series (for redraw-on-change). */
export function precedingEventHoverKey(
  u: uPlot,
  seriesCount: number,
  realAt: (sIdx: number) => readonly boolean[] | undefined,
  skipSeries?: (sIdx: number) => boolean,
): string {
  const cursorLeft = u.cursor?.left ?? -1;
  if (cursorLeft < 0) return '';
  const xs = u.data[0] as number[] | undefined;
  if (!xs?.length) return '';
  const xVal = u.posToVal(cursorLeft, 'x');
  const parts: string[] = [];
  for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
    if (skipSeries?.(sIdx)) continue;
    const real = realAt(sIdx);
    if (!real) continue;
    const col = precedingRealColumnIdx(real, xs, xVal);
    if (col >= 0) parts.push(`${sIdx}:${col}`);
  }
  return parts.join('|');
}
