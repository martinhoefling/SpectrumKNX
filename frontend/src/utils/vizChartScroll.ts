import { FIXED_VISU_ID } from './monitorViews';

/**
 * Chart-list scroll of each visualization view for this session.
 * Switching views remounts the chart sheet; without this the list jumps to the top.
 */
const byView = new Map<string, number>();

export function vizScrollKey(viewId: string | undefined): string {
  return viewId && viewId.length > 0 ? viewId : FIXED_VISU_ID;
}

export function readVizChartScroll(viewId: string | undefined): number {
  return byView.get(vizScrollKey(viewId)) ?? 0;
}

export function writeVizChartScroll(viewId: string | undefined, top: number): void {
  const key = vizScrollKey(viewId);
  if (!(top > 0)) byView.delete(key);
  else byView.set(key, top);
}

export function clearVizChartScroll(): void {
  byView.clear();
}

/**
 * The list is not tall enough yet, so the browser clamped `scrollTop`.
 * Keep the remembered position instead of storing that clamp.
 */
export function vizScrollAfterEvent(
  pending: number,
  scrollTop: number,
  scrollHeight: number,
  clientHeight: number,
): number | null {
  const max = Math.max(0, scrollHeight - clientHeight);
  if (pending > scrollTop + 0.5 && max + 1 < pending) return null;
  return scrollTop;
}

/** True once the chart list can hold `want` without the browser clamping it away. */
export function vizScrollCanRestore(want: number, scrollHeight: number, clientHeight: number): boolean {
  if (!(want > 0)) return false;
  return scrollHeight - clientHeight + 1 >= want;
}
