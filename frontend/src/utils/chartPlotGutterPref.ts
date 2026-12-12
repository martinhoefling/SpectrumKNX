import { removePref } from './prefs';
import { readViewPref, viewPrefName, writeViewPref } from './visuViewScope';

/** Manual plot / legend-column width for a visualization view. */
const VIZ_PLOT_GUTTER_PREF = 'vizPlotGutter';

/** User-pinned gutter in px, or null to track open-chart GA names. */
export function readPlotGutterWant(viewId?: string): number | null {
  const raw = readViewPref(VIZ_PLOT_GUTTER_PREF, viewId);
  if (raw == null || raw === '') return null;
  const n = Number(raw);
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Remembers the plot-rule drag (and double-click fit) so list ↔ charts
 * remounts keep the same legend column when GAs are unchanged.
 */
export function writePlotGutterWant(viewId: string | undefined, px: number | null): void {
  if (px == null) {
    removePref(viewPrefName(VIZ_PLOT_GUTTER_PREF, viewId));
    return;
  }
  writeViewPref(VIZ_PLOT_GUTTER_PREF, viewId, String(Math.round(px)));
}
