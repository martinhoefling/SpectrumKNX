/**
 * Wheel chaining for the visualization chart stack.
 * Over the GA names (left of the scale / placeholder seam), scroll that list
 * until it hits an edge, then the page. Over the plot, scale, or placeholder,
 * scroll the page only. As the page moves, the next chart's GA column takes
 * over without repositioning the mouse.
 *
 * Wheel application goes through {@link applyWheelScrollY} so high-res devices
 * (Surface Dial, precision trackpads) accumulate sub-pixel deltas instead of
 * dying under preventDefault + quantized scrollTop.
 */

import { applyWheelScrollY, clearWheelResidual, wheelDeltaToPx } from './wheelScroll';

const SCROLL_EPS = 0.5;

/** overflow-y does not change while scrolling; getComputedStyle forces style recalc. */
const overflowYCache = new WeakMap<HTMLElement, string>();

export function wheelDeltaYPx(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, portClientHeight: number): number {
  return wheelDeltaToPx(e.deltaY, e.deltaMode, portClientHeight);
}

export function isVerticallyScrollable(el: HTMLElement): boolean {
  if (el.scrollHeight <= el.clientHeight + SCROLL_EPS) return false;
  let oy = overflowYCache.get(el);
  if (oy == null) {
    oy = getComputedStyle(el).overflowY;
    // Only remember a scrolling overflow. A hidden box can become scrollable
    // when its legend grows; a list that scrolls stays a scroller.
    if (oy === 'auto' || oy === 'scroll') overflowYCache.set(el, oy);
  }
  return oy === 'auto' || oy === 'scroll';
}

/** True when `deltaY` can still move this port (positive = scroll down). */
export function canScrollY(el: HTMLElement, deltaY: number): boolean {
  if (!isVerticallyScrollable(el) || deltaY === 0) return false;
  if (deltaY > 0) return el.scrollTop < el.scrollHeight - el.clientHeight - SCROLL_EPS;
  return el.scrollTop > SCROLL_EPS;
}

/** @deprecated Prefer {@link applyWheelScrollY}; kept for call sites/tests. */
export function applyScrollY(el: HTMLElement, deltaY: number): number {
  const { moved, consumed } = applyWheelScrollY(el, deltaY);
  // Non-zero signals "event consumed" for preventDefault callers.
  if (moved !== 0) return moved;
  return consumed ? deltaY : 0;
}

/**
 * Prefer the metric legend list, then timeline/event lane scroll, then a
 * scrolling chart viewport (binary that grows with content).
 */
export function findChartGaScrollport(chart: HTMLElement): HTMLElement | null {
  const candidates = [
    chart.querySelector<HTMLElement>('[data-legend-list]'),
    chart.querySelector<HTMLElement>('[data-chart-scroll]'),
    chart.querySelector<HTMLElement>('[data-chart-viewport]'),
  ];
  for (const el of candidates) {
    if (el && isVerticallyScrollable(el)) return el;
  }
  return null;
}

/**
 * True when `clientX` lies over the GA names, not the y-scale / placeholder
 * seam or the plot. Binary, scenes, and events mark that seam with
 * `[data-legend-seam]`; metrics legends already end at the scale.
 */
export function pointerInLegendColumn(chart: HTMLElement, clientX: number): boolean {
  const legend = chart.querySelector<HTMLElement>('[data-legend-list]');
  if (!legend) return false;
  const { left, right } = legend.getBoundingClientRect();
  if (!(right > left) || clientX < left || clientX > right) return false;
  const seam = legend.querySelector<HTMLElement>('[data-legend-seam]');
  if (!seam) return true;
  return clientX <= seam.getBoundingClientRect().left;
}

export function chartUnderPoint(root: HTMLElement, clientX: number, clientY: number): HTMLElement | null {
  if (typeof document === 'undefined' || typeof document.elementFromPoint !== 'function') return null;
  const hit = document.elementFromPoint(clientX, clientY);
  if (!(hit instanceof Element) || !root.contains(hit)) return null;
  const chart = hit.closest('[data-viz-chart]');
  return chart instanceof HTMLElement && root.contains(chart) ? chart : null;
}

export type VizWheelChainResult = 'legend' | 'page' | 'none';

/**
 * One wheel notch: GA list of the chart under the pointer, else the page
 * (`root`). Returns which target consumed the delta (including residual bank).
 */
export function applyVizWheelChain(
  root: HTMLElement,
  e: Pick<WheelEvent, 'clientX' | 'clientY' | 'deltaY' | 'deltaMode'>,
): VizWheelChainResult {
  if (e.deltaY === 0) return 'none';

  const chart = chartUnderPoint(root, e.clientX, e.clientY);
  if (chart && pointerInLegendColumn(chart, e.clientX)) {
    const gaPort = findChartGaScrollport(chart);
    if (gaPort) {
      const dy = wheelDeltaYPx(e, gaPort.clientHeight);
      if (canScrollY(gaPort, dy)) {
        const { consumed } = applyWheelScrollY(gaPort, dy);
        if (consumed) return 'legend';
      } else {
        clearWheelResidual(gaPort);
      }
    }
  }

  const pageDy = wheelDeltaYPx(e, root.clientHeight);
  if (canScrollY(root, pageDy)) {
    const { consumed } = applyWheelScrollY(root, pageDy);
    if (consumed) return 'page';
  } else {
    clearWheelResidual(root);
  }
  return 'none';
}
