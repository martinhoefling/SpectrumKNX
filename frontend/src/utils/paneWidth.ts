export const MIN_PANE_WIDTH = 220;
export const MAX_PANE_WIDTH = 720;
/** Default side-pane width before the first drag (and after double-click reset). */
export const DEFAULT_PANE_WIDTH_PX = 280;

/** Keeps a dragged pane width usable: never tiny, never more than 60% of the window. */
export const clampPaneWidth = (
  px: number,
  viewportWidth: number,
  minWidth: number = MIN_PANE_WIDTH,
): number =>
  Math.round(Math.max(minWidth, Math.min(px, MAX_PANE_WIDTH, viewportWidth * 0.6)));
