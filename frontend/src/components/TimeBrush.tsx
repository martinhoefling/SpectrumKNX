import React, { useRef, useEffect, useState, useMemo, useLayoutEffect } from 'react';
import { Pause, Play, FastForward } from 'lucide-react';
import type { Telegram } from '../hooks/useWebSocket';
import { spansMultipleDays, formatFullTime } from '../utils/timeFormat';
import { telegramTimeMs } from '../utils/telegramTime';
import { useThrottledValue } from '../hooks/useThrottledValue';
import { useTargetColors } from '../utils/targetColors';
import { anchorKey } from '../utils/anchorKey';
import {
  bucketOverviewByTime,
  overviewSample,
  paintOverviewHorizontal,
  type OverviewTheme,
} from '../utils/bufferOverview';
import {
  markColorFromIndex,
  type MarkColorIndexMap,
} from '../utils/markColors';
import { CLICK_SLOP } from '../utils/chartPointer';

/** How often the overview backdrop follows a buffer that is filling. */
const OVERVIEW_INTERVAL_MS = 500;
/** Defer left-handle toggle so a double-click can snap without flipping mode. */
const LEFT_CLICK_TOGGLE_MS = 280;

interface TimeBrushProps {
  minTime: number;
  maxTime: number;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  telegrams: Telegram[];
  /**
   * Left handle mode: false = fixed in time (pause); true = wanders with the
   * right/live edge at constant window width (play outline).
   */
  leftFollow?: boolean;
  /** Click (not drag) on the left handle toggles fixed ↔ follow. */
  onToggleLeftFollow?: () => void;
  /** Right handle pinned to the live edge, tracking new telegrams (#341). */
  rightPinned?: boolean;
  /** Click (not drag) on the right handle while FF is shown — jump/catch up to now. */
  onJumpToNow?: () => void;
  /** Show FF to the right of the pinned handle (manual/auto pause only). */
  showFf?: boolean;
  /** Manual pause: FF mixes backlog and stays paused (tooltip). */
  isManualPause?: boolean;
  /** Only the track, without the caption row and the panel around it — for
   * placing the ruler inside a header row. */
  compact?: boolean;
  /** Show the ruler but take no input: the data spans a single instant, so
   * `minTime`/`maxTime` are a padded placeholder with nothing to zoom into. */
  disabled?: boolean;
  /** Rail-marked telegram keys (same identity as the telegram list). */
  markedKeys?: readonly string[];
  /** Palette index per marked/coloured telegram key. */
  markColorIndices?: MarkColorIndexMap;
  /** Mouse-selected telegram keys in the list. */
  selectedKeys?: readonly string[];
  /** Latest mouse-selected key — stronger selection wash. */
  lastSelectedKey?: string | null;
  /** Time-Delta context telegram keys. */
  contextKeys?: ReadonlySet<string> | readonly string[] | null;
  /** Quieter context wash (side-panel window), matching the list overview. */
  contextDimmed?: boolean;
}

function overviewThemeOf(el: Element): OverviewTheme {
  const cs = getComputedStyle(el);
  const pick = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    accent: pick('--accent-primary', '#6366f1'),
    warning: pick('--warning', '#f59e0b'),
    dim: pick('--text-main', '#f8fafc'),
  };
}

