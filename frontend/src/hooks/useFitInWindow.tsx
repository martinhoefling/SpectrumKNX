import { useEffect, useLayoutEffect, type RefObject } from 'react';
import { shiftElementIntoWindow } from '../utils/fitInWindow';

/**
 * Keep a fixed or absolute floater inside the window. Mount this only while
 * the floater is open: every commit re-applies the shift after React writes
 * `top` / `left`, and scroll, resize, and the visual viewport do the same
 * when nothing re-rendered.
 */
export function KeepInWindow({ boxRef }: { boxRef: RefObject<HTMLElement | null> }) {
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (el) shiftElementIntoWindow(el);
  });

  useEffect(() => {
    let nesting = 0;
    const fit = () => {
      const node = boxRef.current;
      if (!node || nesting > 2) return;
      nesting += 1;
      try { shiftElementIntoWindow(node); }
      finally { nesting -= 1; }
    };
    // No ResizeObserver here: hosts such as the send popover already observe
    // their own card, and a second observer would steal a single test stub.
    window.addEventListener('resize', fit);
    window.addEventListener('scroll', fit, true);
    const vv = window.visualViewport;
    vv?.addEventListener('resize', fit);
    vv?.addEventListener('scroll', fit);
    return () => {
      window.removeEventListener('resize', fit);
      window.removeEventListener('scroll', fit, true);
      vv?.removeEventListener('resize', fit);
      vv?.removeEventListener('scroll', fit);
    };
  }, [boxRef]);

  return null;
}
