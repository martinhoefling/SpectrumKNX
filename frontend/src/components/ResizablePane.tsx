/* eslint-disable react-refresh/only-export-components -- pane metrics are shared with the shell */
import React, { useCallback, useRef, useState } from 'react';
import { getPref, setPref } from '../utils/prefs';
import { beginPaneDrag, endPaneDrag } from '../utils/paneDragLock';
import { DEFAULT_PANE_WIDTH_PX, MIN_PANE_WIDTH, clampPaneWidth } from '../utils/paneWidth';

const DEFAULT_WIDTH = 'clamp(260px, 18vw, 340px)';
/**
 * Drag-handle hit target. Overlaid on the pane edge — side lists use
 * FloatingScrollArea (no native scrollbar under the handle), so content stays
 * flush to the telegram-list seam (no end-edge gutter).
 */
const HANDLE_WIDTH = 6;

/** Shared with Filter/Focus/telegram-list headers so the seam starts under that row. */
export const PANE_HEADER_H = 35;

/**
 * Above TelegramTable freeze rail/cols (z=2–3) so flush sticky Time/QF cells
 * cannot paint over the 1px status seam after center padding was removed.
 * Below the resize-handle hover glyph (z=5).
 */
export const PANE_SEAM_Z = 4;

/** Master off is subtle, applied sets are orange, an idle master is gray. */
export function filterPaneSeamColor(enabled: boolean, filtering: boolean): string {
  if (!enabled) return 'var(--border-subtle)';
  return filtering ? 'var(--warning)' : 'var(--text-dim)';
}

/** Soft fade width for orange active-filter status seams into the content. */
export const FILTER_STATUS_SEAM_FADE_PX = 28;

const WARNING_SEAM = 'var(--warning)';
/** `#f59e0b` / `--warning` — fixed rgba stops (no `color-mix` paint cost). */
const WARNING_RGB = '245, 158, 11';

/** True when the status seam should paint the soft orange content fade. */
export function isFilterStatusSeamOrange(color: string): boolean {
  return color === WARNING_SEAM;
}

/**
 * Near-log wash that continues a 1px hard rule — must not start at full
 * `--warning` or the hard border + fade read as two parallel lines.
 */
export function filterStatusSeamFadeGradient(direction: 'right' | 'bottom'): string {
  return `linear-gradient(to ${direction}, rgba(${WARNING_RGB}, 0.42) 0%, rgba(${WARNING_RGB}, 0.16) 10%, rgba(${WARNING_RGB}, 0.06) 28%, rgba(${WARNING_RGB}, 0.02) 55%, transparent 100%)`;
}

const SEAM_FADE_RIGHT = filterStatusSeamFadeGradient('right');
const SEAM_FADE_BOTTOM = filterStatusSeamFadeGradient('bottom');
const RULE_FADE_BOTTOM = `linear-gradient(to bottom, ${WARNING_SEAM} 0px, ${WARNING_SEAM} 1px, rgba(${WARNING_RGB}, 0.42) 1px, rgba(${WARNING_RGB}, 0.16) calc(1px + 10%), rgba(${WARNING_RGB}, 0.06) calc(1px + 28%), rgba(${WARNING_RGB}, 0.02) calc(1px + 55%), transparent 100%)`;

/** Hard status edge is always a solid 1px token — never a wide gradient strip. */
export function filterStatusSeamFill(color: string): string {
  return color;
}

/** Hard status edge thickness — always 1px so orange on/off cannot shift layout. */
export function filterStatusSeamThickness(_color?: string): number {
  void _color;
  return 1;
}

/** Floating vertical orange wash to the right of a 1px hard edge (center column). */
export function filterStatusSeamFadeStyle(topPx: number): React.CSSProperties {
  return {
    position: 'absolute',
    left: 1,
    top: topPx,
    bottom: 0,
    width: FILTER_STATUS_SEAM_FADE_PX - 1,
    background: SEAM_FADE_RIGHT,
    pointerEvents: 'none',
    zIndex: PANE_SEAM_Z,
    // Own compositor layer — scrolling list content stays cheap underneath.
    transform: 'translateZ(0)',
    contain: 'paint',
  };
}

/**
 * Floating horizontal status rule: 1px hard orange + wash below.
 * `topPx` is the outer bottom of the in-flow bar (border box). The overlay
 * covers that 1px in-flow border slot (transparent while orange) and fades
 * into the content — no second line, no geometry shift on filter power.
 */