export const TimeBrush: React.FC<TimeBrushProps> = ({
  minTime,
  maxTime,
  value,
  onChange,
  telegrams,
  leftFollow = false,
  onToggleLeftFollow,
  rightPinned = false,
  onJumpToNow,
  showFf = false,
  isManualPause = false,
  compact = false,
  disabled = false,
  markedKeys,
  markColorIndices,
  selectedKeys,
  lastSelectedKey = null,
  contextKeys,
  contextDimmed = false,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [dragMode, setDragMode] = useState<'left' | 'right' | 'middle' | null>(null);
  const dragStartRef = useRef<{ x: number; val: [number, number] } | null>(null);
  const leftClickTimerRef = useRef<number | null>(null);

  const clearLeftClickTimer = () => {
    if (leftClickTimerRef.current != null) {
      window.clearTimeout(leftClickTimerRef.current);
      leftClickTimerRef.current = null;
    }
  };

  useEffect(() => () => clearLeftClickTimer(), []);

  const range = maxTime - minTime;
  const leftPct = range > 0 ? ((value[0] - minTime) / range) * 100 : 0;
  const rightPct = range > 0 ? ((value[1] - minTime) / range) * 100 : 100;
  const widthPct = Math.max(0, rightPct - leftPct);

  const targetColors = useTargetColors();
  const activeTargetColors = useMemo(() => {
    const active: Record<string, string> = {};
    for (const [address, color] of Object.entries(targetColors)) {
      if (color && address.includes('/')) active[address] = color;
    }
    return active;
  }, [targetColors]);
  const activeSourceColors = useMemo(() => {
    const active: Record<string, string> = {};
    for (const [address, color] of Object.entries(targetColors)) {
      if (color && !address.includes('/')) active[address] = color;
    }
    return active;
  }, [targetColors]);

  const markedSet = useMemo(() => new Set(markedKeys ?? []), [markedKeys]);
  const selectedSet = useMemo(() => new Set(selectedKeys ?? []), [selectedKeys]);
  const contextSet = useMemo(() => {
    if (!contextKeys) return null as Set<string> | null;
    return contextKeys instanceof Set ? contextKeys : new Set(contextKeys);
  }, [contextKeys]);

  // Same stripe semantics as the telegram-list overview, laid out along time.
  // Throttled while the buffer fills so streaming does not repaint every TG.
  const overviewOfRaw = useMemo(() => ({
    telegrams,
    minTime,
    maxTime,
    markedSet,
    selectedSet,
    contextSet,
    markColorIndices,
    lastSelectedKey,
    contextDimmed,
    activeTargetColors,
    activeSourceColors,
  }), [
    telegrams, minTime, maxTime, markedSet, selectedSet, contextSet,
    markColorIndices, lastSelectedKey, contextDimmed,
    activeTargetColors, activeSourceColors,
  ]);
  const overviewOf = useThrottledValue(overviewOfRaw, OVERVIEW_INTERVAL_MS);

  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      const cssW = container.clientWidth;
      const cssH = container.clientHeight;
      if (cssW <= 0 || cssH <= 0) return;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const theme = overviewThemeOf(canvas);
      const list = overviewOf.telegrams;
      const columns = bucketOverviewByTime(
        list.length,
        w,
        overviewOf.minTime,
        overviewOf.maxTime,
        i => telegramTimeMs(list[i]!),
        (i, out) => {
          const t = list[i]!;
          const key = anchorKey(t);
          const selected = overviewOf.selectedSet.has(key);
          overviewSample({
            markColor: markColorFromIndex(overviewOf.markColorIndices?.[key]) ?? null,
            sourceColor: overviewOf.activeSourceColors[t.source_address] ?? null,
            targetColor: overviewOf.activeTargetColors[t.target_address] ?? null,
            marked: overviewOf.markedSet.has(key),
            selected,
            latest: selected && key === overviewOf.lastSelectedKey,
            context: !selected && !!overviewOf.contextSet?.has(key),
            contextDimmed: overviewOf.contextDimmed,
          }, theme, out);
        },
      );
      // Half-height band, bottom-aligned — leaves room above for the brush chrome.
      ctx.clearRect(0, 0, w, h);
      const bandH = Math.max(1, Math.floor(h / 2));
      const y0 = h - bandH;
      const bandCtx = {
        get fillStyle() { return ctx.fillStyle; },
        set fillStyle(v: string | CanvasGradient | CanvasPattern) { ctx.fillStyle = v; },
        clearRect() { /* full canvas already cleared */ },
        fillRect(x: number, y: number, fw: number, fh: number) {
          ctx.fillRect(x, y0 + y, fw, fh);
        },
      };
      paintOverviewHorizontal(bandCtx, w, bandH, columns);
    };
    paint();
    const ro = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(paint);
    });
    ro.observe(container);
    return () => {
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [overviewOf]);

  // Listeners attach on mousedown so a fast click’s mouseup isn’t missed
  // before a useEffect could subscribe (left-handle toggle).
  const ffVisible = rightPinned && showFf;
  const dragCtxRef = useRef({ minTime, maxTime, range, onChange, onToggleLeftFollow, disabled });
  // eslint-disable-next-line react-hooks/refs -- document drag listeners read the latest props
  dragCtxRef.current = { minTime, maxTime, range, onChange, onToggleLeftFollow, disabled };

  const handleStartDrag = (mode: 'left' | 'right' | 'middle', clientX: number) => {
    if (disabled) return;
    setDragMode(mode);
    dragStartRef.current = { x: clientX, val: [...value] };

    let moved = false;
    const handleMouseMove = (e: MouseEvent) => {
      const start = dragStartRef.current;
      const container = containerRef.current;
      const ctx = dragCtxRef.current;
      if (!start || !container) return;

      if (Math.abs(e.clientX - start.x) >= CLICK_SLOP) moved = true;
      if (!moved) return;

      const rect = container.getBoundingClientRect();
      const trackWidth = rect.width;
      if (trackWidth <= 0) return;

      const deltaX = e.clientX - start.x;
      const deltaTime = (deltaX / trackWidth) * ctx.range;

      let nextLeft = start.val[0];
      let nextRight = start.val[1];
      const minGap = 1000;

      if (mode === 'left') {
        nextLeft = Math.min(start.val[1] - minGap, Math.max(ctx.minTime, start.val[0] + deltaTime));
      } else if (mode === 'right') {
        nextRight = Math.max(start.val[0] + minGap, Math.min(ctx.maxTime, start.val[1] + deltaTime));
      } else {
        const windowWidth = start.val[1] - start.val[0];
        nextLeft = start.val[0] + deltaTime;
        nextRight = start.val[1] + deltaTime;
        if (nextLeft < ctx.minTime) {
          nextLeft = ctx.minTime;
          nextRight = ctx.minTime + windowWidth;
        } else if (nextRight > ctx.maxTime) {
          nextRight = ctx.maxTime;
          nextLeft = ctx.maxTime - windowWidth;
        }
      }

      ctx.onChange([nextLeft, nextRight]);
    };

    const handleMouseUp = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      // Defer toggle: an immediate flip re-renders the handle and kills the
      // browser's double-click. Double-click clears the timer and snaps instead.
      if (mode === 'left' && !moved && !dragCtxRef.current.disabled) {
        clearLeftClickTimer();
        leftClickTimerRef.current = window.setTimeout(() => {
          leftClickTimerRef.current = null;
          dragCtxRef.current.onToggleLeftFollow?.();
        }, LEFT_CLICK_TOGGLE_MS);
      }
      setDragMode(null);
      dragStartRef.current = null;
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  // Date-aware edge labels: show the date too once the data spans days (#281),
  // so the selected window's bounds aren't ambiguous across midnight.
  const multiDay = spansMultipleDays(minTime, maxTime);
  const formatTime = (ms: number) => formatFullTime(ms, multiDay);

  const handleCursor = disabled ? 'not-allowed' : 'ew-resize';

  return (
    <div style={{
      padding: compact ? 0 : '0.75rem 1.5rem',
      borderTop: compact ? undefined : '1px solid var(--border-color)',
      background: compact ? undefined : 'var(--bg-panel)',
      flexShrink: 0,
    }}>
      {!compact && (
        <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.73rem', color: 'var(--text-dim)', marginBottom: '0.4rem' }}>
          <span>{formatTime(value[0])}</span>
          <span style={{ fontWeight: 500, color: 'var(--text-main)' }}>Pan & Zoom Timeline</span>
          <span>{formatTime(value[1])}</span>
        </div>
      )}

      <div
        ref={containerRef}
        aria-disabled={disabled || undefined}
        title={disabled ? 'Nothing to zoom into: the data spans a single instant.' : undefined}
        style={{
          // Border on this box so wash + handles share the same % origin.
          // Overflow stays visible so icons aren't clipped at the TB start.
          position: 'relative',
          height: 30,
          background: 'var(--bg-inset)',
          border: '1px solid var(--border-color)',
          borderRadius: 6,
          overflow: 'visible',
          cursor: disabled ? 'not-allowed' : dragMode === 'middle' ? 'grabbing' : 'default',
          opacity: disabled ? 0.55 : 1,
        }}
      >
        {/* Clip overview + wash to the rounded track; handles sit outside this. */}
        <div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            overflow: 'hidden',
            borderRadius: 5,
            pointerEvents: 'none',
          }}
        >
          <canvas
            ref={canvasRef}
            data-testid="timebrush-overview"
            style={{
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
            }}
          />
          <div
            style={{
              position: 'absolute',
              left: `${leftPct}%`,
              width: `${widthPct}%`,
              height: '100%',
              background: 'rgba(99, 102, 241, 0.08)',
              borderLeft: '1px solid var(--accent-primary)',
              borderRight: '1px solid var(--accent-primary)',
              boxSizing: 'border-box',
            }}
          >
            <div style={{ position: 'absolute', inset: 0, borderTop: '2px solid var(--accent-primary)', borderBottom: '2px solid var(--accent-primary)', opacity: 0.8 }} />
          </div>
        </div>

        {/* Selected window hit target (pan). */}
        <div
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            handleStartDrag('middle', e.clientX);
          }}
          style={{
            position: 'absolute',
            left: `${leftPct}%`,
            width: `${widthPct}%`,
            height: '100%',
            cursor: disabled ? 'not-allowed' : dragMode === 'middle' ? 'grabbing' : 'grab',
            boxSizing: 'border-box',
          }}
        />

        {/* Left handle: Pause gap / play-bar centered on the selection's left edge. */}
        <div
          role="button"
          aria-pressed={leftFollow}
          aria-label={leftFollow ? 'Left edge following now' : 'Left edge fixed in time'}
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            handleStartDrag('left', e.clientX);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            clearLeftClickTimer();
            if (!disabled) onChange([minTime, value[1]]);
          }}
          title={disabled ? undefined : leftFollow
            ? 'Following now — window width stays fixed, brush shrinks on the track. Click to fix in time · drag to move · double-click to jump to the start.'
            : 'Fixed in time — charts compress as live extends. Click to follow now · drag to move · double-click to jump to the start.'}
          style={{
            position: 'absolute',
            // Pause: 15px icon → center (gap between bars) on the edge.
            // Play: 4px bar centered on the edge; Play sits just to the right.
            left: leftFollow ? `calc(${leftPct}% - 5px)` : `calc(${leftPct}% - 7.5px)`,
            width: leftFollow ? 26 : 15,
            height: '100%',
            cursor: disabled ? 'not-allowed' : dragMode === 'left' ? 'ew-resize' : 'pointer',
            zIndex: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: leftFollow ? 'flex-start' : 'center',
            gap: 2,
            color: 'var(--accent-primary)',
          }}
        >
          {leftFollow ? (
            <>
              <span
                style={{
                  width: 4,
                  height: 14,
                  marginLeft: 3, // center the 4px bar in the first 10px (= on the edge)
                  borderRadius: 2,
                  background: 'currentColor',
                  border: '1px solid var(--border-color)',
                  flexShrink: 0,
                }}
              />
              <Play size={12} fill="none" aria-hidden style={{ marginLeft: 1 }} />
            </>
          ) : (
            <Pause size={15} fill="currentColor" aria-hidden />
          )}
        </div>




        {/* Right resize handle — when paused at the live edge: bar + FF button to its right. */}
        <div
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            handleStartDrag('right', e.clientX);
          }}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!disabled) onChange([value[0], maxTime]);
          }}
          title={disabled ? undefined : rightPinned
            ? 'Pinned to the live edge — follows as new telegrams arrive. Drag to unpin.'
            : 'Drag to adjust · double-click to pin to the live edge'}
          style={{
            position: 'absolute',
            // Bar centered on the edge; FF button (pause only) sits to its right.
            left: `calc(${rightPct}% - 5px)`,
            width: ffVisible ? 30 : 10,
            height: '100%',
            cursor: handleCursor,
            zIndex: 10,
            display: 'flex',
            alignItems: 'center',
            justifyContent: ffVisible ? 'flex-start' : 'center',
            gap: 2,
            color: 'var(--accent-primary)',
          }}
        >
          <div
            style={{
              width: 4,
              height: 14,
              marginLeft: ffVisible ? 3 : 0, // center the 4px bar in the first 10px
              borderRadius: 2,
              background: 'currentColor',
              border: '1px solid var(--border-color)',
              flexShrink: 0,
              pointerEvents: 'none',
            }}
          />
          {ffVisible && (
            <button
              type="button"
              className="icon-button"
              aria-label="Jump to now"
              title={isManualPause
                ? 'Jump to now — mix in pause-buffer telegrams, stay paused'
                : 'Jump to now and go live'}
              onMouseDown={(e) => {
                // Don't start a right-handle drag from the FF button.
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (!disabled) onJumpToNow?.();
              }}
              onMouseEnter={(e) => {
                e.currentTarget.style.color = 'var(--success)';
              }}
              onMouseLeave={(e) => {
                e.currentTarget.style.color = 'var(--text-main)';
              }}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 0,
                margin: 0,
                border: 'none',
                background: 'transparent',
                color: 'var(--text-main)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                lineHeight: 0,
              }}
            >
              <FastForward size={15} fill="currentColor" strokeWidth={2.25} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
