import { thinSortedTimestamps } from './chartPlotWindow';

/** One kept sample. Equal timestamps are already collapsed; the first one wins. */
export interface ColumnSample {
  ts: number;
  value: number;
}

export interface EnvelopeColumnOpts {
  /**
   * Visible TimeBrush / zoom span. Columns are chosen inside it (plus each
   * series' last sample at or before the left edge for prior hold). Null keeps
   * the full sample span.
   */
  view?: readonly [number, number] | null;
  /**
   * Columns from the previous envelope pass. Kept when still in-range so live
   * updates do not reshuffle history (false diagonals / morphing lines).
   */
  previous?: readonly number[] | null;
}

interface ExtremeCandidate {
  ts: number;
  deviation: number;
  duration: number;
  /** True when the new value differs from the series' last sample (pulse peak
   * / step away from the live hold). Ranked above return-to-baseline. */
  awayFromEnd: boolean;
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

/** Last sample at or before `lo` (prior hold into a clipped view). */
function priorSample(points: readonly ColumnSample[], lo: number): ColumnSample | null {
  let prior: ColumnSample | null = null;
  for (const p of points) {
    if (p.ts > lo) break;
    prior = p;
  }
  return prior;
}

function clipSeriesToView(
  series: readonly (readonly ColumnSample[])[],
  lo: number,
  hi: number,
): ColumnSample[][] {
  return series.map(points => {
    const prior = priorSample(points, lo);
    const inView = points.filter(p => p.ts >= lo && p.ts <= hi);
    if (!prior || (inView.length > 0 && inView[0]!.ts === prior.ts)) return inView;
    if (prior.ts > hi) return inView;
    return [prior, ...inView];
  });
}

/**
 * Shared x columns for a metric or binary bucket.
 * Under the cap, every distinct time is kept. Above it: brush-window edges,
 * per-series value-change times (preferred — avoids false diagonals when a
 * foreign GA extends the end), then min/max extremes. `previous` columns that
 * still fall in-range stick across live updates.
 */
export function envelopeColumnTimes(
  series: readonly (readonly ColumnSample[])[],
  anchorTimes: readonly number[],
  maxColumns: number,
  endTime: number,
  opts?: EnvelopeColumnOpts,
): number[] {
  const view = opts?.view ?? null;
  const lo = view?.[0] ?? -Infinity;
  const hi = view?.[1] ?? Infinity;
  const end = Number.isFinite(hi) ? Math.min(endTime, hi) : endTime;

  const clipped = view ? clipSeriesToView(series, lo, hi) : series.map(p => p.slice());
  const anchors = anchorTimes.filter(ts => ts >= lo && ts <= hi);
  // Prior-hold samples may sit just before `lo`; keep them so forward-fill into
  // the window is correct. Everything else stays inside the view span.
  const priorHold = new Set<number>();
  if (view) {
    for (const points of clipped) {
      const first = points[0];
      if (first && first.ts < lo) priorHold.add(first.ts);
    }
  }
  const all = uniqueSorted([
    ...anchors,
    ...clipped.flatMap(points => points.map(p => p.ts)),
    end,
  ].filter(ts => ts <= hi && (ts >= lo || priorHold.has(ts))));

  if (all.length === 0) return [];
  const fitted = underCap(all, maxColumns);
  if (fitted) return fitted;

  // Sticky: keep prior columns still in this span (incl. prior-hold), then fill.
  const previous = (opts?.previous ?? []).filter(ts => (
    Number.isFinite(ts) && ts <= hi && (ts >= lo || priorHold.has(ts))
  ));
  if (previous.length > 0) {
    const sticky = uniqueSorted([...previous, all[0]!, all[all.length - 1]!, end]);
    const stickySet = new Set(sticky);
    const extras = all.filter(ts => !stickySet.has(ts));
    let merged = uniqueSorted([...sticky, ...extras]);
    if (merged.length <= maxColumns) return merged;
    // Prefer sticky history: thin only the new extras first, then sticky middle.
    const roomForNew = Math.max(0, maxColumns - sticky.length);
    const keptNew = roomForNew >= 2
      ? thinSortedTimestamps(extras, roomForNew)
      : extras.slice(0, roomForNew);
    merged = uniqueSorted([...sticky, ...keptNew]);
    if (merged.length <= maxColumns) return merged;
    const first = merged[0]!;
    const last = merged[merged.length - 1]!;
    const middle = merged.filter(ts => ts !== first && ts !== last);
    const keptMid = thinSortedTimestamps(middle, Math.max(0, maxColumns - 2));
    const stickyMid = keptMid.filter(ts => stickySet.has(ts));
    const otherMid = keptMid.filter(ts => !stickySet.has(ts));
    const orderedMid = [...stickyMid, ...otherMid].slice(0, Math.max(0, maxColumns - 2));
    return uniqueSorted([first, ...orderedMid, last]);
  }

  const windowCount = Math.max(2, Math.floor(maxColumns / 3));
  const edges = thinSortedTimestamps(all, windowCount);
  const edgeSet = new Set(edges);

  // Value changes first — dropping these is what creates a false diagonal into
  // the live-edge hold when another GA only extends endTime.
  const changeCandidates: ExtremeCandidate[] = [];
  for (const points of clipped) {
    if (points.length < 2) continue;
    const seriesEnd = points[points.length - 1]!.value;
    for (let i = 1; i < points.length; i++) {
      const prev = points[i - 1]!;
      const p = points[i]!;
      if (p.value === prev.value || edgeSet.has(p.ts)) continue;
      let holdEnd = end;
      for (let j = i + 1; j < points.length; j++) {
        if (points[j]!.value !== p.value) {
          holdEnd = points[j]!.ts;
          break;
        }
      }
      changeCandidates.push({
        ts: p.ts,
        deviation: Math.abs(p.value - prev.value),
        duration: Math.max(0, holdEnd - p.ts),
        awayFromEnd: p.value !== seriesEnd,
      });
    }
  }
  changeCandidates.sort((a, b) => (
    b.deviation - a.deviation
    || Number(b.awayFromEnd) - Number(a.awayFromEnd)
    || b.duration - a.duration
    || a.ts - b.ts
  ));

  const chosen = new Set(edges);
  let room = maxColumns - chosen.size;
  for (const candidate of changeCandidates) {
    if (room <= 0) break;
    if (chosen.has(candidate.ts)) continue;
    if (candidate.ts < lo || candidate.ts > hi) continue;
    chosen.add(candidate.ts);
    room--;
  }

  // Remaining slots: classic per-window min/max vs last.
  if (room > 0) {
    const candidates: ExtremeCandidate[] = [];
    for (const points of clipped) {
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
          if (p.value === last.value || chosen.has(p.ts)) return;
          let holdEnd = right;
          for (let j = start; j < i; j++) {
            const q = points[j]!;
            if (q.ts > p.ts && q.value !== p.value) {
              holdEnd = q.ts;
              break;
            }
          }
          candidates.push({
            ts: p.ts,
            deviation: Math.abs(p.value - last.value),
            duration: holdEnd - p.ts,
            awayFromEnd: true,
          });
        };
        consider(min);
        if (max.ts !== min.ts) consider(max);
      }
    }
    candidates.sort((a, b) => b.deviation - a.deviation || b.duration - a.duration || a.ts - b.ts);
    for (const candidate of candidates) {
      if (room <= 0) break;
      if (chosen.has(candidate.ts)) continue;
      chosen.add(candidate.ts);
      room--;
    }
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
