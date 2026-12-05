/**
 * Legend-first wheel chaining for the visualization chart stack:
 * scroll the GA list under the pointer until it hits an edge, then the page;
 * as the page moves, the next chart's list takes over without repositioning
 * the mouse.
 *
 * Wheel application goes through {@link applyWheelScrollY} so high-res devices
 * (Surface Dial, precision trackpads) accumulate sub-pixel deltas instead of
 * dying under preventDefault + quantized scrollTop.
 */

import { applyWheelScrollY, clearWheelResidual, wheelDeltaToPx } from './wheelScroll';

const SCROLL_EPS = 0.5;

export function wheelDeltaYPx(e: Pick<WheelEvent, 'deltaY' | 'deltaMode'>, portClientHeight: number): number {
  return wheelDeltaToPx(e.deltaY, e.deltaMode, portClientHeight);
}

export function isVerticallyScrollable(el: HTMLElement): boolean {
  const oy = getComputedStyle(el).overflowY;
  if (oy !== 'auto' && oy !== 'scroll') return false;
  return el.scrollHeight > el.clientHeight + SCROLL_EPS;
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
  if (chart) {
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
