import { expect, test, vi } from 'vitest';
import { render } from '@testing-library/react';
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

test.each([1, 3, 8])('the lowest of %i bars fits inside the plot area (#536)', (rows) => {
  render(<TimelineChart bucket={bucket(rows)} minTime={1_000} maxTime={3_000} showDots={false} />);
  const o = captured.options!;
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
