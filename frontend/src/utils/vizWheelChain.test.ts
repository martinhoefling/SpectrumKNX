import { afterEach, describe, expect, test, vi } from 'vitest';
import {
  applyScrollY,
  applyVizWheelChain,
  canScrollY,
  chartUnderPoint,
  findChartGaScrollport,
  isVerticallyScrollable,
  pointerInLegendColumn,
  wheelDeltaYPx,
} from './vizWheelChain';

function scrollPort(attrs: Record<string, string>, size: { client: number; scroll: number; top?: number }): HTMLElement {
  const el = document.createElement('div');
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.style.overflowY = 'auto';
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: size.client });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: size.scroll });
  el.scrollTop = size.top ?? 0;
  return el;
}

afterEach(() => {
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

describe('vizWheelChain helpers', () => {
  test('wheelDeltaYPx maps line and page modes', () => {
    expect(wheelDeltaYPx({ deltaY: 2, deltaMode: 1 }, 100)).toBe(32);
    expect(wheelDeltaYPx({ deltaY: 1, deltaMode: 2 }, 100)).toBe(100);
    expect(wheelDeltaYPx({ deltaY: 40, deltaMode: 0 }, 100)).toBe(40);
  });

  test('canScrollY respects edges', () => {
    const el = scrollPort({}, { client: 100, scroll: 400, top: 0 });
    document.body.appendChild(el);
    expect(isVerticallyScrollable(el)).toBe(true);
    expect(canScrollY(el, 10)).toBe(true);
    expect(canScrollY(el, -10)).toBe(false);
    el.scrollTop = 300;
    expect(canScrollY(el, 10)).toBe(false);
    expect(canScrollY(el, -10)).toBe(true);
  });

  test('findChartGaScrollport prefers legend list over viewport', () => {
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const legend = scrollPort({ 'data-legend-list': '' }, { client: 80, scroll: 300 });
    const viewport = scrollPort({ 'data-chart-viewport': '' }, { client: 200, scroll: 500 });
    chart.append(legend, viewport);
    document.body.appendChild(chart);
    expect(findChartGaScrollport(chart)).toBe(legend);
  });

  test('findChartGaScrollport falls back to lane scroll then viewport', () => {
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const lanes = scrollPort({ 'data-chart-scroll': '' }, { client: 100, scroll: 400 });
    chart.appendChild(lanes);
    document.body.appendChild(chart);
    expect(findChartGaScrollport(chart)).toBe(lanes);

    lanes.remove();
    const viewport = scrollPort({ 'data-chart-viewport': '' }, { client: 100, scroll: 250 });
    chart.appendChild(viewport);
    expect(findChartGaScrollport(chart)).toBe(viewport);
  });
});

describe('applyVizWheelChain', () => {
  function stubElementFromPoint(hit: Element | null) {
    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: () => hit,
    });
  }

  test('scrolls the chart legend first, then the page when the legend is spent', () => {
    const root = scrollPort({ 'data-testid': 'visualization-chart-area' }, { client: 200, scroll: 800 });
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const legend = scrollPort({ 'data-legend-list': '' }, { client: 100, scroll: 250, top: 0 });
    legend.getBoundingClientRect = () => new DOMRect(0, 0, 80, 100);
    chart.appendChild(legend);
    root.appendChild(chart);
    document.body.appendChild(root);

    const hit = document.createElement('div');
    chart.appendChild(hit);
    stubElementFromPoint(hit);

    expect(applyVizWheelChain(root, { clientX: 10, clientY: 10, deltaY: 40, deltaMode: 0 })).toBe('legend');
    expect(legend.scrollTop).toBe(40);
    expect(root.scrollTop).toBe(0);

    legend.scrollTop = 150; // at end
    expect(applyVizWheelChain(root, { clientX: 10, clientY: 10, deltaY: 40, deltaMode: 0 })).toBe('page');
    expect(root.scrollTop).toBe(40);
  });

  test('wheel over the plot scrolls the window, not the GA list', () => {
    const root = scrollPort({ 'data-testid': 'visualization-chart-area' }, { client: 200, scroll: 800 });
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const legend = scrollPort({ 'data-legend-list': '' }, { client: 100, scroll: 250, top: 0 });
    legend.getBoundingClientRect = () => new DOMRect(0, 0, 40, 100);
    chart.appendChild(legend);
    root.appendChild(chart);
    document.body.appendChild(root);
    stubElementFromPoint(chart);

    expect(applyVizWheelChain(root, { clientX: 80, clientY: 10, deltaY: 40, deltaMode: 0 })).toBe('page');
    expect(legend.scrollTop).toBe(0);
    expect(root.scrollTop).toBe(40);
  });

  test('pointerInLegendColumn stops at the scale / placeholder seam', () => {
    const chart = document.createElement('div');
    const legend = document.createElement('div');
    legend.setAttribute('data-legend-list', '');
    legend.getBoundingClientRect = () => new DOMRect(0, 0, 120, 80);
    const seam = document.createElement('div');
    seam.setAttribute('data-legend-seam', '');
    seam.getBoundingClientRect = () => new DOMRect(80, 0, 0, 80);
    legend.appendChild(seam);
    chart.appendChild(legend);

    expect(pointerInLegendColumn(chart, 40)).toBe(true);
    expect(pointerInLegendColumn(chart, 80)).toBe(true);
    expect(pointerInLegendColumn(chart, 100)).toBe(false);
    expect(pointerInLegendColumn(chart, 130)).toBe(false);
  });

  test('wheel over the placeholder right of the seam scrolls the window', () => {
    const root = scrollPort({ 'data-testid': 'visualization-chart-area' }, { client: 200, scroll: 800 });
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const legend = scrollPort({ 'data-legend-list': '' }, { client: 100, scroll: 250, top: 0 });
    legend.getBoundingClientRect = () => new DOMRect(0, 0, 120, 100);
    const seam = document.createElement('div');
    seam.setAttribute('data-legend-seam', '');
    seam.getBoundingClientRect = () => new DOMRect(80, 0, 0, 100);
    legend.appendChild(seam);
    chart.appendChild(legend);
    root.appendChild(chart);
    document.body.appendChild(root);
    stubElementFromPoint(chart);

    expect(applyVizWheelChain(root, { clientX: 100, clientY: 10, deltaY: 40, deltaMode: 0 })).toBe('page');
    expect(legend.scrollTop).toBe(0);
    expect(root.scrollTop).toBe(40);
  });

  test('page scroll when the pointer is not over a chart', () => {
    const root = scrollPort({}, { client: 200, scroll: 600 });
    const gap = document.createElement('div');
    root.appendChild(gap);
    document.body.appendChild(root);
    stubElementFromPoint(gap);

    expect(applyVizWheelChain(root, { clientX: 1, clientY: 1, deltaY: 30, deltaMode: 0 })).toBe('page');
    expect(root.scrollTop).toBe(30);
  });

  test('chartUnderPoint requires the hit to stay inside root', () => {
    const root = document.createElement('div');
    const chart = document.createElement('div');
    chart.setAttribute('data-viz-chart', '');
    const inside = document.createElement('span');
    chart.appendChild(inside);
    root.appendChild(chart);
    document.body.appendChild(root);
    stubElementFromPoint(inside);
    expect(chartUnderPoint(root, 0, 0)).toBe(chart);

    const outside = document.createElement('div');
    document.body.appendChild(outside);
    stubElementFromPoint(outside);
    expect(chartUnderPoint(root, 0, 0)).toBeNull();
  });

  test('applyScrollY reports consumption for sub-pixel high-res deltas', () => {
    const el = scrollPort({}, { client: 50, scroll: 100, top: 0 });
    document.body.appendChild(el);
    // Quantize like a browser that rounds scrollTop.
    Object.defineProperty(el, 'scrollTop', {
      configurable: true,
      get() { return (el as unknown as { _top: number })._top ?? 0; },
      set(v: number) { (el as unknown as { _top: number })._top = Math.round(v); },
    });
    (el as unknown as { _top: number })._top = 0;
    expect(applyScrollY(el, 0.4)).not.toBe(0); // residual banked
    expect(el.scrollTop).toBe(0);
    expect(applyScrollY(el, 0.7)).toBe(1);
    expect(el.scrollTop).toBe(1);
  });
});
