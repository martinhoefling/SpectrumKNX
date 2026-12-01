import { describe, expect, test } from 'vitest';
import { namedFilterWriteAdds, writeNamedFilterSetValues, DEFAULT_FILTERS, READ_OUTCOME_ANSWERED_MULTI, READ_OUTCOME_ANSWERED_ONE, READ_OUTCOME_UNANSWERED, addressesFromSpMatchingTelegrams, adjustFilterCounts, answeredReadSelectionState, appliedFilterSets, appliedFilterSetsForFacets, buildTelegramMatchContext, categoryMasterState, clampQfDeltaToMax, clearCategorySelections, countFacetFilterOptions, countFilterOptions, countFilteredBufferOptions, countSelections, createFilterSet, dptKey, addFilterSet, pinDefaultFilterSet, removeFilterSet, ensureSoleFilterSetActive, deltaFlagsActive, effectiveDeltaContext, enabledFilters, ensureEmptyCategoriesDisabled, filterSetsFromFilters, filtersForFacetCounts, findFilterSetByName, focusAddressesFromAppliedFilters, hasActiveCategoryPower, hasActiveFilters, hasAnyFilterSetEnabled, isCategoryEnabled, isFilterDisabled, masterEnabledFromFilterSetTransition, matchesAnyFilterSet, matchesDpt, matchesTelegram, needFilteredBufferCounts, pruneDisabled, readTypeSelectionState, resolveFilterCounts, setAllCategoriesEnabled, spCapsQfDelta, spFilterLeavesNothing, syncCategoryPowers, TELEGRAM_LIST_FILTER_SET_NAME, toggleAnsweredReadParent, toggleCategoryEnabled, toggleFilterDisabled, toggleNamedFilterSetValue, toggleReadOutcome, toggleReadTypeParent, typesForHistoryApi, unionAppliedFilterAddresses, withFilterSetEnabledFromCategories, withTimeDelta, type FilterSection } from './filters';

describe('clearCategorySelections / syncCategoryPowers', () => {
  test('clears one category and forces empty Power off', () => {
    const f = {
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      targets: ['0/1/2'],
      types: ['Write'],
      directions: ['Incoming'],
      dpts: ['1.001'],
      deltaBeforeMs: 100,
      deltaContextEnabled: true,
      disabledCategories: ['sources'],
    };
    expect(clearCategorySelections(f, 'sources')).toEqual({
      ...f,
      sources: [],
      disabledCategories: ['sources'],
    });
    expect(clearCategorySelections(f, 'types')).toEqual({
      ...f,
      types: [],
      directions: [],
      disabledCategories: ['sources', 'types'],
    });
    expect(clearCategorySelections(f, 'delta')).toEqual({
      ...f,
      deltaBeforeMs: 0,
      deltaAfterMs: 0,
      qfDeltaBeforeMs: 0,
      qfDeltaAfterMs: 0,
      deltaContextEnabled: false,
      qfDeltaContextEnabled: false,
    });
  });

  test('first selection turns category Power on; empty forces off', () => {
    const empty = {
      ...DEFAULT_FILTERS,
      disabledCategories: ['sources', 'targets', 'types', 'dpts'],
      deltaContextEnabled: false,
    };
    const enabled = syncCategoryPowers({ ...empty, sources: ['1.1.1'] }, empty);
    expect(enabled.disabledCategories).toEqual(['targets', 'types', 'dpts']);
    expect(enabled.deltaContextEnabled).toBe(false);

    // Still selected: leave an explicit Power-off alone.
    const armedOff = { ...enabled, disabledCategories: ['sources', 'targets', 'types', 'dpts'] };
    expect(syncCategoryPowers(armedOff, enabled)).toBe(armedOff);

    const cleared = syncCategoryPowers({ ...enabled, sources: [] }, enabled);
    expect(cleared.disabledCategories).toEqual(['sources', 'targets', 'types', 'dpts']);
    expect(ensureEmptyCategoriesDisabled(cleared)).toBe(cleared);
  });
});

describe('hasActiveCategoryPower', () => {
  test('is true only when a category has selections and its Power is on', () => {
    expect(hasActiveCategoryPower(DEFAULT_FILTERS)).toBe(false);
    expect(hasActiveCategoryPower({
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      disabledCategories: ['targets', 'types', 'dpts'],
    })).toBe(true);
    expect(hasActiveCategoryPower({
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      disabledCategories: ['sources', 'targets', 'types', 'dpts'],
    })).toBe(false);
    // Time-Delta alone never counts — it needs an SP filter category.
    expect(hasActiveCategoryPower({
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaContextEnabled: true,
      disabledCategories: ['sources', 'targets', 'types', 'dpts'],
    })).toBe(false);
  });
});

describe('withFilterSetEnabledFromCategories', () => {
  const none = {
    ...DEFAULT_FILTERS,
    disabledCategories: ['sources', 'targets', 'types', 'dpts'] as FilterSection[],
  };
  const sourcesOn = {
    ...DEFAULT_FILTERS,
    sources: ['1.1.1'],
    disabledCategories: ['targets', 'types', 'dpts'] as FilterSection[],
  };

  test('first category on turns a Power-off set on', () => {
    const set = createFilterSet({ id: 'a', enabled: false, filters: none });
    const next = withFilterSetEnabledFromCategories(set, sourcesOn, none);
    expect(next.enabled).toBe(true);
    expect(next.filters.sources).toEqual(['1.1.1']);
  });

  test('last category off turns a Power-on set off', () => {
    const set = createFilterSet({ id: 'a', enabled: true, filters: sourcesOn });
    const next = withFilterSetEnabledFromCategories(set, none, sourcesOn);
    expect(next.enabled).toBe(false);
  });

  test('leaves set Power alone while category activity is unchanged', () => {
    const off = createFilterSet({ id: 'a', enabled: false, filters: sourcesOn });
    // Still has active category power — manual set-off stays off.
    expect(withFilterSetEnabledFromCategories(off, sourcesOn, sourcesOn).enabled).toBe(false);
    const on = createFilterSet({ id: 'b', enabled: true, filters: none });
    // Still no active category — manual set-on stays on.
    expect(withFilterSetEnabledFromCategories(on, none, none).enabled).toBe(true);
  });
});

