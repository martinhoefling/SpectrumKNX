import {
  isSeriesHidden,
  setClearSeriesHiddenHook,
  setSeriesHidden,
} from './legendVisibility';

/**
 * Same-colour GAs in one chart plot / Untergruppe: only one series is plotted
 * by default. Ctrl/Cmd-click can force additional siblings visible alongside it.
 * Alt-click shows only the clicked GA and hides every other series in the plot.
 * Sibling detection and extras are scoped so other sections stay independent.
 */

/** Addresses the user Ctrl-enabled despite sharing a colour with another series. */
const colorGroupExtras = new Set<string>();

function extraKey(address: string, scope?: string): string {
  return scope ? `${scope}\0${address}` : address;
}

function addressFromExtraKey(key: string): string {
  const i = key.indexOf('\0');
  return i >= 0 ? key.slice(i + 1) : key;
}

export function isColorGroupExtra(address: string, scope?: string): boolean {
  return colorGroupExtras.has(extraKey(address, scope));
}

export function clearColorGroupExtras(addresses?: Iterable<string>): void {
  if (!addresses) {
    colorGroupExtras.clear();
    return;
  }
  const want = new Set(addresses);
  for (const key of [...colorGroupExtras]) {
    if (want.has(addressFromExtraKey(key))) colorGroupExtras.delete(key);
  }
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
 * Same-colour GAs in one plot: at most one primary visible (plus Ctrl extras).
 * An intentionally fully-hidden colour group stays hidden — enforce must not
 * revive a series. Returns whether any hide flag changed.
 */
export function enforceColorGroupVisibility(
  addresses: readonly string[],
  colorOf: (address: string) => string,
  scope?: string,
): boolean {
  let changed = false;
  for (const group of groupAddressesByColor(addresses, colorOf).values()) {
    if (group.length < 2) continue;

    const visible = group.filter((a) => !isSeriesHidden(a, scope));
    // User hid every member of this colour — leave the group dark.
    if (visible.length === 0) continue;

    const primary =
      visible.find((a) => !colorGroupExtras.has(extraKey(a, scope)))
      ?? visible[0]!;

    for (const address of group) {
      const shouldShow = address === primary || colorGroupExtras.has(extraKey(address, scope));
      const hidden = isSeriesHidden(address, scope);
      if (shouldShow && hidden) {
        setSeriesHidden(address, false, scope);
        changed = true;
      } else if (!shouldShow && !hidden) {
        setSeriesHidden(address, true, scope);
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
 * Legend colour-dot click within one plot / Untergruppe.
 * - Plain on hidden: make this the sole visible member of the colour group.
 * - Plain on visible: hide every GA of that colour (incl. Ctrl-extras).
 * - Ctrl/Cmd: toggle this series without changing siblings (extra member).
 * - Alt: show only this GA; hide every other series in the plot (wins over Ctrl).
 */
export function colorGroupLegendClick(
  address: string,
  chartAddresses: readonly string[],
  colorOf: (address: string) => string,
  opts: { altKey?: boolean; ctrlKey?: boolean; metaKey?: boolean },
  scope?: string,
): ColorGroupClickResult {
  const visibility = new Map<string, boolean>();
  const color = colorOf(address);
  const siblings = chartAddresses.filter((a) => colorOf(a) === color);
  const multi = siblings.length > 1;

  if (opts.altKey) {
    for (const peer of chartAddresses) {
      colorGroupExtras.delete(extraKey(peer, scope));
      const show = peer === address;
      if (isSeriesHidden(peer, scope) === show) {
        setSeriesHidden(peer, !show, scope);
      }
      visibility.set(peer, show);
    }
    return { visibility };
  }

  const modifier = !!(opts.ctrlKey || opts.metaKey);

  if (modifier && multi) {
    const nextShow = isSeriesHidden(address, scope);
    const key = extraKey(address, scope);
    if (nextShow) colorGroupExtras.add(key);
    else colorGroupExtras.delete(key);
    setSeriesHidden(address, !nextShow, scope);
    visibility.set(address, nextShow);
    return { visibility };
  }

  if (multi && isSeriesHidden(address, scope)) {
    // Switch primary to this address; drop extras on siblings.
    for (const sibling of siblings) {
      colorGroupExtras.delete(extraKey(sibling, scope));
      const show = sibling === address;
      if (isSeriesHidden(sibling, scope) === show) {
        setSeriesHidden(sibling, !show, scope);
      }
      visibility.set(sibling, show);
    }
    return { visibility };
  }

  if (multi && !isSeriesHidden(address, scope)) {
    // Hide the whole colour group — every sibling, including Ctrl-extras.
    for (const sibling of siblings) {
      colorGroupExtras.delete(extraKey(sibling, scope));
      if (!isSeriesHidden(sibling, scope)) setSeriesHidden(sibling, true, scope);
      visibility.set(sibling, false);
    }
    return { visibility };
  }

  // Solo colour toggle.
  colorGroupExtras.delete(extraKey(address, scope));
  const nextShow = isSeriesHidden(address, scope);
  setSeriesHidden(address, !nextShow, scope);
  visibility.set(address, nextShow);
  return { visibility };
}
