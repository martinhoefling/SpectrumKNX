import { describe, expect, it } from 'vitest';
import { hoverTimeFromCursor, sameHoverTime } from './ChartHoverTimePill';

describe('hoverTimeFromCursor', () => {
  it('returns null when the cursor is off the plot', () => {
    expect(hoverTimeFromCursor({
      cursor: { left: -1 },
      posToVal: () => 10,
      valToPos: () => 100,
      over: { offsetLeft: 40 },
    })).toBeNull();
  });

  it('offsets x by the plot over’s left edge (y-axis gutter)', () => {
    expect(hoverTimeFromCursor({
      cursor: { left: 50 },
      posToVal: (px) => px / 10,
      valToPos: (sec) => sec * 10,
      over: { offsetLeft: 80 },
    })).toEqual({ ms: 5000, x: 130 });
  });
});

describe('sameHoverTime', () => {
  it('treats near-identical pills as equal', () => {
    expect(sameHoverTime({ ms: 1000, x: 10 }, { ms: 1010, x: 10.2 })).toBe(true);
    expect(sameHoverTime({ ms: 1000, x: 10 }, { ms: 2000, x: 40 })).toBe(false);
    expect(sameHoverTime(null, null)).toBe(true);
    expect(sameHoverTime(null, { ms: 1, x: 1 })).toBe(false);
  });
});