export function filterStatusRuleFadeStyle(topPx: number): React.CSSProperties {
  return {
    position: 'absolute',
    left: 0,
    right: 0,
    top: topPx - 1,
    height: FILTER_STATUS_SEAM_FADE_PX + 1,
    background: RULE_FADE_BOTTOM,
    pointerEvents: 'none',
    zIndex: PANE_SEAM_Z,
    transform: 'translateZ(0)',
    contain: 'paint',
  };
}

/**
 * Overlay fade under search-narrow rules. Absolutely positioned at the top of
 * a `position: relative` content wrapper so it never adds layout gap (in-flow
 * height + steep transparency read as white space between chrome and list).
 */
export function filterStatusSearchNarrowFadeStyle(): React.CSSProperties {
  return {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    height: FILTER_STATUS_SEAM_FADE_PX,
    background: SEAM_FADE_BOTTOM,
    pointerEvents: 'none',
    zIndex: 1,
    transform: 'translateZ(0)',
    contain: 'paint',
  };
}

/**
 * Column-header and visualization-ruler height.
 * Matches the Quick-Info bar's content height (two framed lines at
 * line-height 1.5). QI itself is not pinned to this — a fixed height plus
 * overflow-x: hidden turns the extra pixels into a vertical scrollbar.
 */
export const TABLE_BAR_H = 67;

/**
 * Quick-filter bar height — locked so filter power / idle↔filtering cannot
 * shift chrome. Two 24px fields + 4px gap + 8px cell pad + 1px bottom rule.
 */
export const QUICK_FILTER_BAR_H = 61;

/** Locked field row height inside the quick-filter bar (text + Δt). */
export const QUICK_FILTER_FIELD_H = 24;

const readWidth = (prefKey: string): number | null => {
  const n = Number(getPref(prefKey));
  return Number.isFinite(n) && n >= MIN_PANE_WIDTH ? n : null;
};

interface ResizablePaneProps {
  open: boolean;
  /** Pref name the width is remembered under; panes sharing it share a width. */
  prefKey: string;
  /**
   * Which side hosts the drag handle and vertical seam.
   * `end` = right edge (filter pane); `start` = left edge (focus pane).
   */
  edge?: 'end' | 'start';
  /**
   * Vertical seam start (px from pane top). Defaults to under the shared
   * header row. Filter pane: under the header, under the QF orange/gray
   * rule when that bar owns it, or under the column header when a Focus
   * filter owns the status rule (gray structural cap fills the chrome above;
   * status color starts only at that horizontal rule).
   */
  seamTop?: number;
  /** Seam color (CSS color / token). Defaults to structural `--border-color`. */
  seamColor?: string;
  /** Vertical edge line under the shared header, between the pane and the table. */
  showSeam?: boolean;
  /** Floor while open (Focus: checkbox + widest address + toggles + badge). */
  minWidthPx?: number;
  /**
   * Controlled width from the monitor-row layout. When set, the pane does not
   * flex-shrink on its own — the parent shrinks/grows both sides equally.
   */
  widthPx?: number;
  /** Live drag updates (controlled layout). */
  onWidthChange?: (px: number) => void;
  /** Drag finished (persist preferred width). */
  onWidthCommit?: (px: number) => void;
  /** Drag start/end — parent can pause layout remeasure. */
  onDragChange?: (dragging: boolean) => void;
  children: React.ReactNode;
}

/**
 * Slide-in side pane whose width can be dragged at one edge (#447), like
 * the telegram list's columns: drag to resize, double-click to reset. Until it
 * is resized it keeps the responsive default width.
 */
