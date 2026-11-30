import type { CSSProperties } from 'react';
import { DateTimeInline } from './TelegramWhenJump';

export type ChartHoverTime = { ms: number; x: number };

/**
 * Zero-height host above the plot. While hovering, a floating pill
 * (send-popover look) sits just above the chart at the mouse time position.
 */
export function ChartHoverTimeStrip({
  hover,
  style,
}: {
  hover: ChartHoverTime | null;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        position: 'relative',
        height: 0,
        overflow: 'visible',
        zIndex: 30,
        ...style,
      }}
      aria-hidden={hover == null}
    >
      {hover != null && Number.isFinite(hover.ms) && Number.isFinite(hover.x) && (
        <span
          style={{
            position: 'absolute',
            left: hover.x,
            // Sit just above the chart area that follows this host.
            bottom: 6,
            transform: 'translateX(-50%)',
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
          }}
        >
          <DateTimeInline timestamp={hover.ms} style={{ fontSize: '0.72rem' }} />
        </span>
      )}
    </div>
  );
}

/**
 * Map uPlot cursor → pill state. `cursor.left` / `valToPos` are relative to
 * `.u-over`; add `over.offsetLeft` so `x` lines up with a full-width strip
 * aligned with `.u-root`.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill helper
export function hoverTimeFromCursor(u: {
  cursor: { left?: number | null };
  posToVal: (px: number, scale: string) => number;
  valToPos: (val: number, scale: string) => number;
  over: { offsetLeft: number };
}): ChartHoverTime | null {
  const left = u.cursor.left ?? -1;
  if (left < 0) return null;
  const tSec = u.posToVal(left, 'x');
  if (!Number.isFinite(tSec)) return null;
  const xInOver = u.valToPos(tSec, 'x');
  if (!Number.isFinite(xInOver)) return null;
  return { ms: tSec * 1000, x: u.over.offsetLeft + xInOver };
}

/** Avoid re-renders when the pill barely moved. */
// eslint-disable-next-line react-refresh/only-export-components -- shared hover-pill helper
export function sameHoverTime(a: ChartHoverTime | null, b: ChartHoverTime | null): boolean {
  if (a == null || b == null) return a === b;
  return Math.abs(a.x - b.x) < 0.5 && Math.abs(a.ms - b.ms) < 20;
}
