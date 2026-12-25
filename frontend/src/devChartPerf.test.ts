import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  CHART_PERF_KEY,
  chartPerfDump,
  chartPerfRecord,
  chartPerfReset,
  chartPerfSnapshot,
  chartPerfTime,
  refreshChartPerfEnabled,
} from './devChartPerf';

describe('devChartPerf', () => {
  afterEach(() => {
    chartPerfReset();
    localStorage.removeItem(CHART_PERF_KEY);
    refreshChartPerfEnabled();
  });

  it('is a no-op until the localStorage flag is set', () => {
    chartPerfTime('x', () => 1);
    chartPerfRecord('y', 10);
    expect(chartPerfSnapshot()).toEqual([]);
  });

  it('aggregates timings when enabled', () => {
    localStorage.setItem(CHART_PERF_KEY, '1');
    refreshChartPerfEnabled();
    expect(chartPerfTime('job', () => 7)).toBe(7);
    chartPerfRecord('job', 3);
    const rows = chartPerfSnapshot();
    expect(rows).toHaveLength(1);
    expect(rows[0]?.name).toBe('job');
    expect(rows[0]?.count).toBe(2);
    expect(rows[0]?.totalMs).toBeGreaterThanOrEqual(3);
    const spy = vi.spyOn(console, 'table').mockImplementation(() => {});
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    chartPerfDump('test');
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
    log.mockRestore();
  });
});
