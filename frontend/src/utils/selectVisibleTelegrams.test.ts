import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTERS } from '../types/filters';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from './anchorKey';
import {
  dropOrphanStructuralContextRows,
  filtersVisibleRows,
  selectVisibleTelegrams,
  visibleSelectionMode,
} from './selectVisibleTelegrams';

const baseOpts = {
  filterSets: [] as typeof DEFAULT_FILTERS[],
  // Master off or empty applied sets = classic unfiltered list.
  filtersEnabled: false,
  quickFilterOpen: false,
  quickFilterEnabled: false,
  quickPatterns: {},
  flaggedBeforeKeys: [] as string[],
  flaggedAfterKeys: [] as string[],
  contextForAllMatches: false,
  markReasons: {},
};

describe('filtersVisibleRows', () => {
  const quickOn = {
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '1/2/*', bottom: '' } },
  };

  it('is off while the master is off and there is no Quick Filter', () => {
    expect(filtersVisibleRows(baseOpts)).toBe(false);
  });

  it('is off while the master is on with an empty initial filter set', () => {
    // Empty applied sets = classic allow-all (same as master off).
    expect(filtersVisibleRows({ ...baseOpts, filtersEnabled: true })).toBe(false);
  });

  it('is on for a side panel selection', () => {
    expect(filtersVisibleRows({
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [{ ...DEFAULT_FILTERS, targets: ['1/2/3'] }],
    })).toBe(true);
  });

  it('is off for a selection while the filters are switched off', () => {
    expect(filtersVisibleRows({
      ...baseOpts,
      filtersEnabled: false,
      filterSets: [{ ...DEFAULT_FILTERS, targets: ['1/2/3'] }],
    })).toBe(false);
  });

  it('is on for a Quick Filter pattern alone', () => {
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn })).toBe(true);
  });

  it('is on for a Quick Filter while the side panel filters are switched off', () => {
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn, filtersEnabled: false })).toBe(true);
  });

  it('is off for a Quick Filter that is closed, disabled or empty', () => {
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn, quickFilterOpen: false })).toBe(false);
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn, quickFilterEnabled: false })).toBe(false);
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn, quickPatterns: {} })).toBe(false);
    expect(filtersVisibleRows({
      ...baseOpts, ...quickOn, quickPatterns: { target: { top: '', bottom: '' } },
    })).toBe(false);
  });

  it('is off for a Quick Filter pattern in a column that is switched off', () => {
    expect(filtersVisibleRows({ ...baseOpts, ...quickOn, quickColumnEnabled: { target: false } })).toBe(false);
  });

  it('is on for a Focus filter alone', () => {
    expect(filtersVisibleRows({ ...baseOpts, focusSources: ['1.1.1'] })).toBe(true);
    expect(filtersVisibleRows({ ...baseOpts, focusTargets: ['1/2/3'] })).toBe(true);
    expect(filtersVisibleRows({ ...baseOpts, focusSources: [] })).toBe(false);
  });
});

describe('dropOrphanStructuralContextRows', () => {
  it('removes structural context when no anchor row remains', () => {
    const ctxA = makeTelegram({ target_address: '1/2/2', raw_hex: '0xctxA' });
    const ctxB = makeTelegram({ target_address: '1/2/3', raw_hex: '0xctxB' });
    const contextKeys = new Set([anchorKey(ctxA), anchorKey(ctxB)]);
    expect(dropOrphanStructuralContextRows([ctxA, ctxB], contextKeys).map(t => t.raw_hex))
      .toEqual([]);
  });

  it('keeps context neighbors when an anchor row is still present', () => {
    const anchor = makeTelegram({ target_address: '1/2/1', raw_hex: '0xa' });
    const ctx = makeTelegram({ target_address: '1/2/2', raw_hex: '0xctx' });
    const contextKeys = new Set([anchorKey(ctx)]);
    expect(dropOrphanStructuralContextRows([anchor, ctx], contextKeys).map(t => t.raw_hex))
      .toEqual(['0xa', '0xctx']);
  });

  it('treats pinned keys as anchors even when they are in contextKeys', () => {
    const pinned = makeTelegram({ target_address: '1/2/9', raw_hex: '0xpin' });
    const ctx = makeTelegram({ target_address: '1/2/2', raw_hex: '0xctx' });
    const key = anchorKey(pinned);
    const contextKeys = new Set([key, anchorKey(ctx)]);
    expect(dropOrphanStructuralContextRows([pinned, ctx], contextKeys, new Set([key])).map(t => t.raw_hex))
      .toEqual(['0xpin', '0xctx']);
  });
});

