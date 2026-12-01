import { floorDataIdx } from './chartCursor';
import {
  buildValueDisplayModes,
  formatBusValueForDpt,
  type BusValueView,
  type ValueDisplayMode,
} from './dptValues';
import { enrichTelegramValueDisplay } from './telegramValueDisplay';

/**
 * Widen a metrics y-range so a held value from before the visible window is
 * included. uPlot's auto scale only sees samples whose x lies inside the
 * TimeBrush range; the forward-filled value that draws at the left edge can
 * sit on a column just before `minTime` and would otherwise clip off-scale.
 */
export function extendYRangeWithPriorHold(
  dataMin: number,
  dataMax: number,
  opts: {
    minTimeMs: number | null;
    timestampsMs: readonly number[];
    seriesValues: readonly (readonly (number | null | undefined)[])[];
    includeSeries?: (sIdx: number) => boolean;
  },
): [number, number] {
  let lo = Number.isFinite(dataMin) ? dataMin : Infinity;
  let hi = Number.isFinite(dataMax) ? dataMax : -Infinity;
  const { minTimeMs, timestampsMs, seriesValues, includeSeries } = opts;
  if (minTimeMs != null && timestampsMs.length > 0) {
    const idx = floorDataIdx(timestampsMs, minTimeMs);
    // Strictly before the left edge: in-window columns are already in dataMin/Max.
    if (idx >= 0 && timestampsMs[idx] < minTimeMs) {
      for (let sIdx = 0; sIdx < seriesValues.length; sIdx++) {
        if (includeSeries && !includeSeries(sIdx)) continue;
        const v = seriesValues[sIdx]?.[idx];
        if (v == null || !Number.isFinite(v)) continue;
        if (v < lo) lo = v;
        if (v > hi) hi = v;
      }
    }
  }
  if (!Number.isFinite(lo) && !Number.isFinite(hi)) return [dataMin, dataMax];
  if (!Number.isFinite(lo)) lo = hi;
  if (!Number.isFinite(hi)) hi = lo;
  return [lo, hi];
}

/**
 * Min/max of visible series over the TimeBrush window (plus the held value
 * just before the left edge). Used to zoom the y-scale tightly to what is
 * actually drawn in the plot.
 */
export function metricYRangeForVisibleWindow(opts: {
  minTimeMs: number | null;
  maxTimeMs: number | null;
  timestampsMs: readonly number[];
  seriesValues: readonly (readonly (number | null | undefined)[])[];
  includeSeries?: (sIdx: number) => boolean;
}): [number, number] | null {
  const { minTimeMs, maxTimeMs, timestampsMs, seriesValues, includeSeries } = opts;
  if (timestampsMs.length === 0 || seriesValues.length === 0) return null;

  let lo = Infinity;
  let hi = -Infinity;
  const consider = (v: number | null | undefined) => {
    if (v == null || !Number.isFinite(v)) return;
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  };

  // Binary-search the window bounds — brush-drag re-runs this every frame.
  let start = 0;
  if (minTimeMs != null) {
    const prior = floorDataIdx(timestampsMs, minTimeMs);
    if (prior >= 0 && timestampsMs[prior] < minTimeMs) {
      // Held step into the window from the telegram before the left edge.
      for (let sIdx = 0; sIdx < seriesValues.length; sIdx++) {
        if (includeSeries && !includeSeries(sIdx)) continue;
        consider(seriesValues[sIdx]?.[prior]);
      }
      start = prior + 1;
    } else if (prior >= 0) {
      start = prior;
    }
  }
  const end = maxTimeMs != null
    ? floorDataIdx(timestampsMs, maxTimeMs)
    : timestampsMs.length - 1;

  for (let i = start; i <= end; i++) {
    for (let sIdx = 0; sIdx < seriesValues.length; sIdx++) {
      if (includeSeries && !includeSeries(sIdx)) continue;
      consider(seriesValues[sIdx]?.[i]);
    }
  }

  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return null;
  return [lo, hi];
}

/**
 * Tight pad so the visible value span fills the plot height (max zoom), with
 * only a thin margin so lines are not flush against the plot edge.
 */
