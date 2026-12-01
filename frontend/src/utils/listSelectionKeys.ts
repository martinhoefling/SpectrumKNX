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

export interface ListSelectionKeyHandlers {
  /** True when there is nothing to clear (no keys and no anchor). */
  selectionEmpty(): boolean;
  clear(): void;
  selectAll(): void;
}

/**
 * Capture-phase Ctrl/Cmd+A and Escape for one list. The caller owns which keys
 * are selected and which anchor survives select-all. Returns the unsubscribe.
 */
export function bindListSelectionKeys(
  getRoot: () => HTMLElement | null,
  getHandlers: () => ListSelectionKeyHandlers,
): () => void {
  const onKeyDown = (e: KeyboardEvent) => {
    const root = getRoot();
    if (!root) return;
    const ae = document.activeElement;
    if (!ae || !root.contains(ae)) return;
    if (isEditableKeyboardTarget(ae)) return;
    const handlers = getHandlers();

    if (isPlainEscape(e)) {
      window.getSelection()?.removeAllRanges();
      if (handlers.selectionEmpty()) return;
      e.preventDefault();
      handlers.clear();
      return;
    }
    if (!isSelectAllChord(e)) return;
    e.preventDefault();
    e.stopPropagation();
    window.getSelection()?.removeAllRanges();
    handlers.selectAll();
  };
  window.addEventListener('keydown', onKeyDown, true);
  return () => window.removeEventListener('keydown', onKeyDown, true);
}

/**
 * Next mouse selection. A plain click replaces, Ctrl/Cmd toggles, Shift takes
 * the range from the last anchor, and Ctrl/Cmd+Shift unions that range.
 * A missing click index or a missing anchor selects only the clicked key.
 */
export function nextListSelection(
  order: readonly string[],
  selected: readonly string[],
  last: string | null,
  clicked: string,
  index: number,
  gesture: { additive: boolean; range: boolean },
): string[] {
  if (gesture.range) {
    const anchorIdx = last == null ? -1 : order.indexOf(last);
    if (anchorIdx === -1 || index < 0) return [clicked];
    const lo = Math.min(anchorIdx, index);
    const hi = Math.max(anchorIdx, index);
    const rangeKeys = order.slice(lo, hi + 1);
    return gesture.additive ? [...new Set([...selected, ...rangeKeys])] : rangeKeys;
  }
  if (gesture.additive) {
    return selected.includes(clicked)
      ? selected.filter(k => k !== clicked)
      : [...selected, clicked];
  }
  return [clicked];
}

/** The whole selection when `key` is in it, otherwise just `key`. */
export function selectionTargets(selected: readonly string[], key: string): readonly string[] {
  return selected.includes(key) ? selected : [key];
}
