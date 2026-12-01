import { describe, expect, it } from 'vitest';
import {
  extendYRangeWithPriorHold,
  formatMetricGuideNumber,
  formatMetricYLabel,
  metricGuideFractionDigits,
  metricYRangeForVisibleWindow,
  nearestMetricSampleView,
  padMetricYRange,
  resolveMetricYView,
} from './metricYScale';

describe('extendYRangeWithPriorHold', () => {
  it('widens the range with the held value before the visible window', () => {
    const [lo, hi] = extendYRangeWithPriorHold(20, 25, {
      minTimeMs: 5000,
      timestampsMs: [1000, 6000, 7000],
      seriesValues: [[100, 20, 25]],
    });
    expect(lo).toBe(20);
    expect(hi).toBe(100);
  });

  it('leaves the range alone when the prior column is already at the left edge', () => {
    const [lo, hi] = extendYRangeWithPriorHold(20, 25, {
      minTimeMs: 1000,
      timestampsMs: [1000, 2000],
      seriesValues: [[20, 25]],
    });
    expect(lo).toBe(20);
    expect(hi).toBe(25);
  });
});

describe('metricYRangeForVisibleWindow', () => {
  it('uses only samples inside the brush window plus the prior hold', () => {
    const range = metricYRangeForVisibleWindow({
      minTimeMs: 5000,
      maxTimeMs: 6500,
      timestampsMs: [1000, 6000, 7000],
      seriesValues: [[100, 20, 90]],
    });
    // prior hold 100 + in-window 20; 90 is after maxTime
    expect(range).toEqual([20, 100]);
  });

  it('ignores hidden series', () => {
    const range = metricYRangeForVisibleWindow({
      minTimeMs: 1000,
      maxTimeMs: 3000,
      timestampsMs: [1000, 2000],
      seriesValues: [[10, 20], [1000, 2000]],
      includeSeries: sIdx => sIdx === 0,
    });
    expect(range).toEqual([10, 20]);
  });
});

describe('padMetricYRange', () => {
  it('pads a span tightly (~2%) so the window fills the plot', () => {
    expect(padMetricYRange(0, 10)).toEqual([-0.2, 10.2]);
  });
});

describe('metricGuideFractionDigits', () => {
  it('takes the richest fraction length from legend formatted values', () => {
    expect(metricGuideFractionDigits(['21', '21.5', '21.56'])).toBe(2);
  });
});

describe('formatMetricGuideNumber', () => {
  it('keeps the requested fraction depth', () => {
    expect(formatMetricGuideNumber(21.5678, 2)).toBe('21.57');
  });
});

describe('nearestMetricSampleView', () => {
  const series = [{
    data: [10, 21.5, 30],
    views: [
      { value_numeric: 10, value_formatted: '10', raw_hex: '0x0A' },
      { value_numeric: 21.5, value_formatted: '21.5', raw_hex: '0x0C65' },
      { value_numeric: 30, value_formatted: '30', raw_hex: '0x1E' },
    ],
  }];

  it('finds the closest sample', () => {
    expect(nearestMetricSampleView(21, series)?.view.raw_hex).toBe('0x0C65');
  });
});

describe('resolveMetricYView / formatMetricYLabel', () => {
  const series = [{
    data: [21.5],
    views: [{ value_numeric: 21.5, value_formatted: '21.5', unit: '°C', raw_hex: '0x0C65' }],
  }];

  it('builds a synthetic decoded view', () => {
    expect(resolveMetricYView(21.56, {
      facet: 'decoded',
      unit: '°C',
      formattedValues: ['21.56'],
    })).toEqual({
      value_numeric: 21.56,
      value_formatted: '21.56',
      unit: '°C',
    });
  });

  it('uses the nearest telegram view for hex', () => {
    expect(resolveMetricYView(20, { facet: 'hex', series })?.raw_hex).toBe('0x0C65');
    expect(formatMetricYLabel(20, {
      facet: 'hex',
      dpt: '9.001',
      series,
    })).toBe('0x0C65');
  });

  it('formats decoded labels with unit', () => {
    expect(formatMetricYLabel(21.56, {
      facet: 'decoded',
      unit: '°C',
      dpt: '9.001',
      formattedValues: ['21.56'],
    })).toBe('21.56 °C');
  });
});
