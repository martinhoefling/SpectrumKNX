/**
 * Marked telegrams in the visible chart window: always drawn as slightly
 * larger dots in the mark colour, whether the global "Dots" toggle is on.
 *
 * Specs are built from the telegram list + rail marks (not only series.keys),
 * so a mark still appears when that telegram was omitted from the numeric
 * matrix (e.g. null value) but sits in the TimeBrush overview.
 */

import uPlot from 'uplot';
import type { Telegram } from '../hooks/useWebSocket';
import { anchorKey } from './anchorKey';
import { floorDataIdx } from './chartCursor';
import { markColorFromIndex, type MarkColorIndexMap } from './markColors';
import { telegramTimeMs } from './telegramTime';

/** Colourless rail mark — same slate as `--text-dim` / overview dim grey. */
export const MARKED_DOT_FALLBACK = '#94a3b8';

/** Radius in CSS px — a bit larger than the normal telegram dots (2.5 / 4.5). */
export const MARKED_DOT_RADIUS_CSS = 4;
/** Click slop around a mark dot, matching the normal-dot hit radius. */
export const MARKED_DOT_HIT_CSS = 8;

export type MarkedDotSpec = {
  key: string;
  address: string;
  timeMs: number;
};

export function markedDotColor(
  key: string,
  markColorIndices: MarkColorIndexMap | undefined,
): string {
  return markColorFromIndex(markColorIndices?.[key]) ?? MARKED_DOT_FALLBACK;
}

export function isMarkedKey(key: string, markedKeys: ReadonlySet<string> | undefined): boolean {
  return !!markedKeys?.has(key);
}

/**
 * Compact list of rail-marked telegrams for chart overlays. One entry per
 * marked key that resolves to a telegram in `telegrams`.
 */
export function markedDotsFromTelegrams(
  telegrams: readonly Telegram[],
  markedKeys: ReadonlySet<string> | readonly string[] | undefined,
): MarkedDotSpec[] {
  if (!markedKeys) return [];
  const want = markedKeys instanceof Set ? markedKeys : new Set(markedKeys);
  if (want.size === 0) return [];
  const out: MarkedDotSpec[] = [];
  for (const t of telegrams) {
    if (!t.target_address) continue;
    const key = anchorKey(t);
    if (!want.has(key)) continue;
    const timeMs = telegramTimeMs(t);
    if (Number.isNaN(timeMs)) continue;
    out.push({ key, address: t.target_address, timeMs });
  }
  return out;
}

export function markedDotKeySet(dots: readonly MarkedDotSpec[] | undefined): Set<string> {
  const set = new Set<string>();
  if (!dots) return set;
  for (const dot of dots) set.add(dot.key);
  return set;
}

/** Rail marks plus mark-dot specs — used to hide normal dots at the same slot. */
export function mergeMarkedKeySet(
  markedKeys: readonly string[] | ReadonlySet<string> | undefined,
  markedDots: readonly MarkedDotSpec[] | undefined,
): Set<string> {
  const set = markedDotKeySet(markedDots);
  if (!markedKeys) return set;
  if (markedKeys instanceof Set) {
    for (const k of markedKeys) set.add(k);
  } else {
    for (const k of markedKeys) set.add(k);
  }
  return set;
}

export function markTimesByAddress(
  markedDots: readonly MarkedDotSpec[] | undefined,
): Map<string, number[]> {
  const m = new Map<string, number[]>();
  if (!markedDots) return m;
  for (const dot of markedDots) {
    const list = m.get(dot.address);
    if (list) list.push(dot.timeMs);
    else m.set(dot.address, [dot.timeMs]);
  }
  return m;
}

/** Prefer bucket ms for column `colIdx`; fall back to uPlot x (seconds → ms). */
export function columnTimeMsAt(
  timestampsMs: readonly number[],
  xAxisSec: readonly number[],
  colIdx: number,
): number {
  const fromBucket = timestampsMs[colIdx];
  if (fromBucket != null && Number.isFinite(fromBucket)) return fromBucket;
  return Math.round((xAxisSec[colIdx] ?? 0) * 1000);
}

