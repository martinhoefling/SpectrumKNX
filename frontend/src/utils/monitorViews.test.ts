import { describe, expect, test } from 'vitest';
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  PROTECTED_LIST_ID,
  additionalListCount,
  addView,
  canDeleteView,
  ensureListQfDelta,
  defaultListViewState,
  defaultVisibleColumns,
  defaultVisuViewState,
  deleteView,
  findView,
  canReorderExtraView,
  renameView,
  reorderExtraView,
  sanitizeMonitorCatalog,
  seedMonitorCatalog,
  setActiveTarget,
  updateView,
  type MonitorCatalog,
} from './monitorViews';
import { DEFAULT_QUICK_FILTER_COLUMN_ENABLED } from './quickFilter';

describe('defaults', () => {
  test('visible columns all true', () => {
    expect(defaultVisibleColumns()).toEqual({
      time: true, delta: true, source: true, sourceName: true,
      target: true, targetName: true, type: true, dpt: true, data: true, value: true,
    });
  });

  test('default list state', () => {
    const s = defaultListViewState();
    expect(s.listFollow).toBe(true);
    expect(s.listAnchorKey).toBeNull();
    expect(s.focusFilterGas).toEqual([]);
    expect(s.quickFilter.columnEnabled).toEqual(DEFAULT_QUICK_FILTER_COLUMN_ENABLED);
    expect(s.quickFilter.columnEnabled).not.toBe(DEFAULT_QUICK_FILTER_COLUMN_ENABLED);
  });

  test('default visu state', () => {
    expect(defaultVisuViewState(['1/1/1'])).toEqual({
      plot: ['1/1/1'], visualizedDevices: [], zoomRange: null,
    });
  });
});

describe('seedMonitorCatalog', () => {
  test('creates fixed + protected views with default active ids', () => {
    const c = seedMonitorCatalog();
    expect(c.views.map(v => v.id)).toEqual([FIXED_LIST_ID, FIXED_VISU_ID, PROTECTED_LIST_ID]);
    expect(c.activeViewId).toBe(FIXED_LIST_ID);
    expect(c.activeTargetId).toBe(PROTECTED_LIST_ID);
    expect(findView(c, FIXED_LIST_ID)?.fixed).toBe(true);
    expect(findView(c, FIXED_VISU_ID)?.fixed).toBe(true);
    expect(findView(c, PROTECTED_LIST_ID)?.protected).toBe(true);
    expect(additionalListCount(c)).toBe(1);
  });

  test('seeds fixed list / visu from opts, protected list stays empty', () => {
    const c = seedMonitorCatalog({
      plot: ['1/2/3'],
      focusFilterGas: ['1/1/1'],
      focusFilterDevices: ['1.1.1'],
      sourceFocusOn: true,
      targetFocusOn: true,
      listFollow: false,
      listAnchorKey: 'k',
      zoomRange: [1, 2],
      quickFilter: { open: true, enabled: false, patterns: { source: { top: 'a', bottom: 'b' } } },
    });
    const list = findView(c, FIXED_LIST_ID)!.list!;
    expect(list.focusFilterGas).toEqual(['1/1/1']);
    expect(list.focusFilterDevices).toEqual(['1.1.1']);
    expect(list.sourceFocusOn).toBe(true);
    expect(list.targetFocusOn).toBe(true);
    expect(list.listFollow).toBe(false);
    expect(list.listAnchorKey).toBe('k');
    expect(list.quickFilter.open).toBe(true);
    expect(list.quickFilter.enabled).toBe(false);
    expect(list.quickFilter.patterns.source).toEqual({ top: 'a', bottom: 'b' });
    expect(list.quickFilter.columnEnabled).toEqual(DEFAULT_QUICK_FILTER_COLUMN_ENABLED);
    const visu = findView(c, FIXED_VISU_ID)!.visu!;
    expect(visu.plot).toEqual(['1/2/3']);
    expect(visu.zoomRange).toEqual([1, 2]);
    const prot = findView(c, PROTECTED_LIST_ID)!.list!;
    expect(prot.focusFilterGas).toEqual([]);
    expect(prot.listFollow).toBe(true);
  });

  test('column configs are independent clones', () => {
    const c = seedMonitorCatalog();
    const a = findView(c, FIXED_LIST_ID)!.list!.columnConfig;
    const b = findView(c, PROTECTED_LIST_ID)!.list!.columnConfig;
    expect(a).toEqual(b);
    expect(a.visible).not.toBe(b.visible);
    a.visible.time = false;
    expect(b.visible.time).toBe(true);
  });
});

