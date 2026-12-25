import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from 'react';
import { fitBoxInWindow } from '../utils/fitInWindow';

/** Above the send popover (z-index 1000) so suggestion lists stay visible. */
export const PORTAL_MENU_Z = 1100;

export type ValuehelpBox = { top: number; left: number; width: number };
/** @deprecated Use ValuehelpBox */
export type WerthilfeBox = ValuehelpBox;

type PlaceOpts = {
  anchorRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  minWidth?: number;
  setBox: (box: ValuehelpBox | null) => void;
};

function placeMenu({ anchorRef, menuRef, minWidth = 120, setBox }: PlaceOpts) {
  const el = anchorRef.current;
  if (!el) return;
  const r = el.getBoundingClientRect();
  const menu = menuRef.current;
  const width = Math.max(r.width, minWidth);
  const height = menu?.offsetHeight ?? 0;
  const fitted = fitBoxInWindow({ top: r.bottom + 4, left: r.left, width, height });
  const left = fitted.left;
  const top = fitted.top;
  const usedWidth = Math.min(width, fitted.maxWidth);
  // Prefer DOM updates after mount — React setState would clear select-on-focus.
  if (menu) {
    menu.style.top = `${top}px`;
    menu.style.left = `${left}px`;
    menu.style.width = `${usedWidth}px`;
    if (height > fitted.maxHeight) menu.style.maxHeight = `${fitted.maxHeight}px`;
    return;
  }
  setBox({ top, left, width: usedWidth });
}

/**
 * Shared open / highlight / Esc-revert / blur-adopt behaviour for text fields
 * with a portaled value help and/or recents list.
 */
