import uPlot from 'uplot';
import { CHART_SERIES_WIDTH_CSS } from './chartSeriesStyle';

export interface HoldToEdgeSeriesStyle {
  /** Canvas stroke style (CSS colour). */
  stroke: string;
  /** Line width in CSS px (multiplied by `uPlot.pxRatio` when painting). */
  widthCss: number;
  /** When false, the series is skipped. Defaults to true. */
  show?: boolean;
}

/**
 * Value drawn at `cursorX` (seconds).
 *
 * Before the last in-scale sample this is the stepped floor, or the linear
 * interpolation when `stepped` is false. From that sample out to the scale's
 * right edge — the hold stroked past the last point, including the value
 * band — it is that sample's value.
 */
export function seriesValueAtCursorX(
  xs: ArrayLike<number>,
  ys: ArrayLike<number | null | undefined>,
  cursorX: number,
  xMin: number,
  xMax: number,
  stepped: boolean,
): number | null {
  let lastIdx = -1;
  let lastVal: number | null = null;
  for (let i = 0; i < xs.length; i++) {
    if (xs[i]! > xMax) break;
    const v = ys[i];
    if (v == null || !Number.isFinite(v)) continue;
    lastIdx = i;
    lastVal = v;
  }
  if (lastVal == null || lastIdx < 0) return null;
  // Hold from the last in-scale sample to the right edge (and the band beyond).
  if (xs[lastIdx]! < xMin || cursorX >= xs[lastIdx]!) return lastVal;

  let floor = -1;
  for (let i = 0; i <= lastIdx; i++) {
    if (xs[i]! <= cursorX) floor = i;
    else break;
  }
  if (floor < 0) return null;
  const y0 = ys[floor];
  if (y0 == null || !Number.isFinite(y0)) return null;
  if (stepped || floor >= lastIdx) return y0;
  const x0 = xs[floor]!;
  const x1 = xs[floor + 1]!;
  const y1 = ys[floor + 1];
  if (y1 == null || !Number.isFinite(y1) || !(x1 > x0)) return y0;
  const t = Math.min(1, Math.max(0, (cursorX - x0) / (x1 - x0)));
  return y0 + (y1 - y0) * t;
}

/** Canvas position where a series' hold stroke starts (last in-scale sample). */
export function scaleHoldStart(
  u: uPlot,
  ys: ArrayLike<number | null | undefined>,
): { x: number; y: number } | null {
  const xs = u.data[0] as ArrayLike<number> | undefined;
  const xMax = u.scales?.x?.max;
  const xMin = u.scales?.x?.min;
  if (!xs || xMax == null || xMin == null) return null;
  let lastIdx = -1;
  let lastVal: number | null = null;
  for (let i = 0; i < xs.length; i++) {
    if (xs[i]! > xMax) break;
    const v = ys[i];
    if (v == null || !Number.isFinite(v)) continue;
    lastIdx = i;
    lastVal = v;
  }
  if (lastVal == null) return null;
  const y = u.valToPos(lastVal, 'y', true);
  if (!Number.isFinite(y)) return null;
  const { left } = u.bbox;
  const x = lastIdx >= 0 && xs[lastIdx]! >= xMin
    ? u.valToPos(xs[lastIdx]!, 'x', true)
    : left;
  if (!Number.isFinite(x)) return null;
  return { x, y };
}

/**
 * Paint a horizontal hold from each series' last in-scale sample to the plot's
 * physical right edge (`bbox.left + bbox.width`).
 *
 * Same robustness as TimelineChart's bar fill: the x-scale can follow wall-clock
 * now via `setScale` without appending a synthetic data point on every tick.
 * Samples past `scales.x.max` are ignored so a zoomed-in right edge still holds
 * the value at the brush handle.
 */
export function paintHoldToPlotRightEdge(
  u: uPlot,
  styles: readonly HoldToEdgeSeriesStyle[],
): void {
  const xs = u.data[0] as number[] | undefined;
  if (!xs?.length) return;
  if (u.scales?.x?.max == null || u.scales?.x?.min == null) return;

  const { ctx } = u;
  const { left, top, width, height } = u.bbox;
  if (width <= 0 || height <= 0) return;
  const right = left + width;
  const px = uPlot.pxRatio || 1;

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  for (let sIdx = 0; sIdx < styles.length; sIdx++) {
    const style = styles[sIdx];
    if (!style || style.show === false) continue;
    const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
    if (!ys) continue;

    const hold = scaleHoldStart(u, ys);
    if (!hold) continue;
    const { x: xStart, y } = hold;
    if (right - xStart < 0.5 * px) continue;

    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = Math.max(px, (style.widthCss || CHART_SERIES_WIDTH_CSS) * px);
    ctx.beginPath();
    ctx.moveTo(xStart, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  ctx.restore();
}
