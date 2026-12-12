import { useMemo } from 'react';
import type { Telegram } from '../hooks/useWebSocket';
import { decodeRawDpt, rawDptUnit } from '../utils/rawDpt';
import { formatBusValueForDpt, type BusValueView } from '../utils/dptValues';
import { formatDpt, parseDptKey } from '../utils/knxSend';
import { compareKnxAddress } from '../utils/knxAddress';
import { telegramTimeMs } from '../utils/telegramTime';
import { anchorKey } from '../utils/anchorKey';
import { MAX_CHART_COLUMNS } from '../utils/chartPlotWindow';
import { envelopeColumnTimes, lastHitColumnTimes, type ColumnSample } from '../utils/chartColumnSample';
import { isBinaryLikeDpt, parseBinaryPlotValue } from '../utils/binaryPlot';
import { isSceneDpt, parseSceneControl } from '../utils/sceneControl';
import { chartPerfTime } from '../devChartPerf';

/** Bus fields needed to render click-cycle legend values. */
export type ChartValueView = BusValueView & { raw_data?: string | null };

function telegramView(t: Telegram): ChartValueView {
  return {
    value_formatted: t.value_formatted,
    value_numeric: t.value_numeric,
    value_json: t.value_json as BusValueView['value_json'],
    raw_hex: t.raw_hex,
    unit: t.unit,
    raw_data: t.raw_data,
  };
}

function seriesDpt(addr: string, t: Telegram, dptOverrides: Record<string, string>): string | undefined {
  return dptOverrides[addr] || formatDpt(t.dpt_main, t.dpt_sub) || t.dpt || undefined;
}

export interface ChartSeries {
  address: string;
  name: string;
  data: (number | null)[]; // y-values corresponding to the shared timestamps array
  /** Per-column flag: true where this series actually received a telegram (vs a
   * forward-filled hold). Drives the telegram dots (#195), so cyclic repeats of
   * the same value are visible instead of hidden inside a flat segment. */
  real: boolean[];
  /**
   * `anchorKey` of the telegram at this column when `real[i]` (else null).
   * Charts use this to paint marked-event dots independent of the Dots toggle.
   */
  keys: (string | null)[];
  /** Effective DPT for BusValueText in the legend / value band. */
  dpt?: string;
  /**
   * Bus value per column for click-cycle display. Metric/binary series are
   * forward-filled like `data`; events series stay sparse (null between hits).
   */
  views: (ChartValueView | null)[];
  /** Formatted value text per column, only for an "events" bucket (#341) —
   * unchartable telegrams (e.g. DPT16 text) have no numeric `data` to plot,
   * just a discrete occurrence with a label shown in the dot's tooltip/legend. */
  labels?: (string | null)[];
  /**
   * Scenes bucket only: learn/store bit per column (`true` = speichern,
   * `false` = abrufen). Null where there is no receipt.
   */
  sceneLearn?: (boolean | null)[];
  /**
   * Binary bucket: 1 = DPT1 bar; 2 = DPT2 with two half-height bars
   * (bit0 = value, bit1 = control) packed into `data`.
   */
  bitWidth?: 1 | 2;
}

export interface ChartBucket {
  unit: string;
  isBinary: boolean;
  /** GAs that never resolve to a number or boolean (e.g. text/complex DPTs)
   * are grouped here as discrete, unfilled event dots instead of a numeric
   * line or an always-empty series (#341). Mutually exclusive with isBinary. */
  isEvents: boolean;
  /** DPT 17/18 scene control — discrete scene number markers (#scenes). */
  isScenes: boolean;
  timestamps: number[]; // shared x-values (unix ms)
  series: ChartSeries[];
}

export interface ChartDataResult {
  buckets: ChartBucket[];
  minTime: number | null;
  maxTime: number | null;
  /** Each plotted GA's metric/unit bucket key, so callers can group selection
   * order by unit without redoing this classification (#349's chart lock). */
  addressToUnit: Record<string, string>;
}

interface ChartRow {
  t: Telegram;
  ts: number;
}

// The chart data is made again with every live telegram, from every plotted
// telegram in the buffer. The helpers below rely on the rows being in time
// order, so that each is one walk along them: no search per column, no set
// of times to sort.

function sortSeriesByGa<T extends { address: string }>(series: T[]): T[] {
  series.sort((a, b) => compareKnxAddress(a.address, b.address));
  return series;
}

