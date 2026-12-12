/** Where the extra-view trash sits so it stays inside the window. */

export interface PinBoxInput {
  /** Top of the slot the button is laid out in. */
  slotTop: number;
  /** Pane box the slot is anchored to (`right: 0`). */
  paneLeft: number;
  paneRight: number;
  viewportWidth: number;
  /** When set, `top` is shifted so the control also stays inside the window. */
  viewportHeight?: number;
  size: number;
}

export interface PinBox {
  top: number;
  left: number;
}

/**
 * Park a fixed-size control on the pane's right edge, and on the window's
 * right edge when the pane runs past the viewport. The control stays inside
 * the visible slice of the pane.
 */
export function pinBoxToVisibleEdge(input: PinBoxInput): PinBox {
  const size = Math.max(0, input.size);
  const viewW = Math.max(0, input.viewportWidth);
  const visibleLeft = Math.min(viewW, Math.max(0, input.paneLeft));
  const visibleRight = Math.max(visibleLeft, Math.min(viewW, input.paneRight));
  let left = visibleRight - size;
  if (left < visibleLeft) left = visibleLeft;
  if (left < 0) left = 0;
  const maxLeft = Math.max(0, viewW - size);
  if (left > maxLeft) left = maxLeft;
  let top = input.slotTop;
  if (input.viewportHeight != null) {
    const viewH = Math.max(0, input.viewportHeight);
    const maxTop = Math.max(0, viewH - size);
    if (top < 0) top = 0;
    if (top > maxTop) top = maxTop;
  }
  return { top, left };
}
