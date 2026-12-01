import React, { useRef, useState, useMemo, useLayoutEffect, useSyncExternalStore, useEffect } from 'react';
import { FastForward, Pause, Rewind } from 'lucide-react';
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
import { clearLiveScales, getBrushLive, publishLiveWindow, subscribeBrushLive } from '../utils/chartLiveScale';

/** How often the overview backdrop follows a buffer that is filling. */
const OVERVIEW_INTERVAL_MS = 500;

interface TimeBrushProps {
  minTime: number;
  maxTime: number;
  value: [number, number];
  onChange: (value: [number, number]) => void;
  /**
   * Handle double-click snaps (left→min / right→max). Prefer an animated
   * path from the parent; falls back to `onChange` when unset.
   */
  onAnimatedChange?: (value: [number, number]) => void;
  /** Pointer went down on a handle or the window — cancel an in-flight zoom anim. */
  onGestureStart?: () => void;
  /** Auto-pause while following: right-handle mousedown, or middle-pan off the live edge. */
  onLeaveLiveEdge?: () => void;
  telegrams: Telegram[];
  /**
   * Left edge mode: false = fixed in absolute time; true = window width locked,
   * left wanders with the right/live edge.
   */
  leftFollow?: boolean;
  /** Click the mode icon left of the left handle toggles fixed ↔ follow-now. */
  onToggleLeftFollow?: () => void;
  /** Buffer is live-following (status-pill Play). Colours the follow-now icon. */
  following?: boolean;
  /** Right handle pinned to the live edge, tracking new telegrams (#341). */
  rightPinned?: boolean;
  /**
   * Click the FF icon right of the right handle — jump/catch up to now.
   * `goLive` is set on Ctrl/Cmd-click (manual pause: mix backlog and resume).
   */
  onJumpToNow?: (opts?: { goLive?: boolean }) => void;
  /**
   * Resume live. Handle double-click calls this unless the pause is manual.
   * A right-handle drag released on the FF button does too: always on the green
   * FF, and on the blue FF only while Ctrl/Cmd is held (`goLive`).
   */
  onGoLive?: (opts?: { goLive?: boolean }) => void;
  /**
   * Show FF right of the right handle (paused only). Prefer omitting while live;
   * when unset, derived from `following` (hidden while live).
   */
  showFf?: boolean;
  /** Manual pause: blue FF (mix backlog, stay paused). Auto: green FF (go live). */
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
    // Colourless marks: light grey (`--text-dim`), not the bright main text.
    dim: pick('--text-dim', '#94a3b8'),
  };
}