/** `rows` (in time order) per group address, in order of first appearance. */
function rowsByAddress(rows: readonly ChartRow[]): Map<string, ChartRow[]> {
  const byAddress = new Map<string, ChartRow[]>();
  for (const row of rows) {
    const own = byAddress.get(row.t.target_address);
    if (own) own.push(row);
    else byAddress.set(row.t.target_address, [row]);
  }
  return byAddress;
}

/** Distinct times of `rows` in order, without the cap. */
function distinctTimes(rows: readonly ChartRow[]): number[] {
  const times: number[] = [];
  let last = NaN;
  for (const row of rows) {
    if (row.ts === last) continue;
    last = row.ts;
    times.push(last);
  }
  return times;
}

/**
 * Scene and event columns for the visible span. A crosshair zoom must keep
 * the occurrences inside that span; sampling the whole buffer would drop them.
 */
function discreteColumnTimes(
  groups: ReadonlyMap<string, ChartRow[]>,
  maxColumns: number,
  endTime: number,
  view: [number, number] | null,
): number[] {
  const lo = view?.[0] ?? -Infinity;
  const hi = view?.[1] ?? Infinity;
  const seriesTimes: number[][] = [];
  for (const own of groups.values()) {
    const times = distinctTimes(own);
    if (view == null) {
      if (times.length > 0) seriesTimes.push(times);
      continue;
    }
    const clipped: number[] = [];
    for (const t of times) if (t >= lo && t <= hi) clipped.push(t);
    if (clipped.length > 0) seriesTimes.push(clipped);
  }
  if (seriesTimes.length === 0) return [];
  const end = view ? Math.min(endTime, view[1]) : endTime;
  return lastHitColumnTimes(seriesTimes, maxColumns, end);
}

/**
 * Value at each column is the newest telegram at or before that time.
 * `real` is set only on an exact receipt, so a held column is not a dot.
 * Equal timestamps keep the first row (newer one after the stable time sort).
 */
function heldAtColumns(
  own: readonly ChartRow[],
  times: readonly number[],
  read: (t: Telegram) => number | null,
): { data: (number | null)[]; real: boolean[]; keys: (string | null)[]; views: (ChartValueView | null)[] } {
  const data: (number | null)[] = [];
  const real: boolean[] = [];
  const keys: (string | null)[] = [];
  const views: (ChartValueView | null)[] = [];
  let lastVal: number | null = null;
  let lastView: ChartValueView | null = null;
  let rowIdx = 0;
  const apply = (row: ChartRow) => {
    const val = read(row.t);
    if (val !== null) lastVal = val;
    lastView = telegramView(row.t);
  };
  for (const time of times) {
    while (rowIdx < own.length && own[rowIdx].ts < time) {
      apply(own[rowIdx]);
      const ts = own[rowIdx].ts;
      rowIdx++;
      while (rowIdx < own.length && own[rowIdx].ts === ts) rowIdx++;
    }
    let exact: ChartRow | undefined;
    if (rowIdx < own.length && own[rowIdx].ts === time) {
      exact = own[rowIdx];
      apply(exact);
      rowIdx++;
      while (rowIdx < own.length && own[rowIdx].ts === time) rowIdx++;
    }
    real.push(!!exact);
    keys.push(exact ? anchorKey(exact.t) : null);
    views.push(lastView);
    data.push(lastVal);
  }
  return { data, real, keys, views };
}

/** Newest numeric sample at each distinct time. The first row at a time wins. */
function samplePoints(own: readonly ChartRow[], read: (t: Telegram) => number | null): ColumnSample[] {
  const points: ColumnSample[] = [];
  for (const row of own) {
    const value = read(row.t);
    if (value === null) continue;
    if (points.length > 0 && points[points.length - 1].ts === row.ts) continue;
    points.push({ ts: row.ts, value });
  }
  return points;
}

/**
 * Per column of `times`, the telegram `own` has at that instant: the first
 * one where several share it, undefined where it has none. `own` is in time
 * order and all its times are among `times`.
 */
function telegramsAt(times: readonly number[], own: readonly ChartRow[]): (Telegram | undefined)[] {
  const at = new Array<Telegram | undefined>(times.length);
  let next = 0;
  for (let col = 0; col < times.length; col++) {
    const time = times[col];
    while (next < own.length && own[next].ts < time) next++;
    at[col] = next < own.length && own[next].ts === time ? own[next].t : undefined;
  }
  return at;
}

