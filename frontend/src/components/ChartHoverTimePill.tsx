import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { KeepInWindow } from '../hooks/useFitInWindow';
import { DateTimeInline } from './TelegramWhenJump';

/** Cursor time plus the plot box the pill must stay inside. */
export type ChartHoverTime = {
  ms: number;
  /** Cursor x in the strip, which is aligned with `.u-root`. */
  x: number;
  /** Left edge of the plot (`.u-over`) in that same strip. */
  plotLeft: number;
  /** Width of the plot. The pill stays inside `[plotLeft, plotLeft + plotWidth]`. */
  plotWidth: number;
};

/** Shared chrome for the hover time pill and the metrics y-value pill. */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill style
export const chartHoverPillStyle: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  padding: '0.35rem 0.65rem',
  borderRadius: 10,
  border: '1px solid var(--border-color)',
  background: 'var(--bg-panel)',
  backdropFilter: 'var(--glass-blur)',
  color: 'var(--text-main)',
  boxShadow: 'var(--shadow-lg)',
  pointerEvents: 'none',
  whiteSpace: 'nowrap',
};

export function ChartHoverPill({
  children,
  style,
}: {
  children: ReactNode;
  style?: CSSProperties;
}) {
  const ref = useRef<HTMLSpanElement>(null);
  return (
    <span ref={ref} style={{ ...chartHoverPillStyle, ...style }}>
      <KeepInWindow boxRef={ref} />
      {children}
    </span>
  );
}

/**
 * Center x of a pill that stays inside the plot.
 * Near either edge the pill is shifted inward so it does not hang over the
 * axis gutter or the value band. A pill wider than the plot is centered on it.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill helper
export function clampHoverPillCenter(
  cursorX: number,
  plotLeft: number,
  plotWidth: number,
  pillWidth: number,
): number {
  if (!(pillWidth > 0) || !(plotWidth > 0) || !Number.isFinite(cursorX)) return cursorX;
  const minCenter = plotLeft + pillWidth / 2;
  const maxCenter = plotLeft + plotWidth - pillWidth / 2;
  if (minCenter > maxCenter) return plotLeft + plotWidth / 2;
  return Math.min(maxCenter, Math.max(minCenter, cursorX));
}

/**
 * Zero-height host above the plot. While hovering, a floating pill
 * (send-popover look) sits just above the chart at the mouse time position,
 * shifted inward at the plot edges so the whole pill stays in the plot.
 */
export function ChartHoverTimeStrip({
  hover,
  style,
}: {
  hover: ChartHoverTime | null;
  style?: CSSProperties;
}) {
  const pillRef = useRef<HTMLSpanElement>(null);
  const [pillWidth, setPillWidth] = useState(0);

  useLayoutEffect(() => {
    const width = pillRef.current?.offsetWidth ?? 0;
    setPillWidth(prev => (Math.abs(prev - width) < 0.5 ? prev : width));
  }, [hover]);

  const placed = hover != null && Number.isFinite(hover.ms) && Number.isFinite(hover.x)
    ? hover
    : null;
  const left = placed == null
    ? 0
    : clampHoverPillCenter(placed.x, placed.plotLeft, placed.plotWidth, pillWidth);

  return (
    <div
      style={{
        position: 'relative',
        height: 0,
        overflow: 'visible',
        zIndex: 30,
        ...style,
      }}
      aria-hidden={placed == null}
    >
      {placed != null && (
        <span
          ref={pillRef}
          style={{
            position: 'absolute',
            left,
            // Sit just above the chart area that follows this host.
            bottom: 6,
            transform: 'translateX(-50%)',
            display: 'inline-flex',
            width: 'max-content',
            pointerEvents: 'none',
          }}
        >
          <KeepInWindow boxRef={pillRef} />
          <ChartHoverPill>
            <DateTimeInline timestamp={placed.ms} style={{ fontSize: '0.72rem' }} />
          </ChartHoverPill>
        </span>
      )}
    </div>
  );
}

/**
 * Map uPlot cursor → pill state. `cursor.left` / `valToPos` are relative to
 * `.u-over`; add `over.offsetLeft` so `x` lines up with a full-width strip
 * aligned with `.u-root`. `plotLeft` / `plotWidth` are that same plot box.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill helper
export function hoverTimeFromCursor(u: {
  cursor: { left?: number | null };
  posToVal: (px: number, scale: string) => number;
  valToPos: (val: number, scale: string) => number;
  over: { offsetLeft: number; offsetWidth: number };
}): ChartHoverTime | null {
  const left = u.cursor.left ?? -1;
  if (left < 0) return null;
  const tSec = u.posToVal(left, 'x');
  if (!Number.isFinite(tSec)) return null;
  const xInOver = u.valToPos(tSec, 'x');
  if (!Number.isFinite(xInOver)) return null;
  const plotLeft = u.over.offsetLeft;
  const plotWidth = u.over.offsetWidth;
  if (!Number.isFinite(plotLeft) || !Number.isFinite(plotWidth)) return null;
  return { ms: tSec * 1000, x: plotLeft + xInOver, plotLeft, plotWidth };
}

/** Avoid re-renders when the pill barely moved. */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill helper
export function sameHoverTime(a: ChartHoverTime | null, b: ChartHoverTime | null): boolean {
  if (a == null || b == null) return a === b;
  return Math.abs(a.x - b.x) < 0.5
    && Math.abs(a.ms - b.ms) < 20
    && Math.abs(a.plotLeft - b.plotLeft) < 0.5
    && Math.abs(a.plotWidth - b.plotWidth) < 0.5;
}