describe('Time-Delta Power only depends on the window', () => {
  test('first delta values arm Power even without an SP filter', () => {
    const empty = {
      ...DEFAULT_FILTERS,
      disabledCategories: ['sources', 'targets', 'types', 'dpts'] as const,
      deltaContextEnabled: false,
    };
    const withDelta = syncCategoryPowers({ ...empty, deltaBeforeMs: 500 }, empty);
    expect(withDelta.deltaContextEnabled).toBe(true);
  });

  test('clearing the window turns Time-Delta Power off', () => {
    const on = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaContextEnabled: true,
      disabledCategories: ['sources', 'targets', 'dpts'],
    };
    const cleared = syncCategoryPowers({ ...on, deltaBeforeMs: 0, deltaAfterMs: 0 }, on);
    expect(cleared.deltaContextEnabled).toBe(false);
  });

  test('clearing SP filters leaves Time-Delta Power alone while a window exists', () => {
    const on = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaContextEnabled: true,
      disabledCategories: ['sources', 'targets', 'dpts'],
    };
    const cleared = syncCategoryPowers({ ...on, types: [] }, on);
    expect(cleared.deltaContextEnabled).toBe(true);
    expect(cleared.disabledCategories).toEqual(['sources', 'targets', 'types', 'dpts']);
  });

  test('starting an SP filter does not auto-arm Time-Delta', () => {
    const idle = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      disabledCategories: ['sources', 'targets', 'types', 'dpts'],
      deltaContextEnabled: false,
    };
    // Window already set with Power manually off — SP selection must not re-arm it.
    const filtering = syncCategoryPowers({ ...idle, types: ['Write'] }, idle);
    expect(filtering.deltaContextEnabled).toBe(false);
    expect(filtering.disabledCategories).toEqual(['sources', 'targets', 'dpts']);
  });

  test('manual Time-Delta Power-off is kept while a window exists', () => {
    const filtering = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaContextEnabled: true,
      disabledCategories: ['sources', 'targets', 'dpts'],
    };
    const manualOff = { ...filtering, deltaContextEnabled: false };
    expect(syncCategoryPowers(manualOff, filtering)).toBe(manualOff);
  });
});

describe('categoryMasterState / setAllCategoriesEnabled', () => {
  test('reports all / some / none from filter-set categories only (not Time-Delta)', () => {
    expect(categoryMasterState(DEFAULT_FILTERS)).toBe('all');
    expect(categoryMasterState({ ...DEFAULT_FILTERS, disabledCategories: ['sources'] })).toBe('some');
    // Time-Delta Power is global — does not affect master state.
    expect(categoryMasterState({ ...DEFAULT_FILTERS, deltaContextEnabled: false })).toBe('all');
    expect(categoryMasterState({
      ...DEFAULT_FILTERS,
      disabledCategories: ['sources', 'targets', 'types', 'dpts'],
      deltaContextEnabled: true,
    })).toBe('none');
  });

  test('enables or disables every filter-set category without touching Time-Delta', () => {
    const off = setAllCategoriesEnabled(DEFAULT_FILTERS, false);
    expect(off.disabledCategories).toEqual(['sources', 'targets', 'types', 'dpts']);
    expect(off.deltaContextEnabled).toBe(true);
    const on = setAllCategoriesEnabled({
      ...DEFAULT_FILTERS,
      disabledCategories: ['sources', 'dpts'],
      deltaContextEnabled: false,
    }, true);
    expect(on.disabledCategories).toEqual([]);
    expect(on.deltaContextEnabled).toBe(false);
  });
});

describe('effectiveDeltaContext / clampQfDeltaToMax', () => {
  const qfOn = { quickFilterActive: true } as const;

  test('open Quick Filter with power off → no side-panel context window', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 100_000,
      deltaAfterMs: 100_000,
      deltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f, { quickFilterOpenPowerOff: true })).toEqual({
      before: 0, after: 0,
    });
    expect(effectiveDeltaContext(f, { quickFilterActive: false })).toEqual({
      before: 100_000, after: 100_000,
    });
  });

  test('QF not filtering → sidepanel window (ignores qfDelta*)', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 100_000,
      deltaAfterMs: 100_000,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f)).toEqual({ before: 100_000, after: 100_000 });
    expect(effectiveDeltaContext(f, { quickFilterActive: false })).toEqual({
      before: 100_000, after: 100_000,
    });
  });

  test('no side-panel filter and no Quick Filter → no context window', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f)).toEqual({ before: 0, after: 0 });
    expect(effectiveDeltaContext(f, { filtersEnabled: false, quickFilterActive: false })).toEqual({
      before: 0, after: 0,
    });
  });

  test('QF off → zeroes when sidepanel Power is off, keeps stored values', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: false,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f)).toEqual({ before: 0, after: 0 });
    expect(f.deltaBeforeMs).toBe(500);
  });

  test('QF on → returns the Quick-Filter window (no SP filter → not capped by SP max)', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 400, after: 200 });
  });

  test('no SP filter → QF window may exceed sidepanel max', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 0,
      deltaAfterMs: 0,
      qfDeltaBeforeMs: 100_000,
      qfDeltaAfterMs: 50_000,
      qfDeltaContextEnabled: true,
    };
    expect(clampQfDeltaToMax(f)).toEqual(f);
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 100_000, after: 50_000 });
  });

  test('SP filtering but SP Time-Delta Power off → QF window is not capped', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: false,
      qfDeltaBeforeMs: 100_000,
      qfDeltaAfterMs: 50_000,
      qfDeltaContextEnabled: true,
    };
    expect(spCapsQfDelta(f)).toBe(false);
    expect(clampQfDeltaToMax(f)).toBe(f);
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 100_000, after: 50_000 });
  });

  test('SP filtering with Power on but no SP window set → QF window is not capped', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 900,
      qfDeltaAfterMs: 400,
    };
    expect(spCapsQfDelta(f)).toBe(false);
    expect(clampQfDeltaToMax(f)).toBe(f);
  });

  test('SP category switched off → SP does not filter → QF window is not capped', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      disabledCategories: ['types' as const],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 900,
      qfDeltaAfterMs: 400,
    };
    expect(spCapsQfDelta(f)).toBe(false);
    expect(clampQfDeltaToMax(f)).toBe(f);
  });

  test('SP filtering + SP Time-Delta Power on → clamps QF above the sidepanel max down to the max', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      qfDeltaBeforeMs: 900,
      qfDeltaAfterMs: 400,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 500, after: 250 });
    expect(clampQfDeltaToMax(f)).toEqual({
      ...f,
      qfDeltaBeforeMs: 500,
      qfDeltaAfterMs: 250,
    });
  });

  test('SP filtering → shrinking the sidepanel max clamps the Quick-Filter window', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 100,
      deltaAfterMs: 50,
      qfDeltaBeforeMs: 500,
      qfDeltaAfterMs: 250,
    };
    expect(clampQfDeltaToMax(f)).toEqual({
      ...f,
      qfDeltaBeforeMs: 100,
      qfDeltaAfterMs: 50,
    });
  });

  test('open Quick Filter that filters nothing uses the QF window when Focus filters', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 10_000,
      deltaAfterMs: 10_000,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    const open = {
      quickFilterOpen: true,
      quickFilterActive: false,
      focusFilterActive: true,
      contextPowerHidesSp: true,
    } as const;
    expect(effectiveDeltaContext(f, open)).toEqual({ before: 400, after: 200 });
    expect(effectiveDeltaContext(f, { ...open, quickFilterOpenPowerOff: true })).toEqual({
      before: 400, after: 200,
    });
    expect(effectiveDeltaContext(
      { ...f, qfDeltaContextEnabled: false },
      open,
    )).toEqual({ before: 0, after: 0 });
    expect(deltaFlagsActive(f, open)).toBe(true);
    expect(deltaFlagsActive({ ...f, qfDeltaContextEnabled: false }, open)).toBe(false);
  });

  test('closed Quick Filter uses the side-panel window when only Focus filters', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 10_000,
      qfDeltaAfterMs: 10_000,
      qfDeltaContextEnabled: true,
    };
    const focus = {
      quickFilterOpen: false,
      quickFilterActive: false,
      focusFilterActive: true,
      filtersEnabled: false,
      contextPowerHidesSp: true,
    } as const;
    expect(effectiveDeltaContext(f, focus)).toEqual({ before: 500, after: 250 });
    expect(effectiveDeltaContext(
      { ...f, qfDeltaContextEnabled: false },
      focus,
    )).toEqual({ before: 0, after: 0 });
    expect(effectiveDeltaContext(
      { ...f, deltaContextEnabled: false },
      focus,
    )).toEqual({ before: 0, after: 0 });
    expect(spCapsQfDelta(f)).toBe(false);
  });

  test('open Quick Filter never uses the side-panel window', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
    };
    const open = { quickFilterOpen: true, contextPowerHidesSp: true } as const;
    expect(effectiveDeltaContext(f, open)).toEqual({ before: 0, after: 0 });
    expect(effectiveDeltaContext(f, { ...open, quickFilterActive: true })).toEqual({
      before: 400, after: 200,
    });
    expect(effectiveDeltaContext(
      { ...f, qfDeltaContextEnabled: false },
      { ...open, quickFilterActive: true },
    )).toEqual({ before: 0, after: 0 });
  });

  test('table display: context-power off hides the side-panel window too', () => {
    const f = {
      ...DEFAULT_FILTERS,
      types: ['Write'],
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: false,
    };
    const display = { contextPowerHidesSp: true } as const;
    expect(effectiveDeltaContext(f, { ...display, quickFilterActive: true })).toEqual({
      before: 0, after: 0,
    });
    expect(effectiveDeltaContext(f, display)).toEqual({ before: 0, after: 0 });
    expect(effectiveDeltaContext({ ...f, qfDeltaContextEnabled: true }, display)).toEqual({
      before: 500, after: 250,
    });
  });

  test('QF on → QF Power off falls back to SP window when SP Power is on', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: true,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: false,
    };
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 500, after: 250 });
    expect(f.qfDeltaBeforeMs).toBe(400);
  });

  test('QF on → zeroes when both QF and SP Power are off, without touching stored values (#318)', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      deltaContextEnabled: false,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: false,
    };
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 0, after: 0 });
    expect(f.qfDeltaBeforeMs).toBe(400);
    expect(f.deltaBeforeMs).toBe(500);
  });

  test('QF on → sidepanel category Power does not gate the applied QF window', () => {
    const f = {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 500,
      deltaAfterMs: 250,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      deltaContextEnabled: false,
      qfDeltaContextEnabled: true,
    };
    expect(effectiveDeltaContext(f, qfOn)).toEqual({ before: 400, after: 200 });
  });

  test('master category Power leaves SP and QF Time-Delta toggles alone', () => {
    const armed = {
      ...DEFAULT_FILTERS,
      qfDeltaBeforeMs: 400,
      qfDeltaAfterMs: 200,
      qfDeltaContextEnabled: true,
      deltaContextEnabled: true,
    };
    const off = setAllCategoriesEnabled(armed, false);
    expect(off.deltaContextEnabled).toBe(true);
    expect(off.qfDeltaContextEnabled).toBe(true);
  });
});

