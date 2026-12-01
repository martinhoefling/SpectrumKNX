import { expect, test } from 'vitest';
import {
  LABEL_GUTTER, MAX_LABEL_GUTTER, MIN_METRIC_LEGEND,
  fitShareInsets, gutterWidthFor, labelGutterWidth, legendContentWidth, metricAxisWidth, metricLegendWidth, sharedLeftGutter,
} from './chartGutter';
import type { ChartBucket } from '../hooks/useChartData';

// 7px per character stands in for the canvas measurement.
const measure = (text: string) => text.length * 7;

const bucket = (over: Partial<ChartBucket>, values: (number | null)[] = [1]): ChartBucket => ({
  unit: '°C', isBinary: false, isEvents: false, isScenes: false, timestamps: values.map((_, i) => i),
  series: [{ address: '1/2/3', name: 'A', data: values } as ChartBucket['series'][number]],
  ...over,
});

const named = (...names: string[]) =>
  names.map(name => ({ address: '1/2/3', name, data: [1] }) as ChartBucket['series'][number]);

test('a metric chart\'s axis needs room for its widest tick label, within limits', () => {
  // "24 °C" → 5 chars → 35 + 30 = 65
  expect(metricAxisWidth(bucket({}, [21.5, 23.4]).series, '°C', measure)).toBe(65);
  // tiny label: clamped up to the minimum
  expect(metricAxisWidth(bucket({ unit: '' }, [1]).series, '', measure)).toBe(60);
  // absurdly long unit: clamped down to the maximum
  expect(metricAxisWidth(bucket({}, [1]).series, 'x'.repeat(80), measure)).toBe(220);
  // negative values count by magnitude; gaps are ignored
  expect(metricAxisWidth(bucket({}, [null, -30000, 5]).series, 'lx', measure))
    .toBe(`${(30000).toLocaleString()} lx`.length * 7 + 30);
});

test('without a canvas the metric axis falls back to a safe fixed width', () => {
  expect(metricAxisWidth(bucket({}).series, '°C', () => null)).toBe(150);
});

test('a metric chart\'s legend grows with the longest GA name, within limits', () => {
  // short names: the minimum, which still fits a value
  expect(metricLegendWidth(named('Licht'), measure)).toBe(MIN_METRIC_LEGEND);
  // "Wohnzimmer Temperatur" → 21 chars → 147 + 40 = 187
  expect(metricLegendWidth(named('Licht', 'Wohnzimmer Temperatur'), measure)).toBe(187);
  // very long names: the maximum, the rest is cut with an ellipsis
  expect(metricLegendWidth(named('x'.repeat(80)), measure)).toBe(MAX_LABEL_GUTTER);
  // without a canvas: the fixed minimum
  expect(metricLegendWidth(named('Wohnzimmer Temperatur'), () => null)).toBe(MIN_METRIC_LEGEND);
});

test('a shared chart\'s legend is exactly the longest GA name plus the colour dot', () => {
  // "Licht" → 5 chars → 35 + 22
  expect(legendContentWidth(named('Licht'), measure)).toBe(57);
  // the longer name wins, with no minimum and no cap
  expect(legendContentWidth(named('Licht', 'Wohnzimmer Temperatur'), measure)).toBe(21 * 7 + 22);
  expect(legendContentWidth(named('x'.repeat(80)), measure)).toBe(80 * 7 + 22);
  expect(legendContentWidth(named('Wohnzimmer Temperatur'), () => null)).toBe(22);
});

test('a metric chart needs its legend and its tick labels side by side', () => {
  // legend at its minimum, "24 °C" tick labels: 100 + 65
  expect(gutterWidthFor(bucket({}, [21.5, 23.4]), measure)).toBe(MIN_METRIC_LEGEND + 65);
  // a long GA name widens the legend, not the axis ("1 °C": the minimum, 60)
  expect(gutterWidthFor(bucket({ series: named('Wohnzimmer Temperatur') }), measure)).toBe(187 + 60);
});

test('binary, event and scene charts need their label gutter', () => {
  expect(gutterWidthFor(bucket({ isBinary: true }), measure)).toBe(LABEL_GUTTER);
  expect(gutterWidthFor(bucket({ isEvents: true }), measure)).toBe(LABEL_GUTTER);
  expect(gutterWidthFor(bucket({ isScenes: true }), measure)).toBe(LABEL_GUTTER);
});

test('all charts on screen share the widest gutter any of them needs', () => {
  const temperature = bucket({}, [23.4]);                    // 100 + 65
  const lux = bucket({ unit: 'lx' }, [30000]);               // wider tick labels
  const luxWidth = gutterWidthFor(lux, measure);
  expect(luxWidth).toBeGreaterThan(165);

  // metric charts only: the widest of them
  expect(sharedLeftGutter([temperature, lux], measure)).toBe(luxWidth);
  // a timeline or events chart with short names needs less than they do
  expect(sharedLeftGutter([temperature, lux, bucket({ isBinary: true })], measure)).toBe(luxWidth);
  // one with a long name needs more
  const timeline = bucket({ isBinary: true, series: named('Wohnzimmer Deckenlicht Status') });
  expect(sharedLeftGutter([temperature, lux, timeline], measure)).toBe(243);
  expect(sharedLeftGutter([], measure)).toBe(0);
});

test('the label gutter grows with the longest GA name, within limits (#521)', () => {
  // short names: the minimum
  expect(labelGutterWidth(named('Licht'), measure)).toBe(LABEL_GUTTER);
  // "Wohnzimmer Deckenlicht Status" → 29 chars → 203 + 40 = 243
  expect(labelGutterWidth(named('Licht', 'Wohnzimmer Deckenlicht Status'), measure)).toBe(243);
  // very long names: the maximum, the rest is cut with an ellipsis
  expect(labelGutterWidth(named('x'.repeat(80)), measure)).toBe(MAX_LABEL_GUTTER);
  // without a canvas: the fixed minimum
  expect(labelGutterWidth(named('Wohnzimmer Deckenlicht Status'), () => null)).toBe(LABEL_GUTTER);
});

test('a shared chart shrinks into the window instead of keeping a minimum width', () => {
  expect(fitShareInsets(800, 180, 0, 160)).toEqual({ left: 180, rightLegend: 0, band: 160 });
  expect(fitShareInsets(120, 180, 0, 160)).toEqual({ left: 120, rightLegend: 0, band: 0 });
  expect(fitShareInsets(200, 80, 140, 160)).toEqual({ left: 80, rightLegend: 120, band: 0 });
});
