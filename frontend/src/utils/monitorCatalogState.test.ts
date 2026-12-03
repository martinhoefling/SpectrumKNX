import { beforeEach, describe, expect, it } from 'vitest';
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  PROTECTED_LIST_ID,
  addView,
  findView,
  seedMonitorCatalog,
  setActiveTarget,
} from './monitorViews';
import {
  initMonitorCatalog,
  normalizeListPower,
  patchListView,
  patchVisuView,
  setTargetAddresses,
  targetAddressLists,
} from './monitorCatalogState';

beforeEach(() => localStorage.clear());

const seed = () => seedMonitorCatalog({ quickFilter: { enabled: false } });

describe('per-list sort', () => {
  it('two list instances keep independent sort configs', () => {
    let catalog = seed();
    catalog = patchListView(catalog, FIXED_LIST_ID, l => ({
      ...l,
      sort: [{ key: 'timestamp', direction: 'asc' }],
    }));
    catalog = patchListView(catalog, PROTECTED_LIST_ID, l => ({
      ...l,
      sort: [{ key: 'target_address', direction: 'desc' }],
    }));
    expect(findView(catalog, FIXED_LIST_ID)!.list!.sort).toEqual([
      { key: 'timestamp', direction: 'asc' },
    ]);
    expect(findView(catalog, PROTECTED_LIST_ID)!.list!.sort).toEqual([
      { key: 'target_address', direction: 'desc' },
    ]);
  });
});

describe('patchListView / patchVisuView', () => {
  it('returns the same catalog when nothing changes', () => {
    const catalog = seed();
    expect(patchListView(catalog, FIXED_LIST_ID, l => l)).toBe(catalog);
    expect(patchVisuView(catalog, FIXED_VISU_ID, v => v)).toBe(catalog);
  });

  it('ignores ids of the wrong type', () => {
    const catalog = seed();
    expect(patchListView(catalog, FIXED_VISU_ID, l => ({ ...l, listFollow: false }))).toBe(catalog);
    expect(patchVisuView(catalog, FIXED_LIST_ID, v => ({ ...v, plot: ['1/1/1'] }))).toBe(catalog);
  });

  it('turns a column power off when its Focus-Filter list is empty', () => {
    const catalog = seed();
    const next = patchListView(catalog, FIXED_LIST_ID, l => ({ ...l, targetFocusOn: true, sourceFocusOn: true }));
    const list = findView(next, FIXED_LIST_ID)!.list!;
    expect(list.targetFocusOn).toBe(false);
    expect(list.sourceFocusOn).toBe(false);
  });

  it('keeps the power on while addresses remain', () => {
    const list = findView(seed(), FIXED_LIST_ID)!.list!;
    const armed = { ...list, focusFilterGas: ['1/1/1'], targetFocusOn: true };
    expect(normalizeListPower(armed)).toBe(armed);
  });
});

describe('setTargetAddresses', () => {
  it('writes GAs to the target list Focus-Filter and arms the power from empty', () => {
    const catalog = seed();
    expect(catalog.activeTargetId).toBe(PROTECTED_LIST_ID);
    const next = setTargetAddresses(catalog, 'ga', ['1/1/1']);
    const list = findView(next, PROTECTED_LIST_ID)!.list!;
    expect(list.focusFilterGas).toEqual(['1/1/1']);
    expect(list.targetFocusOn).toBe(true);
    // The fixed list is untouched.
    expect(findView(next, FIXED_LIST_ID)!.list!.focusFilterGas).toEqual([]);
    expect(targetAddressLists(next)).toEqual({ gas: ['1/1/1'], devices: [] });
  });

  it('writes devices to the source Focus-Filter', () => {
    const next = setTargetAddresses(seed(), 'pa', ['1.1.1']);
    const list = findView(next, PROTECTED_LIST_ID)!.list!;
    expect(list.focusFilterDevices).toEqual(['1.1.1']);
    expect(list.sourceFocusOn).toBe(true);
  });

  it('does not re-arm a power the user switched off while addresses remain', () => {
    let catalog = setTargetAddresses(seed(), 'ga', ['1/1/1']);
    catalog = patchListView(catalog, PROTECTED_LIST_ID, l => ({ ...l, targetFocusOn: false }));
    const next = setTargetAddresses(catalog, 'ga', ['1/1/1', '1/1/2']);
    expect(findView(next, PROTECTED_LIST_ID)!.list!.targetFocusOn).toBe(false);
  });

  it('writes to a visualization target\'s plot', () => {
    let catalog = addView(seed(), 'visualizer');
    const visu = catalog.views[catalog.views.length - 1]!;
    catalog = setActiveTarget(catalog, visu.id) ?? catalog;
    expect(catalog.activeTargetId).toBe(visu.id);
    const next = setTargetAddresses(catalog, 'ga', ['2/2/2']);
    expect(findView(next, visu.id)!.visu!.plot).toEqual(['2/2/2']);
    expect(targetAddressLists(next).gas).toEqual(['2/2/2']);
  });
});

