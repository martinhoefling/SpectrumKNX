import { describe, expect, test } from 'vitest';
import { beginPaneDrag, endPaneDrag, isPaneDragging, onPaneDragEnd } from './paneDragLock';

describe('paneDragLock', () => {
  test('tracks nested drag depth', () => {
    expect(isPaneDragging()).toBe(false);
    beginPaneDrag();
    expect(isPaneDragging()).toBe(true);
    beginPaneDrag();
    endPaneDrag();
    expect(isPaneDragging()).toBe(true);
    endPaneDrag();
    expect(isPaneDragging()).toBe(false);
  });

  test('notifies listeners when the last drag ends', () => {
    const seen: number[] = [];
    const unsub = onPaneDragEnd(() => seen.push(1));
    beginPaneDrag();
    endPaneDrag();
    expect(seen).toEqual([1]);
    unsub();
    beginPaneDrag();
    endPaneDrag();
    expect(seen).toEqual([1]);
  });
});
