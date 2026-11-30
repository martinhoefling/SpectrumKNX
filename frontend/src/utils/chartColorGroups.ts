import {
  isSeriesHidden,
  setClearSeriesHiddenHook,
  setSeriesHidden,
} from './legendVisibility';

/**
 * Same-colour GAs in one chart: only one series is plotted by default.
 * Ctrl/Cmd-click can force additional siblings visible alongside it.
 */

/** Addresses the user Ctrl-enabled despite sharing a colour with another series. */
const colorGroupExtras = new Set<string>();

export function isColorGroupExtra(address: string): boolean {
  return colorGroupExtras.has(address);
}

export function clearColorGroupExtras(addresses?: Iterable<string>): void {
  if (!addresses) {
    colorGroupExtras.clear();
    return;
  }
  for (const a of addresses) colorGroupExtras.delete(a);
}

// When a target is deselected, drop its Ctrl-extra flag with the hide flag.
setClearSeriesHiddenHook((addresses) => clearColorGroupExtras(addresses));

/** Group chart addresses by paint colour (insertion order preserved). */
export function groupAddressesByColor(
  addresses: readonly string[],
  colorOf: (address: string) => string,
): Map<string, string[]> {
  const groups = new Map<string, string[]>();
  for (const address of addresses) {
    const color = colorOf(address);
    const list = groups.get(color);
    if (list) list.push(address);
    else groups.set(color, [address]);
  }
  return groups;
}

/**
 * Same-colour GAs in one chart: at most one primary visible (plus Ctrl extras).
 * An intentionally fully-hidden colour group stays hidden — enforce must not
 * revive a series. Returns whether any hide flag changed.
 */
export function enforceColorGroupVisibility(
  addresses: readonly string[],
  colorOf: (address: string) => string,
): boolean {
  let changed = false;
  for (const group of groupAddressesByColor(addresses, colorOf).values()) {
    if (group.length < 2) continue;

    const visible = group.filter((a) => !isSeriesHidden(a));
    // User hid every member of this colour — leave the group dark.
    if (visible.length === 0) continue;

    const primary =
      visible.find((a) => !colorGroupExtras.has(a))
      ?? visible[0]!;

    for (const address of group) {
      const shouldShow = address === primary || colorGroupExtras.has(address);
      const hidden = isSeriesHidden(address);
      if (shouldShow && hidden) {
        setSeriesHidden(address, false);
        changed = true;
      } else if (!shouldShow && !hidden) {
        setSeriesHidden(address, true);
        changed = true;
      }
    }
  }
  return changed;
}

export type ColorGroupClickResult = {
  /** Addresses whose visibility should be applied to the live chart. */
  visibility: Map<string, boolean>;
};

/**
 * Legend colour-dot click within one chart.
 * - Plain on hidden: make this the sole visible member of the colour group.
 * - Plain on visible: hide every GA of that colour (incl. Ctrl-extras).
 * - Ctrl/Cmd: toggle this series without changing siblings (extra member).
 */
export function colorGroupLegendClick(
  address: string,
  chartAddresses: readonly string[],
  colorOf: (address: string) => string,
  opts: { ctrlKey?: boolean; metaKey?: boolean },
): ColorGroupClickResult {
  const visibility = new Map<string, boolean>();
  const color = colorOf(address);
  const siblings = chartAddresses.filter((a) => colorOf(a) === color);
  const multi = siblings.length > 1;
  const modifier = !!(opts.ctrlKey || opts.metaKey);

  if (modifier && multi) {
    const nextShow = isSeriesHidden(address);
    if (nextShow) colorGroupExtras.add(address);
    else colorGroupExtras.delete(address);
    setSeriesHidden(address, !nextShow);
    visibility.set(address, nextShow);
    return { visibility };
  }

  if (multi && isSeriesHidden(address)) {
    // Switch primary to this address; drop extras on siblings.
    for (const sibling of siblings) {
      colorGroupExtras.delete(sibling);
      const show = sibling === address;
      if (isSeriesHidden(sibling) === show) {
        setSeriesHidden(sibling, !show);
      }
      visibility.set(sibling, show);
    }
    return { visibility };
  }

  if (multi && !isSeriesHidden(address)) {
    // Hide the whole colour group — every sibling, including Ctrl-extras.
    for (const sibling of siblings) {
      colorGroupExtras.delete(sibling);
      if (!isSeriesHidden(sibling)) setSeriesHidden(sibling, true);
      visibility.set(sibling, false);
    }
    return { visibility };
  }

  // Solo colour toggle.
  colorGroupExtras.delete(address);
  const nextShow = isSeriesHidden(address);
  setSeriesHidden(address, !nextShow);
  visibility.set(address, nextShow);
  return { visibility };
}
