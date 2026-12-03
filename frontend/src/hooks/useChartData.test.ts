import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import { resetChartDataEnvelopeSticky, useChartData } from './useChartData';
import type { Telegram } from './useWebSocket';
import { MAX_CHART_COLUMNS } from '../utils/chartPlotWindow';

beforeEach(() => {
  resetChartDataEnvelopeSticky();
});

const base: Telegram = {
  timestamp: '2026-07-16T10:00:00.000Z',
  source_address: '1.1.1',
  target_address: '1/1/1',
  telegram_type: 'GroupValueWrite',
  dpt: null, dpt_main: null, dpt_sub: null, dpt_name: null,
  value_numeric: null, value_json: null, raw_data: null,
};

const at = (s: number, o: Partial<Telegram>): Telegram => ({
  ...base,
  timestamp: `2026-07-16T10:00:${String(s).padStart(2, '0')}.000Z`,
  ...o,
});

describe('useChartData — DPT backfill / duplicate graphs (#206)', () => {
  test('a GA decoded after import collapses to one bucket, dropping pre-import raw rows', () => {
    const telegrams = [
      // pre-import: no DPT, raw numeric payload
      at(1, { target_address: '1/1/1', value_json: 100 }),
      at(2, { target_address: '1/1/1', value_json: 101 }),
      // post-import: decoded °C
      at(3, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(4, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    expect(result.current.buckets.map(b => b.unit)).toEqual(['°C']);
  });

  test('a GA that is never decoded still plots in the unknown bucket', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', value_json: 100 }),
      at(2, { target_address: '1/1/1', value_json: 101 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    expect(result.current.buckets).toHaveLength(1);
    expect(result.current.buckets[0].unit).toBe('unknown');
  });
});

describe('useChartData — addressToUnit (#349 chart lock)', () => {
  test('maps every plotted GA to its bucket unit', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(2, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
      at(3, { target_address: '1/1/3', dpt_main: 1, value_json: true }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2', '1/1/3']));
    expect(result.current.addressToUnit).toEqual({
      '1/1/1': '°C', '1/1/2': '°C', '1/1/3': 'binary',
    });
  });

  test('is empty when nothing is selected', () => {
    const { result } = renderHook(() => useChartData([], []));
    expect(result.current.addressToUnit).toEqual({});
  });
});

describe('useChartData — datatype override for untyped GAs (#315)', () => {
  test('untyped raw-byte telegrams with no chosen datatype land in the events bucket (#341)', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', value_json: [0x0c, 0x1a] as unknown as Record<string, unknown> }),
      at(2, { target_address: '1/1/1', value_json: [0x0c, 0x1b] as unknown as Record<string, unknown> }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    // Unplottable as a numeric line, but not silently dropped either — shown
    // as discrete event dots instead (#341).
    expect(result.current.buckets).toHaveLength(1);
    expect(result.current.buckets[0].unit).toBe('events');
    expect(result.current.buckets[0].isEvents).toBe(true);
    const series = result.current.buckets[0]?.series[0];
    expect(series?.real).toEqual([true, true]);
    expect(series?.keys).toHaveLength(2);
    expect(series?.keys.every(k => typeof k === 'string')).toBe(true);
  });

  test('a chosen datatype decodes raw payloads and groups by its unit', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', value_json: [0x0c, 0x1a] as unknown as Record<string, unknown> }),
      at(2, { target_address: '1/1/1', value_json: [0x00, 0x00] as unknown as Record<string, unknown> }),
    ];
    // DPT 9 (2-byte float): 0x0C1A ≈ 21.0, 0x0000 = 0.
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1'], { '1/1/1': '9' }));
    const bucket = result.current.buckets[0];
    expect(bucket.unit).toBe('DPT 9');
    const series = bucket.series.find(s => s.address === '1/1/1')!;
    expect(series.data[0]).toBeCloseTo(21.0, 4);
    expect(series.data[series.data.length - 1]).toBeCloseTo(0, 6);
  });

  test('a percent datatype buckets under its unit', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', value_json: [0xff] as unknown as Record<string, unknown> }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1'], { '1/1/1': '5.001' }));
    expect(result.current.buckets[0].unit).toBe('%');
    expect(result.current.buckets[0].series[0].data[0]).toBeCloseTo(100, 6);
  });
});

