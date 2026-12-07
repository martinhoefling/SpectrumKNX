import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { FloatingScrollArea, OverflowScrollport, thumbBand } from './FloatingScrollArea';

test('hides native bars and paints floating thumbs over content', () => {
  const { container } = render(
    <FloatingScrollArea frameStyle={{ height: 80, width: 120 }} style={{ height: 80 }}>
      <div style={{ height: 400, width: 400 }}>tall</div>
    </FloatingScrollArea>,
  );
  const port = container.querySelector('.overlay-scroll-port') as HTMLElement;
  expect(port).toBeTruthy();
  expect(port.style.overflowY).toBe('auto');
  expect(port.style.overflowX).toBe('hidden');
  expect(container.querySelector('[data-floating-scroll-frame]')).toBeTruthy();
});

test('only a chart scrollport pins its vertical thumb to the left', () => {
  const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(80);
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400);
  try {
    const list = render(
      <FloatingScrollArea autoHideThumbs={false} frameStyle={{ height: 80, width: 120 }} style={{ height: 80 }}>
        <div style={{ height: 400 }}>tall</div>
      </FloatingScrollArea>,
    );
    const listThumb = list.container.querySelector('[data-floating-scroll-thumb="v"]') as HTMLElement;
    expect(listThumb.style.right).toBe('0px');
    expect(listThumb.style.left).toBe('');

    const legend = render(
      <OverflowScrollport
        active
        data-legend-list=""
        frameStyle={{ height: 80, width: 120 }}
        style={{ height: 80 }}
      >
        <div style={{ height: 400 }}>tall</div>
      </OverflowScrollport>,
    );
    const legendThumb = legend.container.querySelector('[data-floating-scroll-thumb="v"]') as HTMLElement;
    expect(legendThumb.style.right).toBe('0px');
    expect(legendThumb.style.left).toBe('');

    const chart = render(
      <OverflowScrollport
        active
        data-chart-scroll=""
        frameStyle={{ height: 80, width: 120 }}
        style={{ height: 80 }}
      >
        <div style={{ height: 400 }}>tall</div>
      </OverflowScrollport>,
    );
    const chartThumb = chart.container.querySelector('[data-floating-scroll-thumb="v"]') as HTMLElement;
    expect(chartThumb.style.left).toBe('0px');
    expect(chartThumb.style.right).toBe('auto');

    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 120, 80));
    const metrics = render(
      <OverflowScrollport
        active
        alignVerticalThumbTo="[data-legend-list]"
        data-legend-list=""
        frameStyle={{ height: 80, width: 120 }}
        style={{ height: 80 }}
      >
        <div style={{ height: 400 }}>tall</div>
      </OverflowScrollport>,
    );
    const metricsThumb = metrics.container.querySelector('[data-floating-scroll-thumb="v"]') as HTMLElement;
    // Left edge on the seam (the port's right); the 8px thumb hangs past it.
    expect(metricsThumb.style.left).toBe('120px');
    expect(metricsThumb.style.right).toBe('auto');
    expect(metricsThumb.style.top).toBe('0px');
    rect.mockRestore();
  } finally {
    client.mockRestore();
    scroll.mockRestore();
  }
});

test('a lane scrollbar starts at the placeholder seam, not the plot edge', () => {
  const client = vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(80);
  const scroll = vi.spyOn(HTMLElement.prototype, 'scrollHeight', 'get').mockReturnValue(400);
  const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.hasAttribute('data-legend-seam')) return new DOMRect(80, 10, 0, 70);
    if (this.hasAttribute('data-legend-list')) return new DOMRect(4, 10, 100, 400);
    return new DOMRect(0, 0, 120, 80);
  });
  try {
    const { container } = render(
      <OverflowScrollport
        active
        data-chart-scroll=""
        alignVerticalThumbTo="[data-legend-list]"
        thumbSeamTo="[data-legend-seam]"
        frameStyle={{ height: 80, width: 120 }}
        style={{ height: 80 }}
      >
        <div data-legend-list="" style={{ height: 400 }}>
          <div data-legend-seam="" />
          rows
        </div>
      </OverflowScrollport>,
    );
    const thumb = container.querySelector('[data-floating-scroll-thumb="v"]') as HTMLElement;
    // Names end at the seam (x=80); the legend box continues to the plot (x=104).
    expect(thumb.style.left).toBe('80px');
    expect(thumb.style.right).toBe('auto');
    expect(thumb.style.top).toBe('10px');
    expect(thumb.style.height).toBe('24px');
  } finally {
    client.mockRestore();
    scroll.mockRestore();
    rect.mockRestore();
  }
});

test('thumb band is the legend clipped to the scrollport', () => {
  expect(thumbBand(
    { top: 0, bottom: 80, left: 0 },
    { top: 10, bottom: 410, right: 104 },
  )).toEqual({ top: 10, height: 70, left: 104 });
  expect(thumbBand({ top: 0, bottom: 80, left: 0 }, null)).toEqual({ top: 0, height: 80, left: 0 });
});
