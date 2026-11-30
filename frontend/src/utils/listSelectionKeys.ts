/** Keyboard helpers for list mouse-selection (Focus / TelegramTable). */

export function isEditableKeyboardTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName);
}

/** Ctrl/Cmd+A without Alt/Shift (KeyA covers non-Latin layouts). */
export function isSelectAllChord(e: KeyboardEvent): boolean {
  if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return false;
  return e.key.toLowerCase() === 'a' || e.code === 'KeyA';
}

export function isPlainEscape(e: KeyboardEvent): boolean {
  return e.key === 'Escape' && !e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}
