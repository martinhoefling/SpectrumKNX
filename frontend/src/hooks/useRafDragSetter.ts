import { useCallback, useEffect, useRef } from 'react';

/** Coalesce rapid drag updates to one React commit per frame; flush on pointer up. */
export function useRafDragSetter<T>(set: (v: T) => void, onFlush?: (v: T) => void) {
  const raf = useRef(0);
  const pending = useRef<T | null>(null);

  const queue = useCallback((v: T) => {
    pending.current = v;
    if (raf.current) return;
    raf.current = requestAnimationFrame(() => {
      raf.current = 0;
      if (pending.current !== null) set(pending.current);
    });
  }, [set]);

  const flush = useCallback(() => {
    if (raf.current) {
      cancelAnimationFrame(raf.current);
      raf.current = 0;
    }
    const v = pending.current;
    if (v !== null) {
      pending.current = null;
      set(v);
      onFlush?.(v);
      return v;
    }
    return null;
  }, [set, onFlush]);

  useEffect(() => () => {
    if (raf.current) cancelAnimationFrame(raf.current);
  }, []);

  return { queue, flush };
}