import { describe, expect, test } from 'vitest';
import {
  availableForExtrasPx,
  earStripContributionPx,
  estimateExtraEarWidthPx,
  measureEarStripBudgetPx,
  extrasContributionPx,
  bufferPillShouldElevate,
  packEarStripExtras,
} from './earStripOverflow';

describe('earStripContributionPx', () => {
  test('subtracts the shared overlap', () => {
    expect(earStripContributionPx(80, 5.6)).toBeCloseTo(74.4);
  });
});

describe('estimateExtraEarWidthPx', () => {
  test('grows with the label', () => {
    expect(estimateExtraEarWidthPx('Heat')).toBeLessThan(estimateExtraEarWidthPx('Heating circuit A'));
  });
});

describe('availableForExtrasPx', () => {
  test('reserves fixed + core + add with overlaps', () => {
    // 48+48+100+40 - 3*5.6 = 236 - 16.8 = 219.2; available = 400 - 219.2
    expect(availableForExtrasPx({
      tabsClientWidth: 400,
      fixedWidths: [48, 48],
      coreExtraWidth: 100,
      addWidth: 40,
      overlapPx: 5.6,
    })).toBeCloseTo(400 - (48 + 48 + 100 + 40 - 3 * 5.6));
  });
});

describe('bufferPillShouldElevate', () => {
  const pill = { pillLeft: 310, pillRight: 490, gapPx: 8 };

  test('stays in the header while the brand-aligned box clears both sides', () => {
    expect(bufferPillShouldElevate({
      ...pill,
      trailingLeft: 520,
      extrasRight: 280,
    })).toBe(false);
  });

  test('parks under the brand when trailing header buttons would cover it', () => {
    expect(bufferPillShouldElevate({
      ...pill,
      trailingLeft: 490,
      extrasRight: 200,
    })).toBe(true);
  });

  test('parks under the brand when additional tabs would meet its left edge', () => {
    expect(bufferPillShouldElevate({
      ...pill,
      trailingLeft: 700,
      extrasRight: 310,
    })).toBe(true);
  });

  test('ignores the left side when no additional tabs are shown', () => {
    expect(bufferPillShouldElevate({
      ...pill,
      trailingLeft: 700,
      extrasRight: null,
    })).toBe(false);
  });

  test('stays parked until both sides clear the extra slack', () => {
    const parked = { ...pill, hysteresisPx: 16, trailingLeft: 500, extrasRight: 290 };
    expect(bufferPillShouldElevate(parked)).toBe(true);
    expect(bufferPillShouldElevate({
      ...parked,
      trailingLeft: 520,
      extrasRight: 270,
    })).toBe(false);
  });
});

describe('extrasContributionPx', () => {
  test('subtracts overlap per ear', () => {
    expect(extrasContributionPx([80, 80], 5.6)).toBeCloseTo(80 - 5.6 + 80 - 5.6);
  });
});

describe('measureEarStripBudgetPx', () => {
  test('subtracts trailing and leading chrome with gaps', () => {
    // 800 - 120 - 8(gap) - 40(send) - 8 - 30(spacer) - 8 = 586
    expect(measureEarStripBudgetPx({
      headerWidthPx: 800,
      trailingWidthPx: 120,
      leadingChromeWidthsPx: [40, 30],
      gapPx: 8,
    })).toBe(586);
  });

  test('no trailing leaves the full header for leading', () => {
    expect(measureEarStripBudgetPx({
      headerWidthPx: 500,
      trailingWidthPx: 0,
      leadingChromeWidthsPx: [50],
      gapPx: 8,
    })).toBe(442);
  });
});

describe('packEarStripExtras', () => {
  const extras = [
    { id: 'a', widthPx: 80 },
    { id: 'b', widthPx: 80 },
    { id: 'c', widthPx: 80 },
  ];

  test('fits all when budget is large', () => {
    const r = packEarStripExtras({
      availableForExtrasPx: 400,
      extras,
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual(['a', 'b', 'c']);
    expect(r.overflowIds).toEqual([]);
    expect(r.useOverflowChevron).toBe(false);
  });

  test('chevron mode keeps only forceIds — no optional non-targets in the strip', () => {
    // one ear contribution ~74.4 → three extras do not fit
    const r = packEarStripExtras({
      availableForExtrasPx: 100,
      extras,
      forceIds: ['a'],
      preferIds: ['c'],
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual(['a']);
    expect(r.overflowIds).toEqual(['b', 'c']);
    expect(r.useOverflowChevron).toBe(true);
  });

  test('without forceIds every extra overflows into the menu', () => {
    const r = packEarStripExtras({
      availableForExtrasPx: 100,
      extras,
      preferIds: ['c'],
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual([]);
    expect(r.overflowIds).toEqual(['a', 'b', 'c']);
    expect(r.useOverflowChevron).toBe(true);
  });

  test('forceIds always land in the strip even when over budget', () => {
    const r = packEarStripExtras({
      availableForExtrasPx: 0,
      extras,
      forceIds: ['b'],
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual(['b']);
    expect(r.overflowIds).toEqual(['a', 'c']);
    expect(r.useOverflowChevron).toBe(true);
  });

  test('forced-over-budget alone with nothing else hidden keeps Plus', () => {
    // Single overflowable that is forced — no siblings to hide.
    const r = packEarStripExtras({
      availableForExtrasPx: 0,
      extras: [{ id: 'solo', widthPx: 120 }],
      forceIds: ['solo'],
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual(['solo']);
    expect(r.overflowIds).toEqual([]);
    expect(r.useOverflowChevron).toBe(false);
  });

  test('forceChevron packs like overflow even when all extras fit', () => {
    const r = packEarStripExtras({
      availableForExtrasPx: 400,
      extras,
      forceIds: ['a'],
      forceChevron: true,
      overlapPx: 5.6,
    });
    expect(r.visibleIds).toEqual(['a']);
    expect(r.overflowIds).toEqual(['b', 'c']);
    expect(r.useOverflowChevron).toBe(true);
  });

  test('empty extras need no chevron', () => {
    expect(packEarStripExtras({
      availableForExtrasPx: 0,
      extras: [],
    })).toEqual({ visibleIds: [], overflowIds: [], useOverflowChevron: false });
  });
});