describe('dptKey', () => {
  test('pads the sub to three digits', () => {
    expect(dptKey(1, 1)).toBe('1.001');
    expect(dptKey(9, 21)).toBe('9.021');
    expect(dptKey(16, 100)).toBe('16.100');
  });

  test('bare main when sub is missing', () => {
    expect(dptKey(9)).toBe('9');
    expect(dptKey(9, null)).toBe('9');
  });
});

describe('matchesDpt', () => {
  test('exact subtype match only selects that subtype (#180)', () => {
    expect(matchesDpt(['1.001'], 1, 1)).toBe(true);
    expect(matchesDpt(['1.001'], 1, 8)).toBe(false);
    expect(matchesDpt(['1.001'], 1, null)).toBe(false);
    expect(matchesDpt(['1.001'], 5, 1)).toBe(false);
  });

  test('bare main matches every subtype', () => {
    expect(matchesDpt(['1'], 1, 1)).toBe(true);
    expect(matchesDpt(['1'], 1, 8)).toBe(true);
    expect(matchesDpt(['1'], 1, null)).toBe(true);
    expect(matchesDpt(['1'], 11, 1)).toBe(false);
  });

  test('telegram without a DPT never matches', () => {
    expect(matchesDpt(['1.001'], null, null)).toBe(false);
    expect(matchesDpt(['1'], undefined, undefined)).toBe(false);
  });
});

describe('matchesTelegram DPT filtering', () => {
  const telegram = {
    source_address: '1.1.1',
    target_address: '1/2/3',
    simplified_type: 'Write',
    dpt_main: 1,
    dpt_sub: 8,
  };

  test('filters by sub-DPT key', () => {
    expect(matchesTelegram(telegram, { ...DEFAULT_FILTERS, dpts: ['1.008'] })).toBe(true);
    expect(matchesTelegram(telegram, { ...DEFAULT_FILTERS, dpts: ['1.001'] })).toBe(false);
    expect(matchesTelegram(telegram, { ...DEFAULT_FILTERS, dpts: ['1'] })).toBe(true);
  });
});

