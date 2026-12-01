/**
 * Per-telegram colour index for list rows — parallel to mark reasons.
 * Values are palette indices, or the special context colour (warning tint)
 * which is never remembered as the last chosen palette colour.
 *
 * The same palette (and last-set index) is shared with target / Focus swatches
 * via getLastPaletteColorIndex / rememberPaletteColorIndex.
 */

import { getPref, removePref, setPref } from './prefs';

/** Distinct on light and dark themes (same set the active-filter swatches used). */
export const MARK_COLOR_PALETTE = [
  '#3b82f6', // blue
  '#ef4444', // red
  '#eab308', // yellow
  '#22c55e', // green
  '#a855f7', // purple
  '#f97316', // orange
  '#14b8a6', // teal
] as const;

/** Sentinel stored in the colour map for a context-row mark colour. */
export const CONTEXT_MARK_COLOR = 'context' as const;

/**
 * Fixed context mark colour — deliberately outside MARK_COLOR_PALETTE so it
 * cannot be confused with a normal swatch choice (and is never "last chosen").
 */
export const CONTEXT_MARK_COLOR_HEX = '#a16207';

/** CSS value for the context mark colour (swatch + rail tint). */
export const CONTEXT_MARK_COLOR_CSS = CONTEXT_MARK_COLOR_HEX;

/**
 * Sentinel for the single last jumped-to telegram. Outside the palette, so a
 * swatch click never assigns it — only a jump does. The next plain click
 * replaces it with a normal palette colour.
 */
export const GOTO_MARK_COLOR = 'goto' as const;

/** Fixed jump colour — not in MARK_COLOR_PALETTE (and not the context tint). */
export const GOTO_MARK_COLOR_HEX = '#0ea5e9';

export const GOTO_MARK_COLOR_CSS = GOTO_MARK_COLOR_HEX;

export type MarkColorIndex = number;
export type MarkColorValue = MarkColorIndex | typeof CONTEXT_MARK_COLOR | typeof GOTO_MARK_COLOR;

/** Per-telegram colour (anchorKey → palette index or context). */
export type MarkColorIndexMap = Record<string, MarkColorValue>;

const LAST_PREF = 'lastPaletteColorIndex';

function loadLastPaletteColorIndex(): MarkColorIndex | null {
  const raw = getPref(LAST_PREF);
  if (raw == null) return null;
  const n = Number.parseInt(raw, 10);
  return Number.isInteger(n) && n >= 0 && n < MARK_COLOR_PALETTE.length ? n : null;
}

/** App-wide: last colour any SpectrumKNX swatch assigned (row / filter / Focus). */
let lastPaletteColorIndex: MarkColorIndex | null = loadLastPaletteColorIndex();

export function isValidMarkColorIndex(index: unknown): index is MarkColorIndex {
  return typeof index === 'number'
    && Number.isInteger(index)
    && index >= 0
    && index < MARK_COLOR_PALETTE.length;
}

export function isContextMarkColor(value: unknown): value is typeof CONTEXT_MARK_COLOR {
  return value === CONTEXT_MARK_COLOR;
}

export function isGotoMarkColor(value: unknown): value is typeof GOTO_MARK_COLOR {
  return value === GOTO_MARK_COLOR;
}

/** Last colour index set by any palette swatch in the app (or null). */
export function getLastPaletteColorIndex(): MarkColorIndex | null {
  return lastPaletteColorIndex;
}

/** Remember a colour assignment so the next empty swatch reuses it. */
export function rememberPaletteColorIndex(index: MarkColorIndex): void {
  if (!isValidMarkColorIndex(index)) return;
  if (lastPaletteColorIndex === index) return;
  lastPaletteColorIndex = index;
  setPref(LAST_PREF, String(index));
}

/** Test helper: forget the shared last colour. */
export function resetLastPaletteColorIndex(): void {
  lastPaletteColorIndex = null;
  removePref(LAST_PREF);
}

/** Resolve a stored value to a CSS colour, or undefined if unset/invalid. */
export function markColorFromIndex(index: MarkColorValue | null | undefined): string | undefined {
  if (isContextMarkColor(index)) return CONTEXT_MARK_COLOR_CSS;
  if (isGotoMarkColor(index)) return GOTO_MARK_COLOR_CSS;
  if (!isValidMarkColorIndex(index)) return undefined;
  return MARK_COLOR_PALETTE[index];
}

