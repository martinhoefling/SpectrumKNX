/**
 * TimeBrush drag / zoom animation drives chart x-scales without a React commit
 * per frame. Plots subscribe and call uPlot.setScale; the brush reads the same
 * window. The parent zoom state is committed once, when the gesture ends.
 */

type Range = readonly [number, number];

let chartLive: Range | null = null;
let brushLive: Range | null = null;

const chartAppliers = new Set<(minMs: number, maxMs: number) => void>();
const brushSubs = new Set<() => void>();

export function subscribeChartScale(apply: (minMs: number, maxMs: number) => void): () => void {
  chartAppliers.add(apply);
  return () => { chartAppliers.delete(apply); };
}

export function subscribeBrushLive(cb: () => void): () => void {
  brushSubs.add(cb);
  return () => { brushSubs.delete(cb); };
}

export function getChartLive(): Range | null {
  return chartLive;
}

export function getBrushLive(): Range | null {
  return brushLive;
}

export function isChartScaleLive(): boolean {
  return chartLive != null;
}

function notifyBrush(): void {
  for (const cb of brushSubs) cb();
}

/** Charts only (stick-right FF: the handle stays put while the plot slides). */
export function publishChartScale(minMs: number, maxMs: number): void {
  chartLive = [minMs, maxMs];
  for (const apply of chartAppliers) apply(minMs, maxMs);
}

/** Charts and the TimeBrush handles. */
export function publishLiveWindow(minMs: number, maxMs: number): void {
  brushLive = [minMs, maxMs];
  publishChartScale(minMs, maxMs);
  notifyBrush();
}

export function clearLiveScales(): void {
  if (chartLive == null && brushLive == null) return;
  chartLive = null;
  const hadBrush = brushLive != null;
  brushLive = null;
  if (hadBrush) notifyBrush();
}
