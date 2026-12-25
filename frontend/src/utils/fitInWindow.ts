/** Pad kept between a shifted floater and the window edge. */
export const WINDOW_EDGE_PAD = 8;

export interface FrameBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export interface FittedBox {
  top: number;
  left: number;
  /** Cap when the box is wider or taller than the window. */
  maxWidth: number;
  maxHeight: number;
}

export function viewportSize(): { width: number; height: number } {
  const vv = typeof window !== 'undefined' ? window.visualViewport : null;
  return {
    width: vv?.width ?? window.innerWidth,
    height: vv?.height ?? window.innerHeight,
  };
}

/**
 * Shift `box` so every edge lies inside the viewport.
 * A box that is already fully inside stays put. A zero width or height means
 * that axis is not measured yet and is not moved. A box larger than the
 * window is pinned to the origin; `maxWidth` / `maxHeight` are the window,
 * so the caller can scroll the rest instead of painting past the edge.
 */
export function fitBoxInWindow(
  box: FrameBox,
  viewport: { width: number; height: number } = viewportSize(),
  pad = WINDOW_EDGE_PAD,
): FittedBox {
  const viewW = Math.max(0, viewport.width);
  const viewH = Math.max(0, viewport.height);
  let { top, left } = box;
  const { width, height } = box;

  if (width > 0) {
    if (width >= viewW) {
      left = 0;
    } else if (left < 0) {
      left = Math.min(pad, Math.max(0, viewW - width));
    } else if (left + width > viewW) {
      left = Math.max(0, viewW - pad - width);
    }
  }

  if (height > 0) {
    if (height >= viewH) {
      top = 0;
    } else if (top < 0) {
      top = Math.min(pad, Math.max(0, viewH - height));
    } else if (top + height > viewH) {
      top = Math.max(0, viewH - pad - height);
    }
  }

  return { top, left, maxWidth: viewW, maxHeight: viewH };
}

function nudge(
  el: HTMLElement,
  start: 'left' | 'top',
  end: 'right' | 'bottom',
  delta: number,
  cs: CSSStyleDeclaration,
) {
  const startPx = Number.parseFloat(cs[start]);
  if (Number.isFinite(startPx)) {
    el.style[start] = `${startPx + delta}px`;
    return;
  }
  const endPx = Number.parseFloat(cs[end]);
  if (Number.isFinite(endPx)) el.style[end] = `${endPx - delta}px`;
}

/**
 * Move a fixed or absolute element until its border box is inside the window.
 * No-ops when the element is not laid out (jsdom reports an empty box).
 */
export function shiftElementIntoWindow(el: HTMLElement, pad = WINDOW_EDGE_PAD): void {
  const cs = getComputedStyle(el);
  if (cs.position !== 'fixed' && cs.position !== 'absolute') return;
  const rect = el.getBoundingClientRect();
  if (rect.width < 1 && rect.height < 1) return;
  if (el.offsetWidth < 1 && el.offsetHeight < 1) return;

  const fitted = fitBoxInWindow(
    { top: rect.top, left: rect.left, width: rect.width, height: rect.height },
    viewportSize(),
    pad,
  );
  const dx = fitted.left - rect.left;
  const dy = fitted.top - rect.top;
  if (Math.abs(dx) >= 0.5) nudge(el, 'left', 'right', dx, cs);
  if (Math.abs(dy) >= 0.5) nudge(el, 'top', 'bottom', dy, cs);
  if (rect.width > fitted.maxWidth + 0.5) el.style.maxWidth = `${fitted.maxWidth}px`;
  if (rect.height > fitted.maxHeight + 0.5) {
    el.style.maxHeight = `${fitted.maxHeight}px`;
    if (getComputedStyle(el).overflowY === 'visible') el.style.overflowY = 'auto';
  }
}
