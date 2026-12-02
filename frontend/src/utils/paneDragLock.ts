/**
 * While a side-pane resize handle is dragged, layout reallocations and
 * content-min remeasures must not run — they fight the pointer and flicker.
 */
let depth = 0;
const listeners = new Set<() => void>();

export function beginPaneDrag(): void {
  depth += 1;
}

export function endPaneDrag(): void {
  depth = Math.max(0, depth - 1);
  if (depth === 0) {
    for (const fn of listeners) fn();
  }
}

export function isPaneDragging(): boolean {
  return depth > 0;
}

/** Fires once when the last drag ends (remeasure / sync). */
export function onPaneDragEnd(fn: () => void): () => void {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}
