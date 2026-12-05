import { render } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { FloatingScrollArea, OverflowScrollport } from './FloatingScrollArea';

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
  } finally {
    client.mockRestore();
    scroll.mockRestore();
  }
});
