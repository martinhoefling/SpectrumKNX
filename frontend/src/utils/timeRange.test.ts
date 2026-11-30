import { expect, test } from 'vitest';
import { bufferTimeExtent, expandDegenerateRange, telegramTimeSpan, DEGENERATE_RANGE_PAD_MS } from './timeRange';

test('leaves a normal range untouched', () => {
  expect(expandDegenerateRange(1000, 5000)).toEqual([1000, 5000]);
});

test('pads a zero-width range so the axis is not degenerate (#239)', () => {
  const t = 1_700_000_000_000;
  expect(expandDegenerateRange(t, t)).toEqual([t - DEGENERATE_RANGE_PAD_MS, t + DEGENERATE_RANGE_PAD_MS]);
});

test('pads an inverted range as well (defensive)', () => {
  const [a, b] = expandDegenerateRange(5000, 4000);
  expect(b).toBeGreaterThan(a);
});

test('honours a custom pad', () => {
  expect(expandDegenerateRange(10, 10, 5)).toEqual([5, 15]);
});

test('telegramTimeSpan / bufferTimeExtent span first to last telegram', () => {
  const a = new Date(1_700_000_000_000).toISOString();
  const b = new Date(1_700_000_000_000 + 3_600_000).toISOString();
  const list = [{ timestamp: b }, { timestamp: a }];
  expect(telegramTimeSpan(list)).toEqual([1_700_000_000_000, 1_700_000_000_000 + 3_600_000]);
  expect(bufferTimeExtent(list)).toEqual([1_700_000_000_000, 1_700_000_000_000 + 3_600_000]);
});

test('bufferTimeExtent pads a single instant; telegramTimeSpan does not', () => {
  const t = 1_700_000_000_000;
  const list = [{ timestamp: new Date(t).toISOString() }];
  expect(telegramTimeSpan(list)).toEqual([t, t]);
  expect(bufferTimeExtent(list)).toEqual([t - DEGENERATE_RANGE_PAD_MS, t + DEGENERATE_RANGE_PAD_MS]);
});

test('bufferTimeExtent is null for an empty list', () => {
  expect(bufferTimeExtent([])).toBeNull();
  expect(telegramTimeSpan([])).toBeNull();
});
