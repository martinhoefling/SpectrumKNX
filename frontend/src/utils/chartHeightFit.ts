import { useEffect, useId, useRef, type MouseEvent as ReactMouseEvent } from 'react';
import { applyFitKeepTotalWidth } from './fitTelegramColumnWidth';
import { MIN_CHART_HEIGHT } from './chartHeight';

/**
 * Double-click on a chart's vertical resize handle, same split as a telegram
 * column divider:
 * - plain: fit this chart to its GAs and the time axis, stealing or giving
 *   height to the charts below so the stack stays put when it can
 * - Ctrl/Cmd: fit this chart only
 * - Alt: fit every open chart
 */
export type ChartFitGesture = 'keep' | 'one' | 'all';

export const CHART_HEIGHT_HANDLE_TITLE =
  'Drag to change the chart height · double-click fit to the GAs and the time axis (prefer keep stack height) · Ctrl-double-click fit this chart · Alt-double-click fit every chart';

export function chartFitGesture(e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }): ChartFitGesture {
  if (e.altKey) return 'all';
  if (e.ctrlKey || e.metaKey) return 'one';
  return 'keep';
}

type ChartHeightSlot = {
  current: () => number;
  /** Viewport that shows every GA plus the time axis. */
  content: () => number;
  apply: (height: number) => void;
};

const slots = new Map<string, ChartHeightSlot>();

export function registerChartHeight(key: string, slot: ChartHeightSlot): () => void {
  slots.set(key, slot);
  return () => { slots.delete(key); };
}

/** Test hook. */
export function clearChartHeightSlots(): void {
  slots.clear();
}

function handleOrder(keyOrder?: readonly string[]): string[] {
  if (keyOrder) return keyOrder.filter(k => slots.has(k));
  if (typeof document === 'undefined') return [...slots.keys()];
  const fromDom = [...document.querySelectorAll('[data-chart-height-key]')]
    .map(el => el.getAttribute('data-chart-height-key') || '')
    .filter(k => slots.has(k));
  return fromDom.length > 0 ? fromDom : [...slots.keys()];
}

function applyHeight(key: string, height: number): void {
  const slot = slots.get(key);
  if (!slot) return;
  // The card clamps to one GA .. every GA. A global floor here would keep a
  // short chart taller than the rows it actually has.
  const next = Math.round(height);
  if (next === slot.current()) return;
  slot.apply(next);
}

/** Fit `originKey` (and, per the gesture, its neighbours) to their content heights. */
export function fitChartHeights(
  originKey: string,
  gesture: ChartFitGesture,
  keyOrder?: readonly string[],
): void {
  const keys = handleOrder(keyOrder);
  if (!keys.includes(originKey)) return;
  const contentOf = (key: string) => Math.round(slots.get(key)!.content());

  if (gesture === 'all') {
    for (const key of keys) applyHeight(key, contentOf(key));
    return;
  }
  if (gesture === 'one') {
    applyHeight(originKey, contentOf(originKey));
    return;
  }

  const widths: Record<string, number> = {};
  for (const key of keys) widths[key] = slots.get(key)!.current();
  const next = applyFitKeepTotalWidth({
    widths,
    visibleCols: keys.map(key => ({ id: key, minWidth: MIN_CHART_HEIGHT })),
    fitIndex: keys.indexOf(originKey),
    fittedPx: contentOf(originKey),
    widthFor: key => widths[key] ?? slots.get(key)!.current(),
  });
  for (const key of keys) {
    const height = next[key];
    if (height != null) applyHeight(key, height);
  }
}

/**
 * Register this card while its resize handle is mounted, and return the
 * double-click handler. `content` is the height that shows every GA and the
 * time axis.
 */
export function useChartHeightFit(opts: {
  enabled: boolean;
  heightKey?: string;
  current: () => number;
  content: () => number;
  apply: (height: number) => void;
}): { key: string; onDoubleClick: (e: ReactMouseEvent) => void } {
  const anon = useId();
  const key = opts.heightKey ?? anon;
  const slotRef = useRef(opts);
  slotRef.current = opts;
  useEffect(() => {
    if (!opts.enabled) return;
    return registerChartHeight(key, {
      current: () => slotRef.current.current(),
      content: () => slotRef.current.content(),
      apply: height => slotRef.current.apply(height),
    });
  }, [opts.enabled, key]);
  return {
    key,
    onDoubleClick: (e) => {
      e.preventDefault();
      e.stopPropagation();
      fitChartHeights(key, chartFitGesture(e));
    },
  };
}
