import { beforeEach, expect, test } from 'vitest';
import {
  CONTEXT_MARK_COLOR,
  CONTEXT_MARK_COLOR_CSS,
  CONTEXT_MARK_COLOR_HEX,
  cycleMarkColorIndex,
  getLastPaletteColorIndex,
  MARK_COLOR_PALETTE,
  markColorFromIndex,
  nextMarkColorIndex,
  rememberPaletteColorIndex,
  resetLastPaletteColorIndex,
  setMarkColorIndex,
} from './markColors';

beforeEach(() => {
  resetLastPaletteColorIndex();
});

test('empty swatch without preference takes the first free palette index', () => {
  expect(nextMarkColorIndex({}, 'a')).toBe(0);
  expect(nextMarkColorIndex({ b: 0, c: 2 }, 'a')).toBe(1);
});

test('empty swatch with preferredWhenUnset always reuses that colour', () => {
  expect(nextMarkColorIndex({}, 'a', [], 3)).toBe(3);
  // Preferred wins even when that index is already in use elsewhere.
  expect(nextMarkColorIndex({ b: 3 }, 'a', ['b'], 3)).toBe(3);
});

test('cycle advances an existing colour and wraps at the end of the palette', () => {
  const afterFirst = cycleMarkColorIndex({}, 'a', [], 2);
  expect(afterFirst).toEqual({ a: 2 });
  expect(cycleMarkColorIndex(afterFirst, 'a', [], 2)).toEqual({ a: 3 });
  const map = { a: MARK_COLOR_PALETTE.length - 1 };
  // Import length via cycling from last → 0.
  expect(nextMarkColorIndex(map, 'a')).toBe(0);
  expect(cycleMarkColorIndex(map, 'a')).toEqual({ a: 0 });
});

test('rememberPaletteColorIndex is shared app-wide', () => {
  expect(getLastPaletteColorIndex()).toBeNull();
  rememberPaletteColorIndex(4);
  expect(getLastPaletteColorIndex()).toBe(4);
  expect(nextMarkColorIndex({}, 'x', [], getLastPaletteColorIndex())).toBe(4);
});

test('context colour is outside the palette and cycles like unset', () => {
  expect((MARK_COLOR_PALETTE as readonly string[]).includes(CONTEXT_MARK_COLOR_HEX)).toBe(false);
  expect(markColorFromIndex(CONTEXT_MARK_COLOR)).toBe(CONTEXT_MARK_COLOR_CSS);
  expect(CONTEXT_MARK_COLOR_CSS).toBe(CONTEXT_MARK_COLOR_HEX);
  const withContext = setMarkColorIndex({}, 'a', CONTEXT_MARK_COLOR);
  expect(withContext).toEqual({ a: CONTEXT_MARK_COLOR });
  // Next cycle treats context as unset → preferred / first free.
  expect(cycleMarkColorIndex(withContext, 'a', [], 2)).toEqual({ a: 2 });
});
