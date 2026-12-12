import { describe, expect, test } from 'vitest';
import { fitBoxInWindow } from './fitInWindow';

const view = { width: 800, height: 600 };

describe('fitBoxInWindow', () => {
  test('leaves a box that is already inside the window', () => {
    expect(fitBoxInWindow({ top: 40, left: 20, width: 100, height: 80 }, view)).toMatchObject({
      top: 40,
      left: 20,
    });
  });

  test('does not move an unmeasured axis', () => {
    expect(fitBoxInWindow({ top: 900, left: -40, width: 100, height: 0 }, view)).toMatchObject({
      top: 900,
      left: 8,
    });
    expect(fitBoxInWindow({ top: -20, left: 900, width: 0, height: 40 }, view)).toMatchObject({
      top: 8,
      left: 900,
    });
  });

  test('shifts a box that hangs off the right or the bottom', () => {
    expect(fitBoxInWindow({ top: 40, left: 760, width: 100, height: 40 }, view)).toMatchObject({
      left: 692,
      top: 40,
    });
    expect(fitBoxInWindow({ top: 560, left: 20, width: 80, height: 80 }, view)).toMatchObject({
      top: 512,
      left: 20,
    });
  });

  test('shifts a box that starts above or left of the window', () => {
    expect(fitBoxInWindow({ top: -30, left: -12, width: 40, height: 20 }, view)).toMatchObject({
      top: 8,
      left: 8,
    });
  });

  test('pins a box larger than the window to the origin and reports the cap', () => {
    const fitted = fitBoxInWindow({ top: 40, left: 40, width: 900, height: 700 }, view);
    expect(fitted.top).toBe(0);
    expect(fitted.left).toBe(0);
    expect(fitted.maxWidth).toBe(800);
    expect(fitted.maxHeight).toBe(600);
  });
});
