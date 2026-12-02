import { describe, expect, test } from 'vitest';
import { applyWheelScrollY, clearWheelResidual, wheelDeltaToPx } from './wheelScroll';

function port(size: { client: number; scroll: number; top?: number }): HTMLElement {
  const el = document.createElement('div');
  el.style.overflowY = 'auto';
  Object.defineProperty(el, 'clientHeight', { configurable: true, value: size.client });
  Object.defineProperty(el, 'scrollHeight', { configurable: true, value: size.scroll });
  el.scrollTop = size.top ?? 0;
  // jsdom does not quantize; simulate integer scrollTop like many browsers.
  Object.defineProperty(el, 'scrollTop', {
    configurable: true,
    get() { return (el as unknown as { _top: number })._top ?? 0; },
    set(v: number) { (el as unknown as { _top: number })._top = Math.round(v); },
  });
  (el as unknown as { _top: number })._top = size.top ?? 0;
  return el;
}

describe('wheelScroll', () => {
  test('wheelDeltaToPx maps modes', () => {
    expect(wheelDeltaToPx(2, 1, 100)).toBe(32);
    expect(wheelDeltaToPx(1, 2, 100)).toBe(100);
    expect(wheelDeltaToPx(0.25, 0, 100)).toBe(0.25);
  });

  test('sub-pixel deltas accumulate until a pixel applies (Surface Dial)', () => {
    const el = port({ client: 100, scroll: 400, top: 0 });
    document.body.appendChild(el);

    expect(applyWheelScrollY(el, 0.4)).toEqual({ moved: 0, consumed: true });
    expect(el.scrollTop).toBe(0);
    expect(applyWheelScrollY(el, 0.4)).toEqual({ moved: 0, consumed: true });
    expect(el.scrollTop).toBe(0);

    const third = applyWheelScrollY(el, 0.4);
    expect(third.consumed).toBe(true);
    expect(third.moved).toBe(1);
    expect(el.scrollTop).toBe(1);

    clearWheelResidual(el);
    el.remove();
  });

  test('at the end residual clears and nothing is consumed', () => {
    const el = port({ client: 100, scroll: 150, top: 50 });
    document.body.appendChild(el);
    expect(applyWheelScrollY(el, 10)).toEqual({ moved: 0, consumed: false });
    expect(applyWheelScrollY(el, 0.3)).toEqual({ moved: 0, consumed: false });
    el.remove();
  });
});
