/**
 * Git-diff style overview of the telegram buffer: three vertical stripes
 * under the list scrollbar. One pixel row stands for a slice of the buffer.
 * Stripes use the same washes as the row: row colour, device colour, row wash.
 * A rail-marked telegram is a full-width tick so it stays obvious in the bar.
 * Zebra is not a wash and never appears here.
 */

export interface OverviewInput {
  /** Explicit row colour, already resolved to a CSS colour. */
  markColor: string | null;
  /** Device colour for the source cell. */
  sourceColor: string | null;
  /** Group-address colour. A row colour is passed separately as `markColor`. */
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
  /** Rail mark: solid colour, painted full-width. Empty when the row is unmarked. */
  mark: string | null;
  /** Device wash, or the row wash when the device has none. */
  source: string | null;
  /** Row wash: selection, context, or the row/address colour wash. Never zebra. */
  wash: string | null;
}

export interface OverviewColumns {
  mark: (string | null)[];
  source: (string | null)[];
  wash: (string | null)[];
}

export interface OverviewPainter {
  fillStyle: string | CanvasGradient | CanvasPattern;
  clearRect(x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
}

const EMPTY_SAMPLE = (): OverviewSample => ({ mark: null, source: null, wash: null });

/**
 * Stronger mixes than the telegram row. The bar is only a few pixels wide, so
 * the row's 9 % wash would vanish. Still a wash: a rail mark is the solid tick.
 */
const colorWash = (color: string) => `color-mix(in srgb, ${color} 55%, transparent)`;
const selectionWash = (accent: string, latest: boolean) =>
  `color-mix(in srgb, ${accent} ${latest ? 80 : 55}%, transparent)`;
const contextWashOf = (warning: string, dimmed: boolean) =>
  `color-mix(in srgb, ${warning} ${dimmed ? 35 : 60}%, transparent)`;

/**
 * One buffer row → the three stripe colours.
 * Rail mark: solid colour (or the theme dim colour), painted full-width later.
 * Device: its wash, or the row wash when the device has none.
 * Row wash: selection, context, or the row/address colour wash.
 */
export function overviewSample(row: OverviewInput, theme: OverviewTheme, out: OverviewSample): void {
  out.mark = row.marked ? (row.markColor ?? theme.dim) : null;
  const tint = row.markColor || row.targetColor;
  out.wash = row.selected
    ? selectionWash(theme.accent, !!row.latest)
    : row.context
      ? contextWashOf(theme.warning, !!row.contextDimmed)
      : (tint ? colorWash(tint) : null);
  out.source = row.sourceColor ? colorWash(row.sourceColor) : out.wash;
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
  const mark = new Array<string | null>(height).fill(null);
  const source = new Array<string | null>(height).fill(null);
  const wash = new Array<string | null>(height).fill(null);
  if (count <= 0 || height <= 0) return { mark, source, wash };
  const scratch = EMPTY_SAMPLE();
  for (let i = 0; i < count; i++) {
    sampleAt(i, scratch);
    const y0 = Math.floor((i * height) / count);
    const y1 = Math.min(height, Math.max(y0 + 1, Math.floor(((i + 1) * height) / count)));
    for (let y = y0; y < y1; y++) {
      if (scratch.mark && mark[y] == null) mark[y] = scratch.mark;
      if (scratch.source && source[y] == null) source[y] = scratch.source;
      if (scratch.wash && wash[y] == null) wash[y] = scratch.wash;
    }
  }
  return { mark, source, wash };
}

/**
 * Paint the overview. A rail mark is a full-width tick so it stays obvious;
 * everything else is the three stripes left to right: mark, source, row wash.
 */
export function paintOverviewColumns(
  ctx: OverviewPainter,
  width: number,
  height: number,
  columns: OverviewColumns,
): void {
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;
  const stripes = [columns.mark, columns.source, columns.wash];
  const base = Math.floor(width / 3);
  let extra = width - base * 3;
  const xs = [0, 0, 0];
  const ws = [0, 0, 0];
  let x = 0;
  for (let s = 0; s < 3; s++) {
    const w = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    xs[s] = x;
    ws[s] = w;
    x += w;
  }
  const n = Math.min(height, columns.mark.length, columns.source.length, columns.wash.length);
  for (let y = 0; y < n; y++) {
    const mark = columns.mark[y];
    if (mark) {
      ctx.fillStyle = mark;
      ctx.fillRect(0, y, width, 1);
      continue;
    }
    for (let s = 1; s < 3; s++) {
      const color = stripes[s][y];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(xs[s], y, ws[s], 1);
    }
  }
}

/**
 * Same stripe semantics as `paintOverviewColumns`, rotated for a time axis:
 * columns.length maps left→right (time), the three stripes stack top→bottom
 * (mark / source / wash). A rail mark is a full-height tick.
 */
export function paintOverviewHorizontal(
  ctx: OverviewPainter,
  width: number,
  height: number,
  columns: OverviewColumns,
): void {
  ctx.clearRect(0, 0, width, height);
  if (width <= 0 || height <= 0) return;
  const stripes = [columns.mark, columns.source, columns.wash];
  const base = Math.floor(height / 3);
  let extra = height - base * 3;
  const ys = [0, 0, 0];
  const hs = [0, 0, 0];
  let y = 0;
  for (let s = 0; s < 3; s++) {
    const h = base + (extra > 0 ? 1 : 0);
    if (extra > 0) extra -= 1;
    ys[s] = y;
    hs[s] = h;
    y += h;
  }
  const n = Math.min(width, columns.mark.length, columns.source.length, columns.wash.length);
  for (let x = 0; x < n; x++) {
    const mark = columns.mark[x];
    if (mark) {
      ctx.fillStyle = mark;
      ctx.fillRect(x, 0, 1, height);
      continue;
    }
    for (let s = 1; s < 3; s++) {
      const color = stripes[s][x];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, ys[s], 1, hs[s]);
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
  const mark = new Array<string | null>(width).fill(null);
  const source = new Array<string | null>(width).fill(null);
  const wash = new Array<string | null>(width).fill(null);
  if (count <= 0 || width <= 0) return { mark, source, wash };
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
    if (scratch.mark && mark[x] == null) mark[x] = scratch.mark;
    if (scratch.source && source[x] == null) source[x] = scratch.source;
    if (scratch.wash && wash[x] == null) wash[x] = scratch.wash;
  }
  return { mark, source, wash };
}
