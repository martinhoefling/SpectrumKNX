/**
 * Shared left-gutter drag updates charts and plot chrome without a React commit
 * per pointer move. Plots subscribe and patch uPlot axis size; Visualizer
 * commits gutterWant once when the gesture ends.
 */

let gutterLive: number | null = null;

const chartAppliers = new Set<(gutterPx: number) => void>();

export function subscribeGutterLive(apply: (gutterPx: number) => void): () => void {
  chartAppliers.add(apply);
  return () => { chartAppliers.delete(apply); };
}

export function getGutterLive(): number | null {
  return gutterLive;
}

export function isGutterLive(): boolean {
  return gutterLive != null;
}

export function publishGutterLive(gutterPx: number): void {
  gutterLive = gutterPx;
  for (const apply of chartAppliers) apply(gutterPx);
}

export function clearGutterLive(): void {
  gutterLive = null;
}