/**
 * Limit how much of a full telegram buffer the chart matrices see: zoom window
 * (+ pad) and a cap on shared x-columns. Keeps visu responsive at large limits.
 */

import type { Telegram } from '../hooks/useWebSocket';
import { telegramTimeMs } from './telegramTime';

/** Soft cap on uPlot x-columns per bucket (~2× a wide plot). */
export const MAX_CHART_COLUMNS = 2500;

/**
 * Time window for chart matrices: the zoom selection (or the full buffer),
 * expanded by `padFraction` of its span, clipped to the buffer.
 */
export function chartPlotWindow(
  zoom: [number, number] | null | undefined,
  bufferSpan: [number, number] | null,
  padFraction = 0.08,
): [number, number] | null {
  if (!bufferSpan) return null;
  const [b0, b1] = bufferSpan;
  const useZoom = zoom != null && zoom[1] > zoom[0];
  const z0 = useZoom ? zoom[0] : b0;
  const z1 = useZoom ? zoom[1] : b1;
  const span = Math.max(1, z1 - z0);
  const pad = span * padFraction;
  return [Math.max(b0, z0 - pad), Math.min(b1, z1 + pad)];
}

/**
 * Telegrams on plotted GAs inside `[startMs, endMs]` (inclusive).
 * Order preserved (typically newest-first from the live buffer).
 */
export function telegramsForChartMatrix(
  telegrams: readonly Telegram[],
  selectedTargets: readonly string[],
  window: [number, number] | null,
): Telegram[] {
  if (selectedTargets.length === 0 || telegrams.length === 0) return [];
  const sel = new Set(selectedTargets);
  const start = window?.[0] ?? -Infinity;
  const end = window?.[1] ?? Infinity;
  const out: Telegram[] = [];
  for (const t of telegrams) {
    if (!t.target_address || !sel.has(t.target_address)) continue;
    const ts = telegramTimeMs(t);
    if (Number.isNaN(ts) || ts < start || ts > end) continue;
    out.push(t);
  }
  return out;
}

/**
 * Keep endpoints and evenly spaced samples from a sorted ascending timestamp
 * list. Drops duplicates introduced by rounding.
 */
export function thinSortedTimestamps(
  times: readonly number[],
  maxPoints: number,
): number[] {
  if (maxPoints < 2 || times.length <= maxPoints) {
    return times.length === 0 ? [] : times.slice();
  }
  const out: number[] = [];
  let last = NaN;
  const lastIdx = times.length - 1;
  for (let i = 0; i < maxPoints; i++) {
    const idx = Math.round((i * lastIdx) / (maxPoints - 1));
    const t = times[idx]!;
    if (t !== last) {
      out.push(t);
      last = t;
    }
  }
  return out;
}

/** Pace chart rebuilds more when the buffer is large. */
export function chartPaceMs(telegramCount: number): number {
  if (telegramCount > 50_000) return 700;
  if (telegramCount > 20_000) return 500;
  if (telegramCount > 8_000) return 400;
  return 300;
}
