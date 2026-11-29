import { useMemo } from 'react';
import type { Telegram } from '../hooks/useWebSocket';
import { decodeRawDpt, rawDptUnit } from '../utils/rawDpt';
import { formatBusValueForDpt, type BusValueView } from '../utils/dptValues';
import { formatDpt } from '../utils/knxSend';
import { telegramTimeMs } from '../utils/telegramTime';
import { anchorKey } from '../utils/anchorKey';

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
}

export interface ChartBucket {
  unit: string;
  isBinary: boolean;
  /** GAs that never resolve to a number or boolean (e.g. text/complex DPTs)
   * are grouped here as discrete, unfilled event dots instead of a numeric
   * line or an always-empty series (#341). Mutually exclusive with isBinary. */
  isEvents: boolean;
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

/** The distinct times of `rows` (in time order), ending on `maxTime`. */
function columnTimes(rows: readonly ChartRow[], maxTime: number): number[] {
  const times: number[] = [];
  let last = NaN;
  for (const row of rows) {
    if (row.ts === last) continue;
    last = row.ts;
    times.push(last);
  }
  if (last !== maxTime) times.push(maxTime);
  return times;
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

export function useChartData(
  telegrams: Telegram[],
  selectedTargets: string[],
  // Per-GA datatype chosen for group addresses with no DPT in the project, so
  // their raw payloads can be decoded and plotted (#315). Keyed by address.
  dptOverrides: Record<string, string> = {},
): ChartDataResult {
  return useMemo(() => {
    if (selectedTargets.length === 0 || telegrams.length === 0) {
      return { buckets: [], minTime: null, maxTime: null, addressToUnit: {} };
    }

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

    // A GA whose telegrams never resolve to a number or boolean (e.g. DPT16
    // text, or a complex/unknown DPT with no chosen override) can't be
    // plotted as a line — it used to land in the 'unknown' bucket as an
    // always-empty series. Route those GAs into a dedicated "events" bucket
    // of discrete dots instead (#341).
    const binaryAddrs = new Set<string>();
    const decodableAddrs = new Set<string>();
    for (const { t } of relevant) {
      if (t.dpt_main === 1 || typeof t.value_json === 'boolean') {
        binaryAddrs.add(t.target_address);
        continue;
      }
      const overrideKey = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      let val = t.value_numeric;
      if (val === null && typeof t.value_json === 'number') val = t.value_json;
      else if (val === null && overrideKey) val = overrideValue(t);
      if (val !== null) decodableAddrs.add(t.target_address);
    }
    // In order of first appearance, which is the order of their lanes.
    const eventAddrs = new Set<string>();
    for (const { t } of relevant) {
      const a = t.target_address;
      if (!binaryAddrs.has(a) && !decodableAddrs.has(a)) eventAddrs.add(a);
    }

    // 2. Group into physical units / buckets
    // We treat DPT1 (boolean/binary) as a special bucket called 'binary'
    const grouped = new Map<string, ChartRow[]>();
    const addressToUnit: Record<string, string> = {};

    for (const row of relevant) {
      const t = row.t;
      if (eventAddrs.has(t.target_address)) continue; // built as the shared 'events' bucket below

      const overrideKey = t.dpt_main == null ? dptOverrides[t.target_address] : undefined;
      let bucketKey = t.unit || 'unknown';
      if (overrideKey) {
        // Group decoded-untyped GAs by their chosen unit (or the datatype key
        // when dimensionless) so they don't fall into the 'unknown' bucket (#315).
        bucketKey = rawDptUnit(overrideKey) || `DPT ${overrideKey}`;
      }
      if (t.dpt_main === 1) bucketKey = 'binary';
      // Also catch anything with a boolean value_json if type is unknown
      if (typeof t.value_json === 'boolean') bucketKey = 'binary';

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
      const timestamps = columnTimes(rows, maxTime);

      // All unique targets within this bucket, each with its telegrams by time
      const targetsInBucket = rowsByAddress(rows);

      const series: ChartSeries[] = Array.from(targetsInBucket, ([addr, own]) => {
        // The friendly name
        const name = own[0].t.target_name || addr;
        const dpt = seriesDpt(addr, own[0].t, dptOverrides);

        // Map timestamps to values
        let lastVal: number | null = null;
        let lastView: ChartValueView | null = null;
        const real: boolean[] = [];
        const keys: (string | null)[] = [];
        const views: (ChartValueView | null)[] = [];
        // The telegram for this exact target at each exact timestamp, if any
        const data = telegramsAt(timestamps, own).map(match => {
          real.push(!!match);
          keys.push(match ? anchorKey(match) : null);
          if (match) {
            let val = match.value_numeric;
            if (val === null && typeof match.value_json === 'boolean') {
              val = match.value_json ? 1 : 0;
            } else if (val === null && typeof match.value_json === 'number') {
              val = match.value_json;
            } else if (val === null) {
              // Untyped GA: decode the raw payload with the user-chosen DPT (#315).
              val = overrideValue(match);
            }
            if (val !== null) lastVal = Number(val);
            lastView = telegramView(match);
          }
          views.push(lastView);
          return lastVal;
        });

        return { address: addr, name, data, real, keys, dpt, views };
      });

      buckets.push({
        unit,
        isBinary,
        isEvents: false,
        timestamps,
        series
      });
    }

    // 3b. Events bucket (#341): one shared lane group for every unchartable
    // GA, dots only — no forward-fill, since each is a discrete occurrence
    // rather than a held state.
    if (eventAddrs.size > 0) {
      const eventRows = relevant.filter(r => eventAddrs.has(r.t.target_address));
      const timestamps = columnTimes(eventRows, maxTime);
      const eventsByAddress = rowsByAddress(eventRows);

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

      buckets.push({ unit: 'events', isBinary: false, isEvents: true, timestamps, series });
      eventAddrs.forEach(a => { addressToUnit[a] = 'events'; });
    }

    // Order buckets by metric (unit), not by which telegram arrived first. The
    // grouping Map above preserves insertion order, so without this the vertical
    // order of the charts flipped whenever a new telegram or history chunk made
    // a different metric the earliest one plotted (#312).
    buckets.sort((a, b) => a.unit.localeCompare(b.unit));

    return { buckets, minTime, maxTime, addressToUnit };
  }, [telegrams, selectedTargets, dptOverrides]);
}
