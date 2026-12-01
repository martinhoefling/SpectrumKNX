import { thinSortedTimestamps } from './chartPlotWindow';

/** One kept sample. Equal timestamps are already collapsed; the first one wins. */
export interface ColumnSample {
  ts: number;
  value: number;
}

interface ExtremeCandidate {
  ts: number;
  deviation: number;
  duration: number;
}

function uniqueSorted(times: Iterable<number>): number[] {
  const set = new Set<number>();
  for (const ts of times) {
    if (Number.isFinite(ts)) set.add(ts);
  }
  return [...set].sort((a, b) => a - b);
}

function underCap(times: readonly number[], maxColumns: number): number[] | null {
  if (times.length <= maxColumns) return times.slice();
  if (maxColumns < 2) return times.slice(0, Math.max(0, maxColumns));
  return null;
}

/**
 * Shared x columns for a metric or binary bucket.
 * Under the cap, every distinct time is kept. Above it, `floor(maxColumns / 3)`
 * windows cover the span. Each window edge stays. A min or max that differs
 * from the window's last value takes a remaining slot: largest deviation
 * first, then the longer hold, so a short following edge drops before a long one.
 */
export function envelopeColumnTimes(
  series: readonly (readonly ColumnSample[])[],
  anchorTimes: readonly number[],
  maxColumns: number,
  endTime: number,
): number[] {
  const all = uniqueSorted([
    ...anchorTimes,
    ...series.flatMap(points => points.map(p => p.ts)),
    endTime,
  ]);
  const fitted = underCap(all, maxColumns);
  if (fitted) return fitted;

  const windowCount = Math.max(2, Math.floor(maxColumns / 3));
  const edges = thinSortedTimestamps(all, windowCount);
  const edgeSet = new Set(edges);
  const candidates: ExtremeCandidate[] = [];

  for (const points of series) {
    if (points.length === 0) continue;
    let i = 0;
    for (let w = 0; w < edges.length; w++) {
      const right = edges[w]!;
      const start = i;
      while (i < points.length && points[i]!.ts <= right) i++;
      if (start === i) continue;
      const last = points[i - 1]!;
      let min = points[start]!;
      let max = points[start]!;
      for (let j = start; j < i; j++) {
        const p = points[j]!;
        if (p.value < min.value) min = p;
        if (p.value > max.value) max = p;
      }
      const consider = (p: ColumnSample) => {
        if (p.value === last.value || edgeSet.has(p.ts)) return;
        let end = right;
        for (let j = start; j < i; j++) {
          const q = points[j]!;
          if (q.ts > p.ts && q.value !== p.value) {
            end = q.ts;
            break;
          }
        }
        candidates.push({
          ts: p.ts,
          deviation: Math.abs(p.value - last.value),
          duration: end - p.ts,
        });
      };
      consider(min);
      if (max.ts !== min.ts) consider(max);
    }
  }

  candidates.sort((a, b) => b.deviation - a.deviation || b.duration - a.duration || a.ts - b.ts);
  const chosen = new Set(edges);
  let room = maxColumns - chosen.size;
  for (const candidate of candidates) {
    if (room <= 0) break;
    if (chosen.has(candidate.ts)) continue;
    chosen.add(candidate.ts);
    room--;
  }
  return [...chosen].sort((a, b) => a - b);
}

/**
 * Shared x columns for events and scenes. Each series keeps the last hit in
 * a window, not the min and max. Under the cap, every distinct time stays.
 */
export function lastHitColumnTimes(
  seriesTimes: readonly (readonly number[])[],
  maxColumns: number,
  endTime: number,
): number[] {
  const all = uniqueSorted([...seriesTimes.flat(), endTime]);
  const fitted = underCap(all, maxColumns);
  if (fitted) return fitted;

  const edges = thinSortedTimestamps(all, Math.min(maxColumns, all.length));
  const active = seriesTimes.filter(times => times.length > 0);
  const perSeries = Math.max(1, Math.floor(maxColumns / Math.max(active.length, 1)));
  const picked: number[] = [all[0]!, all[all.length - 1]!];

  for (const times of active) {
    const hits: number[] = [];
    let i = 0;
    for (const right of edges) {
      let lastHit = NaN;
      while (i < times.length && times[i]! <= right) {
        lastHit = times[i]!;
        const ts = lastHit;
        i++;
        while (i < times.length && times[i] === ts) i++;
      }
      if (Number.isFinite(lastHit)) hits.push(lastHit);
    }
    const take = hits.length <= perSeries ? hits : thinSortedTimestamps(hits, perSeries);
    picked.push(...take);
  }

  const chosen = uniqueSorted(picked);
  if (chosen.length <= maxColumns) return chosen;
  const first = all[0]!;
  const last = all[all.length - 1]!;
  const middle = chosen.filter(ts => ts !== first && ts !== last);
  const room = Math.max(0, maxColumns - 2);
  const kept = room >= 2 ? thinSortedTimestamps(middle, room) : middle.slice(0, room);
  return uniqueSorted([first, ...kept, last]);
}