describe('canDeleteView / deleteView', () => {
  test('refuses fixed views and the first additional ear', () => {
    const c = seedMonitorCatalog();
    expect(canDeleteView(c, FIXED_LIST_ID).ok).toBe(false);
    expect(canDeleteView(c, FIXED_VISU_ID).ok).toBe(false);
    // Seed: Last Seen is the first (and only) extra → undeletable.
    const p = canDeleteView(c, PROTECTED_LIST_ID);
    expect(p.ok).toBe(false);
    expect(deleteView(c, PROTECTED_LIST_ID)).toBeNull();
    expect(deleteView(c, 'missing')).toBeNull();
  });

  test('first extra stays undeletable after reorder; former first becomes deletable', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    const added = c.activeViewId;
    // Move Last Seen after the new ear → added is first → undeletable; Last Seen deletable.
    c = reorderExtraView(c, PROTECTED_LIST_ID, added, 'after')!;
    expect(c.views.filter(v => !v.fixed).map(v => v.id)).toEqual([added, PROTECTED_LIST_ID]);
    expect(canDeleteView(c, added).ok).toBe(false);
    expect(canDeleteView(c, PROTECTED_LIST_ID).ok).toBe(true);
    const next = deleteView(c, PROTECTED_LIST_ID)!;
    expect(findView(next, PROTECTED_LIST_ID)).toBeUndefined();
    expect(next.views.filter(v => !v.fixed).map(v => v.id)).toEqual([added]);
  });

  test('refuses deleting the last additional list', () => {
    // First extra is a visualizer so the list rule (not first-extra) applies.
    const c: MonitorCatalog = {
      views: [
        { id: FIXED_LIST_ID, type: 'list', name: 'L', fixed: true, list: defaultListViewState() },
        { id: 'vis', type: 'visualizer', name: 'Vis', visu: defaultVisuViewState() },
        { id: 'only', type: 'list', name: 'Only', list: defaultListViewState() },
      ],
      activeViewId: 'only',
      activeTargetId: 'only',
    };
    const r = canDeleteView(c, 'only');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toMatch(/additional list/i);
    expect(deleteView(c, 'only')).toBeNull();
  });

  test('deletes an extra list; falls back left to the protected additional ear', () => {
    const added = addView(seedMonitorCatalog(), 'list');
    const id = added.activeViewId;
    expect(canDeleteView(added, id)).toEqual({ ok: true });
    const next = deleteView(added, id)!;
    expect(findView(next, id)).toBeUndefined();
    // Only neighbor is Last Seen Values (left of the new ear).
    expect(next.activeViewId).toBe(PROTECTED_LIST_ID);
    expect(next.activeTargetId).toBe(PROTECTED_LIST_ID);
  });

  test('deleting a targeted ear selects and targets the left neighbor', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    const leftId = c.activeViewId;
    c = addView(c, 'list');
    const rightId = c.activeViewId;
    // Order among extras: protected, leftId, rightId — delete right → left.
    c = { ...c, activeViewId: rightId, activeTargetId: rightId };
    const next = deleteView(c, rightId)!;
    expect(findView(next, rightId)).toBeUndefined();
    expect(next.activeViewId).toBe(leftId);
    expect(next.activeTargetId).toBe(leftId);
  });

  test('deleting a mid ear prefers the left neighbor over the right', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    const midId = c.activeViewId;
    c = addView(c, 'list');
    const rightId = c.activeViewId;
    // Extras: protected, mid, right — delete mid → protected (left).
    c = { ...c, activeViewId: midId, activeTargetId: midId };
    const next = deleteView(c, midId)!;
    expect(next.activeViewId).toBe(PROTECTED_LIST_ID);
    expect(next.activeTargetId).toBe(PROTECTED_LIST_ID);
    expect(findView(next, rightId)).toBeTruthy();
  });

  test('when no left neighbor, falls back to the right extra', () => {
    // 'a' is first extra → undeletable; delete 'b' (targeted) → retarget to left 'a'.
    const c: MonitorCatalog = {
      views: [
        { id: FIXED_LIST_ID, type: 'list', name: 'L', fixed: true, list: defaultListViewState() },
        { id: FIXED_VISU_ID, type: 'visualizer', name: 'V', fixed: true, visu: defaultVisuViewState() },
        { id: 'a', type: 'list', name: 'A', list: defaultListViewState() },
        { id: 'b', type: 'list', name: 'B', list: defaultListViewState() },
      ],
      activeViewId: 'b',
      activeTargetId: 'b',
    };
    expect(deleteView(c, 'a')).toBeNull();
    const next = deleteView(c, 'b')!;
    expect(next.activeViewId).toBe('a');
    expect(next.activeTargetId).toBe('a');
  });

  test('deleting a target that is not shown only retargets, keeps selection', () => {
    const added = addView(seedMonitorCatalog(), 'list');
    const id = added.activeViewId;
    const viewOther = { ...added, activeViewId: FIXED_VISU_ID, activeTargetId: id };
    const next = deleteView(viewOther, id)!;
    expect(next.activeTargetId).toBe(PROTECTED_LIST_ID);
    expect(next.activeViewId).toBe(FIXED_VISU_ID);
  });

  test('deleting a visualizer is allowed without affecting list count', () => {
    const added = addView(seedMonitorCatalog(), 'visualizer');
    expect(deleteView(added, added.activeViewId)).not.toBeNull();
  });

  test('does not mutate the input catalog', () => {
    const added = addView(seedMonitorCatalog(), 'list');
    const before = JSON.stringify(added);
    deleteView(added, added.activeViewId);
    expect(JSON.stringify(added)).toBe(before);
  });
});