describe('useChartData — DPT 2 as dual-bit binary', () => {
  test('decoded DPT2 lands in binary bucket with packed bits and bitWidth 2', () => {
    const telegrams = [
      at(1, {
        target_address: '1/1/1',
        dpt_main: 2,
        dpt_sub: 1,
        value_json: { control: false, value: 'on' } as unknown as Record<string, unknown>,
      }),
      at(2, {
        target_address: '1/1/1',
        dpt_main: 2,
        dpt_sub: 1,
        value_json: { control: true, value: 'on' } as unknown as Record<string, unknown>,
      }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    expect(result.current.buckets).toHaveLength(1);
    const bucket = result.current.buckets[0];
    expect(bucket.unit).toBe('binary');
    expect(bucket.isBinary).toBe(true);
    const series = bucket.series[0];
    expect(series.bitWidth).toBe(2);
    expect(series.data).toEqual([1, 3]);
  });
});

describe('useChartData — scenes bucket (DPT 17/18)', () => {
  test('scene control telegrams land in the Scenes bucket, not Metrics/unknown', () => {
    const telegrams = [
      at(1, {
        target_address: '1/1/1',
        dpt_main: 18,
        dpt_sub: 1,
        value_json: { scene_number: 3, learn: false } as unknown as Record<string, unknown>,
      }),
      at(2, {
        target_address: '1/1/1',
        dpt_main: 18,
        dpt_sub: 1,
        value_json: { scene_number: 3, learn: true } as unknown as Record<string, unknown>,
      }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    expect(result.current.buckets).toHaveLength(1);
    const bucket = result.current.buckets[0];
    expect(bucket.unit).toBe('scenes');
    expect(bucket.isScenes).toBe(true);
    expect(bucket.isEvents).toBe(false);
    expect(result.current.addressToUnit['1/1/1']).toBe('scenes');
    const series = bucket.series[0];
    expect(series.labels).toEqual(['3', '3']);
    expect(series.sceneLearn).toEqual([false, true]);
    expect(series.data).toEqual([3, 3]);
  });

  test('a crosshair zoom keeps the scene events inside that span', () => {
    const start = 1_700_000_000_000;
    const scene = (ms: number, n: number): Telegram => ({
      ...base,
      timestamp: new Date(start + ms).toISOString(),
      target_address: '1/1/1',
      dpt_main: 18,
      dpt_sub: 1,
      value_json: { scene_number: n, learn: false } as unknown as Record<string, unknown>,
    });
    const telegrams = [0, 10_000, 20_000, 30_000, 40_000, 100_000].map((ms, i) => scene(ms, i + 1));
    const zoomed = renderHook(() => useChartData(telegrams, ['1/1/1'], {}, {
      maxColumns: 3,
      view: [start + 15_000, start + 35_000],
    })).result.current.buckets[0];
    expect(zoomed.isScenes).toBe(true);
    expect(zoomed.timestamps).toContain(start + 20_000);
    expect(zoomed.timestamps).toContain(start + 30_000);
    expect(zoomed.timestamps).not.toContain(start);
    expect(zoomed.timestamps).not.toContain(start + 100_000);
    const shown = zoomed.series[0].labels?.filter((label): label is string => label != null);
    expect(shown).toEqual(expect.arrayContaining(['3', '4']));
  });
});

describe('useChartData — events bucket for unchartable DPTs (#341)', () => {
  test('text (DPT16) telegrams land in a shared events bucket with formatted labels', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 16, dpt_sub: 1, value_json: 'Hello', value_formatted: 'Hello' }),
      at(2, { target_address: '1/1/1', dpt_main: 16, dpt_sub: 1, value_json: 'World', value_formatted: 'World' }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    expect(result.current.buckets).toHaveLength(1);
    expect(result.current.buckets[0].unit).toBe('events');
    expect(result.current.addressToUnit['1/1/1']).toBe('events');
    const series = result.current.buckets[0].series[0];
    expect(series.labels).toEqual(['Hello', 'World']);
  });

  test('a crosshair zoom keeps the unchartable events inside that span', () => {
    const start = 1_700_000_000_000;
    const text = (ms: number, label: string): Telegram => ({
      ...base,
      timestamp: new Date(start + ms).toISOString(),
      target_address: '1/1/1',
      dpt_main: 16,
      dpt_sub: 1,
      value_json: label,
      value_formatted: label,
    });
    const telegrams = [0, 10_000, 20_000, 30_000, 40_000, 100_000].map((ms, i) => text(ms, `e${i}`));
    const zoomed = renderHook(() => useChartData(telegrams, ['1/1/1'], {}, {
      maxColumns: 3,
      view: [start + 15_000, start + 35_000],
    })).result.current.buckets[0];
    expect(zoomed.isEvents).toBe(true);
    expect(zoomed.timestamps).toContain(start + 20_000);
    expect(zoomed.timestamps).toContain(start + 30_000);
    expect(zoomed.timestamps).not.toContain(start);
    expect(zoomed.timestamps).not.toContain(start + 100_000);
  });

  test('binary and numeric GAs are not swept into the events bucket', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 1, value_json: true }),
      at(2, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(3, { target_address: '1/1/3', dpt_main: 16, dpt_sub: 1, value_json: 'Alarm', value_formatted: 'Alarm' }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2', '1/1/3']));
    expect(result.current.addressToUnit).toEqual({
      '1/1/1': 'binary', '1/1/2': '°C', '1/1/3': 'events',
    });
    const eventsBucket = result.current.buckets.find(b => b.unit === 'events')!;
    expect(eventsBucket.series.map(s => s.address)).toEqual(['1/1/3']);
  });

  test('an events-bucket series does not forward-fill between occurrences', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 16, dpt_sub: 1, value_json: 'A', value_formatted: 'A' }),
    ];
    // A second, unrelated GA extends maxTime — the lone event should not
    // "hold" a value across that appended column.
    const telegramsWithLaterOther = [
      ...telegrams,
      at(5, { target_address: '1/1/2', dpt_main: 1, value_json: true }),
    ];
    const { result } = renderHook(() => useChartData(telegramsWithLaterOther, ['1/1/1', '1/1/2']));
    const eventsSeries = result.current.buckets.find(b => b.unit === 'events')!.series[0];
    expect(eventsSeries.data).toEqual([1, null]);
  });
});

