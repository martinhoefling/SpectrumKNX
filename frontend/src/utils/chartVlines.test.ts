import { describe, expect, test } from 'vitest';
import { thinPlotVlineXs, thinVlineXs } from './chartVlines';

describe('thinVlineXs', () => {
  test('keeps all when gaps already exceed the minimum', () => {
    expect(thinVlineXs([10, 30, 50], 10)).toEqual([10, 30, 50]);
  });

  test('drops crowded neighbours, keeps the first of each cluster', () => {
    expect(thinVlineXs([0, 2, 4, 20, 22, 40], 10)).toEqual([0, 20, 40]);
  });

  test('empty input stays empty; zero gap keeps every x in order', () => {
    expect(thinVlineXs([], 10)).toEqual([]);
    expect(thinVlineXs([5, 1, 3], 0)).toEqual([1, 3, 5]);
  });

  test('zoom-in: the same events keep more lines when the gap shrinks', () => {
    const xs = [0, 5, 10, 15, 20];
    expect(thinVlineXs(xs, 12)).toEqual([0, 15]);
    expect(thinVlineXs(xs, 5)).toEqual([0, 5, 10, 15, 20]);
  });
});

describe('thinPlotVlineXs', () => {
  test('drops xs outside the plot before thinning', () => {
    // Outside near the left edge would otherwise suppress the first in-plot x.
    expect(thinPlotVlineXs([-5, 2, 20, 100], 0, 50, 10)).toEqual([2, 20]);
  });

  test('keeps edge-aligned xs', () => {
    expect(thinPlotVlineXs([0, 25, 50], 0, 50, 10)).toEqual([0, 25, 50]);
  });
});