export const TimeBrush: React.FC<TimeBrushProps> = ({
  minTime,
  maxTime,
  value,
  onChange,
  onAnimatedChange,
  onGestureStart,
  onLeaveLiveEdge,
  telegrams,
  leftFollow = false,
  onToggleLeftFollow,
  following = false,
  rightPinned = false,
  onJumpToNow,
  onGoLive,
  showFf,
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
  const [dragMode, setDragMode] = useState<'left' | 'right' | 'middle' | 'region' | null>(null);
  const dragStartRef = useRef<{ x: number; val: [number, number] } | null>(null);

  const range = maxTime - minTime;
  const brushLive = useSyncExternalStore(subscribeBrushLive, getBrushLive, getBrushLive);
  // While a drag or zoom anim is in flight the parent zoom state stays put.
  const shown = brushLive ?? value;
  // Drop the live window once the committed value has caught up (no snap-back).
  useEffect(() => {
    const live = getBrushLive();
    if (!live) return;
    if (Math.abs(live[0] - value[0]) < 1 && Math.abs(live[1] - value[1]) < 1) {
      clearLiveScales();
    }
  }, [value]);
  useEffect(() => () => clearLiveScales(), []);
  const leftPct = range > 0 ? ((shown[0] - minTime) / range) * 100 : 0;
  const rightPct = range > 0 ? ((shown[1] - minTime) / range) * 100 : 100;
  const widthPct = Math.max(0, rightPct - leftPct);
  // A window already covering the buffer has nothing to pan. A drag there
  // draws a new range instead.
  const edgeEps = Math.max(1000, range * 0.005);
  const spansDomain = range > 0 && shown[0] <= minTime + edgeEps && shown[1] >= maxTime - edgeEps;
  // Always the auto-pause grey (`--text-dim`) — including live/follow mode.
  const chromeColor = 'var(--text-dim)';
  const chromeWash = `color-mix(in srgb, ${chromeColor} 6%, transparent)`;
  // Left-edge mode: always Pause — accent = fixed in time, grey = following now.
  const leftModeColor = leftFollow ? 'var(--text-dim)' : 'var(--accent-primary)';
  // Right-edge FF (hidden while live). Manual = accent blue; auto-pause = signal green.
  // `showFf` overrides when passed; otherwise derived from live/follow state.
  const showRightFf = showFf !== undefined ? showFf : !following;
  const rightFfColor = isManualPause ? 'var(--accent-primary)' : 'var(--success-signal)';
  // Left-edge rewind: only while the left handle is off the buffer start.
  const showRewind = !disabled && shown[0] > minTime + 1;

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
      // Nudge 5 CSS px up so grips don't cover the top stripe.
      ctx.clearRect(0, 0, w, h);
      const bandH = Math.max(1, Math.floor(h / 2));
      const y0 = Math.max(0, h - bandH - Math.round(5 * dpr));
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
  // before a useEffect could subscribe.
  const dragCtxRef = useRef({
    minTime, maxTime, range, onChange, onGestureStart, onLeaveLiveEdge, following, disabled,
    isManualPause, onGoLive,
  });
  // eslint-disable-next-line react-hooks/refs -- document drag listeners read the latest props
  dragCtxRef.current = {
    minTime, maxTime, range, onChange, onGestureStart, onLeaveLiveEdge, following, disabled,
    isManualPause, onGoLive,
  };

  const handleStartDrag = (mode: 'left' | 'right' | 'middle' | 'region', clientX: number) => {
    if (disabled) return;
    onGestureStart?.();
    // Grabbing the right handle while live is enough to auto-pause (no move needed).
    if (mode === 'right' && following) onLeaveLiveEdge?.();
    setDragMode(mode);
    // Cache track geometry for the drag — getBoundingClientRect every move is costly.
    const startRect = containerRef.current?.getBoundingClientRect();
    const trackWidth = startRect?.width ?? 0;
    const trackLeft = startRect?.left ?? 0;
    const timeAt = (clientX: number) => {
      const ctx = dragCtxRef.current;
      if (trackWidth <= 0 || ctx.range <= 0) return ctx.minTime;
      const t = ctx.minTime + ((clientX - trackLeft) / trackWidth) * ctx.range;
      return Math.min(ctx.maxTime, Math.max(ctx.minTime, t));
    };
    // Region: the press is one end of the new window, not a pan of the old one.
    const anchorTime = timeAt(clientX);
    dragStartRef.current = { x: clientX, val: mode === 'region' ? [anchorTime, anchorTime] : [...shown] };

    let moved = false;
    let pending: [number, number] | null = null;
    // Survives rAF flushes so mouseup can still commit after the last live
    // frame already cleared `pending`.
    let lastPublished: [number, number] | null = null;
    // Right-handle mousedown already paused; middle-pan still pauses when the
    // window's right edge leaves the live domain.
    let leftLiveEdge = mode === 'right' && following;
    let raf = 0;
    const flushPending = (commit: boolean) => {
      raf = 0;
      if (pending) {
        lastPublished = pending;
        pending = null;
        // Move plots + handles now. Parent zoom waits until pointer-up.
        publishLiveWindow(lastPublished[0], lastPublished[1]);
        const ctx = dragCtxRef.current;
        if (!leftLiveEdge && ctx.following && ctx.onLeaveLiveEdge) {
          const eps = Math.max(1000, ctx.range * 0.005);
          if (lastPublished[1] < ctx.maxTime - eps) {
            leftLiveEdge = true;
            ctx.onLeaveLiveEdge();
          }
        }
      }
      if (commit && lastPublished) {
        dragCtxRef.current.onChange(lastPublished);
      }
    };
    const scheduleChange = (next: [number, number]) => {
      pending = next;
      if (raf) return;
      raf = requestAnimationFrame(() => flushPending(false));
    };

    const handleMouseMove = (e: MouseEvent) => {
      const start = dragStartRef.current;
      const ctx = dragCtxRef.current;
      if (!start || trackWidth <= 0) return;

      if (Math.abs(e.clientX - start.x) >= CLICK_SLOP) moved = true;
      if (!moved) return;

      const deltaX = e.clientX - start.x;
      const deltaTime = (deltaX / trackWidth) * ctx.range;

      let nextLeft = start.val[0];
      let nextRight = start.val[1];
      const minGap = 1000;

      if (mode === 'region') {
        const pointer = timeAt(e.clientX);
        nextLeft = Math.min(start.val[0], pointer);
        nextRight = Math.max(start.val[0], pointer);
        if (nextRight - nextLeft < minGap) {
          if (pointer >= start.val[0]) {
            nextRight = Math.min(ctx.maxTime, nextLeft + minGap);
            nextLeft = Math.max(ctx.minTime, nextRight - minGap);
          } else {
            nextLeft = Math.max(ctx.minTime, nextRight - minGap);
            nextRight = Math.min(ctx.maxTime, nextLeft + minGap);
          }
        }
      } else if (mode === 'left') {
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

      scheduleChange([nextLeft, nextRight]);
    };

    const handleMouseUp = (e: MouseEvent) => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
      // Land on the latest pointer position even if the frame has not run yet.
      flushPending(true);
      // Releasing a right-handle drag on the FF button resumes live: always on
      // the green FF, and on the blue one only with Ctrl/Cmd held.
      if (mode === 'right') {
        const node = e.target instanceof Element ? e.target : null;
        if (node?.closest('[data-timebrush-ff]')) {
          const ctx = dragCtxRef.current;
          const ctrl = e.ctrlKey || e.metaKey;
          if (!ctx.isManualPause) ctx.onGoLive?.();
          else if (ctrl) ctx.onGoLive?.({ goLive: true });
        }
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
          <span>{formatTime(shown[0])}</span>
          <span style={{ fontWeight: 500, color: 'var(--text-main)' }}>Pan & Zoom Timeline</span>
          <span>{formatTime(shown[1])}</span>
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
            data-timebrush-chrome=""
            style={{
              position: 'absolute',
              left: `${leftPct}%`,
              width: `${widthPct}%`,
              height: '100%',
              background: chromeWash,
              border: `1px solid ${chromeColor}`,
              boxSizing: 'border-box',
              color: chromeColor,
              opacity: 0.85,
            }}
          />
        </div>

        {/* Track: drag a span and the window becomes that span. */}
        <div
          aria-label="Drag to set the range"
          onMouseDown={(e) => {
            if (e.button !== 0) return;
            e.preventDefault();
            handleStartDrag('region', e.clientX);
          }}
          style={{
            position: 'absolute',
            inset: 0,
            cursor: disabled ? 'not-allowed' : 'crosshair',
          }}
        />

        {/* Selected window hit target (pan). Hidden while the window is the
            whole buffer — that drag sets a new range instead. */}
        {!spansDomain && (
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
        )}

        {/* Left edge: handle at leftPct; pause glued to its left, rewind further
            left while the handle is off the buffer start (same group → no chase lag). */}
        <div
          style={{
            position: 'absolute',
            left: `calc(${leftPct}% - 4px)`,
            width: 8,
            height: '100%',
            zIndex: 10,
          }}
        >
          {showRewind && (
            <button
              type="button"
              className="icon-button"
              aria-label="Rewind to start"
              title={disabled ? undefined : 'Animate the left edge to the start'}
              disabled={disabled}
              onMouseDown={(e) => {
                // Don't start a left-handle drag from the rewind button.
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                if (disabled) return;
                const next: [number, number] = [minTime, shown[1]];
                (onAnimatedChange ?? onChange)(next);
              }}
              style={{
                position: 'absolute',
                right: 'calc(100% + 14px)',
                top: 0,
                width: 14,
                height: '100%',
                zIndex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                padding: 0,
                margin: 0,
                border: 'none',
                background: 'transparent',
                color: 'var(--text-dim)',
                cursor: disabled ? 'not-allowed' : 'pointer',
                lineHeight: 0,
              }}
            >
              <Rewind size={13} fill="none" strokeWidth={2.25} aria-hidden />
            </button>
          )}
          <button
            type="button"
            className="icon-button"
            aria-pressed={leftFollow}
            aria-label={leftFollow
              ? 'Left edge following now'
              : 'Left edge fixed in time'}
            title={leftFollow
              ? 'Following now — window width stays fixed. Click to fix the left edge in time.'
              : 'Fixed in time — charts compress as live extends. Click to follow now with a constant window width.'}
            // Stay clickable on an empty/disabled track (after Clear) so the
            // fixed ↔ follow-now mode can be set before telegrams return.
            onMouseDown={(e) => {
              // Don't start a left-handle drag from the mode icon.
              e.stopPropagation();
            }}
            onClick={(e) => {
              e.stopPropagation();
              onToggleLeftFollow?.();
            }}
            style={{
              position: 'absolute',
              right: '100%',
              top: 0,
              width: 14,
              height: '100%',
              zIndex: 1,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'flex-end',
              padding: 0,
              margin: 0,
              border: 'none',
              background: 'transparent',
              color: leftModeColor,
              cursor: 'pointer',
              lineHeight: 0,
            }}
          >
            <Pause size={13} fill="currentColor" aria-hidden />
          </button>
          <div
            aria-label="Left TimeBrush handle"
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              handleStartDrag('left', e.clientX);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (disabled) return;
              const next: [number, number] = [minTime, shown[1]];
              (onAnimatedChange ?? onChange)(next);
              if (!isManualPause) onGoLive?.();
            }}
            title={disabled ? undefined : 'Drag to adjust · double-click to jump to the start and go live unless paused manually'}
            style={{
              width: '100%',
              height: '100%',
              cursor: disabled ? 'not-allowed' : 'ew-resize',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: chromeColor,
            }}
          >
            <div
              aria-hidden
              style={{
                width: 2,
                height: 12,
                borderRadius: 1,
                background: 'currentColor',
                flexShrink: 0,
                pointerEvents: 'none',
                opacity: 0.9,
              }}
            />
          </div>
        </div>

        {/* Right edge: handle at rightPct; FF absolutely glued to its right
            (same group → no chase lag). Hidden while live. */}
        <div
          style={{
            position: 'absolute',
            left: `calc(${rightPct}% - 4px)`,
            width: 8,
            height: '100%',
            zIndex: 10,
          }}
        >
          <div
            aria-label="Right TimeBrush handle"
            onMouseDown={(e) => {
              if (e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              handleStartDrag('right', e.clientX);
            }}
            onDoubleClick={(e) => {
              e.stopPropagation();
              if (disabled) return;
              const next: [number, number] = [shown[0], maxTime];
              (onAnimatedChange ?? onChange)(next);
              if (!isManualPause) onGoLive?.();
            }}
            title={disabled ? undefined : rightPinned
              ? 'Pinned to the live edge — follows as new telegrams arrive. Drag to unpin. Double-click goes live unless paused manually.'
              : 'Drag to adjust · double-click to pin to the live edge and go live unless paused manually'}
            style={{
              width: '100%',
              height: '100%',
              cursor: handleCursor,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: chromeColor,
            }}
          >
            <div
              aria-hidden
              style={{
                width: 2,
                height: 12,
                borderRadius: 1,
                background: 'currentColor',
                flexShrink: 0,
                pointerEvents: 'none',
                opacity: 0.9,
              }}
            />
          </div>
          {showRightFf && (
            <button
              type="button"
              className="icon-button"
              aria-label="Jump to now"
              data-timebrush-ff=""
              title={isManualPause
                ? 'Jump to now — mix in pause-buffer telegrams, stay paused. Ctrl-click also goes live, as does releasing a right-handle drag here with Ctrl.'
                : 'Jump to now and go live. Releasing a right-handle drag here does the same.'}
              // Stay clickable after Clear (track disabled on the placeholder
              // domain) so FF can mix the pause backlog / go live.
              onMouseDown={(e) => {
                // Don't start a right-handle drag from the FF button.
                e.stopPropagation();
              }}
              onClick={(e) => {
                e.stopPropagation();
                const goLive = isManualPause && (e.ctrlKey || e.metaKey);
                onJumpToNow?.(goLive ? { goLive: true } : undefined);
              }}
              style={{
                position: 'absolute',
                left: '100%',
                top: 0,
                width: 14,
                height: '100%',
                zIndex: 1,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                padding: 0,
                margin: 0,
                border: 'none',
                background: 'transparent',
                color: rightFfColor,
                cursor: 'pointer',
                lineHeight: 0,
              }}
            >
              <FastForward size={13} fill="currentColor" strokeWidth={2.25} aria-hidden />
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
