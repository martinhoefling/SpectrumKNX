import { expect, test, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import type uPlot from 'uplot';
import { TimelineChart } from './TimelineChart';
import type { ChartBucket } from '../hooks/useChartData';

const captured: { options?: uPlot.Options } = {};
vi.mock('uplot-react', () => ({
  default: (props: { options: uPlot.Options }) => {
    captured.options = props.options;
    return null;
  },
}));

function bucket(rows: number): ChartBucket {
  return {
    unit: 'binary', isBinary: true, isEvents: false, isScenes: false,
    timestamps: [1_000, 2_000],
    series: Array.from({ length: rows }, (_, i) => ({
      name: `GA ${i}`, address: `1/1/${i}`, data: [1, 0], real: [true, true], views: [null, null],
    })) as unknown as ChartBucket['series'],
  };
}

test.each([1, 3, 8, 20])('the lowest of %i bars fits inside the plot area (#536)', (rows) => {
  render(<TimelineChart bucket={bucket(rows)} minTime={1_000} maxTime={3_000} showDots={false} />);
  const o = captured.options!;
  // Lane canvas: pitch (40+4) + plot top. The time axis is pinned outside this plot.
  const rowPitch = 44;
  const expectedContent = rows * rowPitch;
  expect(o.height).toBe(expectedContent);
  expect(o.axes![0].size).toBe(0);
  // uPlot's plot height: full height minus vertical padding and the x axis.
  const [padTop, , padBottom] = o.padding as number[];
  const axisSize = (o.axes![0].size as number | undefined) ?? 50; // uPlot default
  const plot = { left: 0, top: padTop, width: 500, height: o.height - padTop - padBottom - axisSize };

  const rects: [number, number, number, number][] = [];
  const ctx = new Proxy({}, {
    get: (_t, k) => {
      if (k === 'fillRect') return (...a: [number, number, number, number]) => rects.push(a);
      // The bar label is only painted when it fits, so its width is measured.
      if (k === 'measureText') return () => ({ width: 10 });
      return () => {};
    },
    set: () => true,
  });
  const u = {
    ctx, bbox: plot,
    data: [[1, 2], ...Array.from({ length: rows }, () => [1, 0])],
    valToPos: (v: number) => (v - 1) * 200,
  } as unknown as uPlot;
  const [draw] = o.plugins![0].hooks.draw as ((u: uPlot) => void)[];
  draw(u);

  expect(rects).toHaveLength(rows * 2);
  const bottom = Math.max(...rects.map(([, y, , h]) => y + h));
  expect(bottom).toBeLessThanOrEqual(plot.top + plot.height);
});

test('hiding the legend value line shortens each binary bar', () => {
  render(<TimelineChart bucket={bucket(3)} minTime={1_000} maxTime={3_000} showDots={false} legendValue={false} />);
  const o = captured.options!;
  // Name stack (15) + bar slack (4) + lane gap (4).
  const rowPitch = 23;
  expect(o.height).toBe(3 * rowPitch);
});

test('double-click on the resize handle fits the viewport to the bars and the time axis', () => {
  render(<TimelineChart bucket={bucket(8)} minTime={1_000} maxTime={3_000} showDots={false} />);
  const handle = screen.getByRole('separator', { name: 'Chart height' });
  const viewport = handle.previousElementSibling as HTMLElement;
  const scroll = viewport.querySelector('[data-chart-scroll]') as HTMLElement;
  const axis = viewport.querySelector('[data-time-axis]') as HTMLElement;
  expect(viewport.style.height).toBe('300px');
  expect(viewport.style.overflow).toBe('hidden');
  // Lanes pack at the top of the scrollport. A flex spacer must not sit above them.
  const lanes = scroll.firstElementChild as HTMLElement;
  expect(lanes.getAttribute('aria-hidden')).not.toBe('true');
  expect(lanes.style.flexGrow).not.toBe('1');
  // Lanes scroll inside the overlay frame; the time axis stays on the handle.
  expect(scroll.contains(axis)).toBe(false);
  expect(viewport.lastElementChild).toBe(axis);
  expect(viewport.querySelector('[data-floating-scroll-frame]')).toBeTruthy();
  expect(scroll.style.overflowY).toBe('auto');
  fireEvent.doubleClick(handle);
  // 8 lanes (40+4) + time axis. The first lane sits on the header.
  expect(viewport.style.height).toBe('382px');
  expect(scroll.style.overflowY).toBe('hidden');
});

test('a second press on the resize handle fits when dblclick never fires', () => {
  render(<TimelineChart bucket={bucket(8)} minTime={1_000} maxTime={3_000} showDots={false} />);
  const handle = screen.getByRole('separator', { name: 'Chart height' });
  const viewport = handle.previousElementSibling as HTMLElement;
  expect(viewport.style.height).toBe('300px');
  fireEvent.pointerDown(handle, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
  fireEvent.pointerUp(handle, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
  expect(viewport.style.height).toBe('300px');
  expect(handle).toBeInTheDocument();
  expect(handle.className).toContain('chart-resize-handle');
  fireEvent.pointerDown(handle, { button: 0, clientX: 8, clientY: 8, pointerId: 1 });
  expect(viewport.style.height).toBe('382px');
});
