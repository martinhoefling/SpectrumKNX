/**
 * Apply wheel deltas to an element with sub-pixel residual accumulation.
 *
 * High-res devices (Surface Dial, precision trackpads) emit many tiny
 * `deltaMode: 0` deltas. Browsers often quantize `scrollTop` to whole pixels;
 * without a residual, `preventDefault` + `scrollTop += 0.2` never moves and
 * the gesture feels dead. Accumulate until at least one pixel can apply.
 */

const residualY = new WeakMap<object, number>();
const EDGE_EPS = 0.5;

export function clearWheelResidual(el: object): void {
  residualY.delete(el);
}

export function wheelDeltaToPx(
  delta: number,
  deltaMode: number,
  pagePx: number,
  linePx = 16,
): number {
  if (deltaMode === 1) return delta * linePx;
  if (deltaMode === 2) return delta * pagePx;
  return delta;
}

/**
 * Apply `deltaY` (CSS px) to `el.scrollTop`. Returns the pixels actually moved
 * (may be 0 while residual builds). `consumed` is true when this port owned the
 * delta (moved, or banked residual while still able to scroll that way).
 */
export function applyWheelScrollY(
  el: HTMLElement,
  deltaY: number,
): { moved: number; consumed: boolean } {
  if (deltaY === 0) return { moved: 0, consumed: false };

  const max = Math.max(0, el.scrollHeight - el.clientHeight);
  if (max <= EDGE_EPS) {
    clearWheelResidual(el);
    return { moved: 0, consumed: false };
  }

  const before = el.scrollTop;
  const atEnd = before >= max - EDGE_EPS;
  const atStart = before <= EDGE_EPS;
  if ((deltaY > 0 && atEnd) || (deltaY < 0 && atStart)) {
    clearWheelResidual(el);
    return { moved: 0, consumed: false };
  }

  let acc = (residualY.get(el) ?? 0) + deltaY;
  // Whole pixels toward the scroll direction; keep the fractional remainder.
  const whole = acc > 0 ? Math.floor(acc) : Math.ceil(acc);
  if (whole === 0) {
    residualY.set(el, acc);
    return { moved: 0, consumed: true };
  }

  acc -= whole;
  const next = Math.max(0, Math.min(max, before + whole));
  el.scrollTop = next;
  const moved = el.scrollTop - before;
  // Browser may have moved less than `whole` (clamp / quantization).
  acc += whole - moved;
  if (
    (deltaY > 0 && el.scrollTop >= max - EDGE_EPS)
    || (deltaY < 0 && el.scrollTop <= EDGE_EPS)
  ) {
    clearWheelResidual(el);
  } else {
    residualY.set(el, acc);
  }
  return { moved, consumed: moved !== 0 || acc !== 0 };
}
