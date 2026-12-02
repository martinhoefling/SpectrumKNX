import { describe, expect, test } from 'vitest';
import {
  ADDR_TEXT_FLOOR_PX,
  addrActionIconCount,
  addrActionStripWidthPx,
  addrActionsFitInColumn,
  addrActionsMinColumnWidthPx,
  ensureAddrActionsColumnFitPx,
} from './addrActionStrip';

describe('addrActionStrip', () => {
  test('icon count includes optional chrome', () => {
    expect(addrActionIconCount({
      hasRowFocus: false,
      hasRowFocusFilter: false,
      hasQuickTarget: false,
    })).toBe(2);
    expect(addrActionIconCount({
      hasRowFocus: true,
      hasRowFocusFilter: true,
      hasQuickTarget: true,
    })).toBe(5);
  });

  test('strip width grows with icon count', () => {
    expect(addrActionStripWidthPx(0)).toBe(0);
    expect(addrActionStripWidthPx(2)).toBeLessThan(addrActionStripWidthPx(5));
  });

  test('hides strip when the column is too narrow for address + all toggles', () => {
    const iconCount = 5;
    const strip = addrActionStripWidthPx(iconCount);
    const need = addrActionsMinColumnWidthPx({ iconCount, withSend: true });
    // Barely below need → hide
    expect(addrActionsFitInColumn({
      colWidthPx: ADDR_TEXT_FLOOR_PX + strip,
      iconCount,
      withSend: true,
    })).toBe(false);
    expect(addrActionsFitInColumn({
      colWidthPx: need,
      iconCount,
      withSend: true,
    })).toBe(true);
    // Comfortable width → show
    expect(addrActionsFitInColumn({
      colWidthPx: 280,
      iconCount,
      withSend: true,
    })).toBe(true);
  });

  test('all-or-nothing: zero icons never shows a strip', () => {
    expect(addrActionsFitInColumn({ colWidthPx: 400, iconCount: 0 })).toBe(false);
  });

  test('ensureAddrActionsColumnFitPx adds strip when actions are not painted', () => {
    const iconCount = 2;
    const floor = addrActionsMinColumnWidthPx({ iconCount });
    // Narrow painted text without icons → grow by strip (+ gap)
    const grown = ensureAddrActionsColumnFitPx({
      measuredPx: 60,
      iconCount,
      actionsPainted: false,
    });
    expect(grown).toBeGreaterThan(60);
    expect(grown).toBeGreaterThanOrEqual(floor);
    // Already painted → only enforce floor
    expect(ensureAddrActionsColumnFitPx({
      measuredPx: 200,
      iconCount,
      actionsPainted: true,
    })).toBe(200);
  });
});
