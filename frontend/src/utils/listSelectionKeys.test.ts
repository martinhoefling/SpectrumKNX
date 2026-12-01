import { describe, expect, it, vi } from 'vitest';
import {
  bindListSelectionKeys,
  isEditableKeyboardTarget,
  isPlainEscape,
  isSelectAllChord,
  nextListSelection,
  selectionTargets,
} from './listSelectionKeys';

function keyEvent(init: KeyboardEventInit): KeyboardEvent {
  return new KeyboardEvent('keydown', init);
}

describe('listSelectionKeys', () => {
  it('detects Ctrl/Cmd+A and KeyA', () => {
    expect(isSelectAllChord(keyEvent({ key: 'a', ctrlKey: true }))).toBe(true);
    expect(isSelectAllChord(keyEvent({ key: 'A', metaKey: true }))).toBe(true);
    expect(isSelectAllChord(keyEvent({ key: 'ф', code: 'KeyA', ctrlKey: true }))).toBe(true);
    expect(isSelectAllChord(keyEvent({ key: 'a', ctrlKey: true, shiftKey: true }))).toBe(false);
    expect(isSelectAllChord(keyEvent({ key: 'a' }))).toBe(false);
  });

  it('detects plain Escape', () => {
    expect(isPlainEscape(keyEvent({ key: 'Escape' }))).toBe(true);
    expect(isPlainEscape(keyEvent({ key: 'Escape', ctrlKey: true }))).toBe(false);
  });

  it('detects editable targets', () => {
    const input = document.createElement('input');
    const div = document.createElement('div');
    expect(isEditableKeyboardTarget(input)).toBe(true);
    expect(isEditableKeyboardTarget(div)).toBe(false);
  });

  it('selects all and clears on Escape only while focus is in the list', () => {
    const removeAllRanges = vi.fn();
    vi.spyOn(window, 'getSelection').mockReturnValue({ removeAllRanges } as unknown as Selection);
    const root = document.createElement('div');
    root.tabIndex = -1;
    document.body.appendChild(root);
    root.focus();
    let selected = ['a'];
    let last: string | null = 'a';
    const stop = bindListSelectionKeys(
      () => root,
      () => ({
        selectionEmpty: () => selected.length === 0 && last == null,
        clear: () => { selected = []; last = null; },
        selectAll: () => { selected = ['a', 'b']; last = 'b'; },
      }),
    );
    const selectAll = new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true });
    window.dispatchEvent(selectAll);
    expect(selectAll.defaultPrevented).toBe(true);
    expect(selected).toEqual(['a', 'b']);
    expect(last).toBe('b');

    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    expect(selected).toEqual([]);
    expect(last).toBeNull();

    const again = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    window.dispatchEvent(again);
    expect(again.defaultPrevented).toBe(false);

    root.blur();
    selected = ['a'];
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(selected).toEqual(['a']);
    expect(removeAllRanges).not.toHaveBeenCalled();
    stop();
    root.remove();
    vi.restoreAllMocks();
  });

  it('ignores Ctrl+A while an editable inside the list is focused', () => {
    const root = document.createElement('div');
    const input = document.createElement('input');
    root.appendChild(input);
    document.body.appendChild(root);
    input.focus();
    let selected: string[] = [];
    const stop = bindListSelectionKeys(
      () => root,
      () => ({
        selectionEmpty: () => true,
        clear: () => {},
        selectAll: () => { selected = ['a']; },
      }),
    );
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    expect(selected).toEqual([]);
    stop();
    root.remove();
  });
});

describe('nextListSelection', () => {
  const order = ['a', 'b', 'c', 'd'];

  it('replaces, toggles, ranges, and unions', () => {
    expect(nextListSelection(order, ['a'], 'a', 'c', 2, { additive: false, range: false })).toEqual(['c']);
    expect(nextListSelection(order, ['a', 'c'], 'a', 'c', 2, { additive: true, range: false })).toEqual(['a']);
    expect(nextListSelection(order, ['a'], 'a', 'b', 1, { additive: true, range: false })).toEqual(['a', 'b']);
    expect(nextListSelection(order, [], 'a', 'c', 2, { additive: false, range: true })).toEqual(['a', 'b', 'c']);
    expect(nextListSelection(order, ['d'], 'a', 'c', 2, { additive: true, range: true })).toEqual(['d', 'a', 'b', 'c']);
  });

  it('selects only the clicked key when the anchor or the index is missing', () => {
    expect(nextListSelection(order, [], null, 'b', 1, { additive: false, range: true })).toEqual(['b']);
    expect(nextListSelection(order, [], 'a', 'b', -1, { additive: false, range: true })).toEqual(['b']);
  });
});

describe('selectionTargets', () => {
  it('uses the whole selection when the key is in it', () => {
    const selected = ['a', 'b'];
    expect(selectionTargets(selected, 'b')).toBe(selected);
    expect(selectionTargets(selected, 'c')).toEqual(['c']);
  });
});
