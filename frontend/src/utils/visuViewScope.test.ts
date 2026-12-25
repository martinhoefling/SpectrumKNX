import { beforeEach, describe, expect, test } from 'vitest';
import { getPref, removePref, setPref } from './prefs';
import { FIXED_VISU_ID } from './monitorViews';
import { readChartCollapsed, writeChartCollapsed } from './chartCollapsed';
import { readChartHeight, writeChartHeight } from './chartHeight';
import {
  clearSeriesHidden,
  hiddenAddressesInChart,
  isSeriesHidden,
  isSeriesHiddenInView,
  setSeriesHidden,
} from './legendVisibility';
import {
  readViewPref,
  splitViewScopedKey,
  viewPrefName,
  viewScopedKey,
  writeViewPref,
} from './visuViewScope';

const VISU_2 = 'visu-2';

beforeEach(() => {
  for (const name of ['chartCollapsed', 'chartHeights', 'chartStepped', 'chartDots']) {
    removePref(name);
    removePref(`${name}@${VISU_2}`);
  }
  clearSeriesHidden(['1/1/1', '2/2/2']);
});

describe('scoped chart keys', () => {
  test('the fixed visualization and a missing id keep the plain key', () => {
    expect(viewScopedKey(FIXED_VISU_ID, 'lx')).toBe('lx');
    expect(viewScopedKey(undefined, 'lx')).toBe('lx');
    expect(splitViewScopedKey('lx')).toEqual({ viewId: FIXED_VISU_ID, key: 'lx' });
  });

  test('another view round-trips and does not equal the plain key', () => {
    const scoped = viewScopedKey(VISU_2, 'lx::sec:a');
    expect(scoped).not.toBe('lx::sec:a');
    expect(splitViewScopedKey(scoped)).toEqual({ viewId: VISU_2, key: 'lx::sec:a' });
  });
});

describe('view prefs (M6 copy-on-first-use)', () => {
  test('the fixed view keeps the legacy unscoped name', () => {
    expect(viewPrefName('chartStepped', FIXED_VISU_ID)).toBe('chartStepped');
    writeViewPref('chartStepped', FIXED_VISU_ID, 'false');
    expect(getPref('chartStepped')).toBe('false');
  });

  test('a new view inherits the fixed value once, then evolves on its own', () => {
    setPref('chartStepped', 'false');
    expect(readViewPref('chartStepped', VISU_2)).toBe('false');
    expect(getPref(`chartStepped@${VISU_2}`)).toBe('false');

    writeViewPref('chartStepped', VISU_2, 'true');
    expect(readViewPref('chartStepped', VISU_2)).toBe('true');
    expect(getPref('chartStepped')).toBe('false');

    // A later change of the fixed view no longer reaches the copy.
    setPref('chartStepped', 'false');
    expect(readViewPref('chartStepped', VISU_2)).toBe('true');
  });

  test('nothing stored anywhere reads as null and writes nothing', () => {
    expect(readViewPref('chartDots', VISU_2)).toBeNull();
    expect(getPref(`chartDots@${VISU_2}`)).toBeNull();
  });
});

describe('fold state and heights per view (M6)', () => {
  test('a new view starts from the fixed fold state, then folds on its own', () => {
    writeChartCollapsed('lx', true);
    expect(readChartCollapsed('lx')).toBe(true);
    // First read in the other view copies the fixed state.
    expect(readChartCollapsed(viewScopedKey(VISU_2, 'lx'))).toBe(true);
    writeChartCollapsed(viewScopedKey(VISU_2, 'lx'), false);
    expect(readChartCollapsed(viewScopedKey(VISU_2, 'lx'))).toBe(false);
    expect(readChartCollapsed('lx')).toBe(true);
  });

  test('a fold made in a view never touches the fixed visualization afterwards', () => {
    writeChartCollapsed(viewScopedKey(VISU_2, 'lx'), true);
    expect(readChartCollapsed('lx')).toBe(false);
    expect(readChartCollapsed(viewScopedKey(VISU_2, 'lx'))).toBe(true);
  });

  test('card heights are kept per view', () => {
    writeChartHeight('lx', 400);
    expect(readChartHeight('lx')).toBe(400);
    writeChartHeight(viewScopedKey(VISU_2, 'lx'), 600);
    expect(readChartHeight(viewScopedKey(VISU_2, 'lx'))).toBe(600);
    expect(readChartHeight('lx')).toBe(400);
  });
});

describe('legend visibility per view (M6)', () => {
  test('a hide in one visualization is not a hide in another', () => {
    setSeriesHidden('1/1/1', true, viewScopedKey(VISU_2, 'lx'));
    expect(isSeriesHidden('1/1/1', viewScopedKey(VISU_2, 'lx'))).toBe(true);
    expect(isSeriesHidden('1/1/1', 'lx')).toBe(false);
    expect(isSeriesHiddenInView('1/1/1', VISU_2)).toBe(true);
    expect(isSeriesHiddenInView('1/1/1', FIXED_VISU_ID)).toBe(false);
    expect(isSeriesHiddenInView('1/1/1', undefined)).toBe(false);
  });

  test('the fixed visualization\'s hides do not leak into another view', () => {
    setSeriesHidden('2/2/2', true, 'lx');
    expect(isSeriesHiddenInView('2/2/2', FIXED_VISU_ID)).toBe(true);
    expect(isSeriesHiddenInView('2/2/2', VISU_2)).toBe(false);
  });

  test('per-chart lookup only counts that view\'s chart key', () => {
    setSeriesHidden('1/1/1', true, viewScopedKey(VISU_2, 'lx'));
    expect(hiddenAddressesInChart(['1/1/1'], viewScopedKey(VISU_2, 'lx'))).toEqual(['1/1/1']);
    expect(hiddenAddressesInChart(['1/1/1'], 'lx')).toEqual([]);
  });
});
