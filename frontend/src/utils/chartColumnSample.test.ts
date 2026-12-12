import { describe, expect, it } from 'vitest';
import { envelopeColumnTimes, type ColumnSample } from './chartColumnSample';

const pts = (values: [number, number][]): ColumnSample[] =>
  values.map(([ts, value]) => ({ ts, value }));

describe('envelopeColumnTimes', () => {
  it('keeps every time under the cap', () => {
    const a = pts([[0, 1], [10, 2], [20, 2]]);
    expect(envelopeColumnTimes([a], [0, 10, 20], 10, 20)).toEqual([0, 10, 20]);
  });

  it('samples inside a short view so local hits are not drowned by the full buffer', () => {
    const early = pts(Array.from({ length: 80 }, (_, i) => [i * 1000, i] as [number, number]));
    const local = pts([[100_000, 1], [100_500, 9], [101_000, 1]]);
    const series = [[...early, ...local]];
    const anchors = series[0]!.map(p => p.ts);
    const cols = envelopeColumnTimes(series, anchors, 21, 200_000, {
      view: [99_000, 102_000],
    });
    expect(cols.length).toBeLessThanOrEqual(21);
    expect(cols.some(t => t === 100_500)).toBe(true);
    expect(cols.every(t => t <= 102_000)).toBe(true);
  });

  it('keeps a value-change when another series only extends the end time', () => {
    // Cap forces thinning. A steps 1→10 at t=50; B only adds the new end at 200.
    const a = pts([[0, 1], [50, 10], [100, 10]]);
    const b = pts([[0, 0], [200, 0]]);
    const withoutB = envelopeColumnTimes([a, pts([[0, 0]])], [0, 50, 100], 3, 100);
    expect(withoutB).toContain(50);
    const withB = envelopeColumnTimes([a, b], [0, 50, 100, 200], 3, 200, {
      previous: withoutB,
    });
    expect(withB).toContain(50);
    expect(withB[withB.length - 1]).toBe(200);
  });

  it('sticky previous columns survive a live append', () => {
    const a = pts([[0, 1], [40, 5], [80, 5]]);
    const first = envelopeColumnTimes([a], [0, 40, 80], 5, 80);
    expect(first).toContain(40);
    const grown = pts([[0, 1], [40, 5], [80, 5], [120, 5]]);
    const second = envelopeColumnTimes([grown], [0, 40, 80, 120], 5, 120, {
      previous: first,
    });
    expect(second).toContain(40);
    expect(second[second.length - 1]).toBe(120);
  });

  it('keeps a prior-hold sample just before the view left edge', () => {
    const a = pts([[90_000, 7], [100_000, 7], [101_000, 9]]);
    const cols = envelopeColumnTimes([a], [90_000, 100_000, 101_000], 10, 101_000, {
      view: [99_500, 101_500],
    });
    expect(cols).toContain(90_000);
    expect(cols).toContain(101_000);
  });
});
