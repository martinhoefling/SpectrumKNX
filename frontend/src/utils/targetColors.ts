import { useSyncExternalStore } from 'react';
import { getPref, setPref } from './prefs';
import {
  getLastPaletteColorIndex,
  MARK_COLOR_PALETTE,
  rememberPaletteColorIndex,
} from './markColors';

// Colours the user gives to group addresses and devices in the side panel, so
// their address cells can be told apart in the list while several are filtered (#509).
//
// Module scope mirrored to the stored preferences: the filter panel sets a
// colour and the telegram table reads it, in the Group Monitor and in History
// Search alike, without the state being threaded through both.
//
// Empty swatches reuse the app-wide last palette colour (shared with the
// telegram-table row rail and Focus list swatches).

/** Same order as MARK_COLOR_PALETTE — one palette for every SpectrumKNX swatch. */
export const TARGET_COLORS = MARK_COLOR_PALETTE;

const PREF = 'targetColors';

const load = (): Record<string, string> => {
  try {
    const parsed: unknown = JSON.parse(getPref(PREF) ?? '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return Object.fromEntries(
        Object.entries(parsed as Record<string, unknown>).filter(
          (entry): entry is [string, string] => (TARGET_COLORS as readonly unknown[]).includes(entry[1])
        )
      );
    }
  } catch {
    // Ignore a malformed stored value
  }
  return {};
};

let colors: Record<string, string> = load();
const listeners = new Set<() => void>();

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

const getSnapshot = () => colors;

const update = (next: Record<string, string>) => {
  colors = next;
  setPref(PREF, JSON.stringify(next));
  listeners.forEach(l => l());
};

/**
 * The colour a click on an address's swatch leads to: from none to the last
 * colour set anywhere in the app (or the first free among `inUse`), then on
 * through the palette (wrapping). Clearing is Ctrl/Cmd only — a plain click
 * never returns to none.
 */
export function nextTargetColor(
  current: Record<string, string>,
  address: string,
  inUse: readonly string[] = Object.keys(current),
  preferredWhenUnset?: string | null,
): string {
  const own = current[address];
  if (!own) {
    const preferred = preferredWhenUnset
      ?? (() => {
        const idx = getLastPaletteColorIndex();
        return idx != null ? TARGET_COLORS[idx] : null;
      })();
    if (preferred && (TARGET_COLORS as readonly string[]).includes(preferred)) {
      return preferred;
    }
    const taken = new Set(inUse.filter(a => a !== address).map(a => current[a]));
    return TARGET_COLORS.find(c => !taken.has(c)) ?? TARGET_COLORS[0];
  }
  const at = TARGET_COLORS.indexOf(own as (typeof TARGET_COLORS)[number]);
  const idx = at < 0 ? 0 : (at + 1) % TARGET_COLORS.length;
  return TARGET_COLORS[idx];
}

/** Removes the colours of these addresses in one update. Other addresses stay. */
export function clearTargetColors(addresses: readonly string[]): void {
  if (addresses.length === 0) return;
  const drop = new Set(addresses);
  let changed = false;
  const next: Record<string, string> = {};
  for (const [address, color] of Object.entries(colors)) {
    if (drop.has(address)) changed = true;
    else next[address] = color;
  }
  if (changed) update(next);
}

/** Sets or, with null, removes the colour of a group address or device. */
export function setTargetColor(address: string, color: string | null): void {
  assignTargetColors([address], color);
}

/** Sets or clears the colour of many addresses in one update (branch swatch). */
export function assignTargetColors(addresses: readonly string[], color: string | null): void {
  if (addresses.length === 0) return;
  const next = { ...colors };
  let changed = false;
  for (const address of addresses) {
    if (color === null) {
      if (address in next) {
        delete next[address];
        changed = true;
      }
    } else if (next[address] !== color) {
      next[address] = color;
      changed = true;
    }
  }
  if (color != null) {
    const at = TARGET_COLORS.indexOf(color as (typeof TARGET_COLORS)[number]);
    if (at >= 0) rememberPaletteColorIndex(at);
  }
  if (changed) update(next);
}

/** The colours by group address; re-renders the caller when one changes. */
export function useTargetColors(): Record<string, string> {
  return useSyncExternalStore(subscribe, getSnapshot);
}

/** Test helper: forget every colour. */
export const resetTargetColors = () => update({});
