import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type uPlot from 'uplot';
import {
  CURSOR_BIND_NO_DBLCLICK_RESET,
  attachChartPointer,
  chartCursorSyncKey,
  pickDotTime,
  selectedTimeRange,
  timeRangeFromSelectPx,
} from './chartPointer';

// A chart 600 x 200 px whose plot area spans x 100..440 and y 10..170. One
// pixel is one second, the plot's left edge is t = 1000 s.
const rect = (left: number, top: number, right: number, bottom: number) =>
  ({ left, top, right, bottom, width: right - left, height: bottom - top, x: left, y: top, toJSON: () => {} }) as DOMRect;

function fakeChart(xs: number[] = [1050, 1100, 1200]) {
  const root = document.createElement('div');
  const over = document.createElement('div');
  root.appendChild(over);
  document.body.appendChild(root);
  root.getBoundingClientRect = () => rect(0, 0, 600, 200);
  over.getBoundingClientRect = () => rect(100, 10, 440, 170);
  Object.defineProperty(over, 'clientWidth', { value: 340 });
  const u = {
    root,
    over,
    data: [xs, xs.map(() => 1)],
    cursor: { left: -10, top: -10 },
    select: { left: 0, top: 0, width: 0, height: 0 },
    scales: { x: { min: 1000, max: 1340 } },
    posToVal: (pos: number) => 1000 + pos,
    valToPos: (val: number) => val - 1000,
    setCursor: vi.fn((pos: { left: number; top: number }) => { u.cursor = pos; }),
    setSelect: vi.fn((opts: { left: number; width: number; top: number; height: number }) => {
      u.select = { ...u.select, ...opts };
    }),
  };
  return u;
}

const asPlot = (u: ReturnType<typeof fakeChart>) => u as unknown as uPlot;

const click = (el: Element, clientX: number, clientY: number, upX = clientX) => {
  el.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX, clientY }));
  el.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: upX, clientY }));
};

describe('chartCursorSyncKey', () => {
  it('keeps each chart type on its own crosshair', () => {
    const keys = [
      chartCursorSyncKey('scenes'),
      chartCursorSyncKey('events'),
      chartCursorSyncKey('binary'),
      chartCursorSyncKey('metrics', '°C'),
      chartCursorSyncKey('metrics', 'lx'),
    ];
    expect(new Set(keys).size).toBe(keys.length);
  });
});

describe('CURSOR_BIND_NO_DBLCLICK_RESET', () => {
  it('disables uPlot\'s built-in dblclick autorange', () => {
    expect(CURSOR_BIND_NO_DBLCLICK_RESET.dblclick()).toBeNull();
  });
});

describe('timeRangeFromSelectPx', () => {
  it('maps pixels with an explicit scale (drag-start), not a later scale', () => {
    // 340 px plot, scale 1000..1340 s → 1 px = 1 s (same as fakeChart).
    expect(timeRangeFromSelectPx(20, 100, 340, 1000, 1340)).toEqual([1_020_000, 1_120_000]);
    // After a bogus scale jump to a 60 s window, the same pixels must still
    // mean the drag-start window — not a slice that can sit after an event.
    expect(timeRangeFromSelectPx(20, 100, 340, 1100, 1160)).not.toEqual(
      timeRangeFromSelectPx(20, 100, 340, 1000, 1340),
    );
  });

  it('ignores a drag still within click slop', () => {
    expect(timeRangeFromSelectPx(20, 4, 340, 1000, 1340)).toBeNull();
  });
});

describe('selectedTimeRange', () => {
  it('is null without a selection', () => {
    expect(selectedTimeRange(asPlot(fakeChart()))).toBeNull();
  });

  it('ignores a drag still within click slop (double-click micro-select)', () => {
    const u = fakeChart();
    u.select = { left: 20, top: 0, width: 4, height: 160 };
    expect(selectedTimeRange(asPlot(u))).toBeNull();
  });

  it('gives the selection as a time range in ms', () => {
    const u = fakeChart();
    u.select = { left: 20, top: 0, width: 100, height: 160 };
    expect(selectedTimeRange(asPlot(u))).toEqual([1_020_000, 1_120_000]);
  });

  it('clamps a selection that runs past the plot area', () => {
    const u = fakeChart();
    u.select = { left: 300, top: 0, width: 100, height: 160 };
    expect(selectedTimeRange(asPlot(u))).toEqual([1_300_000, 1_340_000]);
  });
});

describe('pickDotTime', () => {
  const dotAt80 = () => 80;

  it('gives the time of the dot under the click', () => {
    expect(pickDotTime(asPlot(fakeChart()), 103, 84, dotAt80)).toBe(1_100_000);
  });

  it('is null when the click is further than the hit radius from any dot', () => {
    expect(pickDotTime(asPlot(fakeChart()), 100, 95, dotAt80)).toBeNull();
    expect(pickDotTime(asPlot(fakeChart()), 150, 80, dotAt80)).toBeNull();
  });

  it('is null where the series has no dot', () => {
    expect(pickDotTime(asPlot(fakeChart()), 100, 80, () => null)).toBeNull();
  });

  it('is null without data', () => {
    expect(pickDotTime(asPlot(fakeChart([])), 100, 80, dotAt80)).toBeNull();
  });
});

