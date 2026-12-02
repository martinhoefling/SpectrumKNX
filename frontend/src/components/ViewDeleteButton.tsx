import { useLayoutEffect, useRef, type ButtonHTMLAttributes } from 'react';
import { pinBoxToVisibleEdge } from '../utils/viewDeleteAnchor';

/**
 * Trash for a deletable extra view. `right: 0` on the slot follows the pane,
 * which can be wider than the window; this pins the button to the visible
 * right edge so it stays on screen at any window width.
 */
export function ViewDeleteButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  const ref = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const btn = ref.current;
    if (!btn) return;

    const place = () => {
      const slot = btn.parentElement;
      if (!slot) return;
      const pane = slot.offsetParent instanceof HTMLElement ? slot.offsetParent : slot;
      const paneRect = pane.getBoundingClientRect();
      let paneLeft = paneRect.left;
      let paneRight = paneRect.right;
      let node: HTMLElement | null = pane.parentElement;
      while (node && node !== document.documentElement) {
        const overflowX = getComputedStyle(node).overflowX;
        if (overflowX === 'hidden' || overflowX === 'clip' || overflowX === 'scroll' || overflowX === 'auto') {
          const clip = node.getBoundingClientRect();
          paneLeft = Math.max(paneLeft, clip.left);
          paneRight = Math.min(paneRight, clip.right);
        }
        node = node.parentElement;
      }
      const pin = pinBoxToVisibleEdge({
        slotTop: slot.getBoundingClientRect().top,
        paneLeft,
        paneRight,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        size: btn.offsetWidth || 28,
      });
      btn.style.position = 'fixed';
      btn.style.top = `${pin.top}px`;
      btn.style.left = `${pin.left}px`;
      btn.style.right = 'auto';
      btn.style.margin = '0';
    };

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    const observer = new ResizeObserver(place);
    const slot = btn.parentElement;
    const pane = slot?.offsetParent instanceof HTMLElement ? slot.offsetParent : slot;
    if (slot) observer.observe(slot);
    if (pane && pane !== slot) observer.observe(pane);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      observer.disconnect();
    };
  }, []);

  return <button ref={ref} {...props} />;
}
