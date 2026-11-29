import { describe, expect, it, vi } from 'vitest';
import { DEFAULT_FILTERS } from '../types/filters';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from './anchorKey';
import { readListEdge, tagListEdge } from './listEdge';
import { createEdgeFilterCache, deriveLiveTelegramView, filterWithEdgeCache } from './liveTelegramView';
import type { SelectVisibleOpts } from './selectVisibleTelegrams';

const opts: SelectVisibleOpts = {
  filterSets: [],
  // Master off = unfiltered identity path (empty applied + master on matches nothing).
  filtersEnabled: false,
  quickFilterOpen: false,
  quickFilterEnabled: false,
  quickPatterns: {},
  flaggedBeforeKeys: [],
  flaggedAfterKeys: [],
  contextForAllMatches: false,
  markReasons: {},
};

const desc = [{ key: 'timestamp' as const, direction: 'desc' as const }];
const asc = [{ key: 'timestamp' as const, direction: 'asc' as const }];

const tg = (iso: string, source: string) =>
  makeTelegram({ timestamp: iso, source_address: source, raw_hex: source });

describe('deriveLiveTelegramView', () => {
  it('keeps a newest-first buffer as the sorted list and only tallies the prepend', () => {
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const source = [mid, older];
    const first = deriveLiveTelegramView(null, source, desc, opts);
    expect(first.sorted).toBe(source);
    expect(first.items).toBe(source);
    expect(first.countsLive).toBe(true);

    const newer = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const next = tagListEdge([newer, mid, older], source, 0, 1, 2);
    const second = deriveLiveTelegramView(first, next, desc, opts);
    expect(second.sorted).toBe(next);
    expect(second.items).toBe(next);
    expect(second.counts.sources).toEqual({ '1.1.1': 1, '1.1.2': 1, '1.1.3': 1 });
    expect(deriveLiveTelegramView(second, next, desc, opts)).toBe(second);
  });

  it('filters only the new row and keeps the previous visible telegram', () => {
    const keep = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const filtered = {
      ...opts,
      filtersEnabled: true,
      filterSets: [{ ...DEFAULT_FILTERS, sources: ['1.1.1'] }],
    };
    const first = deriveLiveTelegramView(null, [keep], desc, filtered);
    expect(first.items).toEqual([keep]);

    const dropped = tg('2024-01-01T10:00:02.000Z', '9.9.9');
    const next = tagListEdge([dropped, keep], [keep], 0, 1, 1);
    const second = deriveLiveTelegramView(first, next, desc, filtered);
    expect(second.items).toEqual([keep]);
    expect(second.items[0]).toBe(keep);
    expect(second.counts.sources['9.9.9']).toBe(1);
  });

  it('appends a newer telegram when the timestamp sort is ascending', () => {
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const first = deriveLiveTelegramView(null, [mid, older], asc, opts);
    expect(first.sorted.map(t => t.source_address)).toEqual(['1.1.1', '1.1.2']);

    const newer = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const next = tagListEdge([newer, mid, older], [mid, older], 0, 1, 2);
    const second = deriveLiveTelegramView(first, next, asc, opts);
    expect(second.sorted.map(t => t.source_address)).toEqual(['1.1.1', '1.1.2', '1.1.3']);
    expect(second.sorted[0]).toBe(older);
    expect(second.sorted[1]).toBe(mid);
  });

  it('skips option tallies while needCounts is false and recounts when a pane opens', () => {
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const source = [mid, older];
    const closed = deriveLiveTelegramView(null, source, desc, opts, false);
    expect(closed.countsLive).toBe(false);
    expect(closed.counts.sources).toEqual({});

    const newer = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const next = tagListEdge([newer, mid, older], source, 0, 1, 2);
    const stillClosed = deriveLiveTelegramView(closed, next, desc, opts, false);
    expect(stillClosed.countsLive).toBe(false);
    // Not tallied while closed, and the same object so no pane renders for it.
    expect(stillClosed.counts).toBe(closed.counts);
    expect(stillClosed.sorted).toBe(next);
    expect(stillClosed.items).toBe(next);

    const opened = deriveLiveTelegramView(stillClosed, next, desc, opts, true);
    expect(opened.countsLive).toBe(true);
    expect(opened.counts.sources).toEqual({ '1.1.1': 1, '1.1.2': 1, '1.1.3': 1 });
    expect(deriveLiveTelegramView(opened, next, desc, opts, true)).toBe(opened);
  });

  it('keeps the last counts, marked stale, when the panes close', () => {
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const source = [mid, older];
    const open = deriveLiveTelegramView(null, source, desc, opts, true);
    expect(open.countsLive).toBe(true);
    expect(open.counts.sources).toEqual({ '1.1.1': 1, '1.1.2': 1 });

    const closed = deriveLiveTelegramView(open, source, desc, opts, false);
    expect(closed.countsLive).toBe(false);
    expect(closed.counts).toBe(open.counts);
    expect(deriveLiveTelegramView(closed, source, desc, opts, false)).toBe(closed);
  });

  it('recounts in full after edits that arrived while the panes were closed', () => {
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const source = [mid, older];
    const open = deriveLiveTelegramView(null, source, desc, opts, true);

    // Closed: the oldest row falls off and a new one arrives, untallied.
    const newer = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const next = tagListEdge([newer, mid], source, 0, 1, 1);
    const closed = deriveLiveTelegramView(open, next, desc, opts, false);
    expect(closed.counts).toBe(open.counts);

    // Reopened on a further edit: stepping the stale counts would keep 1.1.1.
    const newest = tg('2024-01-01T10:00:04.000Z', '1.1.4');
    const last = tagListEdge([newest, newer, mid], next, 0, 1, 2);
    const reopened = deriveLiveTelegramView(closed, last, desc, opts, true);
    expect(reopened.counts.sources).toEqual({ '1.1.2': 1, '1.1.3': 1, '1.1.4': 1 });
  });

  it('carries live counts over when only the sort changes', () => {
    const older = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const mid = tg('2024-01-01T10:00:02.000Z', '1.1.2');
    const source = [mid, older];
    const first = deriveLiveTelegramView(null, source, desc, opts, true);
    const resorted = deriveLiveTelegramView(first, source, asc, opts, true);
    expect(resorted.counts).toBe(first.counts);
    expect(resorted.countsLive).toBe(true);
  });

  it('re-applies force-include when only markReasons change, without rescanning', () => {
    const keep = tg('2024-01-01T10:00:02.000Z', '1.1.1');
    const drop = tg('2024-01-01T10:00:01.000Z', '9.9.9');
    const source = [keep, drop];
    const filtered = {
      ...opts,
      filtersEnabled: true,
      filterSets: [{ ...DEFAULT_FILTERS, sources: ['1.1.1'] }],
    };
    const first = deriveLiveTelegramView(null, source, desc, filtered);
    expect(first.items.map(t => t.source_address)).toEqual(['1.1.1']);
    expect(first.matchedItems).toEqual([keep]);

    const markedOpts = {
      ...filtered,
      markReasons: { [anchorKey(drop)]: ['mouse' as const] },
    };
    const second = deriveLiveTelegramView(first, source, desc, markedOpts);
    expect(second.matchedItems).toBe(first.matchedItems);
    expect(second.items.map(t => t.source_address)).toEqual(['1.1.1', '9.9.9']);
    expect(second.counts).toBe(first.counts);
    // Force-included non-match is tagged as context so the table hides −/+.
    expect(second.contextKeys.has(anchorKey(drop))).toBe(true);

    // Live prepend with a selection still steps incrementally (marks ≠ full).
    const newer = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const next = tagListEdge([newer, keep, drop], source, 0, 1, 2);
    const third = deriveLiveTelegramView(second, next, desc, markedOpts);
    // newer does not match the filter; drop stays via force-include.
    expect(third.items.map(t => t.source_address)).toEqual(['1.1.1', '9.9.9']);
    expect(third.matchedItems).toEqual([keep]);
    expect(third.contextKeys.has(anchorKey(drop))).toBe(true);
  });
});