describe('initMonitorCatalog', () => {
  const ws = (over: Partial<NonNullable<Parameters<typeof initMonitorCatalog>[0]['workspace']>> = {}) => ({
    activeViewId: FIXED_VISU_ID,
    plot: [] as string[],
    lastSeenAddresses: [] as string[],
    lastSeenMode: 'ga' as const,
    ...over,
  });

  it('opens the fixed list without a workspace', () => {
    const catalog = initMonitorCatalog({ catalog: { ...seed(), activeViewId: FIXED_VISU_ID }, workspace: null });
    expect(catalog.activeViewId).toBe(FIXED_LIST_ID);
  });

  it('keeps the catalog\'s own active ear for embedded starts', () => {
    const catalog = initMonitorCatalog({
      catalog: { ...seed(), activeViewId: FIXED_VISU_ID },
      workspace: null,
      embedded: true,
    });
    expect(catalog.activeViewId).toBe(FIXED_VISU_ID);
  });

  it('takes the active ear from the workspace and falls back for unknown ids', () => {
    expect(initMonitorCatalog({ catalog: seed(), workspace: ws() }).activeViewId).toBe(FIXED_VISU_ID);
    expect(initMonitorCatalog({ catalog: seed(), workspace: ws({ activeViewId: 'gone' }) }).activeViewId).toBe(FIXED_LIST_ID);
  });

  it('a shared link always opens the fixed list and seeds the plot', () => {
    const catalog = initMonitorCatalog({
      catalog: seed(),
      workspace: ws(),
      shared: true,
      sharedPlot: ['3/3/3'],
    });
    expect(catalog.activeViewId).toBe(FIXED_LIST_ID);
    expect(findView(catalog, FIXED_VISU_ID)!.visu!.plot).toEqual(['3/3/3']);
  });

  it('seeds legacy last-seen addresses into the protected list once', () => {
    const catalog = initMonitorCatalog({
      catalog: seed(),
      workspace: ws({ activeViewId: FIXED_LIST_ID, lastSeenAddresses: ['1/1/1'] }),
    });
    const list = findView(catalog, PROTECTED_LIST_ID)!.list!;
    expect(list.focusFilterGas).toEqual(['1/1/1']);
    expect(list.targetFocusOn).toBe(true);

    // An already-filled list is not overwritten.
    const again = initMonitorCatalog({
      catalog,
      workspace: ws({ activeViewId: FIXED_LIST_ID, lastSeenAddresses: ['9/9/9'] }),
    });
    expect(findView(again, PROTECTED_LIST_ID)!.list!.focusFilterGas).toEqual(['1/1/1']);
  });

  it('seeds legacy device addresses into the source Focus-Filter', () => {
    const catalog = initMonitorCatalog({
      catalog: seed(),
      workspace: ws({ activeViewId: FIXED_LIST_ID, lastSeenAddresses: ['1.1.1'], lastSeenMode: 'pa' }),
    });
    const list = findView(catalog, PROTECTED_LIST_ID)!.list!;
    expect(list.focusFilterDevices).toEqual(['1.1.1']);
    expect(list.sourceFocusOn).toBe(true);
  });

  it('gives lists that do not own a Quick-Filter window the startup fallback', () => {
    const catalog = initMonitorCatalog({
      catalog: seed(),
      workspace: null,
      qfDeltaFallback: { beforeMs: 300, afterMs: 150, enabled: false },
    });
    for (const id of [FIXED_LIST_ID, PROTECTED_LIST_ID]) {
      expect(findView(catalog, id)!.list!.quickFilter).toMatchObject({
        deltaBeforeMs: 300, deltaAfterMs: 150, deltaEnabled: false,
      });
    }
    const again = initMonitorCatalog({
      catalog,
      workspace: null,
      qfDeltaFallback: { beforeMs: 1, afterMs: 1, enabled: true },
    });
    expect(findView(again, FIXED_LIST_ID)!.list!.quickFilter.deltaBeforeMs).toBe(300);
  });
});