describe('addView', () => {
  test('adds named lists and visualizations, activating them', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    expect(findView(c, c.activeViewId)?.name).toBe('Telegram List 2');
    expect(c.activeTargetId).toBe(c.activeViewId);
    const firstId = c.activeViewId;
    c = addView(c, 'list');
    expect(findView(c, c.activeViewId)?.name).toBe('Telegram List 3');
    expect(c.activeViewId).not.toBe(firstId);
    expect(c.activeTargetId).toBe(c.activeViewId);
    c = addView(c, 'visualizer');
    const visu = findView(c, c.activeViewId)!;
    expect(visu.name).toBe('Visualization 1');
    expect(visu.type).toBe('visualizer');
    expect(visu.visu!.plot).toEqual([]);
    expect(c.activeTargetId).toBe(c.activeViewId);
    c = addView(c, 'visualizer');
    expect(findView(c, c.activeViewId)?.name).toBe('Visualization 2');
    expect(c.activeTargetId).toBe(c.activeViewId);
    expect(new Set(c.views.map(v => v.id)).size).toBe(c.views.length);
  });

  test('new list clones the fixed list column config', () => {
    const base = seedMonitorCatalog({ columnConfig: { visible: { ...defaultVisibleColumns(), dpt: false }, order: ['time', 'value'] } });
    const c = addView(base, 'list');
    const cfg = findView(c, c.activeViewId)!.list!.columnConfig;
    expect(cfg.visible.dpt).toBe(false);
    expect(cfg.order).toEqual(['time', 'value']);
    cfg.order.push('x');
    expect(findView(c, FIXED_LIST_ID)!.list!.columnConfig.order).toEqual(['time', 'value']);
  });

  test('a new list owns an empty Quick-Filter Δt window', () => {
    const base = seedMonitorCatalog();
    const fixed = findView(base, FIXED_LIST_ID)!;
    const withWindow = updateView(base, FIXED_LIST_ID, {
      list: {
        ...fixed.list!,
        quickFilter: { ...fixed.list!.quickFilter, deltaBeforeMs: 800, deltaAfterMs: 400, deltaEnabled: false },
      },
    });
    const c = addView(withWindow, 'list');
    const added = findView(c, c.activeViewId)!.list!.quickFilter;
    expect(added.deltaBeforeMs).toBe(0);
    expect(added.deltaAfterMs).toBe(0);
    expect(added.deltaEnabled).toBe(true);
    expect(findView(c, FIXED_LIST_ID)!.list!.quickFilter.deltaBeforeMs).toBe(800);
  });
});