describe('Read outcome type filters', () => {
  const unanswered = {
    timestamp: '2026-01-01T10:00:00Z',
    source_address: '1.1.1',
    target_address: '1/0/1',
    simplified_type: 'Read',
  };
  const answeredOne = {
    timestamp: '2026-01-01T10:00:10Z',
    source_address: '1.1.1',
    target_address: '1/0/2',
    simplified_type: 'Read',
  };
  const answeredMulti = {
    timestamp: '2026-01-01T10:00:20Z',
    source_address: '1.1.1',
    target_address: '1/0/3',
    simplified_type: 'Read',
  };
  const buffer = [
    unanswered,
    answeredOne,
    {
      timestamp: '2026-01-01T10:00:11Z',
      source_address: '2.0.1',
      target_address: '1/0/2',
      simplified_type: 'Response',
    },
    answeredMulti,
    {
      timestamp: '2026-01-01T10:00:21Z',
      source_address: '2.0.1',
      target_address: '1/0/3',
      simplified_type: 'Response',
    },
    {
      timestamp: '2026-01-01T10:00:22Z',
      source_address: '2.0.2',
      target_address: '1/0/3',
      simplified_type: 'Response',
    },
  ];

  test('plain Read still matches every Read', () => {
    const f = { ...DEFAULT_FILTERS, types: ['Read'] };
    const ctx = buildTelegramMatchContext(buffer, [f]);
    expect(matchesTelegram(unanswered, f, ctx)).toBe(true);
    expect(matchesTelegram(answeredOne, f, ctx)).toBe(true);
    expect(matchesTelegram(answeredMulti, f, ctx)).toBe(true);
  });

  test('outcome tokens narrow Reads using buffer classification', () => {
    const f = { ...DEFAULT_FILTERS, types: [READ_OUTCOME_UNANSWERED] };
    const ctx = buildTelegramMatchContext(buffer, [f]);
    expect(matchesTelegram(unanswered, f, ctx)).toBe(true);
    expect(matchesTelegram(answeredOne, f, ctx)).toBe(false);
    expect(matchesTelegram(answeredMulti, f, ctx)).toBe(false);

    const multi = { ...DEFAULT_FILTERS, types: [READ_OUTCOME_ANSWERED_MULTI] };
    const multiCtx = buildTelegramMatchContext(buffer, [multi]);
    expect(matchesTelegram(answeredMulti, multi, multiCtx)).toBe(true);
    expect(matchesTelegram(answeredOne, multi, multiCtx)).toBe(false);
  });

  test('countFilterOptions tallies outcome buckets', () => {
    const counts = countFilterOptions(buffer);
    expect(counts.types.Read).toBe(3);
    expect(counts.types[READ_OUTCOME_UNANSWERED]).toBe(1);
    expect(counts.types[READ_OUTCOME_ANSWERED_ONE]).toBe(1);
    expect(counts.types[READ_OUTCOME_ANSWERED_MULTI]).toBe(1);
  });

  test('toggle helpers normalise all three leaves to plain Read', () => {
    let types: string[] = [];
    types = toggleReadOutcome(types, READ_OUTCOME_UNANSWERED);
    types = toggleReadOutcome(types, READ_OUTCOME_ANSWERED_ONE);
    types = toggleReadOutcome(types, READ_OUTCOME_ANSWERED_MULTI);
    expect(types).toEqual(['Read']);
    expect(readTypeSelectionState(types)).toBe('on');
    expect(answeredReadSelectionState(types)).toBe('on');

    types = toggleReadOutcome(types, READ_OUTCOME_UNANSWERED);
    expect(types.sort()).toEqual([READ_OUTCOME_ANSWERED_MULTI, READ_OUTCOME_ANSWERED_ONE].sort());
    expect(readTypeSelectionState(types)).toBe('partial');

    types = toggleAnsweredReadParent(types);
    expect(types).toEqual([]);
    types = toggleReadTypeParent(types);
    expect(types).toEqual(['Read']);
  });

  test('typesForHistoryApi collapses outcome tokens to Read', () => {
    expect(typesForHistoryApi([READ_OUTCOME_UNANSWERED, 'Write', READ_OUTCOME_ANSWERED_ONE]))
      .toEqual(['Read', 'Write']);
  });
});

describe('matchesTelegram direction filtering (#194)', () => {
  const incoming = { source_address: '1.1.1', target_address: '1/2/3', simplified_type: 'Write', direction: 'Incoming' };
  const outgoing = { ...incoming, direction: 'Outgoing' };
  const undirected = { ...incoming, direction: null };

  test('filters by direction', () => {
    expect(matchesTelegram(incoming, { ...DEFAULT_FILTERS, directions: ['Outgoing'] })).toBe(false);
    expect(matchesTelegram(outgoing, { ...DEFAULT_FILTERS, directions: ['Outgoing'] })).toBe(true);
    expect(matchesTelegram(incoming, { ...DEFAULT_FILTERS, directions: ['Incoming', 'Outgoing'] })).toBe(true);
  });

  test('is orthogonal to the type filter', () => {
    expect(matchesTelegram(outgoing, { ...DEFAULT_FILTERS, types: ['Write'], directions: ['Outgoing'] })).toBe(true);
    expect(matchesTelegram(outgoing, { ...DEFAULT_FILTERS, types: ['Read'], directions: ['Outgoing'] })).toBe(false);
  });

  test('telegrams without a direction pass only when unfiltered', () => {
    expect(matchesTelegram(undirected, DEFAULT_FILTERS)).toBe(true);
    expect(matchesTelegram(undirected, { ...DEFAULT_FILTERS, directions: ['Incoming'] })).toBe(false);
  });
});

