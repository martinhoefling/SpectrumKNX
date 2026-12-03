import { beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_CHART_HEIGHT,
  MAX_CHART_HEIGHT,
  MIN_CHART_HEIGHT,
  clampChartHeight,
  clampChartSpan,
  readChartHeight,
  resolveChartViewport,
  writeChartHeight,
} from './chartHeight';
import { setPref } from './prefs';

beforeEach(() => localStorage.clear());

describe('chart heights (#185)', () => {
  it('shares one default height across chart types', () => {
    expect(DEFAULT_CHART_HEIGHT).toBe(300);
    expect(DEFAULT_CHART_HEIGHT).toBeGreaterThanOrEqual(MIN_CHART_HEIGHT);
    expect(DEFAULT_CHART_HEIGHT).toBeLessThanOrEqual(MAX_CHART_HEIGHT);
  });

  it('clamps to the allowed range and rounds', () => {
    expect(clampChartHeight(10)).toBe(MIN_CHART_HEIGHT);
    expect(clampChartHeight(99999)).toBe(MAX_CHART_HEIGHT);
    expect(clampChartHeight(412.6)).toBe(413);
  });

  it('remembers a height per chart', () => {
    expect(readChartHeight('°C')).toBeNull();
    writeChartHeight('°C', 450);
    writeChartHeight('%', 200);
    expect(readChartHeight('°C')).toBe(450);
    expect(readChartHeight('%')).toBe(200);
    expect(readChartHeight('lx')).toBeNull();
  });

  it('forgets a height when reset', () => {
    writeChartHeight('°C', 450);
    writeChartHeight('°C', null);
    expect(readChartHeight('°C')).toBeNull();
  });

  it('stores a clamped value and survives a malformed pref', () => {
    writeChartHeight('°C', 5);
    expect(readChartHeight('°C')).toBe(MIN_CHART_HEIGHT);
    setPref('chartHeights', 'not json');
    expect(readChartHeight('°C')).toBeNull();
    setPref('chartHeights', '[1,2]');
    expect(readChartHeight('°C')).toBeNull();
    setPref('chartHeights', '{"°C":"tall"}');
    expect(readChartHeight('°C')).toBeNull();
  });

  it('keeps a resized chart between one GA and every GA', () => {
    expect(clampChartSpan(10, 70, 180)).toBe(70);
    expect(clampChartSpan(900, 70, 180)).toBe(180);
    expect(clampChartSpan(120.4, 70, 180)).toBe(120);
    // Fresh chart: fit the GA stack, capped at the standard height.
    expect(resolveChartViewport(null, 70, 180)).toBe(180);
    expect(resolveChartViewport(null, 70, 70)).toBe(70);
    expect(resolveChartViewport(null, 70, 500)).toBe(DEFAULT_CHART_HEIGHT);
    // Binary: fresh size follows the legend stack while resize max stays taller.
    expect(resolveChartViewport(null, 70, 300, 90)).toBe(90);
    expect(resolveChartViewport(120, 70, 300, 90)).toBe(120);
    // A single row taller than the standard height still has to fit.
    expect(resolveChartViewport(null, 420, 420)).toBe(420);
    expect(resolveChartViewport(800, 70, 180)).toBe(180);
    expect(resolveChartViewport(40, 70, 180)).toBe(70);
    expect(resolveChartViewport(250, 70, 400)).toBe(250);
    // Metrics: resize max is the global card ceiling (y-scale fills the card).
    expect(resolveChartViewport(800, 70, MAX_CHART_HEIGHT)).toBe(800);
    expect(resolveChartViewport(null, 70, MAX_CHART_HEIGHT)).toBe(DEFAULT_CHART_HEIGHT);
  });

  it('remembers a one-GA span outside the global card range', () => {
    writeChartHeight('scenes', 80, { min: 64, max: 80 });
    expect(readChartHeight('scenes')).toBe(80);
    writeChartHeight('scenes', 4000, { min: 64, max: 1600 });
    expect(readChartHeight('scenes')).toBe(1600);
  });
});
