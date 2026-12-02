import {
  earStripContributionPx,
  estimateExtraEarWidthPx,
} from './earStripOverflow';

/** Gap between the header's leading and trailing clusters (`data-tt-header`). */
export const MONITOR_HEADER_CLUSTER_GAP_PX = 8;

/**
 * Seed floors for header-action clusters before that panel type has been
 * mounted (list = Export; visu = legend-value + stepped/dots/vlines + group + Export).
 * Live measurements raise these; they never shrink the stored peak.
 */
export const MONITOR_LIST_ACTIONS_FLOOR_PX = 72;
export const MONITOR_VISU_ACTIONS_FLOOR_PX = 288;

const DEFAULT_EAR_OVERLAP_PX = 5.6;

/**
 * Minimum width of the Group Monitor center column (TelegramTable /
 * visualization): closed-pane leading icons + the three core ears (two fixed
 * + first non-deletable extra) + reserved slot for the longest additional ear
 * name + "+" + trailing header buttons for the wider panel type (list or visu)
 * + closed-pane focus icons — not every user-added ear.
 */
export function monitorCenterMinWidthPx(input: {
  /** Core leading chrome (closed filter icons, send-dock, core ears, reserved extra, "+"). */
  leadingWidth: number;
  /** Trailing header buttons (incl. focus chrome spacer when closed). */
  trailingWidth: number;
  /** Extra padding inside the center column when Filter / Focus are closed. */
  paddingInline?: number;
  gapPx?: number;
}): number {
  const gap = input.gapPx ?? MONITOR_HEADER_CLUSTER_GAP_PX;
  const pad = Math.max(0, input.paddingInline ?? 0);
  const leading = Math.max(0, input.leadingWidth);
  const trailing = Math.max(0, input.trailingWidth);
  return Math.ceil(leading + gap + trailing + pad);
}

/**
 * Widest natural width among additional (non-fixed) ear labels — used so the
 * center floor can host the longest name even when that ear is overflowed.
 */
export function longestExtraEarWidthPx(
  names: readonly string[],
  _overlapPx = DEFAULT_EAR_OVERLAP_PX,
): number {
  let max = 0;
  for (const name of names) {
    max = Math.max(max, estimateExtraEarWidthPx(name));
  }
  return max > 0 ? max : 0;
}

/**
 * Leading floor from the live header: full leading width minus non-fixed ears
 * (`data-tt-ear="extra"| "core"`), except the active target (`data-tt-ear-target`).
 * When `longestExtraWidthPx` exceeds the kept target (or no target is in the
 * strip), the floor is bumped so a slot as wide as the longest additional name
 * always fits. Chevron mode only pins the target beside the fixed ears.
 */
export function measureMonitorLeadingFloorPx(
  leading: HTMLElement,
  opts?: { longestExtraWidthPx?: number; overlapPx?: number },
): number {
  const full = leading.getBoundingClientRect().width;
  if (full <= 0) return 0;
  const overlap = opts?.overlapPx ?? DEFAULT_EAR_OVERLAP_PX;
  const longest = Math.max(0, opts?.longestExtraWidthPx ?? 0);

  let trim = 0;
  let targetWidth = 0;
  for (const el of leading.querySelectorAll<HTMLElement>('[data-tt-ear="extra"], [data-tt-ear="core"]')) {
    const w = el.getBoundingClientRect().width;
    const marginLeft = parseFloat(getComputedStyle(el).marginLeft) || 0;
    if (el.hasAttribute('data-tt-ear-target')) {
      targetWidth = w;
      continue;
    }
    // Adjacent ears share a negative margin — contribution is width + margin.
    trim += w + marginLeft;
  }

  let floor = Math.max(0, full - trim);
  if (longest > targetWidth) {
    if (targetWidth > 0) {
      // Target already in the strip: grow the floor by the name-length delta.
      floor += longest - targetWidth;
    } else {
      // No target extra mounted — reserve one extra slot after the core.
      floor += earStripContributionPx(longest, overlap);
    }
  }
  return floor;
}

function usedWidthPx(el: HTMLElement): number {
  return Math.max(0, el.getBoundingClientRect().width);
}

