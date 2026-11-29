import { useCallback, useEffect, useMemo, useRef } from 'react';
import { flushSync } from 'react-dom';

/**
 * Longest a queued item waits when no animation frame comes. A hidden tab gets
 * no frames, yet the buffer and the cache have to keep ingesting.
 */
export const FRAME_BATCH_MAX_DELAY_MS = 250;

export interface FrameBatcher<T> {
  /** Queue an item for the next frame. */
  push: (item: T) => void;
  /**
   * Hand over everything queued right now, in the caller's own turn. For state
   * that must not see a queued item arrive late (a disconnect closes the live
   * window the queued telegrams belong to).
   */
  flush: () => void;
}

/**
 * Collects items and hands them over once per animation frame.
 *
 * A busy bus delivers telegrams faster than the screen refreshes; publishing
 * each one on its own renders the list several times for a frame that shows
 * only the last result. One hand-over per frame keeps the work at what can be
 * seen. The scheduled hand-over commits inside the frame (`flushSync`), so the
 * rows are on screen in the frame they were collected for instead of one later.
 *
 * `onFlush` receives the items in arrival order.
 */
export function useFrameBatcher<T>(
  onFlush: (items: T[]) => void,
  maxDelayMs: number = FRAME_BATCH_MAX_DELAY_MS,
): FrameBatcher<T> {
  const onFlushRef = useRef(onFlush);
  useEffect(() => {
    onFlushRef.current = onFlush;
  });
  const queueRef = useRef<T[]>([]);
  const frameRef = useRef(0);
  const timerRef = useRef(0);

  const take = useCallback((): T[] => {
    if (frameRef.current) cancelAnimationFrame(frameRef.current);
    if (timerRef.current) window.clearTimeout(timerRef.current);
    frameRef.current = 0;
    timerRef.current = 0;
    const items = queueRef.current;
    if (items.length > 0) queueRef.current = [];
    return items;
  }, []);

  const flush = useCallback(() => {
    const items = take();
    if (items.length > 0) onFlushRef.current(items);
  }, [take]);

  const flushScheduled = useCallback(() => {
    const items = take();
    if (items.length === 0) return;
    flushSync(() => onFlushRef.current(items));
  }, [take]);

  const push = useCallback((item: T) => {
    queueRef.current.push(item);
    if (frameRef.current || timerRef.current) return;
    frameRef.current = requestAnimationFrame(flushScheduled);
    timerRef.current = window.setTimeout(flushScheduled, maxDelayMs);
  }, [flushScheduled, maxDelayMs]);

  // Nothing queued may be lost when the owner goes away.
  useEffect(() => flush, [flush]);

  return useMemo(() => ({ push, flush }), [push, flush]);
}
