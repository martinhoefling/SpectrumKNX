import { describe, expect, test } from 'vitest';
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  PROTECTED_LIST_ID,
  addView,
  findView,
  seedMonitorCatalog,
  type MonitorCatalog,
} from './monitorViews';
import { patchListView } from './monitorCatalogState';
import {
  addAndActivateView,
  flushLeavingListAnchor,
  gotoListViewId,
  initialListAnchorKey,
  listAnchorOfView,
  switchActiveView,
} from './viewSwitch';

const anchorOf = (c: MonitorCatalog, id: string) => findView(c, id)?.list?.listAnchorKey ?? null;

/** Fixed list + fixed visu + Last Seen + one more list, with distinct saved anchors. */
function threeLists(): { catalog: MonitorCatalog; extraId: string } {
  let catalog = seedMonitorCatalog({ listAnchorKey: 'fixed-anchor' });
  catalog = patchListView(catalog, PROTECTED_LIST_ID, l => ({ ...l, listAnchorKey: 'seen-anchor' }));
  catalog = addView(catalog, 'list');
  const extraId = catalog.views[catalog.views.length - 1]!.id;
  catalog = patchListView(catalog, extraId, l => ({ ...l, listAnchorKey: 'extra-anchor' }));
  return { catalog: { ...catalog, activeViewId: FIXED_LIST_ID }, extraId };
}

describe('flushLeavingListAnchor (M4)', () => {
  test('writes the anchor into the list being left', () => {
    const { catalog, extraId } = threeLists();
    const onExtra = { ...catalog, activeViewId: extraId };
    const next = flushLeavingListAnchor(onExtra, 'scrolled');
    expect(anchorOf(next, extraId)).toBe('scrolled');
    expect(anchorOf(next, FIXED_LIST_ID)).toBe('fixed-anchor');
  });

  test('leaving a visualization writes nothing — not into the fixed list either', () => {
    const { catalog } = threeLists();
    const onVisu = { ...catalog, activeViewId: FIXED_VISU_ID };
    const next = flushLeavingListAnchor(onVisu, 'another-lists-anchor');
    expect(next).toBe(onVisu);
    expect(anchorOf(next, FIXED_LIST_ID)).toBe('fixed-anchor');
  });

  test('returns the same catalog when the anchor is unchanged', () => {
    const { catalog } = threeLists();
    expect(flushLeavingListAnchor(catalog, 'fixed-anchor')).toBe(catalog);
  });
});

describe('switchActiveView (M4)', () => {
  test('list → list keeps each list\'s own excerpt', () => {
    const { catalog, extraId } = threeLists();
    const next = switchActiveView(catalog, extraId, 'fixed-scrolled');
    expect(next.activeViewId).toBe(extraId);
    expect(anchorOf(next, FIXED_LIST_ID)).toBe('fixed-scrolled');
    expect(anchorOf(next, extraId)).toBe('extra-anchor');
  });

  test('list → visu → fixed list does not pollute the fixed list with the earlier list\'s anchor', () => {
    const { catalog, extraId } = threeLists();
    // Leave the extra list for the visualization: the extra list takes its anchor.
    const onExtra = { ...catalog, activeViewId: extraId };
    const onVisu = switchActiveView(onExtra, FIXED_VISU_ID, 'extra-scrolled');
    expect(anchorOf(onVisu, extraId)).toBe('extra-scrolled');
    // The App anchor still reads the extra list's while the visualization is shown;
    // leaving it for the fixed list must not write that into the fixed list.
    const backOnFixed = switchActiveView(onVisu, FIXED_LIST_ID, 'extra-scrolled');
    expect(backOnFixed.activeViewId).toBe(FIXED_LIST_ID);
    expect(anchorOf(backOnFixed, FIXED_LIST_ID)).toBe('fixed-anchor');
  });

  test('same view is a no-op', () => {
    const { catalog } = threeLists();
    expect(switchActiveView(catalog, FIXED_LIST_ID, 'fixed-anchor')).toBe(catalog);
  });
});

describe('addAndActivateView (M4)', () => {
  test('flushes the leaving list only, then shows and targets the new view', () => {
    const { catalog } = threeLists();
    const grown = addView(catalog, 'list');
    const added = grown.views[grown.views.length - 1]!;
    const next = addAndActivateView(catalog, added, 'fixed-scrolled');
    expect(anchorOf(next, FIXED_LIST_ID)).toBe('fixed-scrolled');
    expect(next.activeViewId).toBe(added.id);
    expect(next.activeTargetId).toBe(added.id);
    expect(next.views[next.views.length - 1]).toBe(added);
  });

  test('adding from a visualization leaves the fixed list\'s anchor alone', () => {
    const { catalog } = threeLists();
    const onVisu = { ...catalog, activeViewId: FIXED_VISU_ID };
    const grown = addView(onVisu, 'visualizer');
    const added = grown.views[grown.views.length - 1]!;
    const next = addAndActivateView(onVisu, added, 'stale-anchor');
    expect(anchorOf(next, FIXED_LIST_ID)).toBe('fixed-anchor');
  });
});

describe('initialListAnchorKey (M4 reload)', () => {
  test('reads the active list\'s catalog anchor, not the fixed-list mirror', () => {
    const { catalog, extraId } = threeLists();
    expect(initialListAnchorKey({ ...catalog, activeViewId: extraId })).toBe('extra-anchor');
    expect(initialListAnchorKey(catalog)).toBe('fixed-anchor');
  });

  test('is null while a visualization is the active view', () => {
    const { catalog } = threeLists();
    expect(initialListAnchorKey({ ...catalog, activeViewId: FIXED_VISU_ID })).toBeNull();
    expect(listAnchorOfView(catalog, FIXED_VISU_ID)).toBeNull();
  });
});

describe('gotoListViewId (M8)', () => {
  test('is the active target when it is a list', () => {
    const { catalog, extraId } = threeLists();
    expect(gotoListViewId({ ...catalog, activeTargetId: extraId })).toBe(extraId);
    expect(gotoListViewId({ ...catalog, activeTargetId: PROTECTED_LIST_ID })).toBe(PROTECTED_LIST_ID);
  });

  test('is the fixed list when the target is a visualization', () => {
    const { catalog } = threeLists();
    const grown = addView(catalog, 'visualizer');
    const visuId = grown.views[grown.views.length - 1]!.id;
    expect(gotoListViewId({ ...grown, activeTargetId: visuId })).toBe(FIXED_LIST_ID);
  });

  test('is the fixed list when the target no longer exists', () => {
    const { catalog } = threeLists();
    expect(gotoListViewId({ ...catalog, activeTargetId: 'gone' })).toBe(FIXED_LIST_ID);
  });

  test('does not depend on which view is shown', () => {
    const { catalog, extraId } = threeLists();
    const shownVisu = { ...catalog, activeViewId: FIXED_VISU_ID, activeTargetId: extraId };
    expect(gotoListViewId(shownVisu)).toBe(extraId);
  });
});
