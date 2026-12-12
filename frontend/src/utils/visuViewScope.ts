// Per-visualization scoping for chart display prefs (M6). Charts are keyed by
// metric / group strings that repeat across visualization views, so fold state,
// card heights, hidden series and the Visualizer's display toggles must carry
// the view id. The fixed visualization keeps the legacy unscoped storage (its
// "migration"); any other view copies those values the first time it reads a
// pref it has never written.
import { FIXED_VISU_ID } from './monitorViews';
import { getPref, setPref } from './prefs';

/** Introduces a view id inside a scoped chart key. */
const KEY_START = '\u001f';
/** Ends the view id inside a scoped chart key. */
const KEY_SEP = '\u001e';

/** The legacy / fixed visualization stores unscoped. */
const isFixedView = (viewId: string | undefined): boolean => !viewId || viewId === FIXED_VISU_ID;

/**
 * Chart key carrying the view it belongs to. The fixed visualization (and a
 * missing view id) returns the key unchanged, so existing prefs and hide
 * state keep working.
 */
export function viewScopedKey(viewId: string | undefined, key: string): string {
  return isFixedView(viewId) ? key : `${KEY_START}${viewId}${KEY_SEP}${key}`;
}

/** Inverse of {@link viewScopedKey}; unscoped keys belong to the fixed visualization. */
export function splitViewScopedKey(key: string): { viewId: string; key: string } {
  if (key.charAt(0) === KEY_START) {
    const end = key.indexOf(KEY_SEP, 1);
    if (end > 0) return { viewId: key.slice(1, end), key: key.slice(end + 1) };
  }
  return { viewId: FIXED_VISU_ID, key };
}

/** Storage name of a pref for a view; the fixed visualization keeps the plain name. */
export function viewPrefName(base: string, viewId: string | undefined): string {
  return isFixedView(viewId) ? base : `${base}@${viewId}`;
}

/**
 * Reads a view's pref. A non-fixed view that has not stored it yet copies the
 * fixed visualization's value (copy-on-first-use) so a new visualization starts
 * looking like the one the user already set up, then evolves on its own.
 */
export function readViewPref(base: string, viewId: string | undefined): string | null {
  if (isFixedView(viewId)) return getPref(base);
  const name = viewPrefName(base, viewId);
  const own = getPref(name);
  if (own !== null) return own;
  const inherited = getPref(base);
  if (inherited !== null) setPref(name, inherited);
  return inherited;
}

export function writeViewPref(base: string, viewId: string | undefined, value: string): void {
  setPref(viewPrefName(base, viewId), value);
}
