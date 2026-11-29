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

/** Soft pad around a finite y-range (≈ uPlot's default auto padding). */
export function padMetricYRange(lo: number, hi: number): [number, number] {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) {
    const pad = Math.max(Math.abs(lo) * 0.1, 1);
    return [lo - pad, hi + pad];
  }
  const pad = (hi - lo) * 0.1;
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
