import { describe, expect, it, vi } from 'vitest';
import type uPlot from 'uplot';
import { paintHoldToPlotRightEdge, seriesValueAtCursorX } from './chartHoldToEdge';

vi.mock('uplot', () => ({
  default: { pxRatio: 1 },
}));

function mockPlot(opts: {
  xs: number[];
  ys: (number | null)[];
  xMin: number;
  xMax: number;
  valToPos?: (val: number, scale: string) => number;
}): { u: uPlot; moveTo: ReturnType<typeof vi.fn>; lineTo: ReturnType<typeof vi.fn>; stroke: ReturnType<typeof vi.fn> } {
  const moveTo = vi.fn();
  const lineTo = vi.fn();
  const stroke = vi.fn();
  const valToPos = opts.valToPos ?? ((val, scale) => (scale === 'x' ? val * 10 : 100 - val));
  const u = {
    data: [opts.xs, opts.ys],
    scales: { x: { min: opts.xMin, max: opts.xMax } },
    bbox: { left: 100, top: 8, width: 400, height: 200 },
    valToPos,
    ctx: {
      save: vi.fn(),
      restore: vi.fn(),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo,
      lineTo,
      stroke,
      strokeStyle: '',
      lineWidth: 0,
      lineJoin: '',
      lineCap: '',
    },
  } as unknown as uPlot;
  return { u, moveTo, lineTo, stroke };
}

describe('seriesValueAtCursorX', () => {
  const xs = [1, 2, 3];
  const ys = [20, 21, 22];

  it('holds the last in-scale sample from that x through the right edge', () => {
    expect(seriesValueAtCursorX(xs, ys, 3, 1, 10, true)).toBe(22);
    expect(seriesValueAtCursorX(xs, ys, 9.5, 1, 10, false)).toBe(22);
  });

  it('uses the sample at the brush handle when the window ends before the newest point', () => {
    expect(seriesValueAtCursorX(xs, ys, 2.5, 1, 2.5, true)).toBe(21);
    expect(seriesValueAtCursorX(xs, ys, 2.5, 1, 2.5, false)).toBe(21);
  });

  it('interpolates a linear segment and floors a stepped one', () => {
    expect(seriesValueAtCursorX(xs, ys, 1.5, 1, 10, true)).toBe(20);
    expect(seriesValueAtCursorX(xs, ys, 1.5, 1, 10, false)).toBe(20.5);
  });
});

describe('paintHoldToPlotRightEdge', () => {
  it('extends the last in-scale sample to the plot right edge', () => {
    const { u, moveTo, lineTo, stroke } = mockPlot({
      xs: [1, 2, 3],
      ys: [20, 21, 22],
      xMin: 1,
      xMax: 10,
    });
    paintHoldToPlotRightEdge(u, [{ stroke: '#f00', widthCss: 2 }]);
    // Last sample at x=3 → canvas 30; right edge = 100+400.
    expect(moveTo).toHaveBeenCalledWith(30, 78);
    expect(lineTo).toHaveBeenCalledWith(500, 78);
    expect(stroke).toHaveBeenCalled();
  });

  it('ignores samples past the scale max (zoom before newest telegram)', () => {
    const { u, moveTo, lineTo } = mockPlot({
      xs: [1, 2, 3],
      ys: [20, 21, 22],
      xMin: 1,
      xMax: 2.5,
    });
    paintHoldToPlotRightEdge(u, [{ stroke: '#0f0', widthCss: 2 }]);
    // Hold from the 2 s sample (21), not 22.
    expect(moveTo).toHaveBeenCalledWith(20, 79);
    expect(lineTo).toHaveBeenCalledWith(500, 79);
  });

  it('fills from the left edge when only a prior hold exists before the window', () => {
    const { u, moveTo, lineTo } = mockPlot({
      xs: [1, 2],
      ys: [100, 90],
      xMin: 5,
      xMax: 10,
    });
    paintHoldToPlotRightEdge(u, [{ stroke: '#00f', widthCss: 2 }]);
    // Last sample at 2 s is before the window → hold across the full plot.
    expect(moveTo).toHaveBeenCalledWith(100, 10);
    expect(lineTo).toHaveBeenCalledWith(500, 10);
  });

  it('skips hidden or empty series', () => {
    const { u, stroke } = mockPlot({
      xs: [1, 2],
      ys: [1, 2],
      xMin: 1,
      xMax: 5,
    });
    paintHoldToPlotRightEdge(u, [{ stroke: '#f00', widthCss: 2, show: false }]);
    expect(stroke).not.toHaveBeenCalled();
  });
});