describe('selectVisibleTelegrams', () => {
  it('returns every row when the filter master is off', () => {
    const sorted = [
      makeTelegram({ timestamp: '2024-01-01T10:00:02.000Z', raw_hex: '0x2' }),
      makeTelegram({ timestamp: '2024-01-01T10:00:01.000Z', raw_hex: '0x1' }),
    ];
    expect(selectVisibleTelegrams(sorted, baseOpts).items).toBe(sorted);
  });

  it('returns every row for an empty initial filter set while the master is on', () => {
    const sorted = [
      makeTelegram({ timestamp: '2024-01-01T10:00:02.000Z', raw_hex: '0x2' }),
      makeTelegram({ timestamp: '2024-01-01T10:00:01.000Z', raw_hex: '0x1' }),
    ];
    expect(selectVisibleTelegrams(sorted, {
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [],
    }).items).toBe(sorted);
  });

  it('keeps a marked row the main filter would drop', () => {
    const keep = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '1.1.1',
      raw_hex: '0xkeep',
    });
    const drop = makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      source_address: '2.2.2',
      raw_hex: '0xdrop',
    });
    const { items, contextKeys } = selectVisibleTelegrams([keep, drop], {
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [{ ...DEFAULT_FILTERS, sources: ['1.1.1'] }],
      markReasons: { [anchorKey(drop)]: ['manual'] },
    });
    expect(items.map(t => t.raw_hex)).toEqual(['0xkeep', '0xdrop']);
    // Force-included non-match is context for UI — no −/+ anchors (#343).
    expect(contextKeys.has(anchorKey(drop))).toBe(true);
    expect(contextKeys.has(anchorKey(keep))).toBe(false);
  });

  it('drops side-panel context while the Quick Filter bar is open and its power is off', () => {
    const match = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xmatch',
    });
    const around = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xaround',
    });
    const { items, contextKeys } = selectVisibleTelegrams([match, around], {
      ...baseOpts,
      filtersEnabled: true,
      quickFilterOpen: true,
      quickFilterEnabled: false,
      filterSets: [{
        ...DEFAULT_FILTERS,
        sources: ['1.1.1'],
        deltaContextEnabled: true,
        deltaBeforeMs: 500,
        deltaAfterMs: 0,
      }],
      contextForAllMatches: true,
    });
    expect(items.map(t => t.raw_hex)).toEqual(['0xmatch']);
    expect(contextKeys.size).toBe(0);
  });

  it('drops side-panel context while an open Quick Filter is not filtering', () => {
    const match = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xmatch',
    });
    const around = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xaround',
    });
    const filterSets = [{
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      deltaContextEnabled: true,
      deltaBeforeMs: 500,
      deltaAfterMs: 0,
      qfDeltaContextEnabled: true,
    }];
    const base = {
      ...baseOpts,
      filtersEnabled: true,
      quickFilterOpen: true,
      filterSets,
      contextForAllMatches: true,
    };
    for (const quick of [
      { quickFilterEnabled: false, quickPatterns: { source: { top: '1.1.1', bottom: '' } }, quickColumnEnabled: undefined },
      {
        quickFilterEnabled: true,
        quickPatterns: { source: { top: '1.1.1', bottom: '' } },
        quickColumnEnabled: { source: false },
      },
    ]) {
      const { items, contextKeys } = selectVisibleTelegrams([match, around], { ...base, ...quick });
      expect(items.map(t => t.raw_hex)).toEqual(['0xmatch']);
      expect(contextKeys.size).toBe(0);
    }
  });

  it('drops side-panel context while context-power is off, open or collapsed', () => {
    const match = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xmatch',
    });
    const around = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xaround',
    });
    const filterSets = [{
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      deltaContextEnabled: true,
      deltaBeforeMs: 500,
      deltaAfterMs: 0,
      qfDeltaContextEnabled: false,
    }];
    for (const quick of [
      { quickFilterOpen: true, quickFilterEnabled: true, quickPatterns: { source: { top: '1.1.1', bottom: '' } } },
      { quickFilterOpen: false, quickFilterEnabled: false, quickPatterns: {} },
    ]) {
      const { items, contextKeys } = selectVisibleTelegrams([match, around], {
        ...baseOpts,
        filtersEnabled: true,
        ...quick,
        filterSets,
        contextForAllMatches: true,
      });
      expect(items.map(t => t.raw_hex)).toEqual(['0xmatch']);
      expect(contextKeys.size).toBe(0);
    }
  });

  it('keeps a marked context row inside a delta window tagged as context (#343)', () => {
    const match = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xmatch',
    });
    const around = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xaround',
    });
    const { items, contextKeys, matchedItems } = selectVisibleTelegrams([match, around], {
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [{
        ...DEFAULT_FILTERS,
        sources: ['1.1.1'],
        deltaContextEnabled: true,
        deltaBeforeMs: 500,
        deltaAfterMs: 0,
      }],
      contextForAllMatches: true,
      markReasons: { [anchorKey(around)]: ['manual'] },
    });
    expect(matchedItems.map(t => t.raw_hex)).toEqual(['0xmatch', '0xaround']);
    expect(items.map(t => t.raw_hex)).toEqual(['0xmatch', '0xaround']);
    expect(contextKeys.has(anchorKey(around))).toBe(true);
  });

  it('keeps marked and mouse-selected rows a Quick Filter would drop', () => {
    const match = makeTelegram({
      timestamp: '2024-01-01T10:00:03.000Z',
      target_address: '1/2/3',
      raw_hex: '0xmatch',
    });
    const marked = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      target_address: '9/9/9',
      raw_hex: '0xmarked',
    });
    const selected = makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      target_address: '8/8/8',
      raw_hex: '0xselected',
    });
    const { items, matchedItems, contextKeys } = selectVisibleTelegrams([match, marked, selected], {
      ...baseOpts,
      quickFilterOpen: true,
      quickFilterEnabled: true,
      quickPatterns: { target: { top: '1/2/*', bottom: '' } },
      markReasons: {
        [anchorKey(marked)]: ['manual'],
        [anchorKey(selected)]: ['mouse'],
      },
    });
    expect(matchedItems.map(t => t.raw_hex)).toEqual(['0xmatch']);
    expect(items.map(t => t.raw_hex)).toEqual(['0xmatch', '0xmarked', '0xselected']);
    expect(contextKeys.has(anchorKey(marked))).toBe(true);
    expect(contextKeys.has(anchorKey(selected))).toBe(true);
    expect(contextKeys.has(anchorKey(match))).toBe(false);
  });
});

