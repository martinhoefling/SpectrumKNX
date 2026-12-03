/**
 * Index of the last x-value at or before `val` (i.e. the preceding data
 * point), or -1 if `val` is before every point. Used for hover legends: since
 * series data holds each value forward until its next telegram (#... ),
 * uPlot's own nearest-neighbor `cursor.idx` can round up to a future point
 * when the cursor sits closer to it — showing a value that hasn't happened
 * yet at the hovered time. This always resolves to the preceding telegram
 * instead (#391).
 */
export function floorDataIdx(xs: readonly number[], val: number): number {
  if (xs.length === 0 || xs[0] > val) return -1;
  let lo = 0;
  let hi = xs.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (xs[mid] <= val) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/**
 * Index of the x-value closest to `val`, or -1 for an empty array. A tie goes
 * to the earlier point. Used to find the telegram dot under a click, where
 * the nearest point is wanted, unlike the hover legend above.
 */
export function nearestDataIdx(xs: readonly number[], val: number): number {
  if (xs.length === 0) return -1;
  const before = floorDataIdx(xs, val);
  if (before < 0) return 0;
  if (before === xs.length - 1) return before;
  return val - xs[before] <= xs[before + 1] - val ? before : before + 1;
}

/**
 * uPlot `cursor.dataIdx`: map the hover column to the last sample at or before
 * the cursor time (same rule as {@link floorDataIdx}), so `.u-cursor-pt` dots
 * and series value lookups do not snap forward to a nearer future telegram.
 * Returns null when that series has no value at the floored column.
 */
export function cursorFloorDataIdx(
  u: { data: ArrayLike<ArrayLike<number | null | undefined> | undefined> },
  seriesIdx: number,
  _closestIdx: number | null,
  xValue: number,
): number | null {
  const xs = u.data[0] as readonly number[] | undefined;
  if (!xs) return null;
  const idx = floorDataIdx(xs, xValue);
  if (idx < 0) return null;
  if (seriesIdx === 0) return idx;
  const ys = u.data[seriesIdx] as ArrayLike<number | null | undefined> | undefined;
  return ys?.[idx] == null ? null : idx;
}