describe('ensureListQfDelta', () => {
  test('fills lists that do not own a window and leaves owned ones', () => {
    const base = seedMonitorCatalog();
    const fixed = findView(base, FIXED_LIST_ID)!;
    const owned = updateView(base, FIXED_LIST_ID, {
      list: {
        ...fixed.list!,
        quickFilter: { ...fixed.list!.quickFilter, deltaBeforeMs: 10, deltaAfterMs: 20, deltaEnabled: false },
      },
    });
    const next = ensureListQfDelta(owned, { beforeMs: 500, afterMs: 250, enabled: true });
    expect(findView(next, FIXED_LIST_ID)!.list!.quickFilter).toMatchObject({
      deltaBeforeMs: 10, deltaAfterMs: 20, deltaEnabled: false,
    });
    expect(findView(next, PROTECTED_LIST_ID)!.list!.quickFilter).toMatchObject({
      deltaBeforeMs: 500, deltaAfterMs: 250, deltaEnabled: true,
    });
    expect(ensureListQfDelta(next, { beforeMs: 1, afterMs: 1, enabled: false })).toBe(next);
  });
});

describe('renameView', () => {
  test('renames additional views with trimming', () => {
    const c = addView(seedMonitorCatalog(), 'list');
    const r = renameView(c, c.activeViewId, '  Mine  ')!;
    expect(findView(r, c.activeViewId)?.name).toBe('Mine');
    expect(renameView(r, PROTECTED_LIST_ID, 'Renamed')).not.toBeNull();
  });

  test('rejects fixed, empty and missing', () => {
    const c = addView(seedMonitorCatalog(), 'list');
    expect(renameView(c, FIXED_LIST_ID, 'x')).toBeNull();
    expect(renameView(c, FIXED_VISU_ID, 'x')).toBeNull();
    expect(renameView(c, c.activeViewId, '   ')).toBeNull();
    expect(renameView(c, 'nope', 'x')).toBeNull();
  });
});

describe('reorderExtraView', () => {
  test('reorders any extras including Last Seen', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    const a = c.activeViewId;
    c = addView(c, 'list');
    const b = c.activeViewId;
    // Extras: protected, a, b — move b before a.
    const next = reorderExtraView(c, b, a, 'before')!;
    expect(next.views.filter(v => !v.fixed).map(v => v.id)).toEqual([
      PROTECTED_LIST_ID, b, a,
    ]);
    // Last Seen can move (insert before it / drag it).
    const ahead = reorderExtraView(next, b, PROTECTED_LIST_ID, 'before')!;
    expect(ahead.views.filter(v => !v.fixed).map(v => v.id)).toEqual([
      b, PROTECTED_LIST_ID, a,
    ]);
    const movedProt = reorderExtraView(ahead, PROTECTED_LIST_ID, a, 'after')!;
    expect(movedProt.views.filter(v => !v.fixed).map(v => v.id)).toEqual([
      b, a, PROTECTED_LIST_ID,
    ]);
  });

  test('rejects fixed and no-ops; allows Last Seen', () => {
    let c = seedMonitorCatalog();
    c = addView(c, 'list');
    const id = c.activeViewId;
    expect(canReorderExtraView(c, PROTECTED_LIST_ID)).toBe(true);
    expect(canReorderExtraView(c, FIXED_LIST_ID)).toBe(false);
    expect(canReorderExtraView(c, id)).toBe(true);
    expect(reorderExtraView(c, FIXED_LIST_ID, id, 'after')).toBeNull();
    expect(reorderExtraView(c, id, id, 'after')).toBeNull();
  });
});