describe('visibleSelectionMode', () => {
  it('stays incremental when only marks/selection are present', () => {
    expect(visibleSelectionMode({
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [{ ...DEFAULT_FILTERS, sources: ['1.1.1'] }],
      markReasons: { 'k': ['mouse'] },
    })).toBe('incremental');
  });

  it('stays identity with marks when no filters are active', () => {
    expect(visibleSelectionMode({
      ...baseOpts,
      markReasons: { 'k': ['manual'] },
    })).toBe('identity');
  });

  it('is incremental for a Focus filter without a context window', () => {
    expect(visibleSelectionMode({
      ...baseOpts,
      focusSources: ['1.1.1'],
    })).toBe('incremental');
  });

  it('is full for a Focus filter with the side-panel window on', () => {
    expect(visibleSelectionMode({
      ...baseOpts,
      focusTargets: ['1/2/3'],
      filtersEnabled: true,
      filterSets: [{
        ...DEFAULT_FILTERS,
        deltaBeforeMs: 1000,
        deltaAfterMs: 0,
        deltaContextEnabled: true,
        qfDeltaContextEnabled: true,
      }],
    })).toBe('full');
  });

  it('is full when a delta window is on', () => {
    expect(visibleSelectionMode({
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [{
        ...DEFAULT_FILTERS,
        sources: ['1.1.1'],
        deltaBeforeMs: 1000,
        deltaAfterMs: 0,
        deltaContextEnabled: true,
      }],
    })).toBe('full');
  });

  it('expands the Quick-Filter window around Focus matches while an open Quick Filter filters nothing', () => {
    const anchor = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xanchor',
    });
    const near = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xnear',
    });
    const far = makeTelegram({
      timestamp: '2024-01-01T10:00:00.000Z',
      source_address: '3.3.3',
      raw_hex: '0xfar',
    });
    const activeFilters = {
      ...DEFAULT_FILTERS,
      deltaContextEnabled: true,
      deltaBeforeMs: 10_000,
      deltaAfterMs: 10_000,
      qfDeltaBeforeMs: 500,
      qfDeltaAfterMs: 0,
      qfDeltaContextEnabled: true,
    };
    const { items, contextKeys, filterMatches } = selectVisibleTelegrams([anchor, near, far], {
      ...baseOpts,
      quickFilterOpen: true,
      quickFilterEnabled: true,
      quickPatterns: {},
      focusSources: ['1.1.1'],
      activeFilters,
      filterSets: [activeFilters],
      contextForAllMatches: true,
    });
    expect(items.map(t => t.raw_hex)).toEqual(['0xanchor', '0xnear']);
    expect(contextKeys.has(anchorKey(near))).toBe(true);
    expect(contextKeys.has(anchorKey(anchor))).toBe(false);
    expect(contextKeys.has(anchorKey(far))).toBe(false);
    expect(filterMatches.map(t => t.raw_hex)).toEqual(['0xanchor', '0xnear', '0xfar']);
  });

  it('does not expand while Focus filters but Quick-Filter context-power is off', () => {
    const anchor = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xanchor',
    });
    const near = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '2.2.2',
      raw_hex: '0xnear',
    });
    const activeFilters = {
      ...DEFAULT_FILTERS,
      deltaContextEnabled: true,
      deltaBeforeMs: 10_000,
      deltaAfterMs: 10_000,
      qfDeltaBeforeMs: 500,
      qfDeltaAfterMs: 0,
      qfDeltaContextEnabled: false,
    };
    const { items, contextKeys } = selectVisibleTelegrams([anchor, near], {
      ...baseOpts,
      quickFilterOpen: true,
      quickFilterEnabled: false,
      focusSources: ['1.1.1'],
      activeFilters,
      filterSets: [activeFilters],
      contextForAllMatches: true,
    });
    expect(items.map(t => t.raw_hex)).toEqual(['0xanchor']);
    expect(contextKeys.size).toBe(0);
  });

  it('expands the side-panel window around Focus matches and keeps dropped SP rows in filterMatches', () => {
    const focus = makeTelegram({
      timestamp: '2024-01-01T10:00:05.000Z',
      source_address: '2.2.2',
      raw_hex: '0xfocus',
    });
    const spOnly = makeTelegram({
      timestamp: '2024-01-01T10:00:02.020Z',
      source_address: '1.1.1',
      raw_hex: '0xsp',
    });
    const aroundSp = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '9.9.9',
      raw_hex: '0xaround',
    });
    const nearFocus = makeTelegram({
      timestamp: '2024-01-01T10:00:04.800Z',
      source_address: '8.8.8',
      raw_hex: '0xnear',
    });
    const { items, contextKeys, filterMatches } = selectVisibleTelegrams(
      [focus, nearFocus, spOnly, aroundSp],
      {
        ...baseOpts,
        filtersEnabled: true,
        focusSources: ['2.2.2'],
        filterSets: [{
          ...DEFAULT_FILTERS,
          sources: ['1.1.1', '2.2.2'],
          deltaContextEnabled: true,
          deltaBeforeMs: 500,
          deltaAfterMs: 0,
          qfDeltaBeforeMs: 10_000,
          qfDeltaAfterMs: 10_000,
          qfDeltaContextEnabled: true,
        }],
        contextForAllMatches: true,
      },
    );
    expect(items.map(t => t.raw_hex)).toEqual(['0xfocus', '0xnear']);
    expect(contextKeys.has(anchorKey(nearFocus))).toBe(true);
    expect(contextKeys.has(anchorKey(aroundSp))).toBe(false);
    expect(filterMatches.map(t => t.raw_hex)).toEqual(['0xfocus', '0xsp']);
  });

  it('ORs two filter sets', () => {
    const a = makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      source_address: '1.1.1',
      target_address: '9/9/9',
      raw_hex: '0xa',
    });
    const b = makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      source_address: '9.9.9',
      target_address: '0/1/2',
      raw_hex: '0xb',
    });
    const drop = makeTelegram({
      timestamp: '2024-01-01T10:00:00.000Z',
      source_address: '2.2.2',
      target_address: '3/3/3',
      raw_hex: '0xdrop',
    });
    const { items } = selectVisibleTelegrams([a, b, drop], {
      ...baseOpts,
      filtersEnabled: true,
      filterSets: [
        { ...DEFAULT_FILTERS, sources: ['1.1.1'] },
        { ...DEFAULT_FILTERS, targets: ['0/1/2'] },
      ],
    });
    expect(items.map(t => t.raw_hex)).toEqual(['0xa', '0xb']);
  });
});
