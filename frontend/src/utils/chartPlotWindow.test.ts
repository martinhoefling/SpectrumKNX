import { describe, expect, test } from 'vitest';
import {
  chartPaceMs,
  stableChartMatrix,
  telegramsForChartMatrix,
  thinSortedTimestamps,
  type ChartMatrixHold,
} from './chartPlotWindow';
import { makeTelegram } from '../test/telegramFactory';
import { tagListEdge } from './listEdge';

describe('telegramsForChartMatrix', () => {
  test('keeps only selected GAs inside the window', () => {
    const list = [
      makeTelegram({ timestamp: new Date(1000).toISOString(), target_address: '1/1/1' }),
      makeTelegram({ timestamp: new Date(2000).toISOString(), target_address: '1/1/2' }),
      makeTelegram({ timestamp: new Date(3000).toISOString(), target_address: '1/1/1' }),
      makeTelegram({ timestamp: new Date(4000).toISOString(), target_address: '1/1/1' }),
    ];
    const out = telegramsForChartMatrix(list, ['1/1/1'], [1500, 3500]);
    expect(out.map(t => new Date(t.timestamp).getTime())).toEqual([3000]);
  });

  test('returns empty when nothing is selected', () => {
    expect(telegramsForChartMatrix([makeTelegram()], [], null)).toEqual([]);
  });
});

describe('stableChartMatrix', () => {
  test('reuses the rows when only unplotted telegrams arrive', () => {
    const plotted = makeTelegram({ timestamp: new Date(1000).toISOString(), target_address: '1/1/1' });
    const other = makeTelegram({ timestamp: new Date(2000).toISOString(), target_address: '1/1/2' });
    const first = stableChartMatrix([plotted], ['1/1/1'], null, null);
    const hold: ChartMatrixHold = { source: [plotted], targets: ['1/1/1'], window: null, rows: first };
    const again = stableChartMatrix([other, plotted], ['1/1/1'], null, hold);
    expect(again).toBe(first);
  });

  test('builds a new matrix when a plotted telegram arrives', () => {
    const plotted = makeTelegram({ timestamp: new Date(1000).toISOString(), target_address: '1/1/1' });
    const newer = makeTelegram({ timestamp: new Date(3000).toISOString(), target_address: '1/1/1' });
    const first = stableChartMatrix([plotted], ['1/1/1'], null, null);
    const hold: ChartMatrixHold = { source: [plotted], targets: ['1/1/1'], window: null, rows: first };
    const again = stableChartMatrix([newer, plotted], ['1/1/1'], null, hold);
    expect(again).not.toBe(first);
    expect(again).toEqual([newer, plotted]);
  });

  test('reuses rows on a tagged live prepend of only unplotted GAs', () => {
    const plotted = makeTelegram({ timestamp: new Date(1000).toISOString(), target_address: '1/1/1' });
    const other = makeTelegram({ timestamp: new Date(2000).toISOString(), target_address: '1/1/2' });
    const prev = [plotted];
    const first = stableChartMatrix(prev, ['1/1/1'], null, null);
    const hold: ChartMatrixHold = { source: prev, targets: ['1/1/1'], window: null, rows: first };
    const next = tagListEdge([other, plotted], prev, 0, 1, 1);
    const again = stableChartMatrix(next, ['1/1/1'], null, hold);
    expect(again).toBe(first);
  });

  test('prepends a plotted telegram on a tagged live edge without rescanning the body', () => {
    const plotted = makeTelegram({ timestamp: new Date(1000).toISOString(), target_address: '1/1/1' });
    const newer = makeTelegram({ timestamp: new Date(3000).toISOString(), target_address: '1/1/1' });
    const noise = makeTelegram({ timestamp: new Date(2500).toISOString(), target_address: '9/9/9' });
    const prev = [plotted];
    const first = stableChartMatrix(prev, ['1/1/1'], null, null);
    const hold: ChartMatrixHold = { source: prev, targets: ['1/1/1'], window: null, rows: first };
    const next = tagListEdge([newer, noise, plotted], prev, 0, 2, 1);
    const again = stableChartMatrix(next, ['1/1/1'], null, hold);
    expect(again).toEqual([newer, plotted]);
    expect(again[1]).toBe(plotted);
  });
});

describe('thinSortedTimestamps', () => {
  test('leaves short lists alone', () => {
    expect(thinSortedTimestamps([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  test('keeps endpoints and thins the middle', () => {
    const times = Array.from({ length: 101 }, (_, i) => i);
    const out = thinSortedTimestamps(times, 11);
    expect(out[0]).toBe(0);
    expect(out[out.length - 1]).toBe(100);
    expect(out.length).toBeLessThanOrEqual(11);
    expect(out.length).toBeGreaterThan(2);
  });
});

describe('chartPaceMs', () => {
  test('slows down as the buffer grows', () => {
    expect(chartPaceMs(100)).toBe(300);
    expect(chartPaceMs(10_000)).toBe(400);
    expect(chartPaceMs(25_000)).toBe(500);
    expect(chartPaceMs(60_000)).toBe(700);
    expect(chartPaceMs(90_000)).toBe(900);
  });
});