/**
 * Mark times from specs plus every chart column whose `keys[i]` is rail-marked.
 * Covers event lanes when specs and matrix keys must align to hide normal dots.
 */
export function mergeMarkTimesByAddress(
  markedDots: readonly MarkedDotSpec[] | undefined,
  timestampsMs: readonly number[],
  seriesKeys: readonly (readonly (string | null)[])[],
  seriesAddresses: readonly string[],
  markedKeys: ReadonlySet<string>,
): Map<string, number[]> {
  const m = markTimesByAddress(markedDots);
  const pushTime = (addr: string, t: number) => {
    const list = m.get(addr);
    if (list) {
      if (!list.some(x => Math.abs(x - t) < 1)) list.push(t);
    } else {
      m.set(addr, [t]);
    }
  };
  forEachMarkedPoint(seriesKeys, markedKeys, (sIdx, colIdx) => {
    const addr = seriesAddresses[sIdx];
    if (!addr || colIdx >= timestampsMs.length) return;
    pushTime(addr, timestampsMs[colIdx]);
  });
  return m;
}

/** True when a mark dot paints at this column (same key, same slot, or same time on the GA). */
export function columnHidesNormalDot(
  address: string,
  colIdx: number,
  xAxisSec: readonly number[],
  timestampsMs: readonly number[],
  keyAtColumn: string | null | undefined,
  markedKeys: ReadonlySet<string>,
  markTimesByAddr: ReadonlyMap<string, readonly number[]>,
  markedDots?: readonly MarkedDotSpec[],
): boolean {
  if (keyAtColumn != null && markedKeys.has(keyAtColumn)) return true;
  const columnTimeMs = columnTimeMsAt(timestampsMs, xAxisSec, colIdx);
  if (markedDots) {
    for (const dot of markedDots) {
      if (keyAtColumn != null && dot.key === keyAtColumn) return true;
      if (dot.address !== address) continue;
      if (Math.abs(dot.timeMs - columnTimeMs) < 1) return true;
      if (floorDataIdx(xAxisSec, dot.timeMs / 1000) === colIdx) return true;
    }
  }
  const times = markTimesByAddr.get(address);
  if (!times?.length) return false;
  return times.some(t => Math.abs(t - columnTimeMs) < 1);
}

/**
 * Column indices of real receipts that are not also drawn as a mark dot.
 * The normal dot would sit on the same spot.
 */
export function unmarkedRealIndices(
  address: string,
  real: readonly boolean[],
  keys: readonly (string | null)[] | undefined,
  timestampsMs: readonly number[],
  markedKeys: ReadonlySet<string>,
  markTimesByAddr: ReadonlyMap<string, readonly number[]>,
  markedDots?: readonly MarkedDotSpec[],
  xAxisSec?: readonly number[],
): number[] {
  const xs = xAxisSec?.length === timestampsMs.length
    ? xAxisSec
    : timestampsMs.map(t => t / 1000);
  const out: number[] = [];
  for (let i = 0; i < real.length; i++) {
    if (!real[i]) continue;
    if (columnHidesNormalDot(
      address, i, xs, timestampsMs, keys?.[i], markedKeys, markTimesByAddr, markedDots,
    )) continue;
    out.push(i);
  }
  return out;
}

/**
 * Paint one filled+stroked mark dot at canvas coords (device pixels).
 */
export function paintMarkedDot(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  color: string,
  px: number,
): void {
  const r = MARKED_DOT_RADIUS_CSS * px;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fillStyle = color;
  ctx.fill();
  ctx.lineWidth = px;
  ctx.strokeStyle = 'rgba(0,0,0,0.45)';
  ctx.stroke();
}

/**
 * For each series column that has a marked telegram key, call `at` with the
 * series index and column index (only real receipts).
 */
