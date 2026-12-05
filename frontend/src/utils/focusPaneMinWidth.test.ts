import { describe, expect, test } from 'vitest';
import { focusPaneMinWidthPx } from './focusPaneMinWidth';

describe('focusPaneMinWidthPx', () => {
  test('sums checkbox, widest address, toggles, badge and gaps', () => {
    expect(focusPaneMinWidthPx({
      checkboxPx: 14,
      widestAddressPx: 72,
      togglesPx: 60,
      badgePx: 28,
      rowPaddingInlinePx: 14.4,
      rowGapPx: 5.6,
      addressLineGapPx: 5.6,
      chromePx: 6,
    })).toBe(Math.ceil(14 + 72 + 60 + 28 + 14.4 + 5.6 + 5.6 + 5.6 + 6));
  });

  test('ignores negative scraps', () => {
    expect(focusPaneMinWidthPx({
      checkboxPx: 14,
      widestAddressPx: 40,
      togglesPx: 50,
      badgePx: 20,
      rowPaddingInlinePx: 0,
      rowGapPx: 0,
      addressLineGapPx: 0,
      chromePx: -4,
    })).toBe(124);
  });
});