describe('matchesTelegram source/target combination (#275)', () => {
  const t = { source_address: '1.2.3', target_address: '0/1/2', simplified_type: 'Write' };

  test('source and target always combine with AND', () => {
    const f = { ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2'] };
    expect(matchesTelegram(t, f)).toBe(true);
    expect(matchesTelegram({ ...t, target_address: '9/9/9' }, f)).toBe(false);
    expect(matchesTelegram({ ...t, source_address: '9.9.9' }, f)).toBe(false);
  });

  test('legacy sourceTargetRelation="OR" is ignored and applied as AND', () => {
    const legacy = { ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2'], sourceTargetRelation: 'OR' as const };
    expect(matchesTelegram({ ...t, target_address: '9/9/9' }, legacy)).toBe(false);
    expect(matchesTelegram(t, legacy)).toBe(true);
  });
});

describe('filter sets OR (multi-filter-set-or)', () => {
  test('matchesAnyFilterSet ORs applied sets; empty set is dropped', () => {
    const a = { source_address: '1.1.1', target_address: '9/9/9', simplified_type: 'Write' };
    const b = { source_address: '9.9.9', target_address: '0/1/2', simplified_type: 'Write' };
    const drop = { source_address: '2.2.2', target_address: '3/3/3', simplified_type: 'Write' };
    const sets = [
      createFilterSet({ id: 'a', name: 'A', filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'] } }),
      createFilterSet({ id: 'b', name: 'B', filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] } }),
      createFilterSet({ id: 'empty', name: 'Empty' }),
    ];
    const applied = appliedFilterSets(sets);
    expect(applied).toHaveLength(2);
    expect(matchesAnyFilterSet(a, applied)).toBe(true);
    expect(matchesAnyFilterSet(b, applied)).toBe(true);
    expect(matchesAnyFilterSet(drop, applied)).toBe(false);
  });

  test('matchesAnyFilterSet with no applied sets is false (OR of zero; display allow-all is elsewhere)', () => {
    const t = { source_address: '1.1.1', target_address: '0/1/2', simplified_type: 'Write' };
    expect(matchesAnyFilterSet(t, [])).toBe(false);
    expect(appliedFilterSets([createFilterSet({ id: 'empty' })])).toEqual([]);
  });

  test('Power-off set is excluded from appliedFilterSets', () => {
    const sets = [
      createFilterSet({ id: 'a', name: 'A', filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'] } }),
      createFilterSet({
        id: 'b', name: 'B', enabled: false,
        filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] },
      }),
    ];
    const applied = appliedFilterSets(sets);
    expect(applied).toHaveLength(1);
    expect(applied[0]!.sources).toEqual(['1.1.1']);
  });

  test('hasAnyFilterSetEnabled is true while any set Power is on', () => {
    expect(hasAnyFilterSetEnabled([
      createFilterSet({ id: 'a', enabled: false }),
      createFilterSet({ id: 'b', enabled: true }),
    ])).toBe(true);
    expect(hasAnyFilterSetEnabled([
      createFilterSet({ id: 'a', enabled: false }),
    ])).toBe(false);
  });

  test('masterEnabledFromFilterSetTransition: first set on / last set off', () => {
    const aOn = createFilterSet({ id: 'a', enabled: true });
    const aOff = createFilterSet({ id: 'a', enabled: false });
    const bOff = createFilterSet({ id: 'b', enabled: false });
    expect(masterEnabledFromFilterSetTransition([aOff, bOff], [aOn, bOff])).toBe(true);
    expect(masterEnabledFromFilterSetTransition([aOn, bOff], [aOff, bOff])).toBe(false);
    expect(masterEnabledFromFilterSetTransition([aOn, bOff], [aOn, bOff])).toBe(null);
    expect(masterEnabledFromFilterSetTransition([aOff], [aOff])).toBe(null);
  });

  test('unionAppliedFilterAddresses unions PA/GA across applied sets', () => {
    const applied = appliedFilterSets([
      createFilterSet({ id: 'a', filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'], targets: ['0/1/1'] } }),
      createFilterSet({ id: 'b', filters: { ...DEFAULT_FILTERS, sources: ['1.1.2'], targets: ['0/1/1'] } }),
      createFilterSet({ id: 'off', enabled: false, filters: { ...DEFAULT_FILTERS, sources: ['9.9.9'] } }),
    ]);
    expect(unionAppliedFilterAddresses(applied, 'sources').sort()).toEqual(['1.1.1', '1.1.2']);
    expect(unionAppliedFilterAddresses(applied, 'targets')).toEqual(['0/1/1']);
  });

  test('addressesFromSpMatchingTelegrams collects PA/GA from SP matches only', () => {
    const applied = appliedFilterSets([
      createFilterSet({ id: 'a', filters: { ...DEFAULT_FILTERS, types: ['Write'] } }),
    ]);
    const telegrams = [
      { source_address: '1.1.1', target_address: '0/1/1', simplified_type: 'Write' },
      { source_address: '1.1.2', target_address: '0/1/2', simplified_type: 'Read' },
      { source_address: '1.1.3', target_address: '0/1/1', simplified_type: 'Write' },
    ];
    const fromSp = addressesFromSpMatchingTelegrams(telegrams, applied);
    expect(fromSp.sources.sort()).toEqual(['1.1.1', '1.1.3']);
    expect(fromSp.targets).toEqual(['0/1/1']);
  });

  test('focusAddressesFromAppliedFilters unions selections with SP-matched addresses', () => {
    const applied = appliedFilterSets([
      createFilterSet({ id: 'sel', filters: { ...DEFAULT_FILTERS, sources: ['9.9.9'] } }),
      createFilterSet({ id: 'type', filters: { ...DEFAULT_FILTERS, types: ['Write'] } }),
    ]);
    const telegrams = [
      { source_address: '1.1.1', target_address: '0/1/1', simplified_type: 'Write' },
      { source_address: '1.1.2', target_address: '0/1/2', simplified_type: 'Read' },
    ];
    const focus = focusAddressesFromAppliedFilters(applied, telegrams);
    expect(focus.sources.sort()).toEqual(['1.1.1', '9.9.9']);
    expect(focus.targets).toEqual(['0/1/1']);
  });

  test('removeFilterSet keeps the active set when a different set is deleted', () => {
    const a = createFilterSet({ id: 'a', name: '1' });
    const b = createFilterSet({ id: 'b', name: '2' });
    const c = createFilterSet({ id: 'c', name: '3' });
    const kept = removeFilterSet([a, b, c], 'b', 'c');
    expect(kept.sets.map(s => s.id)).toEqual(['a', 'c']);
    expect(kept.activeId).toBe('c');
  });

  test('removeFilterSet selects the neighbor when the active set is deleted', () => {
    const a = createFilterSet({ id: 'a', name: '1' });
    const b = createFilterSet({ id: 'b', name: '2' });
    const c = createFilterSet({ id: 'c', name: '3' });
    const middle = removeFilterSet([a, b, c], 'b', 'b');
    expect(middle.sets.map(s => s.id)).toEqual(['a', 'c']);
    expect(middle.activeId).toBe('a');
    const first = removeFilterSet([a, b, c], 'a', 'a');
    expect(first.sets.map(s => s.id)).toEqual(['a', 'b', 'c']);
    expect(first.sets[0]!.name).toBe('Default');
    expect(first.activeId).toBe('a');
  });

  test('addFilterSet appends an empty set and selects it', () => {
    const base = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] });
    const { sets, activeId } = addFilterSet(base);
    expect(sets).toHaveLength(2);
    expect(sets[0]!.filters.sources).toEqual(['1.1.1']);
    expect(sets[1]!.filters.sources).toEqual([]);
    expect(sets[1]!.filters.targets).toEqual([]);
    expect(sets[1]!.enabled).toBe(true);
    expect(activeId).toBe(sets[1]!.id);
    expect(sets[0]!.name).toBe('Default');
    expect(sets[1]!.name).toBe('Set 1');
  });

  test('addFilterSet uses the next free Set N when Set 1 is taken', () => {
    const base = [
      createFilterSet({ id: 'fs-a', name: 'Default' }),
      createFilterSet({ id: 'fs-b', name: 'Set 1' }),
    ];
    const { sets } = addFilterSet(base);
    expect(sets[2]!.name).toBe('Set 2');
  });

  test('toggleNamedFilterSetValue creates Telegram List and toggles there', () => {
    const base = [createFilterSet({ id: 'fs-a', name: 'Set 1' })];
    const added = toggleNamedFilterSetValue(base, TELEGRAM_LIST_FILTER_SET_NAME, 'sources', '1.1.1');
    expect(added.sets).toHaveLength(2);
    expect(added.sets[0]!.filters.sources).toEqual([]);
    const list = findFilterSetByName(added.sets, TELEGRAM_LIST_FILTER_SET_NAME)!;
    expect(list.name).toBe('Telegram List');
    expect(list.filters.sources).toEqual(['1.1.1']);
    expect(list.enabled).toBe(true);
    expect(added.activeId).toBe(list.id);

    const cleared = toggleNamedFilterSetValue(added.sets, TELEGRAM_LIST_FILTER_SET_NAME, 'sources', '1.1.1');
    expect(findFilterSetByName(cleared.sets, TELEGRAM_LIST_FILTER_SET_NAME)!.filters.sources).toEqual([]);
    expect(cleared.sets).toHaveLength(2);
  });

  test('toggleNamedFilterSetValue does not touch other sets', () => {
    const other = createFilterSet({
      id: 'fs-other',
      name: 'HVAC',
      filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] },
    });
    const list = createFilterSet({
      id: 'fs-list',
      name: TELEGRAM_LIST_FILTER_SET_NAME,
      filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'] },
    });
    const next = toggleNamedFilterSetValue(
      [other, list], TELEGRAM_LIST_FILTER_SET_NAME, 'targets', '9/9/9',
    );
    expect(next.sets.find(s => s.id === 'fs-other')!.filters.targets).toEqual(['0/1/2']);
    expect(next.sets.find(s => s.id === 'fs-list')!.filters).toEqual({
      ...DEFAULT_FILTERS,
      sources: ['1.1.1'],
      targets: ['9/9/9'],
    });
  });

  test('addFilterSet empty set does not inherit the previous set’s selections', () => {
    const base = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Set 1');
    // Simulate a buggy in-place mutation of a shared sources array.
    base[0]!.filters.sources.push('9.9.9');
    const { sets } = addFilterSet(base, { atStart: true });
    expect(sets[0]!.id).toBe(base[0]!.id);
    expect(sets[0]!.name).toBe('Default');
    expect(sets[0]!.filters.sources).toEqual(['1.1.1', '9.9.9']);
    expect(sets[1]!.filters.sources).toEqual([]);
    expect(sets[0]!.filters.sources).not.toBe(sets[1]!.filters.sources);
  });

  test('withTimeDelta gives each call its own leaf arrays', () => {
    const a = createFilterSet({ filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'] } });
    const td = { beforeMs: 100, afterMs: 0, enabled: true };
    const mirrored = withTimeDelta(a.filters, td);
    expect(mirrored.sources).toEqual(['1.1.1']);
    expect(mirrored.sources).not.toBe(a.filters.sources);
    mirrored.sources.push('9.9.9');
    expect(a.filters.sources).toEqual(['1.1.1']);
  });

  test('addFilterSet atStart inserts after the pinned set; afterId on the following line', () => {
    const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
    const b = { ...createFilterSet({ id: 'fs-b', name: 'HVAC' }), filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] } };
    const top = addFilterSet([a, b], { atStart: true });
    expect(top.sets).toHaveLength(3);
    expect(top.sets[0]!.id).toBe(a.id);
    expect(top.sets[0]!.name).toBe('Default');
    expect(top.sets[1]!.filters).toEqual(DEFAULT_FILTERS);
    expect(top.sets[2]!.id).toBe(b.id);
    expect(top.activeId).toBe(top.sets[1]!.id);

    const inserted = addFilterSet([a, b], { afterId: a.id });
    expect(inserted.sets).toHaveLength(3);
    expect(inserted.sets[0]!.id).toBe(a.id);
    expect(inserted.sets[1]!.filters).toEqual(DEFAULT_FILTERS);
    expect(inserted.sets[2]!.id).toBe(b.id);
    expect(inserted.activeId).toBe(inserted.sets[1]!.id);
    expect(inserted.sets[1]!.name).toBe('Set 1');

    const dup = addFilterSet([a, b], { duplicateId: a.id });
    expect(dup.sets).toHaveLength(3);
    expect(dup.sets[1]!.filters.sources).toEqual(['1.1.1']);
    expect(dup.sets[1]!.id).not.toBe(a.id);
    expect(dup.sets[1]!.name).toBe('Set 1');

    const dupTop = addFilterSet([a, b], { duplicateId: a.id, atStart: true });
    expect(dupTop.sets[0]!.id).toBe(a.id);
    expect(dupTop.sets[1]!.filters.sources).toEqual(['1.1.1']);
    expect(dupTop.sets[1]!.id).not.toBe(a.id);
  });

  test('the pinned set stays first, keeps the name Default, and cannot be removed', () => {
    const named = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht');
    const pinned = pinDefaultFilterSet(named);
    expect(pinned[0]!.id).toBe('fs-default');
    expect(pinned[0]!.name).toBe('Default');
    expect(pinned[0]!.filters.sources).toEqual(['1.1.1']);

    const moved = pinDefaultFilterSet([
      createFilterSet({ id: 'fs-b', name: 'HVAC' }),
      { ...named[0]!, name: 'Other' },
    ]);
    expect(moved.map(s => s.id)).toEqual(['fs-default', 'fs-b']);
    expect(moved[0]!.name).toBe('Default');

    const kept = removeFilterSet(moved, 'fs-default', 'fs-b');
    expect(kept.sets.map(s => s.id)).toEqual(['fs-default', 'fs-b']);
    expect(kept.activeId).toBe('fs-b');
  });

  test('ensureSoleFilterSetActive leaves set enabled flags unchanged (no leaf coupling)', () => {
    const emptyOn = [createFilterSet({ id: 'empty', enabled: true })];
    expect(ensureSoleFilterSetActive(emptyOn)).toBe(emptyOn);
    expect(emptyOn[0]!.enabled).toBe(true);

    const two = [
      createFilterSet({ id: 'a', enabled: false, filters: { ...DEFAULT_FILTERS, sources: ['1.1.1'] } }),
      createFilterSet({ id: 'b', enabled: true }),
    ];
    expect(ensureSoleFilterSetActive(two)).toBe(two);
    expect(two[0]!.enabled).toBe(false);
    expect(two[1]!.enabled).toBe(true);
  });
});

