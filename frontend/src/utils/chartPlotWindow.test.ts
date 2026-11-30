import { describe, expect, test } from 'vitest';
import {
  chartPaceMs,
  chartPlotWindow,
  telegramsForChartMatrix,
  thinSortedTimestamps,
} from './chartPlotWindow';
import { makeTelegram } from '../test/telegramFactory';

describe('chartPlotWindow', () => {
  test('pads the zoom and clips to the buffer', () => {
    expect(chartPlotWindow([2000, 3000], [0, 10_000], 0.1)).toEqual([1900, 3100]);
  });

  test('uses the full buffer when zoom is null', () => {
    expect(chartPlotWindow(null, [100, 500], 0.1)).toEqual([100, 500]);
  });

  test('is null without a buffer span', () => {
    expect(chartPlotWindow([1, 2], null)).toBeNull();
  });
});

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
  });
});
