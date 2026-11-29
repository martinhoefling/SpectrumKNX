import { getPref, setPref } from './prefs';

/** Pref key: JSON array of pinned legend GA addresses (survives reload). */
const PREF_KEY = 'legendPinnedAddresses';

const pinned = new Set<string>();

function loadFromPref(): void {
  pinned.clear();
  try {
    const raw = getPref(PREF_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return;
    for (const a of parsed) {
      if (typeof a === 'string' && a) pinned.add(a);
    }
  } catch {
    // Corrupt pref — start empty.
  }
}

function persist(): void {
  setPref(PREF_KEY, JSON.stringify([...pinned]));
}

// Eager load so the first chart mount sees persisted pins.
loadFromPref();

export function isLegendPinned(address: string): boolean {
  return pinned.has(address);
}

export function listLegendPinned(): string[] {
  return [...pinned];
}

export function setLegendPinned(address: string, value: boolean): void {
  if (value) pinned.add(address);
  else pinned.delete(address);
  persist();
}

/** Toggle pin; returns the new pinned state. */
export function toggleLegendPinned(address: string): boolean {
  const next = !pinned.has(address);
  setLegendPinned(address, next);
  return next;
}

/** Drop pins for the given addresses (e.g. when a target is removed). */
export function clearLegendPinned(addresses: Iterable<string>): void {
  let changed = false;
  for (const a of addresses) {
    if (pinned.delete(a)) changed = true;
  }
  if (changed) persist();
}

/** Test helper: replace the in-memory set and rewrite the pref. */
export function resetLegendPinsForTests(addresses: readonly string[] = []): void {
  pinned.clear();
  for (const a of addresses) pinned.add(a);
  persist();
}