test('countFilterOptions tallies telegrams per filter option', () => {
  const t = (source_address: string, target_address: string, simplified_type: string, dpt_main: number | null, dpt_sub: number | null) =>
    ({ source_address, target_address, simplified_type, direction: 'Incoming', dpt_main, dpt_sub });
  const counts = countFilterOptions([
    t('1.1.1', '1/0/1', 'Write', 9, 1),
    t('1.1.1', '1/0/2', 'Write', 9, 4),
    t('1.1.2', '1/0/1', 'Read', 9, 1),
    t('1.1.2', '2/0/0', 'Write', 14, null),
    t('1.1.3', '3/0/0', 'Write', null, null),
  ]);
  expect(counts.sources).toEqual({ '1.1.1': 2, '1.1.2': 2, '1.1.3': 1 });
  expect(counts.targets).toEqual({ '1/0/1': 2, '1/0/2': 1, '2/0/0': 1, '3/0/0': 1 });
  expect(counts.types).toEqual({ Write: 4, Read: 1 });
  expect(counts.directions).toEqual({ Incoming: 5 });
  // Subtypes count under their own key and under the bare main type.
  expect(counts.dpts).toEqual({ '9.001': 2, '9.004': 1, '9': 3, '14': 1 });
});

test('countFilteredBufferOptions is x over the SP-filtered buffer; y is the unfiltered tally', () => {
  const t = (source_address: string, simplified_type: string) =>
    ({ source_address, target_address: '1/0/1', simplified_type, direction: 'Incoming', dpt_main: null, dpt_sub: null });
  const buffer = [
    t('1.1.1', 'Write'),
    t('1.1.1', 'Read'),
    t('1.1.2', 'Write'),
  ];
  const y = countFilterOptions(buffer);
  const x = countFilteredBufferOptions(buffer, { ...DEFAULT_FILTERS, types: ['Write'] });
  expect(y.sources).toEqual({ '1.1.1': 2, '1.1.2': 1 });
  expect(x.sources).toEqual({ '1.1.1': 1, '1.1.2': 1 });
  expect(x.types).toEqual({ Write: 2 });
  expect(needFilteredBufferCounts(true, { ...DEFAULT_FILTERS, types: ['Write'] })).toBe(true);
  expect(needFilteredBufferCounts(false, { ...DEFAULT_FILTERS, types: ['Write'] })).toBe(false);
  expect(needFilteredBufferCounts(true, DEFAULT_FILTERS)).toBe(false);
  // OR across applied sets.
  const orX = countFilteredBufferOptions(buffer, [
    { ...DEFAULT_FILTERS, sources: ['1.1.1'] },
    { ...DEFAULT_FILTERS, types: ['Write'] },
  ]);
  expect(orX.sources).toEqual({ '1.1.1': 2, '1.1.2': 1 });
  expect(needFilteredBufferCounts(true, [{ ...DEFAULT_FILTERS, types: ['Write'] }])).toBe(true);
  expect(needFilteredBufferCounts(true, [])).toBe(false);
});