// The label of an event telegram, kept with the datatype it was made for: a
// telegram's text does not change, and formatting it is the costly part of an
// events lane.
const eventLabels = new WeakMap<Telegram, { key: string; label: string | null }>();

function eventLabel(t: Telegram, override: string | undefined): string | null {
  const key = override || formatDpt(t.dpt_main, t.dpt_sub);
  const known = eventLabels.get(t);
  if (known && known.key === key) return known.label;
  const shown = formatBusValueForDpt(t, key);
  let label: string | null = null;
  if (shown.text && shown.text !== '—') {
    // Fixed-width text DPTs pad the bus field; a chart label keeps the text.
    const text = shown.text.trimEnd();
    if (text) label = shown.unit ? `${text} ${shown.unit}` : text;
  }
  eventLabels.set(t, { key, label });
  return label;
}

export type UseChartDataOptions = {
  /** Cap shared x-columns per bucket (default {@link MAX_CHART_COLUMNS}). */
  maxColumns?: number;
  /**
   * Visible time span. Metric/binary envelopes and scene/event columns are
   * sampled inside it, so a short zoom still keeps local hits. Null keeps the
   * full buffer.
   */
  view?: [number, number] | null;
};

/** Survives Visualizer unmount so returning to the charts skips the matrix walk. */
const chartDataCache: {
  current: {
    telegrams: Telegram[];
    selectedTargets: string[];
    dptOverrides: Record<string, string>;
    maxColumns: number;
    view0: number | null;
    view1: number | null;
    result: ChartDataResult;
  } | null;
} = { current: null };

/**
 * Last metric/binary column times per bucket unit. Reused so live telegrams do
 * not reshuffle history inside the same view (false live-edge diagonals).
 */
const envelopeSticky: {
  current: {
    key: string;
    columns: Map<string, number[]>;
  } | null;
} = { current: null };

function envelopeStickyKey(
  selectedTargets: string[],
  maxColumns: number,
  view0: number | null,
  view1: number | null,
): string {
  return `${selectedTargets.join('\0')}|${maxColumns}|${view0 ?? ''}|${view1 ?? ''}`;
}

/** Test helper: drop sticky columns between cases that share the same view key. */
export function resetChartDataEnvelopeSticky(): void {
  envelopeSticky.current = null;
}