export function forEachMarkedPoint(
  seriesKeys: readonly (readonly (string | null)[])[],
  markedKeys: ReadonlySet<string> | undefined,
  at: (sIdx: number, colIdx: number, key: string) => void,
): void {
  if (!markedKeys || markedKeys.size === 0) return;
  for (let sIdx = 0; sIdx < seriesKeys.length; sIdx++) {
    const keys = seriesKeys[sIdx];
    if (!keys) continue;
    for (let i = 0; i < keys.length; i++) {
      const key = keys[i];
      if (key != null && markedKeys.has(key)) at(sIdx, i, key);
    }
  }
}

/**
 * Draw marked dots from telegram specs (preferred). X is the mark's own time;
 * Y is the series value held at that time (or `yForSeries` for lane charts).
 */
export function drawMarkedDotsFromSpecs(
  u: uPlot,
  dots: readonly MarkedDotSpec[],
  addressToSeriesIdx: ReadonlyMap<string, number>,
  markColorIndices: MarkColorIndexMap | undefined,
  opts?: {
    skipSeries?: (sIdx: number) => boolean;
    /** Canvas-pixel y for lane charts (Timeline / EventDots). */
    yForSeries?: (sIdx: number) => number | null;
  },
): void {
  if (dots.length === 0) return;
  const { ctx } = u;
  const { left, top, width, height } = u.bbox;
  const xs = u.data[0] as number[];
  const px = uPlot.pxRatio || 1;
  const xMin = u.scales.x?.min;
  const xMax = u.scales.x?.max;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  for (const dot of dots) {
    const sIdx = addressToSeriesIdx.get(dot.address);
    if (sIdx == null || opts?.skipSeries?.(sIdx)) continue;
    const tSec = dot.timeMs / 1000;
    if (xMin != null && tSec < xMin) continue;
    if (xMax != null && tSec > xMax) continue;
    let y: number;
    if (opts?.yForSeries) {
      const yCan = opts.yForSeries(sIdx);
      if (yCan == null || !Number.isFinite(yCan)) continue;
      y = yCan;
    } else {
      const colIdx = floorDataIdx(xs, tSec);
      if (colIdx < 0) continue;
      const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
      const yVal = ys?.[colIdx];
      if (yVal == null) continue;
      y = u.valToPos(yVal, 'y', true);
    }
    const x = u.valToPos(tSec, 'x', true);
    if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
    paintMarkedDot(ctx, x, y, markedDotColor(dot.key, markColorIndices), px);
  }
  ctx.restore();
}

/**
 * The mark dot under a click in plot CSS pixels, or null. Same placement as
 * {@link drawMarkedDotsFromSpecs}, but in CSS pixels relative to the plot.
 */
export function pickMarkedDot(
  u: uPlot,
  x: number,
  y: number,
  dots: readonly MarkedDotSpec[],
  addressToSeriesIdx: ReadonlyMap<string, number>,
  opts?: {
    skipSeries?: (sIdx: number) => boolean;
    /** CSS-pixel y in the plot for lane charts. */
    yCssForSeries?: (sIdx: number) => number | null;
    hitRadius?: number;
  },
): MarkedDotSpec | null {
  if (dots.length === 0) return null;
  const hit = opts?.hitRadius ?? MARKED_DOT_HIT_CSS;
  const xs = u.data[0] as number[];
  const xMin = u.scales.x?.min;
  const xMax = u.scales.x?.max;
  let best: MarkedDotSpec | null = null;
  let bestD = Infinity;
  for (const dot of dots) {
    const sIdx = addressToSeriesIdx.get(dot.address);
    if (sIdx == null || opts?.skipSeries?.(sIdx)) continue;
    const tSec = dot.timeMs / 1000;
    if (xMin != null && tSec < xMin) continue;
    if (xMax != null && tSec > xMax) continue;
    let yCss: number | null;
    if (opts?.yCssForSeries) {
      yCss = opts.yCssForSeries(sIdx);
    } else {
      const colIdx = floorDataIdx(xs, tSec);
      if (colIdx < 0) continue;
      const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
      const yVal = ys?.[colIdx];
      if (yVal == null) continue;
      yCss = u.valToPos(yVal, 'y');
    }
    if (yCss == null || !Number.isFinite(yCss)) continue;
    const xCss = u.valToPos(tSec, 'x');
    if (!Number.isFinite(xCss)) continue;
    const d = Math.hypot(x - xCss, y - yCss);
    if (d <= hit && d < bestD) {
      best = dot;
      bestD = d;
    }
  }
  return best;
}

