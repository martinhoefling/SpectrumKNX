export interface PeakRate {
  /** Telegrams seen inside the chosen window. */
  count: number;
  /** Index (into the input) of the earliest telegram of that window. */
  startIdx: number;
}

export interface PeakAndTrough {
  peak: PeakRate;
  trough: PeakRate;
}

/** One minute — QI Δt column rate figures. */
export const RATE_WINDOW_MINUTE_MS = 60_000;

/**
 * Time-order index accessor: ascending / descending inputs skip a sort;
 * otherwise indices are sorted by timestamp.
 */
function timeOrder(timesMs: number[]): ((k: number) => number) | null {
  const n = timesMs.length;
  if (n === 0) return null;
  let asc = true, desc = true;
  for (let i = 1; i < n && (asc || desc); i++) {
    if (timesMs[i] < timesMs[i - 1]) asc = false;
    if (timesMs[i] > timesMs[i - 1]) desc = false;
  }
  if (asc) return k => k;
  if (desc) return k => n - 1 - k;
  const sorted = Array.from({ length: n }, (_, i) => i).sort((a, b) => timesMs[a] - timesMs[b]);
  return k => sorted[k];
}

/**
 * Busiest window in a list of telegram times (#441): the largest number of
 * telegrams falling within `windowMs` of each other, and where that burst
 * starts. Input order is arbitrary — the table may be sorted by any column —
 * but the common time-sorted cases skip the sort. Ties keep the earliest burst.
 */
export function peakRate(timesMs: number[], windowMs = 1000): PeakRate | null {
  return peakAndTroughRate(timesMs, windowMs)?.peak ?? null;
}

/**
 * Quietest window dual of {@link peakRate}: fewest telegrams in any
 * half-open `[t, t + windowMs)` that starts on a telegram and ends at or
 * before the last one. A window that runs past the last telegram is dropped:
 * it looks empty only because the series ended. When no window fits, the
 * trough is the whole series. Ties keep the earliest start. (A backward min
 * would falsely treat every cluster’s first telegram as a trough of one.)
 */
export function troughRate(timesMs: number[], windowMs = 1000): PeakRate | null {
  return peakAndTroughRate(timesMs, windowMs)?.trough ?? null;
}

/**
 * Peak and trough for one window size with a single time-order pass — QI
 * computes both every refresh, so sharing the sort/scan matters at buffer size.
 */
export function peakAndTroughRate(timesMs: number[], windowMs = 1000): PeakAndTrough | null {
  const n = timesMs.length;
  const order = timeOrder(timesMs);
  if (!order) return null;

  let peakBest = 0, peakStart = 0, peakLo = 0;
  for (let hi = 0; hi < n; hi++) {
    const t = timesMs[order(hi)];
    while (t - timesMs[order(peakLo)] >= windowMs) peakLo++;
    if (hi - peakLo + 1 > peakBest) {
      peakBest = hi - peakLo + 1;
      peakStart = peakLo;
    }
  }

  const lastT = timesMs[order(n - 1)];
  let troughBest = Infinity, troughStart = 0, troughHi = 0;
  let sawFull = false;
  for (let lo = 0; lo < n; lo++) {
    const t0 = timesMs[order(lo)];
    // Later starts end even further past the last telegram.
    if (t0 + windowMs > lastT) break;
    sawFull = true;
    if (troughHi < lo) troughHi = lo;
    while (troughHi < n && timesMs[order(troughHi)] - t0 < windowMs) troughHi++;
    const count = troughHi - lo;
    if (count < troughBest) {
      troughBest = count;
      troughStart = lo;
    }
  }
  // The series is shorter than one window, so the trough is the series.
  if (!sawFull) {
    troughBest = n;
    troughStart = 0;
  }

  return {
    peak: { count: peakBest, startIdx: order(peakStart) },
    trough: { count: troughBest, startIdx: order(troughStart) },
  };
}
