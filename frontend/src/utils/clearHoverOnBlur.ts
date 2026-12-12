import { useEffect, useRef } from 'react';

/** Why every registered hover clear is running. */
export type HoverClearReason = 'blur' | 'pointerout' | 'hidden';

/**
 * Clear row hover when the pointer leaves the document or the window blurs
 * (Alt-Tab / focus another app). `mouseleave` often does not fire then, so a
 * GA wash or action strip would otherwise stick until the next enter.
 *
 * `pointerout` with a null relatedTarget also fires when React replaces a node
 * under a stationary pointer (chart rebuild while a legend filter commits).
 * Callers can ignore that reason when the pointer is still inside their card.
 */
const clears = new Set<(reason: HoverClearReason) => void>();

function flushHoverClears(reason: HoverClearReason) {
  for (const fn of [...clears]) fn(reason);
}

function onBlur() {
  flushHoverClears('blur');
}

function onPointerOut(e: PointerEvent) {
  if (e.relatedTarget == null) flushHoverClears('pointerout');
}

function onVisibilityChange() {
  if (document.hidden) flushHoverClears('hidden');
}

function bind() {
  window.addEventListener('blur', onBlur);
  window.addEventListener('pointerout', onPointerOut);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function unbind() {
  window.removeEventListener('blur', onBlur);
  window.removeEventListener('pointerout', onPointerOut);
  document.removeEventListener('visibilitychange', onVisibilityChange);
}

/** Register a clear callback; returns unsubscribe. */
export function subscribeClearHoverOnBlur(fn: (reason: HoverClearReason) => void): () => void {
  clears.add(fn);
  if (clears.size === 1) bind();
  return () => {
    clears.delete(fn);
    if (clears.size === 0) unbind();
  };
}

/** Clear this component's hover when the window blurs or the pointer leaves. */
export function useClearHoverOnBlur(clear: (reason: HoverClearReason) => void): void {
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => subscribeClearHoverOnBlur(reason => clearRef.current(reason)), []);
}