function flexGapPx(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  for (const raw of [cs.columnGap, cs.gap]) {
    if (!raw || raw === 'normal') continue;
    const n = parseFloat(raw);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 0;
}

/** Negative margin that overlaps this ear with the previous one (0 if none). */
function earOverlapMarginPx(el: HTMLElement): number {
  const read = (node: Element) => {
    const n = parseFloat(getComputedStyle(node).marginLeft);
    return Number.isFinite(n) ? n : 0;
  };
  const own = read(el);
  if (own !== 0) return own;
  const inner = el.firstElementChild;
  if (inner instanceof HTMLElement && inner.classList.contains('tt-panel-tab')) return read(inner);
  return 0;
}

/**
 * Ear strip through the add/chevron control: fixed ears, the active target
 * extra (if mounted), and the +/chevron. Other additional tabs are omitted so
 * the floor is the chevron strip, not every open name.
 */
export function measureEarStripThroughChevronPx(
  tabs: HTMLElement,
  opts?: { longestExtraWidthPx?: number; overlapPx?: number },
): number {
  const overlapFallback = Math.max(0, opts?.overlapPx ?? DEFAULT_EAR_OVERLAP_PX);
  let total = 0;
  let count = 0;
  let targetWidth = 0;
  const ears = tabs.querySelectorAll<HTMLElement>(
    '[data-tt-ear="fixed"], [data-tt-ear="extra"], [data-tt-ear="core"], [data-tt-ear="add"]',
  );
  for (const el of ears) {
    const kind = el.getAttribute('data-tt-ear');
    const isExtra = kind === 'extra' || kind === 'core';
    if (isExtra && !el.hasAttribute('data-tt-ear-target')) continue;
    const w = usedWidthPx(el);
    if (w <= 0) continue;
    if (isExtra) targetWidth = w;
    if (count === 0) total += w;
    else {
      const margin = earOverlapMarginPx(el);
      total += w + (margin !== 0 ? margin : -overlapFallback);
    }
    count += 1;
  }
  const longest = Math.max(0, opts?.longestExtraWidthPx ?? 0);
  if (longest > targetWidth) {
    if (targetWidth > 0) total += longest - targetWidth;
    else total += count > 0 ? earStripContributionPx(longest, overlapFallback) : longest;
  }
  return Math.max(0, total);
}

/**
 * Leading header cluster up through the chevron: chrome before the strip
 * (filter spacer, send) plus `measureEarStripThroughChevronPx`.
 */
export function measureLeadingThroughChevronPx(
  leading: HTMLElement,
  opts?: { longestExtraWidthPx?: number; overlapPx?: number },
): number {
  const gap = flexGapPx(leading);
  let total = 0;
  let count = 0;
  const push = (w: number) => {
    if (w <= 0) return;
    if (count > 0) total += gap;
    total += w;
    count += 1;
  };
  for (const child of Array.from(leading.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (child.hasAttribute('data-tt-panel-tabs')) push(measureEarStripThroughChevronPx(child, opts));
    else push(usedWidthPx(child));
  }
  return total;
}

/**
 * Trailing header cluster from its first button through the end (visu/list
 * actions, including a newly added button, then closed-pane focus chrome).
 */
export function measureTrailingFromFirstButtonPx(trailing: HTMLElement): number {
  const first = trailing.querySelector('button, [role="combobox"]');
  const gap = flexGapPx(trailing);
  let total = 0;
  let count = 0;
  let started = !(first instanceof HTMLElement);
  for (const child of Array.from(trailing.children)) {
    if (!(child instanceof HTMLElement)) continue;
    if (!started) {
      if (child === first || child.contains(first)) started = true;
      else continue;
    }
    const w = usedWidthPx(child);
    if (w <= 0) continue;
    if (count > 0) total += gap;
    total += w;
    count += 1;
  }
  return total;
}

/**
 * Monitor header floor pieces. Leading stops at the chevron; trailing starts
 * at the first button on the right. The flexible gap between them is not
 * included — callers add `MONITOR_HEADER_CLUSTER_GAP_PX`.
 */
export function measureMonitorHeaderFloorPx(
  header: HTMLElement,
  opts?: { longestExtraWidthPx?: number; overlapPx?: number },
): { leadingWidth: number; trailingWidth: number } {
  const leading = header.querySelector('[data-tt-header-leading-content]');
  const trailing = header.querySelector('[data-tt-header-trailing-content]');
  return {
    leadingWidth: leading instanceof HTMLElement ? measureLeadingThroughChevronPx(leading, opts) : 0,
    trailingWidth: trailing instanceof HTMLElement ? measureTrailingFromFirstButtonPx(trailing) : 0,
  };
}

/**
 * Width the monitor header needs so the add/chevron and the first button on
 * the right can sit a gap apart. Spare space between them is not part of the
 * floor — the window may shrink until that gap is gone, and must not clip the
 * right-hand buttons while it is still open.
 */
export function measureMountedHeaderFloorPx(header: HTMLElement, gapPx = MONITOR_HEADER_CLUSTER_GAP_PX): number {
  const add = header.querySelector('[data-tt-ear="add"]');
  const trailing = header.querySelector('[data-tt-header-trailing-content]');
  const first = trailing?.querySelector('button, [role="combobox"]');
  if (add instanceof HTMLElement && first instanceof HTMLElement) {
    const h = header.getBoundingClientRect();
    const left = add.getBoundingClientRect().right - h.left;
    const right = h.right - first.getBoundingClientRect().left;
    if (left > 0 && right > 0) {
      return Math.ceil(left + Math.max(0, gapPx) + right);
    }
  }
  const measured = measureMonitorHeaderFloorPx(header);
  return monitorCenterMinWidthPx({
    leadingWidth: measured.leadingWidth,
    trailingWidth: measured.trailingWidth,
  });
}

/**
 * Trailing floor: max of live measurement, stored peaks per panel kind, and
 * seeds so the first visit to the other kind already fits its header buttons.
 * Live width is the cluster from the first right-hand button, so a new visu
 * button raises the floor as soon as that toolbar is mounted.
 */
export function monitorTrailingFloorPx(input: {
  liveWidth: number;
  kind: 'list' | 'visu';
  peaks: { list: number; visu: number };
  listSeed?: number;
  visuSeed?: number;
}): { trailingWidth: number; peaks: { list: number; visu: number } } {
  const listSeed = input.listSeed ?? MONITOR_LIST_ACTIONS_FLOOR_PX;
  const visuSeed = input.visuSeed ?? MONITOR_VISU_ACTIONS_FLOOR_PX;
  const live = Math.max(0, input.liveWidth);
  const peaks = {
    list: Math.max(listSeed, input.peaks.list, input.kind === 'list' ? live : 0),
    visu: Math.max(visuSeed, input.peaks.visu, input.kind === 'visu' ? live : 0),
  };
  if (input.kind === 'list') peaks.list = Math.max(peaks.list, live);
  else peaks.visu = Math.max(peaks.visu, live);
  return {
    trailingWidth: Math.max(peaks.list, peaks.visu, live),
    peaks,
  };
}