export function useChartData(
  telegrams: Telegram[],
  selectedTargets: string[],
  // Per-GA datatype chosen for group addresses with no DPT in the project, so
  // their raw payloads can be decoded and plotted (#315). Keyed by address.
  dptOverrides: Record<string, string> = {},
  options: UseChartDataOptions = {},
): ChartDataResult {
  const maxColumns = options.maxColumns ?? MAX_CHART_COLUMNS;
  const view = options.view ?? null;
  const view0 = view?.[0] ?? null;
  const view1 = view?.[1] ?? null;
  return useMemo(() => chartPerfTime('useChartData.build', () => {
    const cached = chartDataCache.current;
    if (
      cached
      && cached.telegrams === telegrams
      && cached.selectedTargets === selectedTargets
      && cached.dptOverrides === dptOverrides
      && cached.maxColumns === maxColumns
      && cached.view0 === view0
      && cached.view1 === view1
    ) {
      return cached.result;
    }
    const store = (result: ChartDataResult): ChartDataResult => {
      chartDataCache.current = { telegrams, selectedTargets, dptOverrides, maxColumns, view0, view1, result };
      return result;
    };
    if (selectedTargets.length === 0 || telegrams.length === 0) {
      envelopeSticky.current = null;
      return store({ buckets: [], minTime: null, maxTime: null, addressToUnit: {} });
    }

    const stickyKey = envelopeStickyKey(selectedTargets, maxColumns, view0, view1);
    if (!envelopeSticky.current || envelopeSticky.current.key !== stickyKey) {
      envelopeSticky.current = { key: stickyKey, columns: new Map() };
    }
    const stickyColumns = envelopeSticky.current.columns;

    // Decode an untyped GA's raw payload with its chosen datatype, if any.
    const overrideValue = (t: Telegram): number | null => {
      const key = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      if (!key || !Array.isArray(t.value_json)) return null;
      return decodeRawDpt(t.value_json as number[], key);
    };

    // A GA whose DPT is known from the project produces decoded telegrams
    // (dpt_main set). Telegrams received *before* a project import stay
    // undecoded (dpt_main null, only a raw payload), so plotting both puts the
    // same GA in an "unknown" bucket next to its real-unit bucket — two graphs
    // for one address (#206). Once a GA has any decoded telegram, ignore its
    // undecoded ones so it collapses to a single, correctly-scaled series.
    // This runs again with every live telegram, over the whole buffer: each
    // step below is a single pass, with set and map lookups instead of
    // searching the selection or the rows per telegram.
    const selected = new Set(selectedTargets);
    const decodedGas = new Set<string>();
    for (const t of telegrams) {
      if (t.dpt_main != null && t.target_address && selected.has(t.target_address)) {
        decodedGas.add(t.target_address);
      }
    }

    // 1. Filter out only relevant telegrams and parse timestamps
    const relevant: ChartRow[] = [];
    for (const t of telegrams) {
      if (!t.target_address || !selected.has(t.target_address)) continue;
      // Filter out reads/responses if they don't have a value (to keep plot clean), usually we plot values.
      // Easiest is to ensure value_numeric or value_json is != null
      if (t.value_numeric === null && t.value_json === null) continue;
      // Drop pre-import undecoded rows for GAs that are decoded elsewhere (#206).
      if (t.dpt_main == null && decodedGas.has(t.target_address)) continue;
      const ts = telegramTimeMs(t);
      // A time that did not parse is no point on the time axis.
      if (Number.isNaN(ts)) continue;
      relevant.push({ t, ts });
    }
    // Sort strictly by time ascending, important for uPlot's X-axis requirement
    relevant.sort((a, b) => a.ts - b.ts);

    if (relevant.length === 0) {
      return { buckets: [], minTime: null, maxTime: null, addressToUnit: {} };
    }

    const minTime = relevant[0].ts;
    const maxTime = relevant[relevant.length - 1].ts;

    // Scene GAs (DPT 17/18) get their own discrete chart — not Metrics/unknown
    // and not the generic events bucket.
    const sceneAddrs = new Set<string>();
    for (const { t } of relevant) {
      const overrideKey = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      if (isSceneDpt(t, overrideKey)) sceneAddrs.add(t.target_address);
    }

    // A GA whose telegrams never resolve to a number or boolean (e.g. DPT16
    // text, or a complex/unknown DPT with no chosen override) can't be
    // plotted as a line — it used to land in the 'unknown' bucket as an
    // always-empty series. Route those GAs into a dedicated "events" bucket
    // of discrete dots instead (#341).
    const binaryAddrs = new Set<string>();
    const decodableAddrs = new Set<string>();
    for (const { t } of relevant) {
      if (sceneAddrs.has(t.target_address)) continue;
      const overrideKey = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      if (isBinaryLikeDpt(t, overrideKey)) {
        binaryAddrs.add(t.target_address);
        continue;
      }
      let val = t.value_numeric;
      if (val === null && typeof t.value_json === 'number') val = t.value_json;
      else if (val === null && overrideKey) val = overrideValue(t);
      if (val !== null) decodableAddrs.add(t.target_address);
    }
    // Membership only; the event lanes are sorted by GA below.
    const eventAddrs = new Set<string>();
    for (const { t } of relevant) {
      const a = t.target_address;
      if (sceneAddrs.has(a) || binaryAddrs.has(a) || decodableAddrs.has(a)) continue;
      eventAddrs.add(a);
    }

    // 2. Group into physical units / buckets
    // We treat DPT1 (boolean/binary) as a special bucket called 'binary'
    const grouped = new Map<string, ChartRow[]>();
    const addressToUnit: Record<string, string> = {};

    for (const row of relevant) {
      const t = row.t;
      if (sceneAddrs.has(t.target_address)) continue; // built as the 'scenes' bucket below
      if (eventAddrs.has(t.target_address)) continue; // built as the shared 'events' bucket below

      const overrideKey = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      let bucketKey = t.unit || 'unknown';
      if (overrideKey) {
        // Group decoded-untyped GAs by their chosen unit (or the datatype key
        // when dimensionless) so they don't fall into the 'unknown' bucket (#315).
        bucketKey = rawDptUnit(overrideKey) || `DPT ${overrideKey}`;
      }
      if (binaryAddrs.has(t.target_address)) bucketKey = 'binary';

      let rows = grouped.get(bucketKey);
      if (!rows) {
        rows = [];
        grouped.set(bucketKey, rows);
      }
      rows.push(row);
      addressToUnit[t.target_address] = bucketKey;
    }

    // 3. For each bucket, build the aligned data matrix
    const buckets: ChartBucket[] = [];

    for (const [unit, rows] of grouped.entries()) {
      const isBinary = unit === 'binary';

      // All unique timestamps of this bucket, plus the newest telegram's:
      // Extend every series' last segment to the newest telegram across all
      // plotted GAs, so a state still held after its last telegram is drawn as
      // a visible segment out to the right edge instead of a zero-width sliver
      // (#208): the per-series forward-fill below carries the last value into
      // this appended column. Anchoring on the newest telegram rather than
      // wall-clock "now" keeps it correct for loaded history and needs no
      // ticking redraw. (The single newest series still ends at its own
      // telegram — advancing past it is left to the time-axis brush, #193.)
      // All unique targets within this bucket, each with its telegrams by time.
      // Columns are the window edges plus the largest min/max deviations, so a
      // value that falls between grid times still reaches the forward-fill and
      // a spike inside the window stays a point.
      const targetsInBucket = rowsByAddress(rows);
      const readByAddr = new Map<string, (t: Telegram) => number | null>();
      const samples: ColumnSample[][] = [];
      for (const [addr, own] of targetsInBucket) {
        const overrideKey = dptOverrides[addr];
        const read = (t: Telegram): number | null => {
          if (isBinary) {
            const parsed = parseBinaryPlotValue(t, t.dpt_main == null ? overrideKey : undefined);
            return parsed ? parsed.packed : null;
          }
          let val = t.value_numeric;
          if (val === null && typeof t.value_json === 'number') val = t.value_json;
          else if (val === null) val = overrideValue(t);
          return val === null ? null : Number(val);
        };
        readByAddr.set(addr, read);
        samples.push(samplePoints(own, read));
      }
      const viewSpan = view0 != null && view1 != null ? [view0, view1] as const : null;
      const timestamps = envelopeColumnTimes(
        samples,
        distinctTimes(rows),
        maxColumns,
        maxTime,
        { view: viewSpan, previous: stickyColumns.get(unit) ?? null },
      );
      stickyColumns.set(unit, timestamps);

      const series: ChartSeries[] = Array.from(targetsInBucket, ([addr, own]) => {
        // The friendly name
        const name = own[0].t.target_name || addr;
        const dpt = seriesDpt(addr, own[0].t, dptOverrides);
        const overrideKey = dptOverrides[addr];
        const bitWidth = isBinary
          ? (own.map(r => parseBinaryPlotValue(r.t, r.t.dpt_main == null ? overrideKey : undefined))
            .find(v => v != null)?.bitWidth ?? 1)
          : undefined;
        const held = heldAtColumns(own, timestamps, readByAddr.get(addr)!);
        return { address: addr, name, dpt, bitWidth, ...held };
      });
      sortSeriesByGa(series);

      buckets.push({
        unit,
        isBinary,
        isEvents: false,
        isScenes: false,
        timestamps,
        series
      });
    }

    // 3a. Scenes bucket: DPT 17/18 — discrete scene number + recall/store.
    if (sceneAddrs.size > 0) {
      const sceneRows = relevant.filter(r => sceneAddrs.has(r.t.target_address));
      const scenesByAddress = rowsByAddress(sceneRows);
      const timestamps = discreteColumnTimes(scenesByAddress, maxColumns, maxTime, view0 == null || view1 == null ? null : [view0, view1]);

      const series: ChartSeries[] = Array.from(sceneAddrs).map(addr => {
        const own = scenesByAddress.get(addr) ?? [];
        const name = own[0]?.t.target_name || addr;
        const dpt = own[0] ? seriesDpt(addr, own[0].t, dptOverrides) : dptOverrides[addr];
        const override = dptOverrides[addr];
        const real: boolean[] = [];
        const keys: (string | null)[] = [];
        const data: (number | null)[] = [];
        const labels: (string | null)[] = [];
        const sceneLearn: (boolean | null)[] = [];
        const views: (ChartValueView | null)[] = [];
        for (const match of telegramsAt(timestamps, own)) {
          real.push(!!match);
          keys.push(match ? anchorKey(match) : null);
          if (!match) {
            data.push(null);
            labels.push(null);
            sceneLearn.push(null);
            views.push(null);
            continue;
          }
          const parsed = parseSceneControl(match, match.dpt_main == null ? override : undefined);
          data.push(parsed ? parsed.scene : 1);
          labels.push(parsed ? String(parsed.scene) : null);
          sceneLearn.push(parsed ? parsed.learn : false);
          views.push(telegramView(match));
        }
        return { address: addr, name, data, real, keys, dpt, views, labels, sceneLearn };
      });
      sortSeriesByGa(series);

      buckets.push({
        unit: 'scenes',
        isBinary: false,
        isEvents: false,
        isScenes: true,
        timestamps,
        series,
      });
      sceneAddrs.forEach(a => { addressToUnit[a] = 'scenes'; });
    }

    // 3b. Events bucket (#341): one shared lane group for every unchartable
    // GA, dots only — no forward-fill, since each is a discrete occurrence
    // rather than a held state.
    if (eventAddrs.size > 0) {
      const eventRows = relevant.filter(r => eventAddrs.has(r.t.target_address));
      const eventsByAddress = rowsByAddress(eventRows);
      const timestamps = discreteColumnTimes(eventsByAddress, maxColumns, maxTime, view0 == null || view1 == null ? null : [view0, view1]);

      const series: ChartSeries[] = Array.from(eventAddrs).map(addr => {
        const own = eventsByAddress.get(addr) ?? [];
        const name = own[0]?.t.target_name || addr;
        const dpt = own[0] ? seriesDpt(addr, own[0].t, dptOverrides) : dptOverrides[addr];
        const real: boolean[] = [];
        const keys: (string | null)[] = [];
        const data: (number | null)[] = [];
        const labels: (string | null)[] = [];
        const views: (ChartValueView | null)[] = [];
        for (const match of telegramsAt(timestamps, own)) {
          real.push(!!match);
          keys.push(match ? anchorKey(match) : null);
          data.push(match ? 1 : null);
          labels.push(match ? eventLabel(match, dptOverrides[addr]) : null);
          views.push(match ? telegramView(match) : null);
        }
        return { address: addr, name, data, real, keys, dpt, views, labels };
      });
      sortSeriesByGa(series);

      buckets.push({
        unit: 'events',
        isBinary: false,
        isEvents: true,
        isScenes: false,
        timestamps,
        series,
      });
      eventAddrs.forEach(a => { addressToUnit[a] = 'events'; });
    }

    // Order charts by DPT (main.sub), not by unit label or arrival order —
    // otherwise "%" vs "°C" vs "W" jumped around whenever a new telegram
    // made a different metric the earliest one plotted (#312).
    buckets.sort((a, b) => compareBucketsByDpt(a, b));

    return store({ buckets, minTime, maxTime, addressToUnit });
  }), [telegrams, selectedTargets, dptOverrides, maxColumns, view0, view1]);
}

/** Sort key: DPT main, then sub; binary = 1; scenes ≈ 18; events last; unit as tie-break. */
function bucketDptRank(bucket: ChartBucket): [number, number, string] {
  if (bucket.isEvents) return [10_000, 0, bucket.unit];
  if (bucket.isScenes) return [18, 1, bucket.unit];
  if (bucket.isBinary) return [1, 0, bucket.unit];
  let main = 9_999;
  let sub = 9_999;
  for (const s of bucket.series) {
    const parsed = parseDptKey(s.dpt ?? null);
    if (!parsed) continue;
    const sSub = parsed.sub ?? 0;
    if (parsed.main < main || (parsed.main === main && sSub < sub)) {
      main = parsed.main;
      sub = sSub;
    }
  }
  return [main, sub, bucket.unit];
}

function compareBucketsByDpt(a: ChartBucket, b: ChartBucket): number {
  const [am, as, au] = bucketDptRank(a);
  const [bm, bs, bu] = bucketDptRank(b);
  if (am !== bm) return am - bm;
  if (as !== bs) return as - bs;
  return au.localeCompare(bu);
}
