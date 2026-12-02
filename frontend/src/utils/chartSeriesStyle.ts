/** Default metric/binary series stroke in CSS px (uPlot `series.width`). */
export const CHART_SERIES_WIDTH_CSS = 1.25;
/** A GA with a set swatch colour — thicker than an ordinary line. */
export const CHART_SERIES_WIDTH_EMPHASIS_CSS = 2;
/** The legend row under the pointer. Thicker than a coloured line, drawn on top. */
export const CHART_SERIES_WIDTH_HOVER_CSS = 3.25;

/**
 * Event-dot radius in CSS px. A set swatch colour grows the dot.
 * Hover of an uncoloured GA does not.
 */
export function eventDotRadiusCss(hasColor: boolean, scenes: boolean): number {
  if (scenes) return hasColor ? 11 : 10;
  return hasColor ? 3 : 2.5;
}