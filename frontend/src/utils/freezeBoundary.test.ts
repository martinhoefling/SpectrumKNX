import { describe, expect, test } from 'vitest';
import {
  FIX_COLUMN_RAIL_ONLY,
  freezeHorizontalBarLayoutPx,
  freezeHorizontalSnapOffsetsPx,
  freezeStickyLeftPx,
  lastColumnFloorForFreezeSnapPx,
  resolveLastColumnTrack,
  magnetSnapScrollLeft,
  resolveFreezeBoundaryColId,
} from './freezeBoundary';

const COL_SORT: Record<string, string | undefined> = {
  time: 'timestamp',
  delta: undefined,
  source: 'source_address',
  target: 'target_address',
  type: 'simplified_type',
  dpt: 'dpt_name',
  value: 'value_numeric',
};

const visible = ['time', 'delta', 'source', 'target', 'value'] as const;

describe('resolveFreezeBoundaryColId', () => {
  test('uses fix when visible', () => {
    expect(resolveFreezeBoundaryColId({
      visibleColIds: visible,
      fixColId: 'source',
      sortKeysInConfig: new Set(['timestamp', 'target_address']),
      colSortKey: COL_SORT,
    })).toBe('source');
  });

  test('ignores hidden fix and falls back to rightmost sorted', () => {
    expect(resolveFreezeBoundaryColId({
      visibleColIds: ['time', 'source', 'value'],
      fixColId: 'target',
      sortKeysInConfig: new Set(['timestamp', 'source_address']),
      colSortKey: COL_SORT,
    })).toBe('source');
  });

  test('rightmost sorted in visible order, not sort-level order', () => {
    // sort levels: target then time — visible order still freezes through target
    expect(resolveFreezeBoundaryColId({
      visibleColIds: visible,
      fixColId: null,
      sortKeysInConfig: new Set(['target_address', 'timestamp']),
      colSortKey: COL_SORT,
    })).toBe('target');
  });

  test('no sorted column → rail-only (null boundary); Δt never counts', () => {
    expect(resolveFreezeBoundaryColId({
      visibleColIds: visible,
      fixColId: null,
      sortKeysInConfig: new Set(),
      colSortKey: COL_SORT,
    })).toBeNull();
  });

  test('explicit rail-only ignores sort — no fixed grid column required', () => {
    expect(resolveFreezeBoundaryColId({
      visibleColIds: visible,
      fixColId: FIX_COLUMN_RAIL_ONLY,
      sortKeysInConfig: new Set(['timestamp', 'target_address']),
      colSortKey: COL_SORT,
    })).toBeNull();
  });

  test('empty visible returns null', () => {
    expect(resolveFreezeBoundaryColId({
      visibleColIds: [],
      fixColId: 'time',
      sortKeysInConfig: new Set(['timestamp']),
      colSortKey: COL_SORT,
    })).toBeNull();
  });
});

describe('freezeStickyLeftPx', () => {
  test('rail at 0 and columns accumulate widths after rail', () => {
    const widths: Record<string, number> = {
      time: 100, delta: 50, source: 80, target: 90, value: 200,
    };
    const { railLeftPx, leftPxByColId, frozenColIds } = freezeStickyLeftPx({
      visibleColIds: visible,
      boundaryColId: 'source',
      widthFor: id => widths[id] ?? 0,
      railWidthPx: 20,
    });
    expect(railLeftPx).toBe(0);
    expect(frozenColIds).toEqual(['time', 'delta', 'source']);
    expect(leftPxByColId).toEqual({
      time: 20,
      delta: 120,
      source: 170,
    });
    expect(leftPxByColId.value).toBeUndefined();
    expect(freezeStickyLeftPx({
      visibleColIds: visible,
      boundaryColId: 'source',
      widthFor: id => widths[id] ?? 0,
      railWidthPx: 20,
    }).edgeWidthPx).toBe(170 + 80);
  });

  test('missing boundary yields no frozen columns', () => {
    const { frozenColIds, leftPxByColId, edgeWidthPx } = freezeStickyLeftPx({
      visibleColIds: visible,
      boundaryColId: null,
      widthFor: () => 10,
      railWidthPx: 20,
    });
    expect(frozenColIds).toEqual([]);
    expect(leftPxByColId).toEqual({});
    expect(edgeWidthPx).toBe(20);
  });

  test('edgeWidthPx is rail plus frozen columns', () => {
    const { edgeWidthPx } = freezeStickyLeftPx({
      visibleColIds: visible,
      boundaryColId: 'source',
      widthFor: id => ({ time: 100, delta: 50, source: 80 }[id] ?? 0),
      railWidthPx: 20,
    });
    expect(edgeWidthPx).toBe(20 + 100 + 50 + 80);
  });
});

