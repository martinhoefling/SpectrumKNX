/**
 * Minimum width of the app chrome / window content.
 *
 * Closed outer panes: every main-panel tab + brand title. The buffer status
 * pill parks under the brand via CSS (centered on the brand) and must not
 * expand this floor — ear chevron / pane auto-close bind first. Open
 * Filter/Focus mins add on top; if the window is still too narrow, callers
 * auto-close outer panes (Filter first, then Focus) down to this chrome floor.
 */

/** Brand slot floor: intrinsic brand title only (no pill width reserve). */
export function workspaceBrandSlotMinPx(input: {
  brandPx: number;
}): number {
  return Math.ceil(Math.max(0, input.brandPx));
}

/**
 * Chrome floor with both outer panes closed: main tabs + brand.
 */
export function workspaceChromeMinWidthPx(input: {
  /** Intrinsic width of `.ws-tabs-main` (all main panel tabs). */
  tabsPx: number;
  /** Intrinsic width of the brand title cluster. */
  brandPx: number;
  /** Extra gap between tabs and the brand slot. */
  gapPx?: number;
}): number {
  const gap = Math.max(0, input.gapPx ?? 0);
  const brandSlot = workspaceBrandSlotMinPx({ brandPx: input.brandPx });
  return Math.ceil(Math.max(0, input.tabsPx) + brandSlot + gap);
}

/**
 * Hard window floor: main-panel chrome, or the monitor header when that is
 * wider. The header floor is the strip through the chevron plus the cluster
 * that starts at the first button on the right (so a new visu button counts).
 */
export function workspaceContentMinWidthPx(input: {
  chromeMinPx: number;
  /** 0 when the monitor header is not showing. */
  headerFloorPx?: number;
}): number {
  return Math.ceil(Math.max(0, input.chromeMinPx, input.headerFloorPx ?? 0));
}

/** Full window floor: chrome + mins of currently open outer panes. */
export function workspaceWindowMinWidthPx(input: {
  chromeMinPx: number;
  filterOpen: boolean;
  focusOpen: boolean;
  filterMinPx: number;
  focusMinPx: number;
}): number {
  let total = Math.max(0, input.chromeMinPx);
  if (input.filterOpen) total += Math.max(0, input.filterMinPx);
  if (input.focusOpen) total += Math.max(0, input.focusMinPx);
  return Math.ceil(total);
}

/**
 * Which open outer panes to close so `windowPx` fits the remaining floor.
 * Filter closes before Focus.
 */
export function panesToAutoClose(input: {
  windowPx: number;
  chromeMinPx: number;
  filterOpen: boolean;
  focusOpen: boolean;
  filterMinPx: number;
  focusMinPx: number;
}): { closeFilter: boolean; closeFocus: boolean } {
  const windowPx = Math.max(0, input.windowPx);
  let need = workspaceWindowMinWidthPx(input);
  if (windowPx >= need) return { closeFilter: false, closeFocus: false };

  let closeFilter = false;
  let closeFocus = false;
  if (input.filterOpen && windowPx < need) {
    closeFilter = true;
    need -= Math.max(0, input.filterMinPx);
  }
  if (input.focusOpen && windowPx < need) {
    closeFocus = true;
  }
  return { closeFilter, closeFocus };
}
