import { useEffect, useId, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { applyFitKeepTotalWidth } from './fitTelegramColumnWidth';
import { MIN_CHART_HEIGHT } from './chartHeight';
import { CLICK_SLOP } from './chartPointer';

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
}): {
  key: string;
  onDoubleClick: (e: {
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    preventDefault(): void;
    stopPropagation(): void;
  }) => void;
} {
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

const HEIGHT_DOUBLE_MS = 500;

function pointerOver(el: HTMLElement, x: number, y: number): boolean {
  const r = el.getBoundingClientRect();
  return x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
}

/**
 * Drag the chart-height handle. A click must not capture the pointer: capture
 * drops :hover and the hairline vanishes. Moves are followed on the window, and
 * `preventDefault` waits until the pointer leaves the click slop so a
 * double-click still fits the chart.
 */
export function useChartResizeGesture(opts: {
  height: () => number;
  clamp: (next: number) => number;
  onHeight: (next: number) => void;
  onCommit: (height: number) => void;
  onFit: (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; preventDefault(): void; stopPropagation(): void }) => void;
}): {
  resizing: boolean;
  hot: boolean;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerLeave: (e: ReactPointerEvent<HTMLDivElement>) => void;
} {
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const dragRef = useRef<{ x: number; y: number; h: number; el: HTMLDivElement } | null>(null);
  const clickRef = useRef<{ t: number; x: number; y: number } | null>(null);
  const unlistenRef = useRef<(() => void) | null>(null);
  const [resizing, setResizing] = useState(false);
  const [hot, setHot] = useState(false);

  const stopListen = () => {
    unlistenRef.current?.();
    unlistenRef.current = null;
  };

  useEffect(() => stopListen, []);

  const finishAt = (clientX: number, clientY: number, cancelled: boolean) => {
    const drag = dragRef.current;
    if (!drag) return;
    stopListen();
    dragRef.current = null;
    setResizing(false);
    const moved = Math.hypot(clientX - drag.x, clientY - drag.y) > CLICK_SLOP;
    if (!moved && !cancelled) {
      clickRef.current = { t: performance.now(), x: clientX, y: clientY };
    } else {
      clickRef.current = null;
      if (moved) optsRef.current.onCommit(optsRef.current.clamp(drag.h + (clientY - drag.y)));
    }
    setHot(!cancelled && pointerOver(drag.el, clientX, clientY));
  };

  // The handle is 7px tall. Following the pointer on the window keeps a drag
  // alive after it leaves that strip, without setPointerCapture — capture is
  // what drops :hover and hides the hairline on a plain click.
  const listen = () => {
    stopListen();
    const onMove = (e: PointerEvent) => {
      const drag = dragRef.current;
      if (!drag) return;
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= CLICK_SLOP) return;
      e.preventDefault();
      setResizing(true);
      optsRef.current.onHeight(optsRef.current.clamp(drag.h + (e.clientY - drag.y)));
    };
    const onUp = (e: PointerEvent) => finishAt(e.clientX, e.clientY, e.type === 'pointercancel');
    window.addEventListener('pointermove', onMove, { passive: false });
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    unlistenRef.current = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const prev = clickRef.current;
    const now = performance.now();
    if (
      prev
      && now - prev.t <= HEIGHT_DOUBLE_MS
      && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) <= CLICK_SLOP
    ) {
      clickRef.current = null;
      e.preventDefault();
      optsRef.current.onFit(e);
      return;
    }
    dragRef.current = { x: e.clientX, y: e.clientY, h: optsRef.current.height(), el: e.currentTarget };
    setHot(true);
    listen();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) <= CLICK_SLOP) return;
    e.preventDefault();
  };

  const finish = (e: ReactPointerEvent<HTMLDivElement>) => {
    finishAt(e.clientX, e.clientY, e.type === 'pointercancel');
  };

  const onPointerLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dragRef.current) return;
    if (pointerOver(e.currentTarget, e.clientX, e.clientY)) return;
    setHot(false);
  };

  return {
    resizing,
    hot,
    onPointerDown,
    onPointerMove,
    onPointerUp: finish,
    onPointerCancel: finish,
    onPointerLeave,
  };
}
