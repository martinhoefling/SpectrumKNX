/**
 * Development only: opt-in timing for chart / buffer hot paths.
 *
 * Enable: `localStorage.setItem('spectrum-knx.chartPerf', '1')` then reload.
 * Dump: `window.__spectrumChartPerf.dump()` in the console (or call after a scenario).
 * Reset: `window.__spectrumChartPerf.reset()`.
 *
 * Does not change behavior — only records durations when enabled.
 * Production builds drop this via `import.meta.env.DEV` guards at call sites.
 */

export const CHART_PERF_KEY = 'spectrum-knx.chartPerf';

export type ChartPerfBucket = {
  count: number;
  totalMs: number;
  maxMs: number;
  lastMs: number;
};

type Store = Record<string, ChartPerfBucket>;

const store: Store = Object.create(null);
let enabledCache: boolean | null = null;

function enabled(): boolean {
  if (!import.meta.env.DEV) return false;
  if (enabledCache != null) return enabledCache;
  try {
    enabledCache = localStorage.getItem(CHART_PERF_KEY) === '1';
  } catch {
    enabledCache = false;
  }
  return enabledCache;
}

/** Re-read the flag (after toggling localStorage without a full module reload). */
export function refreshChartPerfEnabled(): void {
  enabledCache = null;
}

function bump(name: string, ms: number): void {
  const b = store[name] ?? (store[name] = { count: 0, totalMs: 0, maxMs: 0, lastMs: 0 });
  b.count += 1;
  b.totalMs += ms;
  b.lastMs = ms;
  if (ms > b.maxMs) b.maxMs = ms;
}

/** Record a finished span. No-op when the flag is off. */
export function chartPerfRecord(name: string, ms: number): void {
  if (!enabled() || !(ms >= 0)) return;
  bump(name, ms);
  // Avoid performance.measure here — at high call rates the timeline API
  // itself dominated the measured spans and skewed the dump.
}

/** Time a sync function. Returns the function result unchanged. */
export function chartPerfTime<T>(name: string, fn: () => T): T {
  if (!enabled()) return fn();
  const t0 = performance.now();
  try {
    return fn();
  } finally {
    chartPerfRecord(name, performance.now() - t0);
  }
}

export type ChartPerfRow = {
  name: string;
  count: number;
  totalMs: number;
  avgMs: number;
  maxMs: number;
  lastMs: number;
  pctOfAll: number;
};

export function chartPerfSnapshot(): ChartPerfRow[] {
  const rows: ChartPerfRow[] = Object.entries(store).map(([name, b]) => ({
    name,
    count: b.count,
    totalMs: b.totalMs,
    avgMs: b.count ? b.totalMs / b.count : 0,
    maxMs: b.maxMs,
    lastMs: b.lastMs,
    pctOfAll: 0,
  }));
  const all = rows.reduce((s, r) => s + r.totalMs, 0) || 1;
  for (const r of rows) r.pctOfAll = (100 * r.totalMs) / all;
  rows.sort((a, b) => b.totalMs - a.totalMs);
  return rows;
}

export function chartPerfReset(): void {
  for (const k of Object.keys(store)) delete store[k];
}

export function chartPerfDump(label = 'chartPerf'): ChartPerfRow[] {
  const rows = chartPerfSnapshot();
  // eslint-disable-next-line no-console
  console.table(rows.map(r => ({
    name: r.name,
    count: r.count,
    totalMs: +r.totalMs.toFixed(1),
    avgMs: +r.avgMs.toFixed(2),
    maxMs: +r.maxMs.toFixed(2),
    pct: +r.pctOfAll.toFixed(1),
  })));
  // eslint-disable-next-line no-console
  console.log(`[${label}] ${rows.length} buckets; top:`, rows.slice(0, 8).map(r =>
    `${r.name} ${r.totalMs.toFixed(0)}ms (${r.pctOfAll.toFixed(0)}%)`));
  return rows;
}

declare global {
  interface Window {
    __spectrumChartPerf?: {
      dump: typeof chartPerfDump;
      reset: typeof chartPerfReset;
      snapshot: typeof chartPerfSnapshot;
      refresh: typeof refreshChartPerfEnabled;
      enabled: () => boolean;
    };
  }
}

if (import.meta.env.DEV && typeof window !== 'undefined') {
  window.__spectrumChartPerf = {
    dump: chartPerfDump,
    reset: chartPerfReset,
    snapshot: chartPerfSnapshot,
    refresh: refreshChartPerfEnabled,
    enabled,
  };
}
