/**
 * Limit how much of a full telegram buffer the chart matrices see: plotted GAs
 * and a cap on shared x-columns. Keeps visu responsive at large limits.
 */

import type { Telegram } from '../hooks/useWebSocket';
import { telegramTimeMs } from './telegramTime';
import { edgeMembers, findListEdge, readListEdge } from './listEdge';

/** Cap on shared x-columns per bucket. A longer interval is enveloped to this, so paint stays bounded. */
export const MAX_CHART_COLUMNS = 960;

/**
 * Telegrams on plotted GAs inside `[startMs, endMs]` (inclusive).
 * Order preserved (typically newest-first from the live buffer).
 */
const EMPTY_MATRIX: Telegram[] = [];

function inChartMatrix(
  t: Telegram,
  selected: ReadonlySet<string>,
  start: number,
  end: number,
): boolean {
  if (!t.target_address || !selected.has(t.target_address)) return false;
  // Visualizer passes a null window (full buffer) — skip the time parse.
  if (start === -Infinity && end === Infinity) return true;
  const ts = telegramTimeMs(t);
  return !Number.isNaN(ts) && ts >= start && ts <= end;
}

export function telegramsForChartMatrix(
  telegrams: readonly Telegram[],
  selectedTargets: readonly string[],
  window: [number, number] | null,
): Telegram[] {
  if (selectedTargets.length === 0 || telegrams.length === 0) return EMPTY_MATRIX;
  const sel = new Set(selectedTargets);
  const start = window?.[0] ?? -Infinity;
  const end = window?.[1] ?? Infinity;
  const out: Telegram[] = [];
  for (const t of telegrams) {
    if (inChartMatrix(t, sel, start, end)) out.push(t);
  }
  return out.length === 0 ? EMPTY_MATRIX : out;
}

export interface ChartMatrixHold {
  source: readonly Telegram[];
  targets: readonly string[];
  window: [number, number] | null;
  rows: Telegram[];
}

function sameTargets(a: readonly string[], b: readonly string[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

function sameWindow(a: [number, number] | null, b: [number, number] | null): boolean {
  if (a === b) return true;
  if (a == null || b == null) return false;
  return a[0] === b[0] && a[1] === b[1];
}

/**
 * {@link telegramsForChartMatrix}, but the previous rows stay the same array
 * when the plotted telegrams are still the same objects. A busy bus that only
 * adds other group addresses then does not rebuild the series.
 *
 * Newest-first live edits (prepend + tail drop) reuse or patch via the list
 * edge so a full O(n) plotted scan is not needed on every paced frame.
 */
export function stableChartMatrix(
  telegrams: readonly Telegram[],
  selectedTargets: readonly string[],
  window: [number, number] | null,
  previous: ChartMatrixHold | null,
): Telegram[] {
  if (selectedTargets.length === 0 || telegrams.length === 0) return EMPTY_MATRIX;
  const start = window?.[0] ?? -Infinity;
  const end = window?.[1] ?? Infinity;
  if (
    previous
    && sameTargets(previous.targets, selectedTargets)
    && sameWindow(previous.window, window)
  ) {
    const edged = matrixFromListEdge(telegrams, previous, selectedTargets, start, end);
    if (edged !== undefined) return edged;
    if (samePlotted(previous.source, telegrams, selectedTargets, start, end)) {
      return previous.rows;
    }
  }
  return telegramsForChartMatrix(telegrams, selectedTargets, window);
}

/**
 * Newest-first prepend (+ optional tail drop). Returns `undefined` when the
 * edit is not that shape so the caller can fall back to a full scan.
 */
function matrixFromListEdge(
  telegrams: readonly Telegram[],
  previous: ChartMatrixHold,
  selectedTargets: readonly string[],
  start: number,
  end: number,
): Telegram[] | undefined {
  const tagged = readListEdge(telegrams);
  const edge = tagged && tagged.prev === previous.source
    ? tagged
    : findListEdge(telegrams, previous.source);
  // Live buffers tag prevFrom=0 (copy starts at the previous head).
  if (!edge || edge.prevFrom !== 0) return undefined;

  const sel = new Set(selectedTargets);
  const { added, removed } = edgeMembers(telegrams, edge);

  let plottedTouched = false;
  for (const t of added) {
    if (inChartMatrix(t, sel, start, end)) {
      plottedTouched = true;
      break;
    }
  }
  if (!plottedTouched) {
    for (const t of removed) {
      if (inChartMatrix(t, sel, start, end)) {
        plottedTouched = true;
        break;
      }
    }
  }
  if (!plottedTouched) return previous.rows;

  const head: Telegram[] = [];
  for (let i = 0; i < edge.dest; i++) {
    const t = telegrams[i]!;
    if (inChartMatrix(t, sel, start, end)) head.push(t);
  }
  const removedSet = removed.length > 0 ? new Set(removed) : null;
  const kept = removedSet
    ? previous.rows.filter(t => !removedSet.has(t))
    : previous.rows;
  const tail: Telegram[] = [];
  for (let i = edge.dest + edge.keep; i < telegrams.length; i++) {
    const t = telegrams[i]!;
    if (inChartMatrix(t, sel, start, end)) tail.push(t);
  }
  if (head.length === 0 && tail.length === 0 && kept.length === 0) return EMPTY_MATRIX;
  if (head.length === 0 && tail.length === 0 && kept === previous.rows) return previous.rows;
  return head.length === 0 && tail.length === 0 ? kept : head.concat(kept, tail);
}

function samePlotted(
  prev: readonly Telegram[],
  next: readonly Telegram[],
  selectedTargets: readonly string[],
  start: number,
  end: number,
): boolean {
  const sel = new Set(selectedTargets);
  const step = (list: readonly Telegram[], from: number) => {
    let k = from;
    while (k < list.length && !inChartMatrix(list[k]!, sel, start, end)) k++;
    return k;
  };
  let i = 0;
  let j = 0;
  while (true) {
    i = step(prev, i);
    j = step(next, j);
    const iDone = i >= prev.length;
    const jDone = j >= next.length;
    if (iDone && jDone) return true;
    if (iDone || jDone || prev[i] !== next[j]) return false;
    i += 1;
    j += 1;
  }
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
  if (telegramCount > 80_000) return 900;
  if (telegramCount > 50_000) return 700;
  if (telegramCount > 20_000) return 500;
  if (telegramCount > 8_000) return 400;
  return 300;
}
