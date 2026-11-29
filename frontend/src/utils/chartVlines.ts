/**
 * Thin event x-positions so vertical guides stay readable at the current zoom.
 * Keeps the leftmost of each cluster; as the user zooms in, gaps grow and more
 * lines reappear. `minGapPx` is in the same space as `xs` (uPlot canvas px).
 */
export function thinVlineXs(xs: readonly number[], minGapPx: number): number[] {
  if (xs.length === 0) return [];
  const gap = Math.max(0, minGapPx);
  const sorted = [...xs].sort((a, b) => a - b);
  const out: number[] = [];
  let last = -Infinity;
  for (const x of sorted) {
    if (!(x - last >= gap)) continue;
    out.push(x);
    last = x;
  }
  return out;
}

/**
 * Keep only x positions inside the plot bbox (device pixels), then thin.
 * Out-of-range timestamps still map via valToPos outside the grid when the
 * TimeBrush zooms in — those must not be drawn or steal density slots.
 */
export function thinPlotVlineXs(
  xs: readonly number[],
  left: number,
  right: number,
  minGapPx: number,
): number[] {
  return thinVlineXs(
    xs.filter((x) => x >= left && x <= right),
    minGapPx,
  );
}

/** Default minimum gap between full-height event guides (CSS px → × device ratio). */
export const VLINE_MIN_GAP_CSS = 10;
