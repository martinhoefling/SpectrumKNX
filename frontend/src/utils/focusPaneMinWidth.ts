/**
 * Minimum Focus-pane width from one list row: checkbox + widest address +
 * toggle strip + count badge, plus the row's own padding/gaps.
 */
export function focusPaneMinWidthPx(input: {
  checkboxPx: number;
  widestAddressPx: number;
  togglesPx: number;
  badgePx: number;
  /** Horizontal padding on the focus row. */
  rowPaddingInlinePx: number;
  /** Gap between checkbox and the address column. */
  rowGapPx: number;
  /** Gap between address, toggles and badge on the address line. */
  addressLineGapPx: number;
  /** Extra chrome (pane handle, scrollbar). */
  chromePx?: number;
}): number {
  const chrome = Math.max(0, input.chromePx ?? 0);
  const parts = [
    Math.max(0, input.rowPaddingInlinePx),
    Math.max(0, input.checkboxPx),
    Math.max(0, input.rowGapPx),
    Math.max(0, input.widestAddressPx),
    Math.max(0, input.addressLineGapPx),
    Math.max(0, input.togglesPx),
    Math.max(0, input.addressLineGapPx),
    Math.max(0, input.badgePx),
    chrome,
  ];
  return Math.ceil(parts.reduce((a, b) => a + b, 0));
}
