/**
 * Git-diff style overview of the telegram buffer: four vertical stripes
 * under the list scrollbar. One pixel row stands for a slice of the buffer.
 * Stripes (left→right): mark, row colour, device (PA) wash, GA cell wash.
 * The GA stripe matches the target cell: own GA colour when set, otherwise the
 * row wash (selection / context / row colour). PA without its own colour
 * mirrors that same wash. Zebra is not a wash and never appears here.
 */

export interface OverviewInput {
  /** Explicit row colour, already resolved to a CSS colour. */
  markColor: string | null;
  /** Device colour for the source / PA cell. */
  sourceColor: string | null;
  /** Group-address colour for the target / GA cell. */
  targetColor: string | null;
  marked: boolean;
  selected: boolean;
  /** The selected row that is the latest one — stronger selection wash. */
  latest?: boolean;
  /** Unfiltered Time-Delta context row (not a selection). */
  context: boolean;
  /** Quieter wash: this context comes from the side-panel window. */
  contextDimmed?: boolean;
}

export interface OverviewTheme {
  accent: string;
  warning: string;
  dim: string;
}

export interface OverviewSample {
  /** Mark stripe: solid palette / dim colour (undimmed). Empty when unmarked. */
  mark: string | null;
  /** Row-colour stripe: same wash strength as PA / GA cell stripes. */
  rowColor: string | null;
  /** PA / device wash, or the GA-stripe wash when the device has none. */
  source: string | null;
  /** GA cell wash: own GA colour, else row wash (selection / context / row colour). Never zebra. */
  wash: string | null;
}

export interface OverviewColumns {
  mark: (string | null)[];
  rowColor: (string | null)[];
  source: (string | null)[];
  wash: (string | null)[];
}

export interface OverviewPainter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
}

const STRIPE_COUNT = 4;

const EMPTY_SAMPLE = (): OverviewSample => ({
  mark: null, rowColor: null, source: null, wash: null,
});

/**
 * Stronger mixes than the telegram row. The bar is only a few pixels wide, so
 * the row's 9 % wash would vanish. Row colour, PA and GA share this strength.
 */
const colorWash = (color: string) => `color-mix(in srgb, ${color} 55%, transparent)`;
const selectionWash = (accent: string, latest: boolean) =>
  `color-mix(in srgb, ${accent} ${latest ? 80 : 55}%, transparent)`;
const contextWashOf = (warning: string, dimmed: boolean) =>
  `color-mix(in srgb, ${warning} ${dimmed ? 35 : 60}%, transparent)`;
/**
 * One buffer row → the four stripe colours.
 * Mark: undimmed palette colour (else dim grey) — same strength as the rail swatch.
 * Row colour / PA / GA: the same overview wash strength.
 * Device: its wash, or the GA-stripe wash when the device has none.
 * GA stripe: own GA colour when set (covers row wash, like the target cell);
 * otherwise the row wash — selection, context, or row colour — never zebra.
 */
export function overviewSample(row: OverviewInput, theme: OverviewTheme, out: OverviewSample): void {
  if (row.marked) {
    out.mark = row.markColor ?? theme.dim;
  } else {
    out.mark = null;
  }
  out.rowColor = row.markColor ? colorWash(row.markColor) : null;
  const rowWash = row.selected
    ? selectionWash(theme.accent, !!row.latest)
    : row.context
      ? contextWashOf(theme.warning, !!row.contextDimmed)
      : (row.markColor ? colorWash(row.markColor) : null);
  // Same as the target cell: own GA colour covers the row wash; otherwise inherit it.
  out.wash = row.targetColor ? colorWash(row.targetColor) : rowWash;
  out.source = row.sourceColor ? colorWash(row.sourceColor) : out.wash;
}

function emptyColumns(n: number): OverviewColumns {
  return {
    mark: new Array<string | null>(n).fill(null),
    rowColor: new Array<string | null>(n).fill(null),
    source: new Array<string | null>(n).fill(null),
    wash: new Array<string | null>(n).fill(null),
  };
}

function writeSample(columns: OverviewColumns, i: number, scratch: OverviewSample): void {
  if (scratch.mark && columns.mark[i] == null) columns.mark[i] = scratch.mark;
  if (scratch.rowColor && columns.rowColor[i] == null) columns.rowColor[i] = scratch.rowColor;
  if (scratch.source && columns.source[i] == null) columns.source[i] = scratch.source;
  if (scratch.wash && columns.wash[i] == null) columns.wash[i] = scratch.wash;
}

