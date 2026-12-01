import { describe, expect, test } from 'vitest';
import { foldOptsFromEvent } from './ChartSectionLabel';

const plain = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

describe('foldOptsFromEvent', () => {
  test('plain opens this branch and closes siblings, or closes only this branch', () => {
    expect(foldOptsFromEvent(plain, false)).toEqual({ open: true, siblings: 'close', deep: false });
    expect(foldOptsFromEvent(plain, true)).toEqual({ open: false, siblings: 'none', deep: false });
  });

  test('Ctrl toggles only this branch', () => {
    expect(foldOptsFromEvent({ ...plain, ctrlKey: true }, true)).toEqual({
      open: false, siblings: 'none', deep: false,
    });
    expect(foldOptsFromEvent({ ...plain, metaKey: true }, false)).toEqual({
      open: true, siblings: 'none', deep: false,
    });
  });

  test('Alt folds down to the leaves; Ctrl-Alt does that for the siblings', () => {
    expect(foldOptsFromEvent({ ...plain, altKey: true }, false)).toEqual({
      open: true, siblings: 'none', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true }, true)).toEqual({
      open: false, siblings: 'none', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true, ctrlKey: true }, true)).toEqual({
      open: false, siblings: 'same', deep: true,
    });
  });

  test('Shift does not fold', () => {
    expect(foldOptsFromEvent({ ...plain, shiftKey: true }, false)).toBeUndefined();
    expect(foldOptsFromEvent({ ...plain, altKey: true, shiftKey: true }, true)).toBeUndefined();
  });
});