describe('attachChartPointer', () => {
  let u: ReturnType<typeof fakeChart>;
  let detach: () => void;
  const handlers = {
    pickDot: vi.fn<(x: number, y: number) => number | null>(),
    pickMarkedDot: vi.fn(),
    onMarkedDotClick: vi.fn(),
    onTimeClick: vi.fn(),
    onResetZoom: vi.fn(),
    onRightBandHover: vi.fn(),
    onZoomRange: vi.fn(),
    onSeriesClick: vi.fn<(x: number, y: number, e: MouseEvent) => boolean>(),
  };

  beforeEach(() => {
    vi.useFakeTimers();
    Object.values(handlers).forEach(h => h.mockReset());
    handlers.pickDot.mockReturnValue(null);
    u = fakeChart();
    detach = attachChartPointer(asPlot(u), handlers);
  });

  afterEach(() => {
    detach();
    u.root.remove();
    vi.useRealTimers();
  });

  it('a click on a mark dot jumps to that telegram and not the time under it', () => {
    const dot = { key: 'k', address: '1/1/1', timeMs: 1_100_000 };
    handlers.pickMarkedDot.mockReturnValue(dot);
    handlers.pickDot.mockReturnValue(1_100_000);
    click(u.over, 200, 90);
    expect(handlers.onMarkedDotClick).toHaveBeenCalledWith(dot);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
  });

  it('navigates at once on a click on a telegram dot', () => {
    handlers.pickDot.mockReturnValue(1_100_000);
    click(u.over, 200, 90);
    expect(handlers.pickDot).toHaveBeenCalledWith(100, 80);
    expect(handlers.onTimeClick).toHaveBeenCalledWith(1_100_000);
  });

  it('a click on a series line selects it and does not open a telegram', () => {
    handlers.onSeriesClick.mockReturnValue(true);
    handlers.pickDot.mockReturnValue(1_100_000);
    click(u.over, 200, 90);
    expect(handlers.onSeriesClick).toHaveBeenCalledWith(100, 80, expect.any(MouseEvent));
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
    expect(handlers.onMarkedDotClick).not.toHaveBeenCalled();
  });

  it('passes ctrl through a line click so another GA can be added', () => {
    handlers.onSeriesClick.mockReturnValue(true);
    u.over.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 200, clientY: 90, ctrlKey: true }));
    u.over.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 200, clientY: 90, ctrlKey: true }));
    expect(handlers.onSeriesClick.mock.calls[0]?.[2].ctrlKey).toBe(true);
  });

  it('does not navigate on a click in the plot that hits no dot', () => {
    click(u.over, 200, 90);
    vi.advanceTimersByTime(1000);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
  });

  it('navigates to the clicked time on the ruler below the plot, after the double-click window', () => {
    click(u.root, 250, 185);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
    vi.advanceTimersByTime(250);
    expect(handlers.onTimeClick).toHaveBeenCalledWith(1_150_000);
  });

  it('resets the zoom on a double-click and drops the pending navigation', () => {
    click(u.root, 250, 185);
    u.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 250, clientY: 185 }));
    vi.advanceTimersByTime(1000);
    expect(handlers.onResetZoom).toHaveBeenCalledTimes(1);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
  });

  it('ignores a double-click beside the plot', () => {
    u.root.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 50, clientY: 90 }));
    expect(handlers.onResetZoom).not.toHaveBeenCalled();
  });

  it('does not treat a drag as a click', () => {
    handlers.pickDot.mockReturnValue(1_100_000);
    click(u.over, 200, 90, 260);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
  });

  it('reports the pointer entering and leaving the current-value band', () => {
    u.cursor = { left: 120, top: 40 };
    u.root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 500, clientY: 90 }));
    expect(handlers.onRightBandHover).toHaveBeenLastCalledWith(true);
    // Horizontal guide at mouse Y; vertical parked on the plot's right edge.
    expect(u.setCursor).toHaveBeenLastCalledWith({ left: 340, top: 80 });

    u.root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 300, clientY: 90 }));
    expect(handlers.onRightBandHover).toHaveBeenLastCalledWith(false);
    expect(handlers.onRightBandHover).toHaveBeenCalledTimes(2);
  });

  it('shows the cursor line while the pointer is over the time ruler', () => {
    u.root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 250, clientY: 185 }));
    expect(u.setCursor).toHaveBeenLastCalledWith({ left: 150, top: 160 });
  });

  it('stops listening and leaves the band once detached', () => {
    u.root.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: 500, clientY: 90 }));
    click(u.root, 250, 185);
    detach();
    expect(handlers.onRightBandHover).toHaveBeenLastCalledWith(false);

    handlers.pickDot.mockReturnValue(1_100_000);
    click(u.over, 200, 90);
    vi.advanceTimersByTime(1000);
    expect(handlers.onTimeClick).not.toHaveBeenCalled();
  });

  it('commits crosshair zoom from the mousedown scale and clears the selection first', () => {
    u.root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 120, clientY: 90 }));
    // Scale jumps as if React already applied a prior zoom — commit must ignore it.
    u.scales.x = { min: 1100, max: 1160 };
    u.select = { left: 20, top: 0, width: 100, height: 160 };
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(handlers.onZoomRange).toHaveBeenCalledWith([1_020_000, 1_120_000]);
    expect(u.setSelect).toHaveBeenCalledWith(
      { left: 0, width: 0, top: 0, height: 0 },
      false,
    );
  });

  it('does not zoom when the selection is only click slop', () => {
    u.root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 120, clientY: 90 }));
    u.select = { left: 20, top: 0, width: 4, height: 160 };
    window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    expect(handlers.onZoomRange).not.toHaveBeenCalled();
  });
});
