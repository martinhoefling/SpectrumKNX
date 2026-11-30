import { expect, test } from 'vitest';
import {
  allocateChartSeriesColors,
  chartSeriesColor,
  SERIES_COLORS,
  seriesColor,
  seriesColorWash,
} from './seriesColors';

test('assigns distinct colors to different addresses', () => {
  expect(seriesColor('1/1/1')).not.toBe(seriesColor('1/1/2'));
});

test('color stays stable regardless of later assignments', () => {
  const first = seriesColor('2/0/1');
  seriesColor('2/0/2');
  seriesColor('2/0/3');
  expect(seriesColor('2/0/1')).toBe(first);
});

test('chartSeriesColor prefers the Focus swatch', () => {
  expect(chartSeriesColor('3/0/1', { '3/0/1': '#ef4444' })).toBe('#ef4444');
  expect(chartSeriesColor('3/0/1', {})).toBe(seriesColor('3/0/1'));
});

test('allocateChartSeriesColors keeps Focus colours and avoids them for others', () => {
  const focus = SERIES_COLORS[0];
  const map = allocateChartSeriesColors(
    ['a/0/1', 'a/0/2', 'a/0/3'],
    { 'a/0/1': focus },
  );
  expect(map['a/0/1']).toBe(focus);
  expect(map['a/0/2']).not.toBe(focus);
  expect(map['a/0/3']).not.toBe(focus);
  expect(map['a/0/2']).not.toBe(map['a/0/3']);
});

test('seriesColorWash adds a soft alpha to #rrggbb', () => {
  expect(seriesColorWash('#3b82f6')).toBe('#3b82f633');
  expect(seriesColorWash('#3b82f6ff')).toBe('#3b82f633');
});