/** @deprecated Prefer {@link drawMarkedDotsFromSpecs} — kept for series.keys tests. */
export function drawMarkedDotsOnPlot(
  u: uPlot,
  seriesKeys: readonly (readonly (string | null)[])[],
  markedKeys: ReadonlySet<string> | undefined,
  markColorIndices: MarkColorIndexMap | undefined,
  skipSeries?: (sIdx: number) => boolean,
): void {
  if (!markedKeys || markedKeys.size === 0) return;
  const { ctx } = u;
  const { left, top, width, height } = u.bbox;
  const xs = u.data[0] as number[];
  const px = uPlot.pxRatio || 1;
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, width, height);
  ctx.clip();
  forEachMarkedPoint(seriesKeys, markedKeys, (sIdx, colIdx, key) => {
    if (skipSeries?.(sIdx)) return;
    const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
    const yVal = ys?.[colIdx];
    if (yVal == null) return;
    const x = u.valToPos(xs[colIdx]!, 'x', true);
    const y = u.valToPos(yVal, 'y', true);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < left || x > left + width || y < top || y > top + height) return;
    paintMarkedDot(ctx, x, y, markedDotColor(key, markColorIndices), px);
  });
  ctx.restore();
}

export type MarkedHoverCursorHideArgs = {
  seriesUiCount: number;
  addressAt: (sIdx: number) => string;
  keysAt: (sIdx: number) => readonly (string | null)[] | undefined;
  timestampsMs: readonly number[];
  markedKeys: ReadonlySet<string>;
  markTimesByAddr: ReadonlyMap<string, readonly number[]>;
  markedDots?: readonly MarkedDotSpec[];
};

/**
 * uPlot paints HTML hover points on each series at the cursor column. Hide those
 * when a mark dot replaces the normal event dot at the same slot.
 */
export function syncMarkedHoverCursorPoints(
  u: uPlot,
  args: MarkedHoverCursorHideArgs,
): void {
  const left = u.cursor?.left ?? -1;
  if (left < 0 || !u.over) return;
  const baseIdx = u.cursor?.idx;
  if (baseIdx == null || baseIdx < 0) return;
  const xs = u.data[0] as number[];
  const xVal = u.posToVal(left, 'x');
  const ptEls = u.over.querySelectorAll('.u-cursor-pt');
  if (ptEls.length === 0) return;

  for (let si = 1; si < u.series.length; si++) {
    const sIdx = si - 1;
    const pt = ptEls[si - 1] as HTMLElement | undefined;
    if (!pt) continue;
    const s = u.series[si];
    if (!s?.show || sIdx >= args.seriesUiCount) {
      pt.style.opacity = '';
      continue;
    }

    const dataIdxFn = u.cursor.dataIdx;
    let colIdx: number | null = baseIdx;
    if (dataIdxFn) {
      colIdx = dataIdxFn(u, si, baseIdx, xVal);
    } else {
      const ys = u.data[si] as (number | null)[] | undefined;
      if (ys?.[baseIdx] == null) colIdx = null;
    }

    if (colIdx == null || colIdx < 0) {
      pt.style.opacity = '';
      continue;
    }

    const hide = columnHidesNormalDot(
      args.addressAt(sIdx),
      colIdx,
      xs,
      args.timestampsMs,
      args.keysAt(sIdx)?.[colIdx],
      args.markedKeys,
      args.markTimesByAddr,
      args.markedDots,
    );
    pt.style.opacity = hide ? '0' : '';
  }
}