describe('setActiveTarget', () => {
  test('sets a non-fixed target', () => {
    const c = addView(seedMonitorCatalog(), 'list');
    const next = setActiveTarget(c, c.activeViewId)!;
    expect(next.activeTargetId).toBe(c.activeViewId);
  });

  test('rejects fixed and missing views', () => {
    const c = seedMonitorCatalog();
    expect(setActiveTarget(c, FIXED_LIST_ID)).toBeNull();
    expect(setActiveTarget(c, FIXED_VISU_ID)).toBeNull();
    expect(setActiveTarget(c, 'nope')).toBeNull();
  });
});

describe('updateView', () => {
  test('patches a view without touching others or its id', () => {
    const c = seedMonitorCatalog();
    const list = { ...findView(c, FIXED_LIST_ID)!.list!, listFollow: false };
    const next = updateView(c, FIXED_LIST_ID, { list, id: 'ignored' } as never);
    expect(findView(next, FIXED_LIST_ID)!.list!.listFollow).toBe(false);
    expect(findView(next, PROTECTED_LIST_ID)).toBe(findView(c, PROTECTED_LIST_ID));
    expect(updateView(c, 'missing', { name: 'x' })).toBe(c);
  });
});

describe('sanitizeMonitorCatalog', () => {
  test('garbage input yields the seed shape', () => {
    for (const raw of [null, undefined, 42, 'x', [], {}, { views: 'no' }]) {
      const c = sanitizeMonitorCatalog(raw);
      expect(c.views.map(v => v.id)).toEqual([FIXED_LIST_ID, FIXED_VISU_ID, PROTECTED_LIST_ID]);
      expect(c.activeViewId).toBe(FIXED_LIST_ID);
      expect(c.activeTargetId).toBe(PROTECTED_LIST_ID);
    }
  });

  test('round-trips a valid catalog', () => {
    let c = seedMonitorCatalog({ plot: ['1/1/1'] });
    c = addView(c, 'list');
    c = addView(c, 'visualizer');
    const round = sanitizeMonitorCatalog(JSON.parse(JSON.stringify(c)));
    expect(round).toEqual(c);
  });

  test('missing fixed views are restored; Last Seen only when no additional list', () => {
    const fallback = seedMonitorCatalog({ plot: ['9/9/9'] });
    // Extra list 'x' present → do not force Last Seen back.
    const withList = sanitizeMonitorCatalog({
      views: [{ id: 'x', type: 'list', name: 'X', list: {} }],
      activeViewId: 'x',
      activeTargetId: 'x',
    }, fallback);
    expect(withList.views.map(v => v.id).sort()).toEqual([FIXED_LIST_ID, FIXED_VISU_ID, 'x'].sort());
    expect(findView(withList, FIXED_VISU_ID)!.visu!.plot).toEqual(['9/9/9']);
    expect(withList.activeViewId).toBe('x');
    expect(withList.activeTargetId).toBe('x');

    // No additional list → restore Last Seen.
    const empty = sanitizeMonitorCatalog({
      views: [{ id: FIXED_LIST_ID, type: 'list', name: 'L' }],
      activeViewId: FIXED_LIST_ID,
      activeTargetId: FIXED_LIST_ID,
    }, fallback);
    expect(empty.views.map(v => v.id)).toEqual([FIXED_LIST_ID, FIXED_VISU_ID, PROTECTED_LIST_ID]);
    expect(empty.activeTargetId).toBe(PROTECTED_LIST_ID);
  });

  test('invalid active ids are corrected; fixed active target → protected', () => {
    const base = JSON.parse(JSON.stringify(seedMonitorCatalog()));
    expect(sanitizeMonitorCatalog({ ...base, activeViewId: 'gone', activeTargetId: FIXED_LIST_ID }))
      .toMatchObject({ activeViewId: FIXED_LIST_ID, activeTargetId: PROTECTED_LIST_ID });
    expect(sanitizeMonitorCatalog({ ...base, activeTargetId: 'gone' }).activeTargetId).toBe(PROTECTED_LIST_ID);
    expect(sanitizeMonitorCatalog({ ...base, activeTargetId: FIXED_VISU_ID }).activeTargetId).toBe(PROTECTED_LIST_ID);
  });

  test('drops malformed and duplicate views, forces reserved flags', () => {
    const c = sanitizeMonitorCatalog({
      views: [
        null,
        { id: 5, type: 'list', name: 'bad' },
        { id: 'a', type: 'weird', name: 'bad' },
        { id: FIXED_LIST_ID, type: 'visualizer', name: 'Hacked' },
        { id: 'dup', type: 'list', name: 'First' },
        { id: 'dup', type: 'list', name: 'Second' },
        { id: PROTECTED_LIST_ID, type: 'list', name: 'Mine' },
      ],
    });
    const fl = findView(c, FIXED_LIST_ID)!;
    expect(fl.type).toBe('list');
    expect(fl.fixed).toBe(true);
    expect(fl.name).not.toBe('Hacked');
    expect(fl.list).toBeDefined();
    expect(findView(c, 'dup')?.name).toBe('First');
    expect(c.views.filter(v => v.id === 'dup')).toHaveLength(1);
    const prot = findView(c, PROTECTED_LIST_ID)!;
    expect(prot.protected).toBe(true);
    expect(prot.name).toBe('Mine');
    expect(c.views).toHaveLength(4);
  });

  test('sanitizes nested state', () => {
    const c = sanitizeMonitorCatalog({
      views: [{
        id: 'x', type: 'list', name: 'X',
        list: {
          columnConfig: { visible: { time: false, bad: 'yes' }, order: ['a', 1], widths: { a: 10, b: -1, c: 'x' }, repeatBlank: ['time', 3] },
          quickFilter: { open: true, patterns: { source: { top: 't', bottom: 'b' }, type: { top: 1 } }, columnEnabled: { type: false } },
          focusFilterGas: ['1/1/1', 5],
          listFollow: 'no',
        },
      }, {
        id: 'v', type: 'visualizer', name: 'V',
        visu: { plot: ['p', 1], zoomRange: [1, 'x'] },
      }],
    });
    const l = findView(c, 'x')!.list!;
    expect(l.columnConfig.visible.time).toBe(false);
    expect(l.columnConfig.visible.value).toBe(true);
    expect('bad' in l.columnConfig.visible).toBe(false);
    expect(l.columnConfig.order).toEqual(['a']);
    expect(l.columnConfig.widths).toEqual({ a: 10 });
    expect(l.columnConfig.repeatBlank).toEqual(['time']);
    expect(l.columnConfig.columnSeparators).toBe(true);
    expect(l.columnConfig.contentPadding).toBe(true);
    expect(l.quickFilter.open).toBe(true);
    expect(Object.keys(l.quickFilter.patterns)).toEqual(['source']);
    expect(l.quickFilter.columnEnabled.type).toBe(false);
    expect(l.quickFilter.columnEnabled.time).toBe(true);
    expect(l.quickFilter.deltaBeforeMs).toBeUndefined();
    expect(l.focusFilterGas).toEqual(['1/1/1']);
    expect(l.listFollow).toBe(true);
    const v = findView(c, 'v')!.visu!;
    expect(v.plot).toEqual(['p']);
    expect(v.zoomRange).toBeNull();
    expect(v.visualizedDevices).toEqual([]);
  });

  test('always has at least one additional list', () => {
    const c = sanitizeMonitorCatalog({ views: [{ id: FIXED_LIST_ID, type: 'list', name: 'x' }] });
    expect(additionalListCount(c)).toBeGreaterThanOrEqual(1);
  });
});
