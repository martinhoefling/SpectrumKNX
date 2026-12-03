import { useEffect, useRef } from 'react';

/**
 * Clear row hover when the pointer leaves the document or the window blurs
 * (Alt-Tab / focus another app). `mouseleave` often does not fire then, so a
 * GA wash or action strip would otherwise stick until the next enter.
 */
const clears = new Set<() => void>();

function flushHoverClears() {
  for (const fn of [...clears]) fn();
}

function onPointerOut(e: PointerEvent) {
  if (e.relatedTarget == null) flushHoverClears();
}

function onVisibilityChange() {
  if (document.hidden) flushHoverClears();
}

function bind() {
  window.addEventListener('blur', flushHoverClears);
  window.addEventListener('pointerout', onPointerOut);
  document.addEventListener('visibilitychange', onVisibilityChange);
}

function unbind() {
  window.removeEventListener('blur', flushHoverClears);
  window.removeEventListener('pointerout', onPointerOut);
  document.removeEventListener('visibilitychange', onVisibilityChange);
}

/** Register a clear callback; returns unsubscribe. */
export function subscribeClearHoverOnBlur(fn: () => void): () => void {
  clears.add(fn);
  if (clears.size === 1) bind();
  return () => {
    clears.delete(fn);
    if (clears.size === 0) unbind();
  };
}

/** Clear this component's hover when the window blurs or the pointer leaves. */
export function useClearHoverOnBlur(clear: () => void): void {
  const clearRef = useRef(clear);
  clearRef.current = clear;
  useEffect(() => subscribeClearHoverOnBlur(() => clearRef.current()), []);
}