describe('lastColumnFloorForFreezeSnapPx', () => {
  test('when sheet already overflows, floors to viewport past freeze edge', () => {
    // leading 400 + preferred 120 = 520 > viewport 500 → snap floor applies
    expect(lastColumnFloorForFreezeSnapPx({
      preferredWidth: 120,
      viewportWidthPx: 500,
      freezeEdgeWidthPx: 200,
      leadingWidthPx: 400,
    })).toBe(300);
  });

  test('keeps preferred when already wide enough under overflow', () => {
    expect(lastColumnFloorForFreezeSnapPx({
      preferredWidth: 600,
      viewportWidthPx: 800,
      freezeEdgeWidthPx: 300,
      leadingWidthPx: 500,
    })).toBe(600);
  });

  test('when natural sheet fits, keeps preferred (1fr absorbs slack; no px invent)', () => {
    expect(lastColumnFloorForFreezeSnapPx({
      preferredWidth: 120,
      viewportWidthPx: 800,
      freezeEdgeWidthPx: 100,
      leadingWidthPx: 500,
    })).toBe(120);
  });

  test('when natural sheet exactly fits, keeps preferred', () => {
    expect(lastColumnFloorForFreezeSnapPx({
      preferredWidth: 400,
      viewportWidthPx: 800,
      freezeEdgeWidthPx: 100,
      leadingWidthPx: 400,
    })).toBe(400);
  });

  test('overflows when preferred does not fit — never shrinks under preferred', () => {
    // leading 654 + preferred 331 = 985 > viewport 900 → real H-bar, keep preferred
    const r = resolveLastColumnTrack({
      preferredWidth: 331,
      minWidth: 120,
      viewportWidthPx: 900,
      freezeEdgeWidthPx: 20,
      leadingWidthPx: 654,
    });
    expect(r.mode).toBe('overflow');
    expect(r.trackPx).toBeGreaterThanOrEqual(331);
  });

  test('flexes when the preferred sheet fits', () => {
    const r = resolveLastColumnTrack({
      preferredWidth: 331,
      minWidth: 120,
      viewportWidthPx: 1400,
      freezeEdgeWidthPx: 20,
      leadingWidthPx: 654,
    });
    expect(r.mode).toBe('flex');
    expect(r.trackPx).toBe(331);
  });

  test('near-fit preferred overshoot still flexes (no phantom alone-snap bar)', () => {
    // room 300, preferred 305 — a few px short must not unlock alone-snap
    const r = resolveLastColumnTrack({
      preferredWidth: 305,
      minWidth: 120,
      viewportWidthPx: 1000,
      freezeEdgeWidthPx: 200,
      leadingWidthPx: 700,
    });
    expect(r.mode).toBe('flex');
    expect(r.trackPx).toBe(305);
  });

  test('overflows with alone-snap floor when leading alone exceeds the viewport', () => {
    const r = resolveLastColumnTrack({
      preferredWidth: 331,
      minWidth: 120,
      viewportWidthPx: 500,
      freezeEdgeWidthPx: 20,
      leadingWidthPx: 654,
    });
    expect(r.mode).toBe('overflow');
    expect(r.trackPx).toBeGreaterThanOrEqual(331);
  });

  test('subpixel/rem noise above viewport does not unlock snapFloor', () => {
    // natural 801.5 vs viewport 800 — within slack; must not invent alone-snap width
    expect(lastColumnFloorForFreezeSnapPx({
      preferredWidth: 120,
      viewportWidthPx: 800,
      freezeEdgeWidthPx: 200,
      leadingWidthPx: 681.5,
    })).toBe(120);
  });
});

describe('freezeHorizontalBarLayoutPx', () => {
  test('pads the freeze edge and keeps maxScroll aligned with the sheet', () => {
    // viewport 1000, edge 250, sheet 1600 → track 750, spacer 1350
    // maxScroll = 1350 - 750 = 850 = 1600 - 1000
    expect(freezeHorizontalBarLayoutPx({
      freezeEdgeWidthPx: 250,
      viewportWidthPx: 1000,
      sheetScrollWidthPx: 1600,
    })).toEqual({
      edgePadPx: 250, trailingPadPx: 0, trackWidthPx: 750, spacerWidthPx: 1350,
    });
  });

  test('reserves trailing overview inset without changing maxScroll', () => {
    // viewport 1000, edge 200, trailing 16, sheet 1500
    // track 784, spacer 1284 → maxScroll 500 = 1500 - 1000
    expect(freezeHorizontalBarLayoutPx({
      freezeEdgeWidthPx: 200,
      viewportWidthPx: 1000,
      sheetScrollWidthPx: 1500,
      trailingInsetPx: 16,
    })).toEqual({
      edgePadPx: 200, trailingPadPx: 16, trackWidthPx: 784, spacerWidthPx: 1284,
    });
  });

  test('clamps edge pad when freeze is wider than the viewport', () => {
    expect(freezeHorizontalBarLayoutPx({
      freezeEdgeWidthPx: 900,
      viewportWidthPx: 400,
      sheetScrollWidthPx: 2000,
    })).toEqual({
      edgePadPx: 400, trailingPadPx: 0, trackWidthPx: 0, spacerWidthPx: 0,
    });
  });
});

describe('freezeHorizontalSnapOffsetsPx', () => {
  test('snaps at cumulative scrollable column edges after the freeze boundary', () => {
    const widths: Record<string, number> = {
      time: 100, delta: 50, source: 80, target: 90, value: 200,
    };
    // Freeze through source → scrollable target (90) then value
    expect(freezeHorizontalSnapOffsetsPx({
      visibleColIds: visible,
      boundaryColId: 'source',
      widthFor: id => widths[id] ?? 0,
    })).toEqual([0, 90]);
  });

  test('only [0] when boundary is the last column', () => {
    expect(freezeHorizontalSnapOffsetsPx({
      visibleColIds: visible,
      boundaryColId: 'value',
      widthFor: () => 40,
    })).toEqual([0]);
  });
});

describe('magnetSnapScrollLeft', () => {
  const snaps = [0, 90, 180];

  test('always snaps to nearest when magnet is unbounded', () => {
    expect(magnetSnapScrollLeft(40, snaps)).toBe(0);
    expect(magnetSnapScrollLeft(50, snaps)).toBe(90);
    expect(magnetSnapScrollLeft(140, snaps)).toBe(180);
  });

  test('respects magnet range', () => {
    expect(magnetSnapScrollLeft(40, snaps, { magnetPx: 30 })).toBe(40);
    expect(magnetSnapScrollLeft(20, snaps, { magnetPx: 30 })).toBe(0);
  });

  test('clamps to maxScroll', () => {
    expect(magnetSnapScrollLeft(200, snaps, { maxScroll: 100 })).toBe(90);
  });
});