test('countFacetFilterOptions tallies each category with the other categories applied', () => {
  const t = (source_address: string, target_address: string, simplified_type: string) =>
    ({ source_address, target_address, simplified_type, direction: 'Incoming', dpt_main: null, dpt_sub: null });
  const buffer = [
    t('1.1.1', '0/1/1', 'Write'),
    t('1.1.1', '0/1/2', 'Read'),
    t('1.1.2', '0/1/1', 'Write'),
    t('1.1.3', '0/1/1', 'Write'),
  ];
  // Type=Write only: Source facet ignores Type → full buffer; Type facet ignores Type → full buffer;
  // Target facet applies Type=Write.
  const writeOnly = { ...DEFAULT_FILTERS, types: ['Write'] };
  const facet = countFacetFilterOptions(buffer, writeOnly);
  expect(facet.sources).toEqual({ '1.1.1': 1, '1.1.2': 1, '1.1.3': 1 }); // Write rows only
  expect(facet.targets).toEqual({ '0/1/1': 3 }); // Write→0/1/1 only (0/1/2 is Read)
  expect(facet.types).toEqual({ Write: 3, Read: 1 }); // other cats empty → full buffer
  expect(facet.directions).toEqual({ Incoming: 4 });

  // Source=1.1.1 + Type=Write: Source facet applies Type only; Type facet applies Source only.
  const srcAndType = { ...DEFAULT_FILTERS, sources: ['1.1.1'], types: ['Write'] };
  const facet2 = countFacetFilterOptions(buffer, srcAndType);
  // omit sources → Type=Write → Write telegrams from every source
  expect(facet2.sources).toEqual({ '1.1.1': 1, '1.1.2': 1, '1.1.3': 1 });
  // omit types → Source=1.1.1 → Write + Read from 1.1.1
  expect(facet2.types).toEqual({ Write: 1, Read: 1 });
  expect(facet2.directions).toEqual({ Incoming: 2 });
  // empty applied → same as full buffer
  expect(countFacetFilterOptions(buffer, [])).toEqual(countFilterOptions(buffer));
});

test('facet filters use only active categories; set checkbox does not gate them', () => {
  const t = (source_address: string, simplified_type: string) =>
    ({ source_address, target_address: '0/1/1', simplified_type, direction: 'Incoming', dpt_main: null, dpt_sub: null });
  const buffer = [t('1.1.1', 'Write'), t('1.1.1', 'Read'), t('1.1.2', 'Write')];
  const on = {
    ...DEFAULT_FILTERS,
    sources: ['1.1.1'],
    types: ['Write'],
    disabledCategories: [] as const,
  };
  const typePowerOff = {
    ...on,
    disabledCategories: ['types'] as FilterSection[],
  };
  // Category Power off → Type drops from facet filters (same as matching).
  expect(filtersForFacetCounts(typePowerOff).types).toEqual([]);
  expect(enabledFilters(typePowerOff).types).toEqual([]);
  // Source facet with Type active: only Write rows.
  expect(countFacetFilterOptions(buffer, filtersForFacetCounts(on)).sources).toEqual({
    '1.1.1': 1, '1.1.2': 1,
  });
  // Source facet with Type Power off: no other active cats → full buffer sources.
  expect(countFacetFilterOptions(buffer, filtersForFacetCounts(typePowerOff)).sources).toEqual({
    '1.1.1': 2, '1.1.2': 1,
  });
  // Set checkbox off: matching drops the set; facet helpers still expose its active cats.
  const setOff = {
    ...createFilterSet({ id: 'a', name: 'A', filters: on }),
    enabled: false,
  };
  expect(appliedFilterSets([setOff])).toEqual([]);
  expect(appliedFilterSetsForFacets([setOff])[0]?.types).toEqual(['Write']);
});

test('spFilterLeavesNothing: buffer has telegrams, the SP filter passes none', () => {
  const t = (simplified_type: string) =>
    ({ source_address: '1.1.1', target_address: '1/0/1', simplified_type, direction: 'Incoming', dpt_main: null, dpt_sub: null });
  const buffer = [t('Write'), t('Write')];
  const y = countFilterOptions(buffer);
  const none = countFilteredBufferOptions(buffer, { ...DEFAULT_FILTERS, types: ['Read'] });
  const some = countFilteredBufferOptions(buffer, { ...DEFAULT_FILTERS, types: ['Write'] });
  expect(spFilterLeavesNothing(y, none)).toBe(true);
  expect(spFilterLeavesNothing(y, some)).toBe(false);
  // Empty buffer: nothing was filtered away. Missing tallies: unknown.
  expect(spFilterLeavesNothing(countFilterOptions([]), countFilterOptions([]))).toBe(false);
  expect(spFilterLeavesNothing(y, undefined)).toBe(false);
  expect(spFilterLeavesNothing(undefined, none)).toBe(false);
});

test('adjustFilterCounts matches a full recount after a prepend and a tail drop', () => {
  const t = (source_address: string, target_address: string, simplified_type: string, dpt_main: number | null, dpt_sub: number | null) =>
    ({ source_address, target_address, simplified_type, direction: 'Incoming', dpt_main, dpt_sub });
  const older = [
    t('1.1.1', '1/0/1', 'Write', 9, 1),
    t('1.1.2', '1/0/1', 'Read', 9, 1),
  ];
  const added = t('1.1.3', '3/0/0', 'Write', 14, null);
  const base = countFilterOptions(older);
  const adjusted = adjustFilterCounts(base, [added], [older[1]]);
  expect(adjusted).toEqual(countFilterOptions([added, older[0]]));
  expect(adjusted.sources['1.1.2']).toBeUndefined();
});

