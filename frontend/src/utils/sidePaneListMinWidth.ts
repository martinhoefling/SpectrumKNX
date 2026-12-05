/**
 * Side-pane floor from address list rows: checkbox + full address (+ send) +
 * action icons + badge, plus surrounding body padding / borders / handle gutter.
 *
 * Chrome metrics (checkbox / toggles / badge / gaps) are measured once from a
 * sample row and reused; only the widest address text is scanned per pass.
 * Callers should rAF-coalesce and skip while `isPaneDragging()`.
 *
 * Scrollbars float and never reserve layout; they are not part of this floor.
 */

import { isPaneDragging } from './paneDragLock';

function rangeTextWidth(el: HTMLElement): number {
  try {
    const range = document.createRange();
    range.selectNodeContents(el);
    const rect = range.getBoundingClientRect?.();
    if (rect && rect.width > 0) return rect.width;
  } catch {
    /* jsdom / detached */
  }
  return el.scrollWidth || el.offsetWidth;
}

function boxWidth(el: Element | null | undefined): number {
  if (!(el instanceof HTMLElement)) return 0;
  return Math.max(el.offsetWidth, el.scrollWidth);
}

/** Reusable chrome shared by Focus and Filter address rows. */
export type SidePaneRowChrome = {
  padPx: number;
  rowGapPx: number;
  lineGapPx: number;
  leadingPx: number;
  checkboxPx: number;
  togglesPx: number;
  badgePx: number;
};

const chromeCache = new WeakMap<HTMLElement, SidePaneRowChrome>();

export function invalidateSidePaneChrome(root?: HTMLElement): void {
  if (root) chromeCache.delete(root);
}

function measureChrome(sample: HTMLElement): SidePaneRowChrome {
  const cs = getComputedStyle(sample);
  const padPx = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
  const rowGapPx = parseFloat(cs.columnGap || cs.gap) || 0;

  const checkboxEl = sample.querySelector('.tri-checkbox');
  const checkboxSlot = checkboxEl?.parentElement instanceof HTMLElement
    ? checkboxEl.parentElement
    : checkboxEl;
  const checkboxPx = boxWidth(checkboxSlot) || boxWidth(checkboxEl) || 14;

  let leadingPx = 0;
  if (checkboxSlot?.previousElementSibling instanceof HTMLElement) {
    leadingPx = boxWidth(checkboxSlot.previousElementSibling);
  }

  const focusActions = sample.querySelector<HTMLElement>('[data-focus-actions]');
  const filterActions = sample.querySelector<HTMLElement>('[data-filter-leaf-actions]');
  let togglesPx = boxWidth(focusActions) || boxWidth(filterActions);
  const actionsEl = focusActions ?? filterActions;
  if (actionsEl?.previousElementSibling instanceof HTMLElement) {
    const prev = actionsEl.previousElementSibling;
    if (prev.tagName === 'BUTTON' && prev.getAttribute('aria-label')?.startsWith('Colour')) {
      togglesPx += boxWidth(prev);
    }
  }
  // Filter leaves keep Crosshair / last-seen outside the actions strip.
  if (filterActions) {
    let sib = filterActions.nextElementSibling;
    while (sib) {
      if (sib instanceof HTMLElement && !sib.hasAttribute('data-badge-slot')) {
        togglesPx += boxWidth(sib);
      }
      sib = sib.nextElementSibling;
    }
  }
  if (togglesPx <= 0) togglesPx = 66;

  const badgePx = boxWidth(sample.querySelector('[data-badge-slot]')) || 28;
  const line = sample.querySelector<HTMLElement>('[data-focus-address-line]');
  const lineGapPx = line
    ? (parseFloat(getComputedStyle(line).columnGap || getComputedStyle(line).gap) || rowGapPx)
    : rowGapPx;

  return {
    padPx, rowGapPx, lineGapPx, leadingPx, checkboxPx, togglesPx, badgePx,
  };
}

function rowWidthFromParts(chrome: SidePaneRowChrome, addressPx: number): number {
  let total = chrome.padPx + chrome.leadingPx + chrome.checkboxPx + chrome.rowGapPx + addressPx;
  if (chrome.leadingPx > 0) total += chrome.rowGapPx;
  if (chrome.togglesPx > 0) total += chrome.lineGapPx + chrome.togglesPx;
  if (chrome.badgePx > 0) total += chrome.lineGapPx + chrome.badgePx;
  return Math.ceil(total);
}

/**
 * Horizontal padding + borders on ancestors from the row up to (and including)
 * `root` — category body inset, scrollport padding, etc. Row padding itself is
 * already in `measureChrome`.
 */
