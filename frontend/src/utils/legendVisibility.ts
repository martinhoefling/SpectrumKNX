// Legend visibility per group address (#192): charts are torn down and
// recreated whenever new data arrives, so an Alt-click hide must live outside
// the uPlot instance (and outside React render state — it is set from uPlot
// event hooks). Kept for the session, like series colors.
//
// Optional `scope` isolates hide state per chart plot / Untergruppe.

const hidden = new Set<string>();

function hideKey(address: string, scope?: string): string {
  return scope ? `${scope}\0${address}` : address;
}

function addressFromKey(key: string): string {
  const i = key.indexOf('\0');
  return i >= 0 ? key.slice(i + 1) : key;
}

/**
 * Whether this series is hidden.
 * With `scope`: that plot / Untergruppe only.
 * Without: hidden in the unscoped store, or in any scoped plot (navigation).
 */
export function isSeriesHidden(address: string, scope?: string): boolean {
  if (scope !== undefined) return hidden.has(hideKey(address, scope));
  if (hidden.has(address)) return true;
  const suffix = `\0${address}`;
  for (const key of hidden) {
    if (key.endsWith(suffix)) return true;
  }
  return false;
}

export function setSeriesHidden(address: string, value: boolean, scope?: string): void {
  const key = hideKey(address, scope);
  if (value) hidden.add(key);
  else hidden.delete(key);
}

/**
 * Series of this card that are hidden here or in one of its grouped sections.
 * A hide in another chart does not count.
 */
export function hiddenAddressesInChart(addresses: readonly string[], chartKey: string): string[] {
  const prefix = `${chartKey}::`;
  const out: string[] = [];
  for (const address of addresses) {
    if (hidden.has(hideKey(address, chartKey))) {
      out.push(address);
      continue;
    }
    const suffix = `\0${address}`;
    for (const key of hidden) {
      if (key.endsWith(suffix) && key.startsWith(prefix)) {
        out.push(address);
        break;
      }
    }
  }
  return out;
}

/** Clear the hidden flag for the given addresses (every scope). Called when a
 * target is deselected so that reselecting it shows the series again (#205). */
export function clearSeriesHidden(addresses: Iterable<string>): void {
  const want = new Set(addresses);
  for (const key of [...hidden]) {
    if (want.has(addressFromKey(key))) hidden.delete(key);
  }
}