export function padMetricYRange(lo: number, hi: number): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) {
    const pad = Math.max(Math.abs(lo) * 0.02, 0.5);
    return [lo - pad, hi + pad];
  }
  const pad = (hi - lo) * 0.02;
  return [lo - pad, hi + pad];
}

/**
 * Fraction digits for the right-band y-guide: match the richest
 * `value_formatted` among plotted series (same precision as legend GAs).
 */
export function metricGuideFractionDigits(
  formattedValues: Iterable<string | null | undefined>,
  fallback = 2,
): number {
  let maxFrac = 0;
  let sawNumeric = false;
  for (const raw of formattedValues) {
    const f = (raw ?? '').trim().replace(',', '.');
    if (!/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(f)) continue;
    sawNumeric = true;
    const dot = f.indexOf('.');
    if (dot < 0) continue;
    const exp = /[eE]/.exec(f);
    const fracEnd = exp ? exp.index : f.length;
    maxFrac = Math.max(maxFrac, fracEnd - dot - 1);
  }
  return sawNumeric ? maxFrac : fallback;
}

/** Format a scale reading with the same decimal depth as legend decoded values. */
export function formatMetricGuideNumber(yVal: number, fractionDigits: number): string {
  if (!Number.isFinite(yVal)) return '';
  const digits = Math.max(0, Math.min(8, fractionDigits));
  if (digits === 0) return String(Math.round(yVal));
  return yVal.toFixed(digits);
}

/** Nearest plotted sample view to `yVal` (for hex/bin raw payload on the guide/scale). */
export function nearestMetricSampleView(
  yVal: number,
  series: readonly {
    data: readonly (number | null | undefined)[];
    views: readonly (BusValueView | null | undefined)[];
  }[],
): { view: BusValueView; value: number } | null {
  let best: { view: BusValueView; value: number } | null = null;
  let bestDist = Infinity;
  for (const s of series) {
    for (let i = 0; i < s.data.length; i++) {
      const v = s.data[i];
      if (v == null || !Number.isFinite(v)) continue;
      const view = s.views[i];
      if (view == null) continue;
      const dist = Math.abs(v - yVal);
      if (dist < bestDist) {
        bestDist = dist;
        best = { view, value: v };
      }
    }
  }
  return best;
}

export type MetricYSeries = {
  data: readonly (number | null | undefined)[];
  views: readonly (BusValueView | null | undefined)[];
};

/**
 * Bus view for a y-position in the legend facet. Hex/bin use the nearest
 * telegram sample (raw payload); decoded/decimal use a synthetic scale reading.
 */
export function resolveMetricYView(
  yVal: number,
  opts: {
    facet: ValueDisplayMode;
    unit?: string | null;
    formattedValues?: Iterable<string | null | undefined>;
    series?: readonly MetricYSeries[];
  },
): BusValueView | null {
  if (!Number.isFinite(yVal)) return null;
  if (opts.facet === 'hex' || opts.facet === 'bin') {
    return opts.series ? (nearestMetricSampleView(yVal, opts.series)?.view ?? null) : null;
  }
  const digits = metricGuideFractionDigits(opts.formattedValues ?? []);
  return {
    value_numeric: yVal,
    value_formatted: formatMetricGuideNumber(yVal, digits),
    unit: opts.unit ?? null,
  };
}

/**
 * Plain-text form of {@link resolveMetricYView} for tests / non-React callers.
 */
export function formatMetricYLabel(
  yVal: number,
  opts: {
    facet: ValueDisplayMode;
    unit?: string | null;
    dpt?: string | null;
    formattedValues?: Iterable<string | null | undefined>;
    series?: readonly MetricYSeries[];
  },
): string {
  const view = resolveMetricYView(yVal, opts);
  if (!view) return '';
  const enriched = enrichTelegramValueDisplay(view, opts.dpt);
  const modes = buildValueDisplayModes(enriched.value, enriched.dptKey, {
    allowDecoded: enriched.allowDecoded,
  });
  const active = modes.find(m => m.mode === opts.facet) ?? modes[0];
  if (!active) {
    const shown = formatBusValueForDpt(view, opts.dpt);
    return shown.unit ? `${shown.text} ${shown.unit}` : shown.text;
  }
  return active.unit ? `${active.label} ${active.unit}` : active.label;
}
