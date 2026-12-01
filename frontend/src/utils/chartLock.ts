import type { ChartBucket } from '../hooks/useChartData';

/** Lock-store key: `unit`, or `outerSec::unit` when header (Obergruppe) grouping is on. */
export function chartLockKey(unit: string, outerScope?: string | null): string {
  return outerScope ? `${outerScope}::${unit}` : unit;
}

/** A bucket as actually rendered: possibly one of several split-off charts
 * for a unit that was locked one or more times (#349). */
export interface DisplayBucket {
  bucket: ChartBucket;
  /** Stable React key — buckets sharing a unit are no longer unit-unique. */
  key: string;
  /** {@link chartLocks} lookup — scoped to Obergruppe when header grouping is on. */
  lockKey: string;
  /** 1-based position among this unit's split charts, and the total count. */
  groupIndex: number;
  groupCount: number;
  /** Whether this is the unit's currently-open chart (receives new GAs when unlocked). */
  isLatest: boolean;
  /** Closed against further GAs. */
  locked: boolean;
  /** Selection-order index after this chart's last GA — lock/unlock toggles this segment. */
  lockEnd: number;
}

/** One chart slice for a unit: GAs in selection order `[prevEnd, end)`. */
export interface LockSegment {
  /** Exclusive end index in this unit's selection order. */
  end: number;
  locked: boolean;
}

/** Per-unit lock segments (#349). Empty / missing = one unlocked chart. */
export type ChartLocks = Record<string, LockSegment[]>;

/** Drop empty slices, clamp to `orderedLen`, and grow an open tail for new GAs. */
export function normalizeSegments(
  segments: LockSegment[] | undefined,
  orderedLen: number,
): LockSegment[] {
  if (orderedLen <= 0) return [];
  if (!segments || segments.length === 0) {
    return [{ end: orderedLen, locked: false }];
  }

  const sorted = [...segments]
    .map(s => ({ end: Math.min(Math.max(0, s.end), orderedLen), locked: s.locked }))
    .filter(s => s.end > 0)
    .sort((a, b) => a.end - b.end);

  const out: LockSegment[] = [];
  let prev = 0;
  for (const s of sorted) {
    if (s.end <= prev) continue;
    out.push({ end: s.end, locked: s.locked });
    prev = s.end;
  }
  if (out.length === 0) return [{ end: orderedLen, locked: false }];

  const last = out[out.length - 1];
  if (last.end < orderedLen) {
    if (last.locked) out.push({ end: orderedLen, locked: false });
    else last.end = orderedLen;
  }
  return out;
}

/** Adjacent unlocked segments merge; locked neighbors keep their boundary. */
export function mergeUnlockedNeighbors(segments: LockSegment[]): LockSegment[] {
  const out: LockSegment[] = [];
  for (const s of segments) {
    const prev = out[out.length - 1];
    if (prev && !prev.locked && !s.locked) {
      out[out.length - 1] = { end: s.end, locked: false };
    } else {
      out.push({ end: s.end, locked: s.locked });
    }
  }
  return out;
}

/**
 * Lock or unlock the segment that ends at `lockEnd`.
 * Unlock merges only with neighboring *unlocked* segments — GAs in still-locked
 * charts of the same metric stay put.
 */
export function toggleSegmentLock(
  segments: LockSegment[] | undefined,
  lockEnd: number,
  currentlyLocked: boolean,
  orderedLen: number,
): LockSegment[] {
  let segs = normalizeSegments(segments, orderedLen);
  const idx = segs.findIndex(s => s.end === lockEnd);
  if (idx < 0) return compactUnitLocks(segs);

  if (currentlyLocked) {
    segs = segs.map((s, i) => (i === idx ? { ...s, locked: false } : s));
    segs = mergeUnlockedNeighbors(segs);
  } else {
    segs = segs.map((s, i) => (i === idx ? { ...s, locked: true } : s));
  }
  return compactUnitLocks(segs);
}

/** Single fully-unlocked chart → empty list (same as "no locks"). */
function compactUnitLocks(segments: LockSegment[]): LockSegment[] {
  if (segments.length === 1 && !segments[0].locked) return [];
  return segments;
}

/**
 * Splits each bucket according to lock segments (#349).
 * Locked slices keep their GAs; new GAs append to an unlocked open tail
 * (created automatically when the last segment is locked).
 *
 * `outerScope` (Obergruppe key) scopes locks so unlock-merge stays inside one
 * outer section — never across header groups of the same metric.
 * Callers should pass buckets whose series are already filtered to that scope.
 */
export function splitLockedBuckets(
  buckets: ChartBucket[],
  selectedTargets: string[],
  addressToUnit: Record<string, string>,
  chartLocks: ChartLocks,
  outerScope?: string | null,
): DisplayBucket[] {
  const result: DisplayBucket[] = [];

  for (const bucket of buckets) {
    const lockKey = chartLockKey(bucket.unit, outerScope);
    const bucketAddrs = new Set(bucket.series.map(s => s.address));
    const ordered = selectedTargets.filter(a => addressToUnit[a] === bucket.unit && bucketAddrs.has(a));
    const seriesByAddr = new Map(bucket.series.map(s => [s.address, s]));
    const segs = normalizeSegments(chartLocks[lockKey], ordered.length);

    if (segs.length === 0) continue;

    const parts: { addrs: string[]; end: number; locked: boolean }[] = [];
    let start = 0;
    for (const seg of segs) {
      const addrs = ordered.slice(start, seg.end);
      start = seg.end;
      if (addrs.length === 0) continue;
      parts.push({ addrs, end: seg.end, locked: seg.locked });
    }
    if (parts.length === 0) continue;

    const multi = parts.length > 1;
    const keyBase = outerScope ? `${outerScope}::${bucket.unit}` : bucket.unit;
    parts.forEach((part, i) => {
      result.push({
        bucket: { ...bucket, series: part.addrs.map(a => seriesByAddr.get(a)!) },
        key: multi ? `${keyBase}#${i}` : keyBase,
        lockKey,
        groupIndex: i + 1,
        groupCount: parts.length,
        isLatest: i === parts.length - 1,
        locked: part.locked,
        lockEnd: part.end,
      });
    });
  }

  return result;
}
