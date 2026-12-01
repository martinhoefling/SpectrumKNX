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
/** Colour a legend swatch released. The line keeps it after the dot shrinks. */
const keptLineColor = new Map<string, string>();

/** Remember the colour a legend swatch just cleared, so the line does not jump. */
export function keepSeriesLineColor(address: string, color: string): void {
  keptLineColor.set(address, color);
}

/** Drop remembered line colours (tests). */
export function clearKeptSeriesLineColors(addresses?: Iterable<string>): void {
  if (!addresses) {
    keptLineColor.clear();
    return;
  }
  for (const address of addresses) keptLineColor.delete(address);
}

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
  return targetColors[address] || keptLineColor.get(address) || seriesColor(address);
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
 * Auto colour last given to a GA in one chart. It stays for the life of that
 * chart: another GA joining, leaving, or changing colour does not repaint it.
 */
const pinnedAutoColor = new Map<string, string>();

function scopeId(scope: string | undefined): string {
  return scope ?? '';
}

function pinKey(scope: string | undefined, address: string): string {
  return `${scopeId(scope)}\0${address}`;
}

/** Drop remembered auto colours (tests). */
export function clearPinnedChartSeriesColors(scope?: string): void {
  if (scope === undefined) {
    pinnedAutoColor.clear();
    return;
  }
  const prefix = `${scope}\0`;
  for (const key of [...pinnedAutoColor.keys()]) {
    if (key.startsWith(prefix)) pinnedAutoColor.delete(key);
  }
}

/**
 * Per-chart colour map: Focus swatches win; uncoloured GAs get a palette colour
 * that is not already used in this chart when one is free (preferred stable
 * seriesColour if still available, else the first free palette entry).
 * A colour assigned that way stays for the life of the chart, including when
 * another GA's swatch changes. `scope` keeps one chart's assignments apart.
 */
export function allocateChartSeriesColors(
  addresses: readonly string[],
  targetColors: Record<string, string> = {},
  scope?: string,
): Record<string, string> {
  const out: Record<string, string> = {};

  for (const address of addresses) {
    const focus = targetColors[address];
    if (focus) out[address] = focus;
  }

  for (const address of addresses) {
    if (out[address]) continue;
    const kept = keptLineColor.get(address);
    if (kept) out[address] = kept;
  }

  for (const address of addresses) {
    if (out[address]) continue;
    const pinned = pinnedAutoColor.get(pinKey(scope, address));
    if (!pinned) continue;
    out[address] = pinned;
  }

  const used = new Set<string>();
  for (const color of Object.values(out)) used.add(color);

  for (const address of addresses) {
    if (out[address]) continue;
    const preferred = seriesColor(address);
    const free = COLORS.find((c) => !used.has(c));
    const color = !used.has(preferred) ? preferred : (free ?? preferred);
    out[address] = color;
    used.add(color);
    pinnedAutoColor.set(pinKey(scope, address), color);
  }

  return out;
}
