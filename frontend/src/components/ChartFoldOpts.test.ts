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

  test('Alt opens exclusively down to the leaves; Alt-close and Ctrl-Alt stay on this branch', () => {
    expect(foldOptsFromEvent({ ...plain, altKey: true }, false)).toEqual({
      open: true, siblings: 'close', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true }, true)).toEqual({
      open: false, siblings: 'none', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true, ctrlKey: true }, false)).toEqual({
      open: true, siblings: 'none', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true, ctrlKey: true }, true)).toEqual({
      open: false, siblings: 'none', deep: true,
    });
  });

  test('Shift folds this branch and its siblings, not the branches under them', () => {
    expect(foldOptsFromEvent({ ...plain, shiftKey: true }, false)).toEqual({
      open: true, siblings: 'same', deep: false,
    });
    expect(foldOptsFromEvent({ ...plain, shiftKey: true }, true)).toEqual({
      open: false, siblings: 'same', deep: false,
    });
    expect(foldOptsFromEvent({ ...plain, ctrlKey: true, shiftKey: true }, false)).toEqual({
      open: true, siblings: 'same', deep: false,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true, shiftKey: true }, true)).toEqual({
      open: false, siblings: 'same', deep: true,
    });
    expect(foldOptsFromEvent({ ...plain, altKey: true, ctrlKey: true, shiftKey: true }, false)).toEqual({
      open: true, siblings: 'same', deep: true,
    });
  });
});