export const ResizablePane: React.FC<ResizablePaneProps> = ({
  open, prefKey, edge = 'end',
  seamTop = PANE_HEADER_H,
  seamColor = 'var(--border-color)',
  showSeam = true,
  minWidthPx = MIN_PANE_WIDTH,
  widthPx,
  onWidthChange,
  onWidthCommit,
  onDragChange,
  children,
}) => {
  const controlled = widthPx != null;
  const [width, setWidth] = useState<number | null>(() => readWidth(prefKey));
  const [dragging, setDragging] = useState(false);
  const outerRef = useRef<HTMLDivElement>(null);
  const atStart = edge === 'start';
  const floor = Math.max(MIN_PANE_WIDTH, minWidthPx);

  // Controlled: parent layout. Uncontrolled: pref / responsive default.
  const cssWidth = controlled
    ? `${Math.max(widthPx, floor)}px`
    : width != null
      ? `${Math.max(width, floor)}px`
      : `max(${floor}px, ${DEFAULT_WIDTH})`;

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = outerRef.current?.getBoundingClientRect().width
      ?? (controlled ? widthPx : width)
      ?? floor;
    let latest = startWidth;
    let raf = 0;
    beginPaneDrag();
    onDragChange?.(true);
    const onMove = (ev: MouseEvent) => {
      const delta = atStart ? (startX - ev.clientX) : (ev.clientX - startX);
      latest = clampPaneWidth(startWidth + delta, window.innerWidth, floor);
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (controlled) onWidthChange?.(latest);
        else setWidth(latest);
      });
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      if (raf) cancelAnimationFrame(raf);
      setDragging(false);
      if (latest !== startWidth) {
        if (controlled) {
          onWidthChange?.(latest);
          onWidthCommit?.(latest);
        } else {
          setWidth(latest);
          setPref(prefKey, String(latest));
        }
      }
      endPaneDrag();
      onDragChange?.(false);
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    setDragging(true);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [prefKey, width, widthPx, controlled, atStart, floor, onWidthChange, onWidthCommit, onDragChange]);

  const handleReset = useCallback(() => {
    if (controlled) {
      const reset = Math.max(floor, DEFAULT_PANE_WIDTH_PX);
      onWidthChange?.(reset);
      onWidthCommit?.(reset);
      return;
    }
    setWidth(null);
    setPref(prefKey, '');
  }, [prefKey, controlled, floor, onWidthChange, onWidthCommit]);

  const edgePos = atStart ? { left: 0 } : { right: 0 };

  return (
    <div
      ref={outerRef}
      aria-hidden={open ? undefined : true}
      style={{
        width: open ? cssWidth : '0px',
        minWidth: open ? floor : 0,
        overflow: 'hidden',
        // No easing while dragging or under controlled window-resize layout.
        transition: (dragging || controlled) ? 'none' : 'width 0.25s cubic-bezier(0.4,0,0.2,1)',
        // Controlled layout owns shrink/grow; uncontrolled yields to the center.
        flexShrink: open && !controlled ? 1 : 0,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Fill the outer pane flush to the seam — handle overlays the edge. */}
      <div style={{
        width: '100%',
        flex: 1,
        overflow: 'hidden',
        minWidth: 0,
      }}>
        {children}
      </div>
      {open && (
        <>
          {showSeam && (
            <>
              {/* Structural cap (gray) through QI / col / QF. Status color starts
                  only at seamTop — flush with the horizontal QF/Focus rule. */}
              {seamTop > PANE_HEADER_H && (
                <div
                  aria-hidden
                  data-pane-seam-cap=""
                  style={{
                    position: 'absolute',
                    top: PANE_HEADER_H,
                    ...edgePos,
                    height: seamTop - PANE_HEADER_H,
                    width: 1,
                    background: 'var(--border-color)',
                    pointerEvents: 'none',
                    zIndex: PANE_SEAM_Z,
                  }}
                />
              )}
              {/* Hard 1px edge only — orange content fade is painted on the
                  center column so overflow/sibling stacking cannot clip it. */}
              <div
                aria-hidden
                data-pane-seam=""
                style={{
                  position: 'absolute',
                  top: seamTop,
                  ...edgePos,
                  bottom: 0,
                  width: 1,
                  background: seamColor,
                  // No top transition — seam meet-point updates must not animate
                  // chrome as if content were shifting (filter power / QF toggle).
                  transition: 'background-color 0.15s',
                  pointerEvents: 'none',
                  zIndex: PANE_SEAM_Z,
                }}
              />
            </>
          )}
          <div
            className={`pane-resize-handle${dragging ? ' dragging' : ''}${atStart ? ' pane-resize-handle--start' : ''}`}
            onMouseDown={handleResizeStart}
            onDoubleClick={handleReset}
            title="Drag to resize · double-click to reset"
            style={{ top: PANE_HEADER_H, ...edgePos }}
          />
        </>
      )}
      <style>{`
        .pane-resize-handle {
          position: absolute;
          top: 0;
          width: ${HANDLE_WIDTH}px;
          bottom: 0;
          height: auto;
          cursor: col-resize;
          z-index: 5;
          user-select: none;
        }
        .pane-resize-handle::after {
          content: '';
          position: absolute;
          top: 0;
          width: 2px;
          height: 100%;
          background: var(--accent-primary);
          opacity: 0;
          transition: opacity 0.15s;
        }
        .pane-resize-handle:not(.pane-resize-handle--start)::after {
          right: 0;
        }
        .pane-resize-handle--start::after {
          left: 0;
        }
        .pane-resize-handle:hover::after,
        .pane-resize-handle.dragging::after {
          opacity: 0.7;
        }
      `}</style>
    </div>
  );
};
