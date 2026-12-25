/** Plot sheet sets `--viz-left-gutter-live` while the shared gutter is dragging. */
export function cssLiveGutter(fallbackPx: number): string {
  return `var(--viz-left-gutter-live, ${fallbackPx}px)`;
}

export function cssLiveGutterMinus(fallbackPx: number, minusPx: number): string {
  return `calc(${cssLiveGutter(fallbackPx)} - ${minusPx}px)`;
}