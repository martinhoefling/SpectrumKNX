import type { Telegram } from '../hooks/useWebSocket';
import { resolveFilterCounts, type FilterCounts } from '../types/filters';
import { anchorKey } from './anchorKey';
import { edgeMembers, readListEdge, tagListEdge, type ListEdge } from './listEdge';
import {
  applyForceIncludedMarks,
  hasExpandedContextKeys,
  matchFilterTelegram,
  matchVisibleTelegram,
  sameStructuralVisibleOpts,
  selectVisibleTelegrams,
  visibleSelectionMode,
  withForceIncludedContextKeys,
  type SelectVisibleOpts,
} from './selectVisibleTelegrams';
import { soleTimestampDirection, sortTelegrams, type SortConfig } from './sortConfig';

const EMPTY_CONTEXT_KEYS: ReadonlySet<string> = new Set();

export interface LiveTelegramView {
  source: readonly Telegram[];
  sorted: Telegram[];
  /** Matched (+ delta) rows before force-including marks/selection. */
  matchedItems: Telegram[];
  /** Side-panel and Quick Filter matches, before Focus and before delta context. */
  filterMatches: Telegram[];
  items: Telegram[];
  contextKeys: Set<string>;
  counts: FilterCounts;
  /** False while no pane reads the counts: they are then stale, not tallied. */
  countsLive: boolean;
  opts: SelectVisibleOpts;
  sortConfig: SortConfig;
  direction: 'asc' | 'desc' | null;
}

/** The buffer's members are unchanged, so live counts carry over as they are. */
const NO_EDIT = { added: [], removed: [] } as const;

/**
 * Sorted list, visible rows, and filter counts for one published buffer.
 * A tagged prepend reuses the previous view: timestamp order is already the
 * buffer order, and only the new and dropped rows are filtered and tallied.
 * Calling again with the same source, sort, opts, and `needCounts` returns the
 * same view, so a StrictMode double render does not apply the edit twice.
 *
 * `needCounts` is false while the Filter and Focus panes are both closed. The
 * counts are then left as they were and the buffer is counted once when a
 * pane opens.
 */
export function deriveLiveTelegramView(
  prev: LiveTelegramView | null,
  source: readonly Telegram[],
  sortConfig: SortConfig,
  opts: SelectVisibleOpts,
  needCounts = true,
): LiveTelegramView {
  const tracked = prev ? { counts: prev.counts, live: prev.countsLive } : null;

  if (prev && prev.source === source && prev.sortConfig === sortConfig && prev.opts === opts) {
    if (prev.countsLive === needCounts) return prev;
    return {
      ...prev,
      counts: resolveFilterCounts(tracked, prev.sorted, needCounts, NO_EDIT),
      countsLive: needCounts,
    };
  }

  // Selection / rail marks only: reuse the matched list and re-apply force-include.
  if (
    prev
    && prev.source === source
    && prev.sortConfig === sortConfig
    && sameStructuralVisibleOpts(prev.opts, opts)
  ) {
    const items = applyForceIncludedMarks(prev.sorted, prev.matchedItems, opts.markReasons);
    // Strip prior force-only overlays (not in matchedItems), then re-apply.
    const structuralContext = new Set<string>();
    for (const t of prev.matchedItems) {
      const k = anchorKey(t);
      if (prev.contextKeys.has(k)) structuralContext.add(k);
    }
    const contextKeys = withForceIncludedContextKeys(
      prev.matchedItems, structuralContext, opts.markReasons,
    );
    const counts = prev.countsLive === needCounts
      ? prev.counts
      : resolveFilterCounts(tracked, prev.sorted, needCounts, NO_EDIT);
    return {
      ...prev,
      items,
      contextKeys,
      counts,
      countsLive: needCounts,
      opts,
    };
  }

  const direction = soleTimestampDirection(sortConfig);
  const sorted = sortLive(prev, source, sortConfig, direction);
  const displayEdge = readListEdge(sorted);
  const sameOpts = prev !== null && prev.opts === opts;
  // Force-include-only contextKeys must not block stepping; only delta-expanded
  // context rows (also present in matchedItems) make the list relational.
  const canStep = prev !== null
    && sameOpts
    && prev.direction === direction
    && displayEdge !== null
    && displayEdge.prev === prev.sorted
    && !hasExpandedContextKeys(prev.matchedItems, prev.contextKeys);

  if (prev && canStep && displayEdge) {
    // The edit is only read when live counts are stepped; a closed pane skips it.
    const edit = needCounts && prev.countsLive ? edgeMembers(sorted, displayEdge) : null;
    const counts = resolveFilterCounts(tracked, sorted, needCounts, edit);
    const countsLive = needCounts;
    const mode = visibleSelectionMode(opts);
    if (mode === 'full') {
      const visible = selectVisibleTelegrams(sorted, opts);
      return {
        source, sorted,
        matchedItems: visible.matchedItems,
        filterMatches: visible.filterMatches,
        items: visible.items,
        contextKeys: visible.contextKeys,
        counts, countsLive, opts, sortConfig, direction,
      };
    }
    if (mode === 'identity') {
      return {
        source,
        sorted,
        matchedItems: sorted,
        filterMatches: sorted,
        items: applyForceIncludedMarks(sorted, sorted, opts.markReasons),
        contextKeys: new Set(),
        counts,
        countsLive,
        opts,
        sortConfig,
        direction,
      };
    }
    const filtered = filterByEdge(sorted, prev.matchedItems, displayEdge, matchVisibleTelegram(opts));
    const steppedFilters = filterByEdge(sorted, prev.filterMatches, displayEdge, matchFilterTelegram(opts));
    if (filtered && steppedFilters) {
      return {
        source,
        sorted,
        matchedItems: filtered,
        filterMatches: steppedFilters,
        items: applyForceIncludedMarks(sorted, filtered, opts.markReasons),
        contextKeys: withForceIncludedContextKeys(filtered, EMPTY_CONTEXT_KEYS, opts.markReasons),
        counts,
        countsLive,
        opts,
        sortConfig,
        direction,
      };
    }
    const visible = selectVisibleTelegrams(sorted, opts);
    return {
      source, sorted,
      matchedItems: visible.matchedItems,
      filterMatches: visible.filterMatches,
      items: visible.items,
      contextKeys: visible.contextKeys,
      counts, countsLive, opts, sortConfig, direction,
    };
  }

  const visible = selectVisibleTelegrams(sorted, opts);
  // Same buffer under another sort or filter: its members did not change.
  const counts = resolveFilterCounts(
    tracked, sorted, needCounts, prev && prev.source === source ? NO_EDIT : null,
  );
  return {
    source,
    sorted,
    matchedItems: visible.matchedItems,
    filterMatches: visible.filterMatches,
    items: visible.items,
    contextKeys: visible.contextKeys,
    counts,
    countsLive: needCounts,
    opts,
    sortConfig,
    direction,
  };
}

