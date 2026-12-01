import { expect, test } from 'vitest';
import { peakRate, troughRate, peakAndTroughRate, RATE_WINDOW_MINUTE_MS } from './peakRate';

test('empty input has no peak', () => {
  expect(peakRate([])).toBeNull();
});

test('a single telegram is a peak of one', () => {
  expect(peakRate([5000])).toEqual({ count: 1, startIdx: 0 });
});

test('finds the densest second and where it starts', () => {
  //            0     1     2     3     4     5     6
  const t = [0, 400, 3000, 3100, 3200, 3999, 9000];
  expect(peakRate(t)).toEqual({ count: 4, startIdx: 2 });
});

test('the window is half-open: exactly one window apart does not count together', () => {
  expect(peakRate([0, 1000])).toEqual({ count: 1, startIdx: 0 });
  expect(peakRate([0, 999])).toEqual({ count: 2, startIdx: 0 });
});

test('works on newest-first input and reports the index in that order', () => {
  const t = [9000, 3999, 3200, 3100, 3000, 400, 0];
  expect(peakRate(t)).toEqual({ count: 4, startIdx: 4 });
});

test('works on input sorted by another column', () => {
  const t = [3100, 9000, 0, 3999, 3000, 400, 3200];
  expect(peakRate(t)).toEqual({ count: 4, startIdx: 4 });
});

test('ties keep the earliest burst', () => {
  expect(peakRate([0, 100, 5000, 5100])).toEqual({ count: 2, startIdx: 0 });
  expect(peakRate([5100, 5000, 100, 0])).toEqual({ count: 2, startIdx: 3 });
});

test('identical timestamps all count', () => {
  expect(peakRate([7, 7, 7])).toEqual({ count: 3, startIdx: 0 });
});

test('honours a custom window', () => {
  expect(peakRate([0, 30_000, 59_999, 120_000], 60_000)).toEqual({ count: 3, startIdx: 0 });
});

test('troughRate finds the sparsest window', () => {
  // Dense cluster at 0–400, then a lone telegram at 90s. Forward windows:
  // start@200 → only itself (90s is ≥1min away); start@90s → only itself.
  // Ties keep the earliest → index 2.
  const t = [0, 100, 200, 90_000];
  expect(troughRate(t, RATE_WINDOW_MINUTE_MS)).toEqual({ count: 1, startIdx: 2 });
  expect(peakRate(t, RATE_WINDOW_MINUTE_MS)).toEqual({ count: 3, startIdx: 0 });
});

test('troughRate on a single telegram is one', () => {
  expect(troughRate([5000])).toEqual({ count: 1, startIdx: 0 });
});

test('a series shorter than the window is its own trough', () => {
  // Four points inside 3s, window 5s. Every forward window runs past the last
  // telegram, so the trough is the whole series rather than the trailing 1.
  const t = [0, 1000, 2000, 3000];
  expect(troughRate(t, 5000)).toEqual({ count: 4, startIdx: 0 });
});

test('peakAndTroughRate matches the separate peak and trough helpers', () => {
  const t = [0, 100, 200, 90_000];
  const both = peakAndTroughRate(t, RATE_WINDOW_MINUTE_MS);
  expect(both?.peak).toEqual(peakRate(t, RATE_WINDOW_MINUTE_MS));
  expect(both?.trough).toEqual(troughRate(t, RATE_WINDOW_MINUTE_MS));
});
