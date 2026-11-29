/**
 * Select-all when an input receives focus.
 *
 * Selection is applied once on focus only — opening a Werthilfe / recents list
 * must not re-select the field. The focusing mousedown uses preventDefault so
 * Chrome's mouseup does not drop the caret on that same click.
 */

export function selectInputText(el: HTMLInputElement | null | undefined) {
  if (!el || el.disabled) return;
  try {
    el.setSelectionRange(0, el.value.length);
  } catch {
    // number/date inputs may reject setSelectionRange
  }
}

/**
 * mousedown on a text field: first press focuses and keeps select-all
 * (preventDefault so mouseup cannot drop the caret). A later press in the
 * already-focused field places the caret.
 */
export function selectAllMouseDown(e: { preventDefault(): void; currentTarget: HTMLInputElement }) {
  const el = e.currentTarget;
  if (el.disabled) return;
  if (document.activeElement === el) {
    return;
  }
  e.preventDefault();
  el.focus();
}