describe('useChartData — stable bucket order (#312)', () => {
  test('orders buckets by DPT regardless of which telegram is earliest', () => {
    // DPT 14 arrives first when swapped — charts still follow DPT main order
    // (5 → 9 → 14), not unit-name or arrival order.
    const early = [
      at(1, { target_address: '1/1/1', dpt_main: 5, dpt_sub: 1, unit: '%', value_numeric: 50 }),
      at(2, { target_address: '3/3/3', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
      at(3, { target_address: '2/2/2', dpt_main: 14, unit: 'W', value_numeric: 1200 }),
    ];
    const swapped = [
      at(1, { target_address: '2/2/2', dpt_main: 14, unit: 'W', value_numeric: 1200 }),
      at(2, { target_address: '3/3/3', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
      at(3, { target_address: '1/1/1', dpt_main: 5, dpt_sub: 1, unit: '%', value_numeric: 50 }),
    ];
    const targets = ['1/1/1', '2/2/2', '3/3/3'];

    const a = renderHook(() => useChartData(early, targets)).result.current.buckets.map(b => b.unit);
    const b = renderHook(() => useChartData(swapped, targets)).result.current.buckets.map(b => b.unit);

    expect(a).toEqual(['%', '°C', 'W']);
    expect(b).toEqual(['%', '°C', 'W']);
  });

  test('binary (DPT 1) precedes metrics; events stay last', () => {
    const telegrams = [
      at(1, { target_address: '9/9/9', dpt_main: 16, dpt_sub: 0, value_json: [72, 105], value_numeric: null, unit: null }),
      at(2, { target_address: '2/2/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
      at(3, { target_address: '1/1/1', dpt_main: 1, value_numeric: 1 }),
    ];
    const units = renderHook(() =>
      useChartData(telegrams, ['1/1/1', '2/2/2', '9/9/9']),
    ).result.current.buckets.map(b => b.unit);
    expect(units).toEqual(['binary', '°C', 'events']);
  });
});

describe('useChartData — extend last segment to newest telegram (#208)', () => {
  test("a binary series' held state extends to the newest telegram of another GA", () => {
    const telegrams = [
      // Binary GA: switched ON at t=1, then no further telegrams.
      at(1, { target_address: '1/1/1', dpt_main: 1, value_numeric: 1 }),
      // A different numeric GA keeps reporting until t=5 (the newest telegram).
      at(3, { target_address: '2/2/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(5, { target_address: '2/2/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '2/2/2']));
    const maxTime = result.current.maxTime!;

    const binary = result.current.buckets.find(b => b.isBinary)!;
    // The binary bucket's timeline now reaches the newest telegram (t=5)...
    expect(binary.timestamps[binary.timestamps.length - 1]).toBe(maxTime);
    // ...and the ON state (1) is carried all the way to that right edge.
    const series = binary.series.find(s => s.address === '1/1/1')!;
    expect(series.data[series.data.length - 1]).toBe(1);
  });

  test('marks each real telegram column so cyclic same-value repeats are dotted (#195)', () => {
    const telegrams = [
      // A cyclic "alive" GA sending the same value 1 three times.
      at(1, { target_address: '1/1/1', dpt_main: 1, dpt_sub: 11, value_numeric: 1 }),
      at(3, { target_address: '1/1/1', dpt_main: 1, dpt_sub: 11, value_numeric: 1 }),
      at(5, { target_address: '1/1/1', dpt_main: 1, dpt_sub: 11, value_numeric: 1 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    const series = result.current.buckets[0].series[0];
    // Every telegram is a real receipt even though the value never changes.
    expect(series.real).toEqual([true, true, true]);
    expect(series.data).toEqual([1, 1, 1]);
  });

  test('forward-filled columns from another GA are not marked real (#195)', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      // A second GA in the same bucket adds a timestamp column at t=3; GA 1/1/1
      // holds its value there (forward-fill) but did not receive a telegram.
      at(3, { target_address: '2/2/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 30 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '2/2/2']));
    const s1 = result.current.buckets[0].series.find(s => s.address === '1/1/1')!;
    // Column order is [t1, t3]; 1/1/1 is real only at t1.
    expect(s1.real).toEqual([true, false]);
    expect(s1.data).toEqual([20, 20]);
  });

  test('does not add spurious columns when a bucket already ends at the newest telegram', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(2, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    // Two telegrams → two timestamp columns; maxTime already present, no extra.
    expect(result.current.buckets[0].timestamps).toHaveLength(2);
  });
});

describe('useChartData — rows per group address', () => {
  test('a buffer given newest first is plotted oldest first', () => {
    const telegrams = [
      at(5, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 23 }),
      at(3, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 30 }),
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2']));
    const bucket = result.current.buckets[0];
    expect(bucket.timestamps).toEqual([1, 3, 5].map(s => Date.parse(at(s, {}).timestamp)));
    // Series in order of their first telegram in time.
    expect(bucket.series.map(s => s.address)).toEqual(['1/1/1', '1/1/2']);
    expect(bucket.series[0].data).toEqual([21, 21, 23]);
    expect(bucket.series[0].real).toEqual([true, false, true]);
    expect(bucket.series[1].data).toEqual([null, 30, 30]);
    expect(bucket.series[1].real).toEqual([false, true, false]);
  });

  test('two telegrams of one GA at the same instant: one column, the first in the buffer counts', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 25 }),
      at(2, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    const series = result.current.buckets[0].series[0];
    expect(result.current.buckets[0].timestamps).toHaveLength(2);
    expect(series.data).toEqual([20, 21]);
  });

  test('a series is named after its first telegram, or its address', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', target_name: 'Living room', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(2, { target_address: '1/1/1', target_name: 'Renamed', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
      at(3, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 22 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2']));
    expect(result.current.buckets[0].series.map(s => s.name)).toEqual(['Living room', '1/1/2']);
  });

  test('event lanes are sorted by group address', () => {
    const text = (s: number, ga: string) => (
      at(s, { target_address: ga, dpt_main: 16, dpt_sub: 1, value_json: 'A' as unknown as Record<string, unknown>, value_formatted: 'A' })
    );
    const telegrams = [text(4, '1/1/1'), text(3, '1/1/3'), text(2, '1/1/2'), text(1, '1/1/3')];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2', '1/1/3']));
    const events = result.current.buckets.find(b => b.isEvents)!;
    expect(events.series.map(s => s.address)).toEqual(['1/1/1', '1/1/2', '1/1/3']);
    expect(events.series[2].data).toEqual([1, null, 1, null]);
  });

  test('telegrams of GAs that are not selected are left out', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      at(2, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/2']));
    expect(result.current.buckets[0].series.map(s => s.address)).toEqual(['1/1/2']);
    expect(result.current.minTime).toBe(result.current.maxTime);
  });

  test('several GAs sharing instants in one bucket each keep their own columns', () => {
    const temp = (s: number, ga: string, v: number) => (
      at(s, { target_address: ga, dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: v })
    );
    const telegrams = [
      temp(1, '1/1/1', 10), temp(1, '1/1/2', 20),
      temp(2, '1/1/2', 21), temp(2, '1/1/2', 99),
      temp(4, '1/1/1', 12), temp(4, '1/1/2', 22),
      temp(6, '1/1/3', 30),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2', '1/1/3']));
    const bucket = result.current.buckets[0];
    expect(bucket.timestamps).toEqual([1, 2, 4, 6].map(s => Date.parse(at(s, {}).timestamp)));
    expect(bucket.series.map(s => [s.address, s.data, s.real])).toEqual([
      ['1/1/1', [10, 10, 12, 12], [true, false, true, false]],
      ['1/1/2', [20, 21, 22, 22], [true, true, true, false]],
      ['1/1/3', [null, null, null, 30], [false, false, false, true]],
    ]);
  });

  test('an event label follows the datatype chosen for its GA', () => {
    // A text datatype shows its fixed width of the text, no datatype all of it.
    const long = 'ABCDEFGHIJKLMNOPQRST';
    const telegrams = [at(1, { target_address: '1/1/1', value_json: long as unknown as Record<string, unknown>, value_formatted: long })];
    const labelsWith = (overrides: Record<string, string>) => (
      renderHook(() => useChartData(telegrams, ['1/1/1'], overrides)).result.current
        .buckets.find(b => b.isEvents)?.series[0].labels
    );
    const plain = labelsWith({});
    // The same telegrams again, with and then without a datatype: each label is its own.
    const typed = labelsWith({ '1/1/1': '16.001' });
    expect(plain).toEqual([long]);
    expect(typed).toEqual([long.slice(0, 14)]);
    expect(labelsWith({})).toEqual(plain);
    expect(labelsWith({ '1/1/1': '16.001' })).toEqual(typed);
  });

  test('a telegram whose time does not parse is not plotted', () => {
    const telegrams = [
      at(1, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 20 }),
      { ...at(2, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 50 }), timestamp: 'garbage' },
      { ...at(2, { target_address: '1/1/2', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 60 }), timestamp: 'garbage' },
      at(3, { target_address: '1/1/1', dpt_main: 9, dpt_sub: 1, unit: '°C', value_numeric: 21 }),
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1', '1/1/2']));
    const bucket = result.current.buckets[0];
    expect(bucket.timestamps).toEqual([1, 3].map(s => Date.parse(at(s, {}).timestamp)));
    expect(bucket.series.map(s => [s.address, s.data])).toEqual([['1/1/1', [20, 21]]]);
    expect(result.current.minTime).toBe(bucket.timestamps[0]);
    expect(result.current.maxTime).toBe(bucket.timestamps[1]);
  });
});

describe('useChartData — column cap for large buffers', () => {
  test('thins shared timestamps when maxColumns is small', () => {
    const telegrams = Array.from({ length: 200 }, (_, i) =>
      at(i % 60, {
        timestamp: new Date(1_700_000_000_000 + i * 1000).toISOString(),
        target_address: '1/1/1',
        dpt_main: 9,
        dpt_sub: 1,
        unit: '°C',
        value_numeric: i,
      }),
    );
    const { result } = renderHook(() =>
      useChartData(telegrams, ['1/1/1'], {}, { maxColumns: 21 }),
    );
    const ts = result.current.buckets[0]?.timestamps ?? [];
    expect(ts.length).toBeLessThanOrEqual(21);
    expect(ts.length).toBeGreaterThan(2);
    expect(ts[0]).toBe(1_700_000_000_000);
    expect(ts[ts.length - 1]).toBe(1_700_000_000_000 + 199_000);
  });

  test('default cap is MAX_CHART_COLUMNS', () => {
    expect(MAX_CHART_COLUMNS).toBe(960);
  });

  test('a value between grid columns is kept, and a spike stays beside the window end', () => {
    const start = 1_700_000_000_000;
    const telegrams: Telegram[] = Array.from({ length: 100 }, (_, i) => ({
      ...base,
      timestamp: new Date(start + i * 1000).toISOString(),
      target_address: '1/1/1',
      dpt_main: 9,
      dpt_sub: 1,
      unit: '°C',
      value_numeric: i === 40 ? 80 : 1,
    }));
    telegrams.push({
      ...base,
      timestamp: new Date(start + 50 * 1000 + 400).toISOString(),
      target_address: '1/1/2',
      dpt_main: 9,
      dpt_sub: 1,
      unit: '°C',
      value_numeric: 42,
    });
    const { result } = renderHook(() =>
      useChartData(telegrams, ['1/1/1', '1/1/2'], {}, { maxColumns: 21 }),
    );
    const bucket = result.current.buckets[0];
    expect(bucket.timestamps.length).toBeLessThanOrEqual(21);
    expect(bucket.timestamps[0]).toBe(start);
    expect(bucket.timestamps[bucket.timestamps.length - 1]).toBe(start + 99 * 1000);
    const steady = bucket.series.find(s => s.address === '1/1/1')!;
    const spikeAt = steady.data.indexOf(80);
    expect(spikeAt).toBeGreaterThanOrEqual(0);
    expect(steady.real[spikeAt]).toBe(true);
    expect(steady.data[steady.data.length - 1]).toBe(1);
    const between = bucket.series.find(s => s.address === '1/1/2')!;
    expect(between.data.some(v => v === 42)).toBe(true);
  });

  test('one binary pulse in a window stays; a shorter following pulse drops first', () => {
    const start = 1_700_000_000_000;
    const atMs = (ms: number, value: number, addr: string): Telegram => ({
      ...base,
      timestamp: new Date(start + ms).toISOString(),
      target_address: addr,
      dpt_main: 1,
      value_numeric: value,
    });
    // Two edges in one window: start, one extreme, end. Not both rises.
    const oneWindow = [
      atMs(0, 0, '1/1/1'),
      atMs(10_000, 1, '1/1/1'),
      atMs(11_000, 0, '1/1/1'),
      atMs(12_000, 1, '1/1/1'),
      atMs(13_000, 0, '1/1/1'),
      atMs(100_000, 0, '1/1/1'),
    ];
    const pulsed = renderHook(() =>
      useChartData(oneWindow, ['1/1/1'], {}, { maxColumns: 3 }),
    ).result.current.buckets[0];
    expect(pulsed.timestamps).toEqual([start, start + 10_000, start + 100_000]);
    expect(pulsed.series[0].data).toEqual([0, 1, 0]);
    expect(pulsed.timestamps.length).toBeLessThanOrEqual(3);

    // Same deviation: the longer hold keeps the only spare column.
    const competed = [
      atMs(0, 0, '1/1/1'),
      atMs(0, 0, '1/1/2'),
      atMs(10_000, 1, '1/1/1'),
      atMs(11_000, 1, '1/1/2'),
      atMs(12_000, 0, '1/1/2'),
      atMs(90_000, 0, '1/1/1'),
    ];
    const bucket = renderHook(() =>
      useChartData(competed, ['1/1/1', '1/1/2'], {}, { maxColumns: 3 }),
    ).result.current.buckets[0];
    expect(bucket.timestamps.length).toBeLessThanOrEqual(3);
    expect(bucket.timestamps).toContain(start + 10_000);
    expect(bucket.timestamps).not.toContain(start + 11_000);
    const longer = bucket.series.find(s => s.address === '1/1/1')!;
    const shorter = bucket.series.find(s => s.address === '1/1/2')!;
    expect(longer.data).toContain(1);
    expect(shorter.data.every(v => v !== 1)).toBe(true);
  });

  test('a short metrics zoom keeps local samples instead of drowning them in the buffer', () => {
    const start = 1_700_000_000_000;
    const telegrams = Array.from({ length: 200 }, (_, i) => ({
      ...base,
      timestamp: new Date(start + i * 1000).toISOString(),
      target_address: '1/1/1',
      dpt_main: 9,
      dpt_sub: 1,
      unit: '°C',
      value_numeric: i === 150 ? 99 : 20,
    }));
    const zoomed = renderHook(() => useChartData(telegrams, ['1/1/1'], {}, {
      maxColumns: 21,
      view: [start + 148_000, start + 152_000],
    })).result.current.buckets[0];
    expect(zoomed.timestamps.length).toBeLessThanOrEqual(21);
    expect(zoomed.timestamps).toContain(start + 150_000);
    const series = zoomed.series[0]!;
    expect(series.data).toContain(99);
    expect(zoomed.timestamps.every(t => t <= start + 152_000)).toBe(true);
  });

  test('sticky metric columns keep a prior step across a live append', () => {
    const start = 1_700_000_000_000;
    const metric = (ms: number, value: number): Telegram => ({
      ...base,
      timestamp: new Date(start + ms).toISOString(),
      target_address: '1/1/1',
      dpt_main: 9,
      dpt_sub: 1,
      unit: '°C',
      value_numeric: value,
    });
    const early = [
      metric(0, 1),
      metric(40_000, 10),
      metric(80_000, 10),
    ];
    const first = renderHook(() =>
      useChartData(early, ['1/1/1'], {}, { maxColumns: 5 }),
    ).result.current.buckets[0];
    expect(first.timestamps).toContain(start + 40_000);

    const grown = [...early, metric(120_000, 10)];
    const second = renderHook(() =>
      useChartData(grown, ['1/1/1'], {}, { maxColumns: 5 }),
    ).result.current.buckets[0];
    expect(second.timestamps).toContain(start + 40_000);
    expect(second.timestamps[second.timestamps.length - 1]).toBe(start + 120_000);
  });
});
