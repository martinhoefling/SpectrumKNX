/** Arrival timestamps for the bus-rate readout. The live hour stays; the dead prefix is an index, not a shift per telegram. */

export interface ArrivalWindow {
  times: number[];
  head: number;
}

const HOUR_MS = 3_600_000;
/** Compact once the expired prefix is large enough that copying it is cheaper than keeping it. */
const COMPACT_AT = 8192;

export function createArrivalWindow(): ArrivalWindow {
  return { times: [], head: 0 };
}

/** Append `now` and drop arrivals older than an hour. Returns the previous arrival, if any. */
export function pushArrival(window: ArrivalWindow, now: number): number | null {
  const { times } = window;
  const prev = times.length > window.head ? times[times.length - 1]! : null;
  times.push(now);
  const cutoff = now - HOUR_MS;
  let head = window.head;
  while (head < times.length && times[head]! < cutoff) head++;
  if (head >= COMPACT_AT && head * 2 > times.length) {
    times.splice(0, head);
    head = 0;
  }
  window.head = head;
  return prev;
}

/** How many arrivals are strictly after `cutoff`. */
export function countArrivalsSince(window: ArrivalWindow, cutoff: number): number {
  const { times, head } = window;
  let lo = head;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid]! <= cutoff) lo = mid + 1;
    else hi = mid;
  }
  return times.length - lo;
}

/** Newest arrival and the gap before it. */
export function lastArrival(window: ArrivalWindow): { at: number; gap: number | null } | null {
  const { times, head } = window;
  if (times.length <= head) return null;
  const at = times[times.length - 1]!;
  const gap = times.length - head > 1 ? at - times[times.length - 2]! : null;
  return { at, gap };
}
