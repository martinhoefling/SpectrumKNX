import { beforeEach, describe, expect, it } from 'vitest';
import { removePref } from './prefs';
import { readChartCollapsed, writeChartCollapsed } from './chartCollapsed';

describe('chartCollapsed', () => {
  beforeEach(() => {
    removePref('chartCollapsed');
  });

  it('starts expanded for unknown keys', () => {
    expect(readChartCollapsed('lx')).toBe(false);
  });

  it('remembers a folded chart and clears on expand', () => {
    writeChartCollapsed('lx', true);
    expect(readChartCollapsed('lx')).toBe(true);
    writeChartCollapsed('lx', false);
    expect(readChartCollapsed('lx')).toBe(false);
  });
});
