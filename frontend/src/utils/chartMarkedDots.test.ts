import { renderHook } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { useChartData } from '../hooks/useChartData';
import type { Telegram } from '../hooks/useWebSocket';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from './anchorKey';
import type uPlot from 'uplot';
import {
  forEachMarkedPoint,
  markedDotColor,
  markedDotsFromTelegrams,
  mergeMarkedKeySet,
  paintMarkedDot,
  pickMarkedDot,
  unmarkedRealIndices,
  mergeMarkTimesByAddress,
  columnTimeMsAt,
  columnHidesNormalDot,
  syncMarkedHoverCursorPoints,
  MARKED_DOT_FALLBACK,
} from './chartMarkedDots';

describe('chartMarkedDots', () => {
  test('markedDotColor uses palette when set, else text-dim grey fallback', () => {
    expect(markedDotColor('k1', { k1: 0 })).toBe('#3b82f6');
    expect(markedDotColor('k2', {})).toBe(MARKED_DOT_FALLBACK);
    expect(markedDotColor('k3', undefined)).toBe(MARKED_DOT_FALLBACK);
    expect(MARKED_DOT_FALLBACK).toBe('#94a3b8');
  });

  test('paintMarkedDot uses the runtime uPlot pxRatio (not a type-only import)', () => {
    const calls: string[] = [];
    const ctx = {
      beginPath: () => calls.push('begin'),
      arc: () => calls.push('arc'),
      fill: () => calls.push('fill'),
      stroke: () => calls.push('stroke'),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 0,
    } as unknown as CanvasRenderingContext2D;
    expect(() => paintMarkedDot(ctx, 10, 20, MARKED_DOT_FALLBACK, 1)).not.toThrow();
    expect(calls).toEqual(['begin', 'arc', 'fill', 'stroke']);
  });

  test('forEachMarkedPoint visits only marked real keys', () => {
    const visited: Array<[number, number, string]> = [];
    forEachMarkedPoint(
      [
        ['a', null, 'b'],
        [null, 'c'],
      ],
      new Set(['a', 'c', 'z']),
      (s, i, key) => visited.push([s, i, key]),
    );
    expect(visited).toEqual([
      [0, 0, 'a'],
      [1, 1, 'c'],
    ]);
  });

  test('forEachMarkedPoint is a no-op without marks', () => {
    const visited: string[] = [];
    forEachMarkedPoint([['a']], undefined, (_s, _i, key) => visited.push(key));
    forEachMarkedPoint([['a']], new Set(), (_s, _i, key) => visited.push(key));
    expect(visited).toEqual([]);
  });

  test('markedDotsFromTelegrams includes colourless rail marks by key', () => {
    const a = makeTelegram({ target_address: '11/3/82', raw_hex: 'aa' });
    const b = makeTelegram({
      target_address: '11/3/82',
      raw_hex: 'bb',
      timestamp: '2024-01-01T10:00:01.000Z',
    });
    const other = makeTelegram({
      target_address: '1/1/1',
      raw_hex: 'cc',
      timestamp: '2024-01-01T10:00:02.000Z',
    });
    const specs = markedDotsFromTelegrams([a, b, other], [anchorKey(a), anchorKey(b)]);
    expect(specs).toEqual([
      { key: anchorKey(a), address: '11/3/82', timeMs: Date.parse(a.timestamp) },
      { key: anchorKey(b), address: '11/3/82', timeMs: Date.parse(b.timestamp) },
    ]);
  });

  test('unmarkedRealIndices drops the column a mark dot already covers', () => {
    const times = [1000, 2000, 3000, 4000];
    const xs = times.map(t => t / 1000);
    const markTimes = new Map<string, number[]>([['1/1/1', [2000]]]);
    expect(unmarkedRealIndices(
      '1/1/1',
      [true, true, false, true],
      ['a', 'b', null, 'c'],
      times,
      new Set(['b']),
      markTimes,
      undefined,
      xs,
    )).toEqual([0, 3]);
    // Same timestamp, different key in the matrix — mark dot still wins.
    expect(unmarkedRealIndices(
      '1/1/1',
      [true],
      ['other'],
      [5000],
      new Set(['marked-elsewhere']),
      new Map([['1/1/1', [5000]]]),
      [{ key: 'marked-elsewhere', address: '1/1/1', timeMs: 5000 }],
      [5],
    )).toEqual([]);
    expect(unmarkedRealIndices(
      '1/1/1', [true], ['a'], [1000], new Set(), new Map(),
    )).toEqual([0]);
  });

  test('columnHidesNormalDot matches markedDots by column index (events lane)', () => {
    const times = [2_000, 4_000];
    const xs = [2, 4];
    const dot = { key: 'marked', address: '1/1/1', timeMs: 4_000 };
    expect(columnHidesNormalDot(
      '1/1/1', 1, xs, times, 'other-key', new Set(), new Map(), [dot],
    )).toBe(true);
    expect(columnHidesNormalDot(
      '1/1/1', 0, xs, times, 'unmarked', new Set(), new Map(), [dot],
    )).toBe(false);
  });

  test('pickMarkedDot returns the mark under the pointer', () => {
    const dot = { key: 'k', address: '1/1/1', timeMs: 1_100_000 };
    const u = {
      data: [[1100], [4]],
      scales: { x: { min: 1000, max: 1200 } },
      valToPos: (val: number, scale: string) => (scale === 'x' ? val - 1000 : val * 10),
    } as unknown as uPlot;
    const series = new Map([['1/1/1', 0]]);
    expect(pickMarkedDot(u, 100, 40, [dot], series)).toBe(dot);
    expect(pickMarkedDot(u, 100, 80, [dot], series)).toBeNull();
  });

  test('columnTimeMsAt prefers bucket timestamps over float x-axis seconds', () => {
    const ts = [1_700_000_000_123];
    const xs = [1_700_000_000.123];
    expect(columnTimeMsAt(ts, xs, 0)).toBe(1_700_000_000_123);
    expect(columnTimeMsAt([], xs, 0)).toBe(Math.round(xs[0] * 1000));
  });

  test('mergeMarkTimesByAddress adds column times for marked keys in the matrix', () => {
    const times = [1000, 2000, 3000];
    const keys = [['a', 'marked-key', null]];
    const addrs = ['11/3/82'];
    const marked = new Set(['marked-key']);
    const m = mergeMarkTimesByAddress(undefined, times, keys, addrs, marked);
    expect(m.get('11/3/82')).toEqual([2000]);
    expect(unmarkedRealIndices(
      '11/3/82',
      [true, true, false],
      ['a', 'marked-key', null],
      times,
      marked,
      m,
    )).toEqual([0]);
  });

  test('events bucket: marked occurrence drops from unmarkedRealIndices', () => {
    const telegrams: Telegram[] = [
      {
        timestamp: '2026-07-16T10:00:01.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        telegram_type: 'GroupValueWrite',
        dpt: null, dpt_main: 16, dpt_sub: 1, dpt_name: null,
        value_numeric: null, value_json: 'A', value_formatted: 'A', raw_data: null, raw_hex: 'aa',
      },
      {
        timestamp: '2026-07-16T10:00:02.000Z',
        source_address: '1.1.1',
        target_address: '1/1/1',
        telegram_type: 'GroupValueWrite',
        dpt: null, dpt_main: 16, dpt_sub: 1, dpt_name: null,
        value_numeric: null, value_json: 'B', value_formatted: 'B', raw_data: null, raw_hex: 'bb',
      },
    ];
    const { result } = renderHook(() => useChartData(telegrams, ['1/1/1']));
    const bucket = result.current.buckets.find(b => b.isEvents)!;
    const s = bucket.series[0];
    const key = anchorKey(telegrams[1]);
    const marked = mergeMarkedKeySet([key], markedDotsFromTelegrams(telegrams, [key]));
    const markTimes = mergeMarkTimesByAddress(
      markedDotsFromTelegrams(telegrams, [key]),
      bucket.timestamps,
      [s.keys],
      [s.address],
      marked,
    );
    const xs = bucket.timestamps.map(t => t / 1000);
    const dots = markedDotsFromTelegrams(telegrams, [key]);
    const visible = unmarkedRealIndices(
      s.address, s.real, s.keys, bucket.timestamps, marked, markTimes, dots, xs,
    );
    expect(s.real.filter(Boolean)).toHaveLength(2);
    expect(visible).toEqual([0]);
  });

  test('markedDotsFromTelegrams is empty without marks', () => {
    const t = makeTelegram({ target_address: '11/3/82' });
    expect(markedDotsFromTelegrams([t], undefined)).toEqual([]);
    expect(markedDotsFromTelegrams([t], [])).toEqual([]);
    expect(markedDotsFromTelegrams([t], new Set())).toEqual([]);
  });

  test('syncMarkedHoverCursorPoints hides uPlot hover dot when slot is marked', () => {
    const marked = new Set(['k-mark']);
    const times = [2_000];
    const xs = [2];
    const pt0 = document.createElement('div');
    pt0.className = 'u-cursor-pt';
    const over = document.createElement('div');
    over.appendChild(pt0);
  const u = {
      data: [[2], [5]],
      series: [{}, { show: true }],
      cursor: { left: 10, idx: 0 },
      over,
      posToVal: () => 2,
    } as unknown as uPlot;
    syncMarkedHoverCursorPoints(u, {
      seriesUiCount: 1,
      addressAt: () => '1/1/1',
      keysAt: () => ['k-mark'],
      timestampsMs: times,
      markedKeys: marked,
      markTimesByAddr: new Map(),
    });
    expect(pt0.style.opacity).toBe('0');
    syncMarkedHoverCursorPoints(u, {
      seriesUiCount: 1,
      addressAt: () => '1/1/1',
      keysAt: () => ['other'],
      timestampsMs: times,
      markedKeys: marked,
      markTimesByAddr: new Map(),
    });
    expect(pt0.style.opacity).toBe('');
  });
});
