import { describe, expect, it } from 'vitest';
import { markedDotTimeSecAtColumn, precedingRealColumnIdx } from './chartHoverEventDot';

describe('precedingRealColumnIdx', () => {
  it('returns the last real column at or before x', () => {
    const real = [true, false, true, false, true];
    const xs = [0, 10, 20, 30, 40];
    expect(precedingRealColumnIdx(real, xs, 25)).toBe(2);
    expect(precedingRealColumnIdx(real, xs, 20)).toBe(2);
    expect(precedingRealColumnIdx(real, xs, 40)).toBe(4);
  });

  it('returns -1 when nothing real precedes the cursor', () => {
    const real = [false, true, false];
    const xs = [10, 20, 30];
    expect(precedingRealColumnIdx(real, xs, 5)).toBe(-1);
    expect(precedingRealColumnIdx(real, xs, 15)).toBe(-1);
  });
});

describe('markedDotTimeSecAtColumn', () => {
  it('prefers the mark key time over the matrix column time', () => {
    const xs = [10, 20, 30];
    const dots = [{ key: 'k1', address: '1/1/1', timeMs: 20_400 }];
    expect(markedDotTimeSecAtColumn('1/1/1', 1, xs, [10_000, 20_000, 30_000], 'k1', dots)).toBe(20.4);
  });
});
