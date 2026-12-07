import { describe, expect, test, afterEach } from 'vitest';
import {
  clearVizChartScroll,
  readVizChartScroll,
  vizScrollAfterEvent,
  vizScrollCanRestore,
  writeVizChartScroll,
} from './vizChartScroll';
import { FIXED_VISU_ID } from './monitorViews';

afterEach(() => {
  clearVizChartScroll();
});

describe('vizChartScroll', () => {
  test('each view keeps its own chart-list scroll', () => {
    writeVizChartScroll('a', 240);
    writeVizChartScroll('b', 80);
    expect(readVizChartScroll('a')).toBe(240);
    expect(readVizChartScroll('b')).toBe(80);
    expect(readVizChartScroll('c')).toBe(0);
  });

  test('the fixed visualization is the slot for a missing view id', () => {
    writeVizChartScroll(undefined, 120);
    expect(readVizChartScroll(FIXED_VISU_ID)).toBe(120);
    expect(readVizChartScroll(undefined)).toBe(120);
  });

  test('a clamped scroll does not wipe a position the list cannot hold yet', () => {
    expect(vizScrollAfterEvent(240, 0, 100, 100)).toBeNull();
    expect(vizScrollAfterEvent(240, 80, 400, 100)).toBe(80);
    expect(vizScrollCanRestore(240, 100, 100)).toBe(false);
    expect(vizScrollCanRestore(240, 400, 100)).toBe(true);
  });
});