export function getMarkColorIndex(
  map: MarkColorIndexMap,
  key: string,
): MarkColorIndex | undefined {
  const index = map[key];
  return isValidMarkColorIndex(index) ? index : undefined;
}

/** Set or clear (`null`) the colour for `key` (palette index or context). */
export function setMarkColorIndex(
  map: MarkColorIndexMap,
  key: string,
  index: MarkColorValue | null,
): MarkColorIndexMap {
  if (index === null) {
    if (!(key in map)) return map;
    const next = { ...map };
    delete next[key];
    return next;
  }
  if (!isValidMarkColorIndex(index) && !isContextMarkColor(index) && !isGotoMarkColor(index)) return map;
  if (map[key] === index) return map;
  return { ...map, [key]: index };
}

/**
 * Rail-mark `key` and paint it with the jump colour, unless it is already
 * marked. An existing mark keeps its colour. A previous jump row loses its
 * rail mark when that colour was the jump colour. `null` means nothing changed.
 */
export function applyGotoMark(
  keys: readonly string[],
  colors: MarkColorIndexMap,
  key: string,
): { keys: string[]; colors: MarkColorIndexMap } | null {
  const already = keys.includes(key);
  const kept = keys.filter(k => k === key || !isGotoMarkColor(colors[k]));
  if (already) {
    let nextColors: MarkColorIndexMap | null = null;
    for (const [k, value] of Object.entries(colors)) {
      if (k === key || !isGotoMarkColor(value)) continue;
      nextColors ??= { ...colors };
      delete nextColors[k];
    }
    const colorsOut = nextColors ?? colors;
    if (kept.length === keys.length && colorsOut === colors) return null;
    return { keys: kept, colors: colorsOut };
  }
  return { keys: [...kept, key], colors: assignExclusiveGotoColor(colors, key) };
}

/**
 * Paint `key` with the jump colour and drop that sentinel from every other
 * row. Palette / context colours on other rows stay.
 */
export function assignExclusiveGotoColor(map: MarkColorIndexMap, key: string): MarkColorIndexMap {
  let next: MarkColorIndexMap | null = null;
  for (const [k, value] of Object.entries(map)) {
    if (k === key || !isGotoMarkColor(value)) continue;
    next ??= { ...map };
    delete next[k];
  }
  const base = next ?? map;
  if (base[key] === GOTO_MARK_COLOR) return base;
  return { ...base, [key]: GOTO_MARK_COLOR };
}

/**
 * Advance the colour of `key`: none/context → preferred / first free index;
 * an existing palette colour → the next palette entry (wrapping).
 * Clearing a colour is Ctrl/Cmd only — a plain click never goes to none.
 *
 * A context or jump colour counts as "unset" for cycling (next click takes the
 * last palette colour). `preferredWhenUnset` is the last colour the user set.
 * The jump colour is never produced here — only assignExclusiveGotoColor sets it.
 */
export function nextMarkColorIndex(
  map: MarkColorIndexMap,
  key: string,
  inUse: Iterable<string> = Object.keys(map),
  preferredWhenUnset?: MarkColorIndex | null,
): MarkColorIndex {
  const own = getMarkColorIndex(map, key);
  if (own === undefined) {
    if (isValidMarkColorIndex(preferredWhenUnset)) return preferredWhenUnset;
    const taken = new Set<MarkColorIndex>();
    for (const k of inUse) {
      if (k === key) continue;
      const idx = getMarkColorIndex(map, k);
      if (idx !== undefined) taken.add(idx);
    }
    for (let i = 0; i < MARK_COLOR_PALETTE.length; i++) {
      if (!taken.has(i)) return i;
    }
    return 0;
  }
  return (own + 1) % MARK_COLOR_PALETTE.length;
}

/** Cycle the colour index for `key` (none/context → palette → … → wrap). */
export function cycleMarkColorIndex(
  map: MarkColorIndexMap,
  key: string,
  inUse?: Iterable<string>,
  preferredWhenUnset?: MarkColorIndex | null,
): MarkColorIndexMap {
  return setMarkColorIndex(map, key, nextMarkColorIndex(map, key, inUse, preferredWhenUnset));
}

/** Drop every colour index. */
export function clearAllMarkColorIndices(map: MarkColorIndexMap): MarkColorIndexMap {
  return Object.keys(map).length === 0 ? map : {};
}
