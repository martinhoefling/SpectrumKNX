/**
 * Source/Target right-edge quick-action strip: show all icons or none.
 * When the column cannot host the full strip beside a readable address,
 * hide every toggle so the address stays left-aligned and visible.
 */

/** Floor reserved for the address (and optional send) before the strip. */
export const ADDR_TEXT_FLOOR_PX = 48;

/** Match `.tt-addr-actions` button chrome: 12px icon + 0.05rem pad each side. */
export function addrActionButtonPx(rootFs = 16): number {
  return 12 + 2 * 0.05 * rootFs;
}

/** Match `ROW_ADDR_ACTIONS` gap: 0.12rem. */
export function addrActionGapPx(rootFs = 16): number {
  return 0.12 * rootFs;
}

export function addrActionStripWidthPx(iconCount: number, rootFs = 16): number {
  if (iconCount <= 0) return 0;
  const btn = addrActionButtonPx(rootFs);
  const gap = addrActionGapPx(rootFs);
  return iconCount * btn + (iconCount - 1) * gap;
}

/**
 * How many right-strip icons Source/Target render for the current chrome.
 * Filter + visualize always; focus / focus-filter / target are optional.
 */
export function addrActionIconCount(opts: {
  hasRowFocus: boolean;
  hasRowFocusFilter: boolean;
  hasQuickTarget: boolean;
}): number {
  return (
    2 // filter + visualize
    + (opts.hasRowFocus ? 1 : 0)
    + (opts.hasRowFocusFilter ? 1 : 0)
    + (opts.hasQuickTarget ? 1 : 0)
  );
}

/**
 * Minimum column width that still shows the full right-edge action strip
 * (and optional send) beside a readable address floor.
 */
export function addrActionsMinColumnWidthPx(input: {
  iconCount: number;
  /** Target send trigger sits in the left group beside the address. */
  withSend?: boolean;
  rootFs?: number;
  /** Total horizontal cell padding (left + right), e.g. content-padding pref. */
  padX?: number;
}): number {
  const iconCount = input.iconCount;
  if (iconCount <= 0) return 0;
  const fs = input.rootFs ?? 16;
  const padX = Math.max(0, input.padX ?? 0);
  // CELL_LINE gap between left group and actions
  const lineGap = 0.4 * fs;
  const send = input.withSend
    ? addrActionButtonPx(fs) + addrActionGapPx(fs)
    : 0;
  const strip = addrActionStripWidthPx(iconCount, fs);
  return Math.ceil(padX + ADDR_TEXT_FLOOR_PX + send + lineGap + strip);
}

/**
 * True when the column is wide enough for padding + address floor + optional
 * send + the full right action strip. Otherwise the strip must be omitted.
 */
export function addrActionsFitInColumn(input: {
  colWidthPx: number;
  iconCount: number;
  /** Target send trigger sits in the left group beside the address. */
  withSend?: boolean;
  rootFs?: number;
  /** Total horizontal cell padding (left + right), e.g. content-padding pref. */
  padX?: number;
}): boolean {
  if (input.iconCount <= 0) return false;
  return input.colWidthPx >= addrActionsMinColumnWidthPx(input);
}

/**
 * Auto-fit floor for Source/Target: measured content must leave room for the
 * action icons. When the strip is currently hidden (column too narrow), add its
 * width on top of the painted text measure so fit does not lock icons out.
 */
export function ensureAddrActionsColumnFitPx(input: {
  measuredPx: number;
  iconCount: number;
  withSend?: boolean;
  /** True when at least one body cell already paints `.tt-addr-actions`. */
  actionsPainted?: boolean;
  rootFs?: number;
}): number {
  const measured = Math.max(0, input.measuredPx);
  if (input.iconCount <= 0) return measured;
  const floor = addrActionsMinColumnWidthPx(input);
  if (input.actionsPainted) return Math.max(measured, floor);
  const fs = input.rootFs ?? 16;
  const lineGap = 0.4 * fs;
  const send = input.withSend
    ? addrActionButtonPx(fs) + addrActionGapPx(fs)
    : 0;
  const strip = addrActionStripWidthPx(input.iconCount, fs);
  return Math.max(measured + lineGap + send + strip, floor);
}