export function useValuehelpField({
  disabled = false,
  itemCount,
  anchorRef,
  menuRef,
  inputRef,
  minWidth = 120,
  continuousPlace = false,
}: {
  disabled?: boolean;
  /** Flat suggestion count (recents + help). List stays closed when 0. */
  itemCount: number;
  anchorRef: RefObject<HTMLElement | null>;
  menuRef: RefObject<HTMLElement | null>;
  inputRef?: RefObject<HTMLInputElement | null>;
  minWidth?: number;
  /** RAF loop while open (popover hosts that move after focus). */
  continuousPlace?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const [box, setBox] = useState<WerthilfeBox | null>(null);
  const focusSnapshotRef = useRef('');
  const pickedRef = useRef(false);
  const keyboardNav = useRef(false);
  const skipOpenOnFocusRef = useRef(false);

  const [prevDisabled, setPrevDisabled] = useState(disabled);
  if (disabled !== prevDisabled) {
    setPrevDisabled(disabled);
    if (disabled) setOpen(false);
  }

  const activeIndex = highlight < 0 || itemCount === 0
    ? -1
    : Math.min(highlight, itemCount - 1);

  const closeList = useCallback(() => {
    setOpen(false);
  }, []);

  const openList = useCallback((opts?: { highlight?: number }) => {
    if (disabled || itemCount === 0) return;
    setHighlight(opts?.highlight ?? 0);
    keyboardNav.current = false;
    setOpen(true);
  }, [disabled, itemCount]);

  const toggleOpen = useCallback(() => {
    if (disabled) return;
    if (open) closeList();
    else openList({ highlight: 0 });
  }, [disabled, open, closeList, openList]);

  useLayoutEffect(() => {
    if (!open || itemCount === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- drop portal coords when closed/empty
      setBox(null);
      return;
    }
    const onPlace = () => placeMenu({ anchorRef, menuRef, minWidth, setBox });
    if (continuousPlace) {
      let alive = true;
      let raf = 0;
      const tick = () => {
        if (!alive) return;
        onPlace();
        raf = requestAnimationFrame(tick);
      };
      onPlace();
      raf = requestAnimationFrame(tick);
      const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onPlace) : null;
      if (anchorRef.current) ro?.observe(anchorRef.current);
      window.addEventListener('scroll', onPlace, true);
      window.addEventListener('resize', onPlace);
      return () => {
        alive = false;
        cancelAnimationFrame(raf);
        ro?.disconnect();
        window.removeEventListener('scroll', onPlace, true);
        window.removeEventListener('resize', onPlace);
      };
    }
    onPlace();
    window.addEventListener('scroll', onPlace, true);
    window.addEventListener('resize', onPlace);
    return () => {
      window.removeEventListener('scroll', onPlace, true);
      window.removeEventListener('resize', onPlace);
    };
  }, [open, itemCount, continuousPlace, anchorRef, menuRef, minWidth]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (anchorRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      closeList();
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open, anchorRef, menuRef, closeList]);

  const onFocusOpen = useCallback((
    snapshotValue: string,
    opts?: { highlight?: number },
  ) => {
    if (disabled) return false;
    if (skipOpenOnFocusRef.current) {
      skipOpenOnFocusRef.current = false;
      return false;
    }
    pickedRef.current = false;
    focusSnapshotRef.current = snapshotValue;
    openList({ highlight: opts?.highlight ?? 0 });
    return true;
  }, [disabled, openList]);

  const onTyped = useCallback(() => {
    if (disabled) return;
    pickedRef.current = false;
    setHighlight(-1);
    if (itemCount > 0) setOpen(true);
    else setOpen(false);
  }, [disabled, itemCount]);

  const moveHighlight = useCallback((dir: 1 | -1, count = itemCount, wrap = false) => {
    if (count === 0) return;
    keyboardNav.current = true;
    setHighlight(h => {
      if (h < 0) return dir > 0 ? 0 : count - 1;
      if (wrap) return (h + dir + count) % count;
      return Math.max(0, Math.min(count - 1, h + dir));
    });
  }, [itemCount]);

  const handleArrowKey = useCallback((
    e: { key: string; preventDefault: () => void; stopPropagation: () => void },
    opts?: { wrap?: boolean; count?: number },
  ) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return false;
    e.preventDefault();
    e.stopPropagation();
    const count = opts?.count ?? itemCount;
    if (!open) {
      openList({ highlight: 0 });
      return true;
    }
    moveHighlight(e.key === 'ArrowDown' ? 1 : -1, count, opts?.wrap ?? false);
    return true;
  }, [itemCount, open, openList, moveHighlight]);

  /**
   * Esc: restore focus snapshot, close list, consume the event so a parent
   * popover does not dismiss on the same keypress.
   */
  const handleEscape = useCallback((
    e: { preventDefault: () => void; stopPropagation: () => void },
    revert: (snapshot: string) => void,
  ) => {
    if (!open) return false;
    e.preventDefault();
    e.stopPropagation();
    revert(focusSnapshotRef.current);
    closeList();
    return true;
  }, [open, closeList]);

  /**
   * Blur: adopt the highlighted row when one is active; otherwise commit text.
   * Skips when a list pick already committed via mousedown.
   */
  const handleBlurAdopt = useCallback((opts: {
    adoptHighlighted: () => boolean;
    commitText: () => void;
  }) => {
    if (disabled) {
      closeList();
      return;
    }
    if (pickedRef.current) {
      pickedRef.current = false;
      closeList();
      return;
    }
    if (open && activeIndex >= 0 && opts.adoptHighlighted()) {
      return;
    }
    closeList();
    opts.commitText();
  }, [disabled, open, activeIndex, closeList]);

  const markPicked = useCallback(() => {
    pickedRef.current = true;
    closeList();
  }, [closeList]);

  /**
   * Shell / input mousedown: when the input already has focus, toggle the list
   * (click on the field toggles visibility). Otherwise focus + open.
   */
  const handleShellMouseDown = useCallback((
    e: { target: EventTarget | null; defaultPrevented: boolean; preventDefault: () => void },
    opts?: { ignoreSelector?: string },
  ) => {
    if (disabled) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    if (opts?.ignoreSelector && target.closest(opts.ignoreSelector)) return;
    const input = inputRef?.current;
    const inputFocused = input != null && document.activeElement === input;
    if (inputFocused) {
      // Keep focus; toggle list. preventDefault so a second click does not place the caret instead.
      e.preventDefault();
      toggleOpen();
      return;
    }
    if (e.defaultPrevented) return;
    e.preventDefault();
    openList({ highlight: 0 });
    input?.focus();
  }, [disabled, inputRef, openList, toggleOpen]);

  return {
    open,
    setOpen,
    highlight,
    setHighlight,
    activeIndex,
    box,
    focusSnapshotRef,
    pickedRef,
    keyboardNav,
    skipOpenOnFocusRef,
    openList,
    closeList,
    toggleOpen,
    onFocusOpen,
    onTyped,
    moveHighlight,
    handleArrowKey,
    handleEscape,
    handleBlurAdopt,
    markPicked,
    handleShellMouseDown,
  };
}
