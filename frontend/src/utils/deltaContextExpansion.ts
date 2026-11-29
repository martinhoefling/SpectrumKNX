// Time-Delta-Context expansion (#309/#318/#319): given which telegrams
// already match the active filters, pull in every other telegram within a
// before/after window around each matching (or per-message-flagged) telegram
// — even though it wouldn't otherwise pass the filter. Shared by the live
// Group Monitor and History Search views so the algorithm can't drift.
//
// Each anchor carries two independent sides: `before` (−) pulls in the rows
// up to `beforeMs` older than the anchor, `after` (+) the rows up to
// `afterMs` newer than it.

interface Timestamped {
  timestamp: string;
}

/** Keys whose − (before) or + (after) context flag is on. */
export interface ContextSideFlags {
  before: ReadonlySet<string>;
  after: ReadonlySet<string>;
}

export interface DeltaExpansionResult<T> {
  /** The full visible set: filter matches, flagged anchors, and pulled-in context rows. */
  items: T[];
  /** Identity keys (via `anchorKeyOf`) of items present only because they fell
   * within a window — i.e. they neither matched the filter nor were flagged.
   * Used to visually mark context-only rows (#343). */
  contextKeys: Set<string>;
}

const EMPTY_KEYS: ReadonlySet<string> = new Set();

function normalizeFlags(flags: ReadonlySet<string> | ContextSideFlags): ContextSideFlags {
  // A plain set flags both sides.
  if (flags instanceof Set) return { before: flags, after: flags };
  const sided = flags as ContextSideFlags;
  if (sided.before && sided.after) return sided;
  return { before: sided.before ?? EMPTY_KEYS, after: sided.after ?? EMPTY_KEYS };
}

/** Index of the first element ≥ `target` in the ascending `sorted`. */
function lowerBound(sorted: readonly number[], target: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Index of the first element > `target` in the ascending `sorted`. */
function upperBound(sorted: readonly number[], target: number): number {
  let lo = 0;
  let hi = sorted.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] <= target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * @param items The full (already sorted) buffer.
 * @param matches Per-item result of the primary filter match, same order as `items`.
 * @param anchorKeyOf Stable per-item identity, for testing flag membership.
 * @param flaggedKeys Keys of telegrams individually flagged to always anchor a
 *   context window around themselves (#319), regardless of the primary filter.
 *   A plain set flags both sides; `{ before, after }` flags each side on its own.
 * @param beforeMs / @param afterMs The effective (already #318-gated) window.
 * @param anchorMatches Whether every filter match anchors a window (the global
 *   "all" state). When false only the flagged telegrams do, so the context can
 *   be limited to single messages (#319); matches are shown either way.
 */
export function expandWithDeltaContext<T extends Timestamped>(
  items: T[],
  matches: boolean[],
  anchorKeyOf: (t: T) => string,
  flaggedKeys: ReadonlySet<string> | ContextSideFlags,
  beforeMs: number,
  afterMs: number,
  anchorMatches = true,
): DeltaExpansionResult<T> {
  const flags = normalizeFlags(flaggedKeys);
  const anyFlag = flags.before.size > 0 || flags.after.size > 0;
  // With nothing flagged and no window, the filter matches are the result. No
  // identity key is needed then: building one per telegram of the buffer was
  // a quarter of the cost of every keystroke in a filter field.
  if (!anyFlag && beforeMs <= 0 && afterMs <= 0) {
    return { items: items.filter((_, i) => matches[i]), contextKeys: new Set() };
  }

  // A flagged telegram is always shown and anchors its own window on the
  // flagged side(s), independent of whether it passes the primary filter.
  const sideMask = (set: ReadonlySet<string>): boolean[] | null => (
    set.size === 0 ? null : items.map(t => set.has(anchorKeyOf(t)))
  );
  const flaggedBefore = sideMask(flags.before);
  const flaggedAfter = flags.after === flags.before ? flaggedBefore : sideMask(flags.after);
  const flagged = (i: number) => !!(flaggedBefore?.[i] || flaggedAfter?.[i]);
  const effectiveMatch = (i: number) => matches[i] || flagged(i);

  if (beforeMs <= 0 && afterMs <= 0) {
    return { items: items.filter((_, i) => effectiveMatch(i)), contextKeys: new Set() };
  }

  const times = new Array<number>(items.length);
  const beforeAnchors: number[] = [];
  const afterAnchors: number[] = [];
  for (let i = 0; i < items.length; i++) {
    const ts = new Date(items[i].timestamp).getTime();
    times[i] = ts;
    if (Number.isNaN(ts)) continue;
    if (beforeMs > 0 && (flaggedBefore?.[i] || (anchorMatches && matches[i]))) beforeAnchors.push(ts);
    if (afterMs > 0 && (flaggedAfter?.[i] || (anchorMatches && matches[i]))) afterAnchors.push(ts);
  }

  if (beforeAnchors.length === 0 && afterAnchors.length === 0) {
    return { items: items.filter((_, i) => effectiveMatch(i)), contextKeys: new Set() };
  }

  // Display order is not always chronological: look each row up by time.
  beforeAnchors.sort((a, b) => a - b);
  afterAnchors.sort((a, b) => a - b);
  const covered = (i: number): boolean => {
    const t = times[i];
    if (Number.isNaN(t)) return false;
    if (beforeAnchors.length > 0) {
      // An anchor at or after the row, at most `beforeMs` later.
      const k = lowerBound(beforeAnchors, t);
      if (k < beforeAnchors.length && beforeAnchors[k] <= t + beforeMs) return true;
    }
    if (afterAnchors.length > 0) {
      // An anchor at or before the row, at most `afterMs` earlier.
      const k = upperBound(afterAnchors, t) - 1;
      if (k >= 0 && afterAnchors[k] >= t - afterMs) return true;
    }
    return false;
  };

  const contextKeys = new Set<string>();
  const kept = items.filter((t, i) => {
    // Filter matches and flagged anchors are never context rows (#343).
    if (effectiveMatch(i)) return true;
    if (covered(i)) {
      contextKeys.add(anchorKeyOf(t));
      return true;
    }
    return false;
  });
  return { items: kept, contextKeys };
}