/**
 * Fold `count` rows into `height` pixel rows. A row stretches when the bar is
 * taller than the buffer; several rows share a pixel otherwise, and the first
 * colour in that pixel wins so a sparse mark is not dropped.
 */
export function bucketOverview(
  count: number,
  height: number,
  sampleAt: (index: number, out: OverviewSample) => void,
): OverviewColumns {
  const columns = emptyColumns(height);
  if (count <= 0 || height <= 0) return columns;
  const scratch = EMPTY_SAMPLE();
  for (let i = 0; i < count; i++) {
    sampleAt(i, scratch);
    const y0 = Math.floor((i * height) / count);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor(((i + 1) * height) / count)));
    for (let y = y0; y < y1; y++) writeSample(columns, y, scratch);
  }
  return columns;
}

/** Split `size` into `STRIPE_COUNT` stripe sizes (extras go to the first stripes). */
function stripeSizes(size: number): number[] {
  const base = Math.floor(size / STRIPE_COUNT);
  let extra = size - base * STRIPE_COUNT;
  const out = new Array<number>(STRIPE_COUNT);
  for (let s = 0; s < STRIPE_COUNT; s++) {
    out[s] = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
  }
  return out;
}

/**
 * Paint the overview as four stripes left→right: mark, row colour, device, GA cell wash.
 */
export function paintOverviewColumns(
  ctx: OverviewPainter,
  width: number,
  height: number,
  columns: OverviewColumns,
): void {
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;
  const stripes = [columns.mark, columns.rowColor, columns.source, columns.wash];
  const ws = stripeSizes(width);
  const xs = new Array<number>(STRIPE_COUNT);
  let x = 0;
  for (let s = 0; s < STRIPE_COUNT; s++) {
    xs[s] = x;
    x += ws[s]!;
  }
  const n = Math.min(
    height,
    columns.mark.length,
    columns.rowColor.length,
    columns.source.length,
    columns.wash.length,
  );
  for (let y = 0; y < n; y++) {
    for (let s = 0; s < STRIPE_COUNT; s++) {
      const color = stripes[s]![y];
      if (!color || ws[s]! <= 0) continue;
      ctx.fillStyle = color;
      ctx.fillRect(xs[s]!, y, ws[s]!, 1);
    }
  }
}

/**
 * Same stripe semantics as `paintOverviewColumns`, rotated for a time axis:
 * columns.length maps left→right (time), the four stripes stack top→bottom
 * (mark / row colour / device / GA cell wash).
 */
export function paintOverviewHorizontal(
  ctx: OverviewPainter,
  width: number,
  height: number,
  columns: OverviewColumns,
): void {
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;
  const stripes = [columns.mark, columns.rowColor, columns.source, columns.wash];
  const hs = stripeSizes(height);
  const ys = new Array<number>(STRIPE_COUNT);
  let y = 0;
  for (let s = 0; s < STRIPE_COUNT; s++) {
    ys[s] = y;
    y += hs[s]!;
  }
  const n = Math.min(
    width,
    columns.mark.length,
    columns.rowColor.length,
    columns.source.length,
    columns.wash.length,
  );
  for (let x = 0; x < n; x++) {
    for (let s = 0; s < STRIPE_COUNT; s++) {
      const color = stripes[s]![x];
      if (!color || hs[s]! <= 0) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, ys[s]!, 1, hs[s]!);
    }
  }
}

/**
 * Fold timed samples into `width` pixel columns along `[minTime, maxTime]`.
 * Same first-colour-wins rule as `bucketOverview`, so a sparse mark is kept.
 */
export function bucketOverviewByTime(
  count: number,
  width: number,
  minTime: number,
  maxTime: number,
  timeAt: (index: number) => number,
  sampleAt: (index: number, out: OverviewSample) => void,
): OverviewColumns {
  const columns = emptyColumns(width);
  if (count <= 0 || width <= 0) return columns;
  const range = maxTime - minTime;
  if (range <= 0) {
    // Single instant: stretch every sample across the bar (like bucketOverview).
    return bucketOverview(count, width, sampleAt);
  }
  const scratch = EMPTY_SAMPLE();
  for (let i = 0; i < count; i++) {
    sampleAt(i, scratch);
    const t = timeAt(i);
    const x = Math.min(width - 1, Math.max(0, Math.floor(((t - minTime) / range) * width)));
    writeSample(columns, x, scratch);
  }
  return columns;
}
