import { useLayoutEffect, useRef, type ButtonHTMLAttributes } from 'react';
import { createPortal } from 'react-dom';
import { pinBoxToVisibleEdge } from '../utils/viewDeleteAnchor';

/** Above list/visu chrome; below portaled menus (`PORTAL_MENU_Z` 1100). */
const VIEW_DELETE_Z = 40;

/**
 * Trash for a deletable extra view. Portaled to `document.body` so
 * `position: fixed` stays viewport-relative — ancestors with
 * `backdrop-filter` (QI / column-header glass) would otherwise become the
 * fixed containing block and misplace the control.
 *
 * The in-tree slot keeps layout/geometry; `right: 0` on that slot follows the
 * pane, which can be wider than the window — pinning keeps the button on the
 * visible right edge. Placement re-runs every layout so slot moves (QI
 * open/close, chrome resize) never leave a stale fixed position.
 */
export function ViewDeleteButton(props: ButtonHTMLAttributes<HTMLButtonElement>) {
  const slotRef = useRef<HTMLSpanElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const btn = btnRef.current;
    const slot = slotRef.current;
    if (!btn || !slot) return;

    const place = () => {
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
      btn.style.zIndex = String(VIEW_DELETE_Z);
    };

    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    window.visualViewport?.addEventListener('resize', place);
    window.visualViewport?.addEventListener('scroll', place);
    const observer = new ResizeObserver(place);
    const pane = slot.offsetParent instanceof HTMLElement ? slot.offsetParent : slot;
    observer.observe(slot);
    if (pane !== slot) observer.observe(pane);
    // Chrome grows/shrinks when QI folds — keep the pin on the stable slot.
    const chrome = slot.closest('[data-tt-chrome]');
    if (chrome instanceof HTMLElement && chrome !== pane) observer.observe(chrome);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
      window.visualViewport?.removeEventListener('resize', place);
      window.visualViewport?.removeEventListener('scroll', place);
      observer.disconnect();
    };
  });

  return (
    <>
      <span
        ref={slotRef}
        aria-hidden
        data-tt-view-delete-slot=""
        style={{
          display: 'block',
          width: 28,
          height: 28,
          flexShrink: 0,
          pointerEvents: 'none',
        }}
      />
      {createPortal(
        <button ref={btnRef} {...props} />,
        document.body,
      )}
    </>
  );
}
