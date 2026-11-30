import type { ChartBucket } from '../hooks/useChartData';

// Left gutter of the visualization charts: the space before the plot area that
// holds the legend with the GA names and, in metric charts, the y-axis tick
// labels right of it.
//
// Every chart on screen must reserve the same gutter, or their time axes start
// at different horizontal positions and one instant no longer lines up down
// the page — the shared hover line appears to jump between charts. Idea ported
// from the devTabSel fork.

const MIN_AXIS = 60;
const MAX_AXIS = 220;

/** Minimum gutter of the binary timeline and events charts: room for their GA labels. */
export const LABEL_GUTTER = 150;
/** Widest label gutter; longer GA names are cut with an ellipsis (#521). */
export const MAX_LABEL_GUTTER = 280;
/** Narrowest legend of a metric chart: room for a value like "1,234.5 kWh". */
export const MIN_METRIC_LEGEND = 100;
/** What a legend row takes besides the GA name: its margins and the colour dot. */
const LEGEND_ROW_EXTRA = 40;

type Measure = (text: string) => number | null;

// Reused scratch canvas for text measurement (created lazily, once).
let measureCanvas: HTMLCanvasElement | null = null;

const measureWithFont = (font: string): Measure => text => {
  measureCanvas ??= document.createElement('canvas');
  const ctx = measureCanvas.getContext('2d');
  if (!ctx) return null;
  ctx.font = font;
  return ctx.measureText(text).width;
};

const measureTickLabel = measureWithFont('11px sans-serif'); // approximates uPlot's default axis label font
// The legend's 0.75rem GA name, measured semibold: the row nearest the cursor is emphasised.
const measureGaLabel = measureWithFont('600 12px sans-serif');

/** Width a legend needs for its longest GA name, between `min` and the widest label gutter. */
function legendWidth(series: ChartBucket['series'], min: number, measure: Measure): number {
  let widest = 0;
  for (const s of series) {
    const width = measure(s.name);
    if (width == null) return min;
    widest = Math.max(widest, width);
  }
  return Math.min(MAX_LABEL_GUTTER, Math.max(min, Math.ceil(widest) + LEGEND_ROW_EXTRA));
}

/**
 * Gutter a binary timeline or events chart needs: wide enough for its longest
 * GA name, within limits, instead of cutting names at a fixed width (#521).
 */
export function labelGutterWidth(series: ChartBucket['series'], measure: Measure = measureGaLabel): number {
  return legendWidth(series, LABEL_GUTTER, measure);
}

/** Width of a metric chart's legend, which sits left of the y-axis tick labels. */
export function metricLegendWidth(series: ChartBucket['series'], measure: Measure = measureGaLabel): number {
  return legendWidth(series, MIN_METRIC_LEGEND, measure);
}

/**
 * Room a metric chart's y-axis needs: wide enough for its largest tick label
 * instead of a fixed guess, so e.g. "30000 lx" isn't clipped (#349).
 */
export function metricAxisWidth(series: ChartBucket['series'], unit: string, measure: Measure = measureTickLabel): number {
  let maxAbs = 0;
  for (const s of series) {
    for (const v of s.data) {
      if (v != null && Math.abs(v) > maxAbs) maxAbs = Math.abs(v);
    }
  }
  const width = measure(`${Math.ceil(maxAbs).toLocaleString()} ${unit}`);
  if (width == null) return MIN_AXIS + 90;
  return Math.min(MAX_AXIS, Math.max(MIN_AXIS, Math.ceil(width) + 30));
}

/** Gutter one chart needs on its own. A metric chart's holds its legend and its tick labels side by side. */
export function gutterWidthFor(bucket: ChartBucket, measure?: Measure): number {
  return bucket.isBinary || bucket.isEvents || bucket.isScenes
    ? labelGutterWidth(bucket.series, measure)
    : metricLegendWidth(bucket.series, measure) + metricAxisWidth(bucket.series, bucket.unit, measure);
}

/**
 * The one gutter all charts currently on screen share: the widest any of them
 * needs. `measure` is injectable so this is testable without a canvas.
 */
export function sharedLeftGutter(buckets: ChartBucket[], measure?: Measure): number {
  let widest = 0;
  for (const bucket of buckets) widest = Math.max(widest, gutterWidthFor(bucket, measure));
  return widest;
}
