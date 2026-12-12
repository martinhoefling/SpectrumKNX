import { describe, expect, test } from 'vitest';
import {
  applyToggleInDomain,
  applyToggleMany,
  checkboxGesture,
  focusIconGesture,
  focusIconTitle,
  soloExclusiveTurnOn,
  toggleGesture,
} from './toggleClick';

describe('applyToggleMany', () => {
  test('additive on/off for several targets', () => {
    expect(applyToggleMany(['a'], ['b', 'c'], true, false)).toEqual(['a', 'b', 'c']);
    expect(applyToggleMany(['a', 'b', 'c'], ['a', 'c'], false, false)).toEqual(['b']);
  });

  test('exclusive on replaces the set; exclusive off drops the targets', () => {
    expect(applyToggleMany(['a', 'x'], ['b', 'c'], true, true)).toEqual(['b', 'c']);
    expect(applyToggleMany(['a', 'b', 'c'], ['a', 'c'], false, true)).toEqual(['b']);
  });
});

describe('checkboxGesture', () => {
  test('Alt and Shift do nothing; Ctrl is additive', () => {
    expect(checkboxGesture({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toEqual({
      kind: 'none',
    });
    expect(checkboxGesture({ altKey: false, ctrlKey: true, metaKey: false, shiftKey: false })).toEqual({
      kind: 'toggle', exclusive: false, navigate: false,
    });
  });

  test('icons: Alt is exclusive+navigate; Ctrl-Alt collects and navigates', () => {
    expect(toggleGesture({ altKey: true, ctrlKey: false, metaKey: false, shiftKey: false })).toEqual({
      kind: 'toggle', exclusive: true, navigate: true,
    });
    expect(toggleGesture({ altKey: true, ctrlKey: true, metaKey: false, shiftKey: false })).toEqual({
      kind: 'toggle', exclusive: false, navigate: true,
    });
    expect(toggleGesture({ altKey: false, ctrlKey: false, metaKey: false, shiftKey: false })).toEqual({
      kind: 'toggle', exclusive: true, navigate: false,
    });
  });
});

describe('soloExclusiveTurnOn', () => {
  test('turns on solo unless the targets already are the whole set', () => {
    expect(soloExclusiveTurnOn(['a', 'b'], ['b'])).toBe(true);
    expect(soloExclusiveTurnOn(['b'], ['b'])).toBe(false);
    expect(soloExclusiveTurnOn([], ['b'])).toBe(true);
  });
});

describe('applyToggleInDomain', () => {
  test('exclusive rewrite stays inside the sibling domain', () => {
    expect(applyToggleInDomain(['z', 'a'], ['a', 'b'], ['b'], true, true)).toEqual(['z', 'b']);
    expect(applyToggleInDomain(['z', 'a', 'b'], ['a', 'b'], ['a', 'b'], false, true)).toEqual(['z']);
  });

  test('additive toggle changes only the targets', () => {
    expect(applyToggleInDomain(['z', 'a'], ['a', 'b'], ['b'], true, false)).toEqual(['z', 'a', 'b']);
    expect(applyToggleInDomain(['z', 'a', 'b'], ['a', 'b'], ['a'], false, false)).toEqual(['z', 'b']);
  });
});

describe('focusIconGesture', () => {
  const none = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };
  test('plain is exclusive; Ctrl collects; Alt exclusive+navigate; Ctrl-Alt collect+navigate', () => {
    expect(focusIconGesture(none)).toEqual({ kind: 'toggle', exclusive: true, navigate: false });
    expect(focusIconGesture({ ...none, ctrlKey: true })).toEqual({
      kind: 'toggle', exclusive: false, navigate: false,
    });
    expect(focusIconGesture({ ...none, altKey: true })).toEqual({
      kind: 'toggle', exclusive: true, navigate: true,
    });
    expect(focusIconGesture({ ...none, altKey: true, ctrlKey: true })).toEqual({
      kind: 'toggle', exclusive: false, navigate: true,
    });
  });

  test('Shift is not an icon gesture', () => {
    expect(focusIconGesture({ ...none, shiftKey: true })).toEqual({ kind: 'none' });
    expect(focusIconGesture({ ...none, altKey: true, shiftKey: true })).toEqual({ kind: 'none' });
  });

  test('title mentions selection, Ctrl collect, and Alt exclusive+navigate', () => {
    expect(focusIconTitle('Focus filter', 'the telegram list')).toContain('Ctrl-click keeps the others');
    expect(focusIconTitle('Focus filter', 'the telegram list')).toContain('applies to the selection');
    expect(focusIconTitle('Focus filter', 'the telegram list')).toContain(
      'Alt-click is exclusive and opens the telegram list',
    );
    expect(focusIconTitle('Focus filter', 'the telegram list')).toContain(
      'Ctrl-Alt-click keeps the others and opens the telegram list',
    );
  });
});
