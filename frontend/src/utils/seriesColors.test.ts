import { expect, test } from 'vitest';
import {
  allocateChartSeriesColors,
  chartSeriesColor,
  clearKeptSeriesLineColors,
  clearPinnedChartSeriesColors,
  keepSeriesLineColor,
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

test('a released swatch colour stays on the line even when another GA still uses it', () => {
  const kept = SERIES_COLORS[1];
  keepSeriesLineColor('kept/1/1', kept);
  try {
    const map = allocateChartSeriesColors(
      ['kept/1/1', 'kept/1/2'],
      { 'kept/1/2': kept },
    );
    expect(map['kept/1/1']).toBe(kept);
    expect(map['kept/1/2']).toBe(kept);
    expect(chartSeriesColor('kept/1/1', {})).toBe(kept);
  } finally {
    clearKeptSeriesLineColors(['kept/1/1']);
  }
});

test('adding or removing a GA keeps colours already assigned in that chart', () => {
  const scope = 'pin-chart';
  const stay = 'pin/stay';
  const other = 'pin/other';
  const preferred = seriesColor(stay);
  try {
    const blocked = allocateChartSeriesColors(
      [other, stay],
      { [other]: preferred },
      scope,
    );
    expect(blocked[other]).toBe(preferred);
    expect(blocked[stay]).not.toBe(preferred);

    const withNewcomer = allocateChartSeriesColors(
      ['pin/new', other, stay],
      { [other]: preferred, 'pin/new': preferred },
      scope,
    );
    expect(withNewcomer[stay]).toBe(blocked[stay]);
    expect(withNewcomer[other]).toBe(preferred);

    const alone = allocateChartSeriesColors([stay], {}, scope);
    expect(alone[stay]).toBe(blocked[stay]);
  } finally {
    clearPinnedChartSeriesColors(scope);
  }
});

test('a swatch on a GA already in the chart leaves the other auto colour', () => {
  const scope = 'pin-paint';
  try {
    const first = allocateChartSeriesColors(['paint/a', 'paint/b'], {}, scope);
    const painted = allocateChartSeriesColors(
      ['paint/a', 'paint/b'],
      { 'paint/b': first['paint/a']! },
      scope,
    );
    expect(painted['paint/b']).toBe(first['paint/a']);
    expect(painted['paint/a']).toBe(first['paint/a']);
  } finally {
    clearPinnedChartSeriesColors(scope);
  }
});

test('seriesColorWash adds a soft alpha to #rrggbb', () => {
  expect(seriesColorWash('#3b82f6')).toBe('#3b82f633');
  expect(seriesColorWash('#3b82f6ff')).toBe('#3b82f633');
});
