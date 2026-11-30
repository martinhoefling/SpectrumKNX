import { describe, expect, it } from 'vitest';
import { isEditableKeyboardTarget, isPlainEscape, isSelectAllChord } from './listSelectionKeys';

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
});
