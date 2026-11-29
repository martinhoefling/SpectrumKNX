// Palette for chart series lines (distinct, works on light and dark themes).
export const SERIES_COLORS = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#eab308', // yellow
  '#22c55e', // green
  '#a855f7', // purple
  '#f97316', // orange
  '#14b8a6', // teal
] as const;

const COLORS = SERIES_COLORS;

const assigned = new Map<string, string>();

/**
 * Stable color per group address (#197): assigned on first use and kept for
 * the session, so toggling target visibility never recolors other lines.
 */
export function seriesColor(address: string): string {
  let color = assigned.get(address);
  if (!color) {
    color = COLORS[assigned.size % COLORS.length];
    assigned.set(address, color);
  }
  return color;
}

/**
 * Paint colour for a chart series: Focus / filter swatch when set, otherwise
 * the stable per-address fallback above.
 */
export function chartSeriesColor(
  address: string,
  targetColors: Record<string, string> = {},
): string {
  return targetColors[address] || seriesColor(address);
}

/**
 * Soft wash of a `#rrggbb` series colour (default ~20% alpha) — used for binary
 * off / 0x00 bars so the lane stays tinted in the GA's legend colour.
 */
export function seriesColorWash(color: string, alphaHex = '33'): string {
  if (/^#[0-9a-fA-F]{6}$/.test(color)) return `${color}${alphaHex}`;
  if (/^#[0-9a-fA-F]{8}$/.test(color)) return `${color.slice(0, 7)}${alphaHex}`;
  return color;
}

/**
 * Per-chart colour map: Focus swatches win; uncoloured GAs get a palette colour
 * that is not already used in this chart when one is free (preferred stable
 * seriesColour if still available, else the first free palette entry).
 */
export function allocateChartSeriesColors(
  addresses: readonly string[],
  targetColors: Record<string, string> = {},
): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();

  for (const address of addresses) {
    const focus = targetColors[address];
    if (!focus) continue;
    out[address] = focus;
    used.add(focus);
  }

  for (const address of addresses) {
    if (out[address]) continue;
    const preferred = seriesColor(address);
    if (!used.has(preferred)) {
      out[address] = preferred;
      used.add(preferred);
      continue;
    }
    const free = COLORS.find((c) => !used.has(c));
    const color = free ?? preferred;
    out[address] = color;
    used.add(color);
  }

  return out;
}