describe('resolveFilterCounts', () => {
  const t = (source_address: string) =>
    ({ source_address, target_address: '1/0/1', simplified_type: 'Write', direction: 'Incoming', dpt_main: null, dpt_sub: null });
  const a = t('1.1.1');
  const b = t('1.1.2');

  test('tallies nothing while no pane needs the counts', () => {
    const prev = { counts: countFilterOptions([a]), live: true };
    expect(resolveFilterCounts(prev, [b, a], false, { added: [b], removed: [] })).toBe(prev.counts);
    expect(resolveFilterCounts(null, [a], false).sources).toEqual({});
  });

  test('steps live counts by the edit', () => {
    const prev = { counts: countFilterOptions([a]), live: true };
    const next = resolveFilterCounts(prev, [b, a], true, { added: [b], removed: [] });
    expect(next.sources).toEqual({ '1.1.1': 1, '1.1.2': 1 });
    // The previous counts are another reader's snapshot and stay as they were.
    expect(prev.counts.sources).toEqual({ '1.1.1': 1 });
  });

  test('counts the list in full when the last counts are stale or the edit is unknown', () => {
    const stale = { counts: countFilterOptions([a]), live: false };
    // Stepping would add b to counts that no longer match the list.
    expect(resolveFilterCounts(stale, [b], true, { added: [b], removed: [] }).sources).toEqual({ '1.1.2': 1 });
    const live = { counts: countFilterOptions([a]), live: true };
    expect(resolveFilterCounts(live, [b], true, null).sources).toEqual({ '1.1.2': 1 });
    expect(resolveFilterCounts(null, [a, b], true).sources).toEqual({ '1.1.1': 1, '1.1.2': 1 });
  });
});

describe('switching single filters off (#437)', () => {
  const base = { ...DEFAULT_FILTERS, sources: ['1.1.1', '1.1.2'], targets: ['1/0/1'], types: ['Write'], dpts: ['9.001'] };

  test('toggleFilterDisabled switches one entry off and on again', () => {
    const off = toggleFilterDisabled(base, 'sources', '1.1.2');
    expect(off.disabled).toEqual(['sources:1.1.2']);
    expect(isFilterDisabled(off, 'sources', '1.1.2')).toBe(true);
    expect(isFilterDisabled(off, 'sources', '1.1.1')).toBe(false);
    // the same value in another category is a different entry
    expect(isFilterDisabled(off, 'targets', '1.1.2')).toBe(false);
    expect(toggleFilterDisabled(off, 'sources', '1.1.2').disabled).toEqual([]);
    // the selections themselves are untouched
    expect(off.sources).toEqual(base.sources);
  });

  test('enabledFilters leaves the switched-off entries out', () => {
    const f = { ...base, disabled: ['sources:1.1.2', 'types:Write'] };
    const on = enabledFilters(f);
    expect(on.sources).toEqual(['1.1.1']);
    expect(on.types).toEqual([]);
    expect(on.targets).toEqual(['1/0/1']);
    expect(on.dpts).toEqual(['9.001']);
    expect(on.disabled).toEqual([]);
    // nothing switched off: the very same object, so memos downstream hold
    expect(enabledFilters(base)).toBe(base);
  });

  test('a switched-off entry no longer filters', () => {
    const t = { source_address: '1.1.9', target_address: '1/0/1', simplified_type: 'Write', direction: 'Incoming', dpt_main: 9, dpt_sub: 1 };
    expect(matchesTelegram(t, enabledFilters(base))).toBe(false);          // source 1.1.9 not selected
    const withoutSources = { ...base, disabled: ['sources:1.1.1', 'sources:1.1.2'] };
    expect(matchesTelegram(t, enabledFilters(withoutSources))).toBe(true); // category now unfiltered
  });

  test('switching everything off means no filter at all', () => {
    const all = { ...base, disabled: ['sources:1.1.1', 'sources:1.1.2', 'targets:1/0/1', 'types:Write', 'dpts:9.001'] };
    expect(hasActiveFilters(enabledFilters(all))).toBe(false);
    expect(countSelections(all)).toBe(5);
    expect(countSelections(enabledFilters(all))).toBe(0);
  });

  test('pruneDisabled forgets markers of entries that are no longer selected', () => {
    const f = { ...base, sources: ['1.1.1'], disabled: ['sources:1.1.2', 'targets:1/0/1', 'types:Read'] };
    expect(pruneDisabled(f).disabled).toEqual(['targets:1/0/1']);
    expect(pruneDisabled(base)).toBe(base);
    const clean = { ...base, disabled: ['targets:1/0/1'] };
    expect(pruneDisabled(clean)).toBe(clean);
  });
});

describe('category on/off toggles', () => {
  const base = { ...DEFAULT_FILTERS, sources: ['1.1.1'], targets: ['1/0/1'], types: ['Write'], directions: ['Incoming'], dpts: ['9.001'] };

  test('toggleCategoryEnabled switches a section off and on again', () => {
    const off = toggleCategoryEnabled(base, 'sources');
    expect(off.disabledCategories).toEqual(['sources']);
    expect(isCategoryEnabled(off, 'sources')).toBe(false);
    expect(isCategoryEnabled(off, 'targets')).toBe(true);
    expect(off.sources).toEqual(base.sources);
    expect(toggleCategoryEnabled(off, 'sources').disabledCategories).toEqual([]);
  });

  test('enabledFilters clears a disabled category, including Type→directions', () => {
    const f = { ...base, disabledCategories: ['types' as const, 'dpts' as const] };
    const on = enabledFilters(f);
    expect(on.types).toEqual([]);
    expect(on.directions).toEqual([]);
    expect(on.dpts).toEqual([]);
    expect(on.sources).toEqual(['1.1.1']);
    expect(on.targets).toEqual(['1/0/1']);
    expect(on.disabledCategories).toEqual([]);
  });
});

test('namedFilterWriteAdds: only a write that adds a value counts', () => {
  const empty = [createFilterSet({ id: 'a', name: 'Default' })];
  const added = writeNamedFilterSetValues(empty, TELEGRAM_LIST_FILTER_SET_NAME, 'sources', ['1.1.5'], 'exclusive').sets;
  expect(namedFilterWriteAdds(empty, added, TELEGRAM_LIST_FILTER_SET_NAME, 'sources')).toBe(true);
  const removed = writeNamedFilterSetValues(added, TELEGRAM_LIST_FILTER_SET_NAME, 'sources', ['1.1.5'], 'exclusive').sets;
  expect(namedFilterWriteAdds(added, removed, TELEGRAM_LIST_FILTER_SET_NAME, 'sources')).toBe(false);
  expect(namedFilterWriteAdds(added, added, TELEGRAM_LIST_FILTER_SET_NAME, 'sources')).toBe(false);
});