describe('filterWithEdgeCache', () => {
  const lineOne = (t: { source_address: string }) => t.source_address.startsWith('1.');

  it('steps a tagged prepend with a tail drop and only tests the new rows', () => {
    const a = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const b = tg('2024-01-01T10:00:02.000Z', '2.1.1');
    const c = tg('2024-01-01T10:00:03.000Z', '1.1.3');
    const source = [c, b, a];
    const match = vi.fn(lineOne);
    const cache = createEdgeFilterCache();
    const first = filterWithEdgeCache(cache, source, match);
    expect(first).toEqual([c, a]);
    expect(filterWithEdgeCache(cache, source, match)).toBe(first);

    // Two rows arrive on top (one matching), the oldest row falls off the end.
    const d = tg('2024-01-01T10:00:04.000Z', '2.1.4');
    const e = tg('2024-01-01T10:00:05.000Z', '1.1.5');
    const next = tagListEdge([e, d, c, b], source, 0, 2, 2);
    match.mockClear();
    const second = filterWithEdgeCache(cache, next, match);
    expect(second).toEqual(next.filter(lineOne));
    expect(second).toEqual([e, c]);
    // Only the two arrivals went through the predicate, not the kept run.
    expect(match.mock.calls.map(call => call[0])).toEqual([e, d]);
    // The result is itself a tagged edit of the previous result.
    expect(readListEdge(second)).toEqual({ prev: first, prevFrom: 0, dest: 1, keep: 1 });
  });

  it('returns the previous array when no visible row changed', () => {
    const a = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const source = [a];
    const cache = createEdgeFilterCache();
    const first = filterWithEdgeCache(cache, source, lineOne);
    const hidden = tg('2024-01-01T10:00:02.000Z', '2.1.1');
    const next = tagListEdge([hidden, a], source, 0, 1, 1);
    expect(filterWithEdgeCache(cache, next, lineOne)).toBe(first);
  });

  it('rescans when the predicate changed or the list is not an edit of the cached one', () => {
    const a = tg('2024-01-01T10:00:01.000Z', '1.1.1');
    const b = tg('2024-01-01T10:00:02.000Z', '2.1.1');
    const source = [b, a];
    const cache = createEdgeFilterCache();
    expect(filterWithEdgeCache(cache, source, lineOne)).toEqual([a]);

    // Same list, other predicate: the cached rows must not be reused.
    const lineTwo = (t: { source_address: string }) => t.source_address.startsWith('2.');
    expect(filterWithEdgeCache(cache, source, lineTwo)).toEqual([b]);

    // A tagged edit of some other list is filtered from scratch.
    const c = tg('2024-01-01T10:00:03.000Z', '2.1.3');
    const unrelated = tagListEdge([c, b, a], [b, a], 0, 1, 2);
    expect(filterWithEdgeCache(cache, unrelated, lineTwo)).toEqual([c, b]);
  });
});
