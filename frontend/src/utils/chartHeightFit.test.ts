import { describe, expect, test, afterEach } from 'vitest';
import { MIN_CHART_HEIGHT } from './chartHeight';
import {
  chartFitGesture,
  clearChartHeightSlots,
  fitChartHeights,
  registerChartHeight,
} from './chartHeightFit';

afterEach(() => clearChartHeightSlots());

function mount(key: string, current: number, content: number) {
  const state = { height: current };
  registerChartHeight(key, {
    current: () => state.height,
    content: () => content,
    apply: (height) => { state.height = height; },
  });
  return state;
}

describe('chartFitGesture', () => {
  const none = { altKey: false, ctrlKey: false, metaKey: false };
  test('plain keeps the stack, ctrl fits one, alt fits every chart', () => {
    expect(chartFitGesture(none)).toBe('keep');
    expect(chartFitGesture({ ...none, ctrlKey: true })).toBe('one');
    expect(chartFitGesture({ ...none, metaKey: true })).toBe('one');
    expect(chartFitGesture({ ...none, altKey: true })).toBe('all');
    expect(chartFitGesture({ altKey: true, ctrlKey: true, metaKey: false })).toBe('all');
  });
});

describe('fitChartHeights', () => {
  test('plain fit grows this chart and steals from the charts below', () => {
    const a = mount('a', 300, 500);
    const b = mount('b', 300, 300);
    const c = mount('c', 300, 300);
    fitChartHeights('a', 'keep', ['a', 'b', 'c']);
    expect(a.height).toBe(500);
    expect(b.height).toBe(MIN_CHART_HEIGHT);
    expect(c.height).toBe(280);
    expect(a.height + b.height + c.height).toBe(900);
  });

  test('plain fit gives leftover height to the next chart', () => {
    const a = mount('a', 300, 120);
    const b = mount('b', 300, 300);
    fitChartHeights('a', 'keep', ['a', 'b']);
    expect(a.height).toBe(120);
    expect(b.height).toBe(480);
  });

  test('ctrl fits only the clicked chart', () => {
    const a = mount('a', 300, 500);
    const b = mount('b', 300, 180);
    fitChartHeights('a', 'one', ['a', 'b']);
    expect(a.height).toBe(500);
    expect(b.height).toBe(300);
  });

  test('alt fits every open chart to its own GAs and time axis', () => {
    const a = mount('a', 300, 500);
    const b = mount('b', 400, 180);
    fitChartHeights('a', 'all', ['a', 'b']);
    expect(a.height).toBe(500);
    expect(b.height).toBe(180);
  });
});
