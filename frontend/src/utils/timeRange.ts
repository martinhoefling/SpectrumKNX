import { telegramTimeMs } from './telegramTime';

/** Default padding applied to a zero-width time range, per side (ms). */
export const DEGENERATE_RANGE_PAD_MS = 60_000;

/**
 * Widen a zero-width time range so charts get a valid x-scale.
 *
 * A single telegram (or several at the same instant) yields `min === max`,
 * which collapses uPlot's time axis and renders every tick as 00:00 (#239).
 * Pad symmetrically around the point so the axis shows real times.
 */
export function expandDegenerateRange(
  min: number,
  max: number,
  padMs: number = DEGENERATE_RANGE_PAD_MS,
): [number, number] {
  if (max > min) return [min, max];
  return [min - padMs, max + padMs];
}

/**
 * First…last telegram time in `telegrams` (unpadded).
 * Null when the list has no parseable timestamps.
 */
export function telegramTimeSpan(
  telegrams: readonly { timestamp: string }[],
): [number, number] | null {
  let min = Infinity;
  let max = -Infinity;
  for (const t of telegrams) {
    const ts = telegramTimeMs(t);
    if (Number.isNaN(ts)) continue;
    if (ts < min) min = ts;
    if (ts > max) max = ts;
  }
  if (!Number.isFinite(min) || !Number.isFinite(max)) return null;
  return [min, max];
}

/**
 * First…last telegram time in `telegrams` (padded when degenerate).
 * Null when the list has no parseable timestamps.
 */
export function bufferTimeExtent(
  telegrams: readonly { timestamp: string }[],
): [number, number] | null {
  const span = telegramTimeSpan(telegrams);
  return span ? expandDegenerateRange(span[0], span[1]) : null;
}
