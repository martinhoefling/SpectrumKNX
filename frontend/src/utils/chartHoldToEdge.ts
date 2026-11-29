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
  const xScale = u.scales.x;
  const xMax = xScale?.max;
  const xMin = xScale?.min;
  if (xMax == null || xMin == null) return;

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

    let lastIdx = -1;
    let lastVal: number | null = null;
    for (let i = 0; i < xs.length; i++) {
      if (xs[i] > xMax) break;
      const v = ys[i];
      if (v == null || !Number.isFinite(v)) continue;
      lastIdx = i;
      lastVal = v;
    }
    if (lastVal == null) continue;

    const y = u.valToPos(lastVal, 'y', true);
    if (!Number.isFinite(y)) continue;

    // In-window sample → from that x; prior-only hold → from the left edge.
    const xStart = lastIdx >= 0 && xs[lastIdx] >= xMin
      ? u.valToPos(xs[lastIdx], 'x', true)
      : left;
    if (!Number.isFinite(xStart) || right - xStart < 0.5 * px) continue;

    ctx.strokeStyle = style.stroke;
    ctx.lineWidth = Math.max(px, (style.widthCss || CHART_SERIES_WIDTH_CSS) * px);
    ctx.beginPath();
    ctx.moveTo(xStart, y);
    ctx.lineTo(right, y);
    ctx.stroke();
  }

  ctx.restore();
}
