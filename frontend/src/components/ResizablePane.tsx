/* eslint-disable react-refresh/only-export-components -- pane metrics are shared with the shell */
import React, { useCallback, useRef, useState } from 'react';
import { getPref, setPref } from '../utils/prefs';
import { MIN_PANE_WIDTH, clampPaneWidth } from '../utils/paneWidth';

const DEFAULT_WIDTH = 'clamp(260px, 18vw, 340px)';
/**
 * A drag handle at the right edge gets its own gutter instead of lying on
 * top of the content: overlaid, it covered most of the content's scrollbar,
 * so grabbing the scrollbar resized the pane instead (#533).
 */
const HANDLE_WIDTH = 6;

/** Shared with Filter/Focus/telegram-list headers so the seam starts under that row. */
export const PANE_HEADER_H = 35;

/** Master off is subtle, applied sets are orange, an idle master is gray. */
export function filterPaneSeamColor(enabled: boolean, filtering: boolean): string {
  if (!enabled) return 'var(--border-subtle)';
  return filtering ? 'var(--warning)' : 'var(--text-dim)';
}

/**
 * Column-header and visualization-ruler height.
 * Matches the Quick-Info bar's content height (two framed lines at
 * line-height 1.5). QI itself is not pinned to this — a fixed height plus
 * overflow-x: hidden turns the extra pixels into a vertical scrollbar.
 */
export const TABLE_BAR_H = 67;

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
   * filter owns the status rule (structural cap fills the chrome above).
   */
  seamTop?: number;
  /** Seam color (CSS color / token). Defaults to structural `--border-color`. */
  seamColor?: string;
  /** Vertical edge line under the shared header, between the pane and the table. */
  showSeam?: boolean;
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
  children,
}) => {
  const [width, setWidth] = useState<number | null>(() => readWidth(prefKey));
  const [dragging, setDragging] = useState(false);
  const outerRef = useRef<HTMLDivElement>(null);
  const atStart = edge === 'start';

  const cssWidth = width != null ? `${width}px` : DEFAULT_WIDTH;

  const handleResizeStart = useCallback((e: React.MouseEvent) => {
    e.preventDefault();
    const startX = e.clientX;
    const startWidth = outerRef.current?.getBoundingClientRect().width ?? width ?? MIN_PANE_WIDTH;
    let latest = startWidth;
    let raf = 0;
    const onMove = (ev: MouseEvent) => {
      const delta = atStart ? (startX - ev.clientX) : (ev.clientX - startX);
      latest = clampPaneWidth(startWidth + delta, window.innerWidth);
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setWidth(latest);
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
        setWidth(latest);
        setPref(prefKey, String(latest));
      }
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    setDragging(true);
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [prefKey, width, atStart]);

  const handleReset = useCallback(() => {
    setWidth(null);
    setPref(prefKey, '');
  }, [prefKey]);

  const edgePos = atStart ? { left: 0 } : { right: 0 };

  return (
    <div
      ref={outerRef}
      aria-hidden={open ? undefined : true}
      style={{
        width: open ? cssWidth : '0px',
        overflow: 'hidden',
        // No easing while dragging — the pane has to follow the pointer.
        transition: dragging ? 'none' : 'width 0.25s cubic-bezier(0.4,0,0.2,1)',
        flexShrink: 0,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* A handle on the left edge is clear of the scrollbar, so only the right one needs the gutter. */}
      <div style={{ width: atStart ? cssWidth : `calc(${cssWidth} - ${HANDLE_WIDTH}px)`, flex: 1, overflow: 'hidden' }}>
        {children}
      </div>
      {open && (
        <>
          {showSeam && (
            <>
              {/* Structural cap: Search-options ↔ QI / SP ↔ QF (and col header).
                  Status seam continues below seamTop with filter-status color. */}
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
                    transition: 'height 0.15s',
                    pointerEvents: 'none',
                  }}
                />
              )}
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
                  transition: 'top 0.15s, background-color 0.15s',
                  pointerEvents: 'none',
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