export function surroundingListChromePx(sample: HTMLElement, root: HTMLElement): number {
  let extra = 0;
  let el: HTMLElement | null = sample.parentElement;
  while (el) {
    const cs = getComputedStyle(el);
    extra += (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
    extra += (parseFloat(cs.borderLeftWidth) || 0) + (parseFloat(cs.borderRightWidth) || 0);
    if (el === root) break;
    if (!root.contains(el)) break;
    el = el.parentElement;
  }
  return extra;
}

/** Widest address (+ send cluster) under `root` — skips non-address rows. */
export function widestAddressPx(root: HTMLElement, rowSelector: string): number {
  let widest = 0;
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    const addr = row.querySelector<HTMLElement>('.tt-addr');
    if (!addr) continue;
    let w = Math.max(rangeTextWidth(addr), addr.scrollWidth);
    const cluster = row.querySelector<HTMLElement>(
      '[data-focus-addr-cluster], [data-filter-addr-cluster]',
    );
    if (cluster) w = Math.max(w, cluster.scrollWidth, boxWidth(cluster));
    widest = Math.max(widest, w);
  }
  return widest;
}

export type AddressRowMeasure = {
  rowPx: number;
};

/** One-off full measure (tests / rare paths). Prefer `sidePaneListMinWidthPx`. */
export function measureAddressListRow(row: HTMLElement): AddressRowMeasure {
  const chrome = measureChrome(row);
  const addr = row.querySelector<HTMLElement>('.tt-addr');
  let addressPx = addr ? Math.max(rangeTextWidth(addr), addr.scrollWidth) : 0;
  const cluster = row.querySelector<HTMLElement>(
    '[data-focus-addr-cluster], [data-filter-addr-cluster]',
  );
  if (cluster) addressPx = Math.max(addressPx, cluster.scrollWidth, boxWidth(cluster));
  return { rowPx: rowWidthFromParts(chrome, addressPx) };
}

/**
 * End-edge ResizablePane handle gutter (content is `calc(100% - gutter)`).
 * Start-edge Focus panes overlay the handle — pass `handleGutterPx: 0`.
 */
export const SIDE_PANE_HANDLE_GUTTER_PX = 6;

/** @deprecated Use SIDE_PANE_HANDLE_GUTTER_PX; kept for existing tests. */
export const SIDE_PANE_LIST_CHROME_PX = SIDE_PANE_HANDLE_GUTTER_PX;

export type SidePaneMinWidthOpts = {
  /**
   * Outer pane handle gutter to add on top of list + surrounding padding.
   * Filter (edge=end): 6. Focus (edge=start, overlay handle): 0.
   */
  handleGutterPx?: number;
};

/**
 * Minimum side-pane width from painted address rows. Reuses chrome metrics
 * cached on `root`. Returns `null` when a drag is active (caller keeps prior).
 */
export function sidePaneListMinWidthPx(
  root: HTMLElement,
  rowSelector: string,
  fallbackAddressPx = 48,
  opts?: SidePaneMinWidthOpts,
): number | null {
  if (isPaneDragging()) return null;

  const handleGutterPx = opts?.handleGutterPx ?? SIDE_PANE_HANDLE_GUTTER_PX;

  let sample: HTMLElement | null = null;
  for (const row of root.querySelectorAll<HTMLElement>(rowSelector)) {
    if (row.querySelector('.tt-addr')) {
      sample = row;
      break;
    }
  }

  let chrome = chromeCache.get(root);
  if (!chrome && sample) {
    chrome = measureChrome(sample);
    chromeCache.set(root, chrome);
  }

  const addressPx = widestAddressPx(root, rowSelector) || fallbackAddressPx;
  const surroundPx = sample ? surroundingListChromePx(sample, root) : 0;
  // Fallback estimate when nothing is painted yet: row defaults + typical
  // category body inset (0.75rem × 2) + handle gutter.
  const fallbackSurround = 24;
  if (!chrome) {
    return Math.ceil(
      8 + 14 + 5.6 + addressPx + 5.6 + 66 + 5.6 + 28
      + fallbackSurround
      + handleGutterPx,
    );
  }
  return rowWidthFromParts(chrome, addressPx) + Math.ceil(surroundPx) + handleGutterPx;
}

export function longestAddressEstimatePx(
  addresses: readonly (string | undefined | null)[],
): number {
  let longest = '';
  for (const a of addresses) {
    if (a && a.length > longest.length) longest = a;
  }
  return longest ? longest.length * 7.2 : 48;
}

/**
 * Schedule `fn` on animation frame; coalesces bursts. Skips while dragging
 * unless `force`. Returns a cancel function.
 */
export function schedulePaneMeasure(fn: () => void, force = false): () => void {
  let raf = 0;
  const run = () => {
    raf = 0;
    if (!force && isPaneDragging()) return;
    fn();
  };
  raf = requestAnimationFrame(run);
  return () => {
    if (raf) cancelAnimationFrame(raf);
  };
}