function sortLive(
  prev: LiveTelegramView | null,
  source: readonly Telegram[],
  sortConfig: SortConfig,
  direction: 'asc' | 'desc' | null,
): Telegram[] {
  if (direction === 'desc') return source as Telegram[];

  const srcEdge = readListEdge(source);
  if (
    direction === 'asc'
    && prev
    && prev.direction === 'asc'
    && srcEdge
    && srcEdge.prev === prev.source
    && srcEdge.prevFrom === 0
  ) {
    const dropped = srcEdge.prev.length - srcEdge.keep;
    const head = srcEdge.dest;
    const asc = prev.sorted.slice(dropped);
    for (let i = head - 1; i >= 0; i--) asc.push(source[i]);
    return tagListEdge(asc, prev.sorted, dropped, 0, prev.sorted.length - dropped);
  }

  if (direction === 'asc') return [...source].reverse();
  return sortTelegrams(source as Telegram[], sortConfig);
}

/**
 * Applies a list edit to an already-filtered visible list. Returns the previous
 * array when nothing visible changed, or null when a dropped row sits in the
 * middle and the caller should rescan. `prevVisible` must be `edge.prev`
 * filtered by the same `match`.
 */
function filterByEdge(
  next: readonly Telegram[],
  prevVisible: readonly Telegram[],
  edge: ListEdge<Telegram>,
  match: (t: Telegram) => boolean,
): Telegram[] | null {
  if (prevVisible === edge.prev && edge.prevFrom === 0 && edge.dest + edge.keep === next.length) {
    // Previous visible list was the whole sorted list and the edit only
    // prepends. `next` is already that list.
    let allMatch = true;
    for (let i = 0; i < edge.dest; i++) {
      if (!match(next[i])) { allMatch = false; break; }
    }
    if (allMatch) return next as Telegram[];
  }

  const removed = new Set<Telegram>();
  for (let i = 0; i < edge.prevFrom; i++) removed.add(edge.prev[i]);
  for (let i = edge.prevFrom + edge.keep; i < edge.prev.length; i++) removed.add(edge.prev[i]);

  let start = 0;
  while (start < prevVisible.length && removed.has(prevVisible[start])) start++;
  let end = prevVisible.length;
  while (end > start && removed.has(prevVisible[end - 1])) end--;
  for (let i = start; i < end; i++) {
    if (removed.has(prevVisible[i])) return null;
  }

  const prefix: Telegram[] = [];
  for (let i = 0; i < edge.dest; i++) if (match(next[i])) prefix.push(next[i]);
  const suffix: Telegram[] = [];
  for (let i = edge.dest + edge.keep; i < next.length; i++) if (match(next[i])) suffix.push(next[i]);

  if (prefix.length === 0 && suffix.length === 0 && start === 0 && end === prevVisible.length) {
    return prevVisible as Telegram[];
  }
  const items = prefix.concat(prevVisible.slice(start, end), suffix);
  return tagListEdge(items, prevVisible, start, prefix.length, end - start);
}

/** One filtered list, remembered so the next tagged edit of its source only tests the new rows. */
export interface EdgeFilterCache {
  source: readonly Telegram[] | null;
  match: ((t: Telegram) => boolean) | null;
  items: Telegram[];
}

export const createEdgeFilterCache = (): EdgeFilterCache => ({ source: null, match: null, items: [] });

/**
 * `list.filter(match)`, stepped from the cached result when `list` is a tagged
 * edit of the cached source and `match` is the same function. The result keeps
 * a list edge to the previous result, so row deltas below can be patched too.
 * Asking again for the cached source returns the cached array.
 */
export function filterWithEdgeCache(
  cache: EdgeFilterCache,
  list: readonly Telegram[],
  match: (t: Telegram) => boolean,
): Telegram[] {
  const sameMatch = cache.match === match;
  if (sameMatch && cache.source === list) return cache.items;
  const edge = readListEdge(list);
  const stepped = sameMatch && edge && edge.prev === cache.source
    ? filterByEdge(list, cache.items, edge, match)
    : null;
  const items = stepped ?? list.filter(match);
  cache.source = list;
  cache.match = match;
  cache.items = items;
  return items;
}
