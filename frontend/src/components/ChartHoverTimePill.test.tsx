import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ChartHoverTimeStrip, clampHoverPillCenter, hoverTimeFromCursor, sameHoverTime } from './ChartHoverTimePill';

describe('hoverTimeFromCursor', () => {
  it('returns null when the cursor is off the plot', () => {
    expect(hoverTimeFromCursor({
      cursor: { left: -1 },
      posToVal: () => 10,
      valToPos: () => 100,
      over: { offsetLeft: 40, offsetWidth: 400 },
    })).toBeNull();
  });

  it('offsets x by the plot over’s left edge (y-axis gutter)', () => {
    expect(hoverTimeFromCursor({
      cursor: { left: 50 },
      posToVal: (px) => px / 10,
      valToPos: (sec) => sec * 10,
      over: { offsetLeft: 80, offsetWidth: 400 },
    })).toEqual({ ms: 5000, x: 130, plotLeft: 80, plotWidth: 400 });
  });
});

describe('clampHoverPillCenter', () => {
  const plotLeft = 80;
  const plotWidth = 400;
  const pill = 120;

  it('stays centered when the cursor is in the middle of the plot', () => {
    expect(clampHoverPillCenter(280, plotLeft, plotWidth, pill)).toBe(280);
  });

  it('shifts right so the pill does not cross the plot’s left edge', () => {
    expect(clampHoverPillCenter(plotLeft, plotLeft, plotWidth, pill)).toBe(plotLeft + pill / 2);
  });

  it('shifts left so the pill does not cross the plot’s right edge', () => {
    const plotRight = plotLeft + plotWidth;
    expect(clampHoverPillCenter(plotRight, plotLeft, plotWidth, pill)).toBe(plotRight - pill / 2);
  });

  it('centers a pill that is wider than the plot', () => {
    expect(clampHoverPillCenter(100, plotLeft, 40, 120)).toBe(plotLeft + 20);
  });

  it('leaves the cursor alone until the pill has been measured', () => {
    expect(clampHoverPillCenter(100, plotLeft, plotWidth, 0)).toBe(100);
  });
});

describe('ChartHoverTimeStrip', () => {
  it('shifts the pill inward so its box stays inside the plot', () => {
    const desc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get() { return 120; },
    });
    try {
      const { container } = render(
        <ChartHoverTimeStrip hover={{ ms: 1_700_000_000_000, x: 80, plotLeft: 80, plotWidth: 400 }} />,
      );
      const pill = container.querySelector('span[style*="translateX"]') as HTMLElement;
      // Left edge of a 120px pill pinned to the plot’s left edge (80).
      expect(pill.style.left).toBe('140px');
    } finally {
      if (desc) Object.defineProperty(HTMLElement.prototype, 'offsetWidth', desc);
    }
  });
});

describe('sameHoverTime', () => {
  const base = { ms: 1000, x: 10, plotLeft: 80, plotWidth: 400 };

  it('treats near-identical pills as equal', () => {
    expect(sameHoverTime(base, { ms: 1010, x: 10.2, plotLeft: 80, plotWidth: 400 })).toBe(true);
    expect(sameHoverTime(base, { ms: 2000, x: 40, plotLeft: 80, plotWidth: 400 })).toBe(false);
    expect(sameHoverTime(base, { ...base, plotWidth: 320 })).toBe(false);
    expect(sameHoverTime(null, null)).toBe(true);
    expect(sameHoverTime(null, { ms: 1, x: 1, plotLeft: 0, plotWidth: 10 })).toBe(false);
  });
});
