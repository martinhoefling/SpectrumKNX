import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { Telegram } from '../hooks/useWebSocket';
import { useChartData } from '../hooks/useChartData';
import { MixedChart } from './MixedChart';
import { TimelineChart } from './TimelineChart';
import { EventDotsChart } from './EventDotsChart';
import { TimeBrush } from './TimeBrush';
import { Link2, Check } from 'lucide-react';
import { getPref, setPref } from '../utils/prefs';
import { expandDegenerateRange, telegramTimeSpan } from '../utils/timeRange';
import {
  clearLiveScales,
  getChartLive,
  publishChartScale,
  publishLiveWindow,
} from '../utils/chartLiveScale';
import { splitLockedBuckets } from '../utils/chartLock';
import { sharedLeftGutter } from '../utils/chartGutter';
import { CLICK_SLOP, RIGHT_VALUE_BAND } from '../utils/chartPointer';
import { useHeaderActionsSlot } from './HeaderActionsSlot';
import { ExportIcon } from './ExportIcon';
import { DateTimeInline } from './TelegramWhenJump';
import { markedDotsFromTelegrams, type MarkedDotSpec } from '../utils/chartMarkedDots';
import { anchorKey } from '../utils/anchorKey';
import type { MarkColorIndexMap } from '../utils/markColors';

/** From a chart card's outer edge to its plot: border only (cards have no padding). */
const CHART_CARD_INSET = 1;
/** Room the header's title and target count take left of the pan & zoom timeline. */
const HEADER_TITLE_WIDTH = 150;
/**
 * Trailing room between the left date/time and the TimeBrush / plot y-axis —
 * at least one icon-button footprint so the left gap is never tighter than the
 * right (share-link) side.
 */
const LEFT_EDGE_ICON_SLOT = 28;
/** A click in a chart waits this long before it pauses, so a double-click can cancel it. */
const PAUSE_CLICK_DELAY_MS = 220;
/** Floor for the plot area when SP/Focus squeeze the mid column — scroll instead of crush. */
const PLOT_MIN_WIDTH = 400;

interface VisualizerProps {
  telegrams: Telegram[];
  /** GAs to plot — picked in the Focus pane, not here. */
  selectedTargets: string[];
  /** Returns a shareable URL for the current view (#150); shows a Copy-link button when set. */
  getShareLink?: () => string;
  /** Chart-area-only rendering for iframe/dashboard embedding (#150). */
  embed?: boolean;
  zoomRange?: [number, number] | null;
  onZoomRangeChange?: (range: [number, number] | null) => void;
  /** Click on a chart's time ruler or a telegram dot: navigate to the telegram
   * list around that timestamp (#308). `chartTargets` are the group addresses
   * plotted in the chart that was clicked. */
  onTimeClick?: (ms: number, chartTargets?: string[]) => void;
  /** Click on a mark dot: open the telegram list on that telegram. */
  onGotoTelegram?: (telegram: Telegram) => void;
  /** Whether the view follows live data: the charts' right edge moves on with
   * the clock and each series' current value shows right of the plot. */
  following?: boolean;
  /** A click in a chart while following: stop following. */
  onPauseFollow?: () => void;
  /** Show a GA's telegrams in the telegram list (legend click, #521). */
  onShowGaTelegrams?: (address: string) => void;
  /** List overview inputs mirrored into the TimeBrush backdrop. */
  markedKeys?: readonly string[];
  markColorIndices?: MarkColorIndexMap;
  selectedKeys?: readonly string[];
  lastSelectedKey?: string | null;
  contextKeys?: ReadonlySet<string> | readonly string[] | null;
  contextDimmed?: boolean;
  /** Manual pause: FF mixes backlog and stays paused. Auto: FF goes live. */
  isManualPause?: boolean;
  /**
   * Mix pause-buffer telegrams into the charts (manual) or resume live (auto).
   * `goLive` forces resume on Ctrl-click during manual pause.
   */
  onCatchUp?: (opts?: { goLive?: boolean }) => void;
}

export const Visualizer: React.FC<VisualizerProps> = ({
  telegrams, selectedTargets, getShareLink, embed = false,
  zoomRange, onZoomRangeChange, onTimeClick, onGotoTelegram, onShowGaTelegrams,
  following = false, onPauseFollow,
  markedKeys, markColorIndices, selectedKeys, lastSelectedKey, contextKeys, contextDimmed,
  isManualPause = false, onCatchUp,
}) => {

  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const headerActionsEl = useHeaderActionsSlot();

  // Datatype chosen per group address for GAs with no DPT in the project, so
  // their raw payloads can be decoded and plotted (#315). Persisted so the
  // choice survives reloads.
  const [dptOverrides] = useState<Record<string, string>>(() => {
    try {
      return JSON.parse(getPref('vizDptOverrides') || '{}') as Record<string, string>;
    } catch {
      return {};
    }
  });

  const { buckets, minTime, maxTime, addressToUnit } = useChartData(telegrams, selectedTargets, dptOverrides);

  // Mark overlays from the telegram list (not only series.keys), so colourless
  // rail marks still show when that telegram was omitted from the numeric matrix.
  const markedDots = useMemo(
    () => markedDotsFromTelegrams(telegrams, markedKeys),
    [telegrams, markedKeys],
  );
  const telegramByKey = useMemo(() => {
    const m = new Map<string, Telegram>();
    for (const t of telegrams) m.set(anchorKey(t), t);
    return m;
  }, [telegrams]);
  const handleMarkedDotClick = useCallback((dot: MarkedDotSpec) => {
    const telegram = telegramByKey.get(dot.key)
      ?? telegrams.find(t => anchorKey(t) === dot.key);
    if (telegram) onGotoTelegram?.(telegram);
  }, [telegramByKey, telegrams, onGotoTelegram]);

  const [stepped, setStepped] = useState(() => getPref('chartStepped') !== 'false');
  const [showDots, setShowDots] = useState(() => getPref('chartDots') !== 'false');
  /** Full-height event guides across binary/timeline charts (off → bar-local only). */
  const [showVlines, setShowVlines] = useState(() => getPref('chartVlines') !== 'false');
  const [linkCopied, setLinkCopied] = useState(false);

  // Per-metric chart "lock" (#349): a locked chart stops taking further GAs of
  // its unit — the next one selected spawns a new chart instead of crowding
  // the existing one. Thresholds are "GAs assigned so far" counts (by
  // selection order) at each lock action; see utils/chartLock.ts.
  const [lockThresholds, setLockThresholds] = useState<Record<string, number[]>>({});
  const displayBuckets = useMemo(
    () => splitLockedBuckets(buckets, selectedTargets, addressToUnit, lockThresholds),
    [buckets, selectedTargets, addressToUnit, lockThresholds]
  );
  // One left gutter for every chart on screen, so all time axes start at the
  // same column and an instant lines up down the page.
  // The header date/time sits over this gutter; the TimeBrush / plot start where
  // it ends. Floor at the title width, plus a trailing icon slot so the gap
  // before the brush is at least as generous as on the right.
  const leftGutter = useMemo(() => {
    const needed = sharedLeftGutter(displayBuckets.map(g => g.bucket));
    const base = embed ? needed : Math.max(needed, HEADER_TITLE_WIDTH - CHART_CARD_INSET);
    return base + LEFT_EDGE_ICON_SLOT;
  }, [displayBuckets, embed]);
  // `openGroupSize` is the currently-open chart's own GA count (for that
  // unit), read fresh from `displayBuckets` at the call site. If the most
  // recent threshold exactly equals it, nothing has been added since that
  // lock — toggling again undoes it; otherwise a new lock closes it off.
  const toggleLock = (unit: string, openGroupSize: number) => {
    setLockThresholds(prev => {
      const existing = prev[unit] ?? [];
      const alreadyLocked = existing.length > 0 && existing[existing.length - 1] === openGroupSize;
      const next = alreadyLocked ? existing.slice(0, -1) : [...existing, openGroupSize];
      return { ...prev, [unit]: next };
    });
  };

  // Full buffer span (not only plotted GAs). First display / reset zoom puts
  // both TimeBrush handles at the buffer ends (selection = entire buffer).
  const bufferSpan = useMemo(() => telegramTimeSpan(telegrams), [telegrams]);
  const bufferDomain = useMemo(
    () => (bufferSpan ? expandDegenerateRange(bufferSpan[0], bufferSpan[1]) : null),
    [bufferSpan],
  );
  // No plottable data yet: still show the TimeBrush over a padded "now" window
  // so the visu header stays usable (targets / FF / captions) without charts.
  const noPlotDomain = minTime === null || maxTime === null;
  const defaultRange = useMemo<[number, number]>(() => {
    if (bufferDomain) return bufferDomain;
    if (noPlotDomain) {
      // eslint-disable-next-line react-hooks/purity -- nothing to plot yet, so the window sits around the current time
      const now = Date.now();
      return expandDegenerateRange(now, now);
    }
    // Pad a zero-width extent (a single telegram, or several at the same instant)
    // so the time axis renders real times instead of collapsing to 00:00 (#239).
    return expandDegenerateRange(minTime!, maxTime!);
  }, [bufferDomain, minTime, maxTime, noPlotDomain]);

  // The ruler gets the same padding as the charts, so it stays on screen for
  // a single telegram too. There is nothing to zoom into then: the padded
  // domain is a placeholder, not a real range.
  const singleInstant = bufferSpan != null
    ? bufferSpan[0] >= bufferSpan[1]
    : minTime !== null && maxTime !== null && minTime >= maxTime;
  const rulerDomain: [number, number] = bufferDomain
    ?? (noPlotDomain || singleInstant ? defaultRange : [minTime!, maxTime!]);
  const rulerDisabled = (bufferSpan == null && noPlotDomain) || singleInstant;

  const [internalZoomRange, setInternalZoomRange] = useState<[number, number] | null>(null);
  const currentZoomRange = zoomRange !== undefined ? zoomRange : internalZoomRange;

  // Right edge pin (#341): handle at the domain edge keeps tracking it.
  // Left edge is a separate toggle (fixed absolute time vs follow-now width).
  const [edgePinned, setEdgePinned] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  /** Left edge follows now with a constant window width (vs fixed absolute time). */
  const [leftFollow, setLeftFollow] = useState(false);
  /** Locked window width (ms) while leftFollow is on. */
  const [leftWindowMs, setLeftWindowMs] = useState(0);
  // FF snapped the right edge to wall-clock now (even while paused). Cleared
  // when the user pans/zooms the right handle away from that edge.
  const [holdNowEdge, setHoldNowEdge] = useState(false);
  /** In-flight FF pan animation (charts slide left toward now). */
  const ffAnimRef = useRef<number | null>(null);
  const [ffAnimating, setFfAnimating] = useState(false);
  /**
   * FF started with the right handle already on the brush's right edge: keep that
   * handle glued to the track's outer right while charts animate (pause-buffer mix).
   */
  const [ffStickRight, setFfStickRight] = useState(false);
  const cancelFfAnim = useCallback(() => {
    if (ffAnimRef.current != null) {
      cancelAnimationFrame(ffAnimRef.current);
      ffAnimRef.current = null;
    }
    setFfAnimating(false);
    setFfStickRight(false);
  }, []);
  useEffect(() => () => {
    if (ffAnimRef.current != null) cancelAnimationFrame(ffAnimRef.current);
  }, []);

  // The clock, ticking while the view follows live data.
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!following) return;
    const tick = () => setLiveNowMs(Date.now());
    // The first tick comes right away: the clock stood still while not following.
    const first = window.setTimeout(tick, 0);
    const interval = window.setInterval(tick, 1000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(interval);
    };
  }, [following]);
  // Domain extends to wall-clock now after FF (`holdNowEdge`). Play/follow
  // alone must not move the brush — charts may still run on to now when the
  // right handle is pinned to the data edge. Prefer the full buffer end so the
  // brush track matches the telegrams backdrop.
  const dataMax = bufferDomain?.[1] ?? maxTime;
  const dataMin = bufferDomain?.[0] ?? minTime;
  const domainMax = dataMax !== null && holdNowEdge
    ? Math.max(dataMax, liveNowMs)
    : dataMax;

  const setZoomRange = (val: [number, number] | null | ((prev: [number, number] | null) => [number, number] | null)) => {
    cancelFfAnim();
    const next = typeof val === 'function' ? val(currentZoomRange) : val;
    // When the parent owns zoomRange, skip the redundant local write (one less setState per drag frame).
    if (zoomRange === undefined) setInternalZoomRange(next);
    onZoomRangeChange?.(next);
    // Left follow mode toggles only via the mode icon — pan/zoom must not flip
    // it. While following, adopt the dragged window width.
    if (next && leftFollow) {
      setLeftWindowMs(Math.max(1000, next[1] - next[0]));
    }
    if (next && dataMin !== null && domainMax !== null) {
      const eps = Math.max(1000, (domainMax - dataMin) * 0.005);
      const rightAtEdge = next[1] >= domainMax - eps;
      setEdgePinned(prev => (
        prev.left === false && prev.right === rightAtEdge ? prev : { left: false, right: rightAtEdge }
      ));
      if (!rightAtEdge) {
        setHoldNowEdge(false);
        // Leaving the live edge on the TimeBrush = auto-pause the buffer
        // (same end state as scrolling the list away from live).
        if (following) onPauseFollow?.();
      }
    } else {
      setEdgePinned(prev => (prev.left === false && prev.right === false ? prev : { left: false, right: false }));
      if (next == null) setHoldNowEdge(false);
    }
  };

  const activeRange = useMemo<[number, number]>(() => {
    if (dataMin === null || dataMax === null) return defaultRange;
    // Null zoom (first display / reset) → full buffer.
    const base = currentZoomRange ?? defaultRange;
    const rightBound = domainMax ?? dataMax;
    // Pinned/hold-now right tracks the live domain max — including during an FF
    // that started already on the right edge (`ffStickRight`), so the handle
    // stays glued while charts catch up. Other FF anims slide the zoom range.
    const right = (holdNowEdge || edgePinned.right) && (!ffAnimating || ffStickRight)
      ? rightBound
      : Math.max(dataMin + 1000, Math.min(rightBound, base[1]));
    // Follow-now: constant window width → left wanders with right/live; the
    // selection shrinks on the growing buffer track; charts keep a stable span.
    // Fixed: absolute left → charts compress as live extends past that anchor.
    // While FF animates, left comes from the sliding range (not follow math).
    const left = leftFollow && !ffAnimating
      ? Math.max(dataMin, right - Math.max(1000, leftWindowMs))
      : Math.max(dataMin, Math.min(right - 1000, base[0]));
    return [left, Math.max(left + 1000, right)];
  }, [currentZoomRange, dataMin, dataMax, domainMax, defaultRange, edgePinned.right, holdNowEdge, ffAnimating, ffStickRight, leftFollow, leftWindowMs]);

  // Live scale stays until the committed zoom matches it, so a parent setState
  // does not snap the plots back to the pre-gesture window for a frame.
  useEffect(() => {
    const live = getChartLive();
    if (!live || !currentZoomRange) return;
    if (Math.abs(live[0] - currentZoomRange[0]) < 1 && Math.abs(live[1] - currentZoomRange[1]) < 1) {
      clearLiveScales();
    }
  }, [currentZoomRange]);

  const toggleLeftFollow = useCallback(() => {
    if (dataMin === null || dataMax === null) return;
    const [left, right] = activeRange;
    if (leftFollow) {
      // → fixed: freeze the current left absolute time into the zoom range.
      setLeftFollow(false);
      const next: [number, number] = [left, right];
      setInternalZoomRange(next);
      onZoomRangeChange?.(next);
      return;
    }
    // → follow now: lock current window width; left will track right − width.
    setLeftWindowMs(Math.max(1000, right - left));
    setLeftFollow(true);
  }, [leftFollow, dataMin, dataMax, activeRange, onZoomRangeChange]);

  // Charts: while following with the right handle on the data edge, run on to
  // wall-clock now (gap after the last telegram). During/after FF the animated
  // activeRange carries both edges (constant window → charts slide left).
  // Stick-right FF: brush handle stays on domain max; charts use the sliding zoom.
  const atLiveEdge = following && dataMax !== null && (currentZoomRange === null || edgePinned.right);
  const chartMaxTime = ffAnimating && ffStickRight && currentZoomRange
    ? currentZoomRange[1]
    : holdNowEdge
      ? activeRange[1]
      : dataMax !== null && atLiveEdge
        ? Math.max(dataMax, liveNowMs)
        : activeRange[1];
  const chartMinTime = ffAnimating && ffStickRight && currentZoomRange
    ? currentZoomRange[0]
    : activeRange[0];

  /**
   * Ease the zoom window from the current view to `to`. Bypass `setZoomRange`
   * during the rAF loop so each frame does not cancel the anim. Handle
   * double-clicks and FF share this path so the charts slide with the brush.
   */
  const animateZoomTo = useCallback((
    to: [number, number],
    opts?: { stickRight?: boolean; skipSettle?: boolean },
  ) => {
    const [fromL, fromR] = activeRange;
    const [toL, toR] = to;
    const travel = Math.max(Math.abs(toL - fromL), Math.abs(toR - fromR));

    const applyFrame = (next: [number, number]) => {
      // Parent-owned zoom stays frozen until the anim ends — otherwise every
      // frame re-renders the whole app. Plots (and, unless stick-right, the
      // handles) follow this window directly.
      if (opts?.stickRight) publishChartScale(next[0], next[1]);
      else publishLiveWindow(next[0], next[1]);
      if (zoomRange === undefined) setInternalZoomRange(next);
    };

    const commitRange = (next: [number, number]) => {
      applyFrame(next);
      onZoomRangeChange?.(next);
    };

    const settlePins = (next: [number, number]) => {
      if (leftFollow) {
        setLeftWindowMs(Math.max(1000, next[1] - next[0]));
      }
      if (dataMin !== null && domainMax !== null) {
        const eps = Math.max(1000, (domainMax - dataMin) * 0.005);
        const rightAtEdge = next[1] >= domainMax - eps;
        setEdgePinned(prev => (
          prev.left === false && prev.right === rightAtEdge ? prev : { left: false, right: rightAtEdge }
        ));
        if (!rightAtEdge) {
          setHoldNowEdge(false);
          if (following) onPauseFollow?.();
        }
      }
    };

    cancelFfAnim();
    // Tiny move — snap without a pointless remount/anim.
    if (travel < 40) {
      commitRange(to);
      if (!opts?.skipSettle) settlePins(to);
      return;
    }

    setFfStickRight(!!opts?.stickRight);
    setFfAnimating(true);
    const durationMs = Math.min(900, Math.max(400, travel / 12));
    const t0 = performance.now();
    const easeOutCubic = (t: number) => 1 - (1 - t) ** 3;

    const step = (t: number) => {
      const p = Math.min(1, (t - t0) / durationMs);
      const e = easeOutCubic(p);
      const next: [number, number] = [
        fromL + (toL - fromL) * e,
        fromR + (toR - fromR) * e,
      ];
      if (p < 1) {
        applyFrame(next);
        ffAnimRef.current = requestAnimationFrame(step);
        return;
      }
      ffAnimRef.current = null;
      commitRange(to);
      setFfAnimating(false);
      setFfStickRight(false);
      if (!opts?.skipSettle) settlePins(to);
    };
    ffAnimRef.current = requestAnimationFrame(step);
  }, [
    activeRange, onZoomRangeChange, cancelFfAnim, leftFollow,
    dataMin, domainMax, following, onPauseFollow, zoomRange,
  ]);

  const jumpToNow = useCallback((opts?: { goLive?: boolean }) => {
    const now = Date.now();
    setLiveNowMs(now);
    // Manual: mix pause buffer + stay paused (Ctrl → also go live). Auto: go live.
    if (!following) onCatchUp?.(opts?.goLive ? { goLive: true } : undefined);

    const [fromL, fromR] = activeRange;
    const edgeBound = domainMax ?? dataMax;
    const eps = edgeBound !== null && dataMin !== null
      ? Math.max(1000, (edgeBound - dataMin) * 0.005)
      : 1000;
    // Already on the brush's outer right → keep the handle glued there while
    // charts animate the catch-up / pause-buffer mix.
    const alreadyAtRightEdge = edgeBound !== null && fromR >= edgeBound - eps;

    setHoldNowEdge(true);
    setEdgePinned(prev => ({ ...prev, right: true }));

    const toR = Math.max(fromR, now);
    // Respect left-edge mode: follow-now keeps the same duration (left wanders);
    // fixed keeps the absolute left and the window grows toward now.
    const width = Math.max(1000, fromR - fromL);
    const toL = leftFollow
      ? (dataMin === null ? toR - width : Math.max(dataMin, toR - width))
      : fromL;
    if (leftFollow) setLeftWindowMs(Math.max(1000, toR - toL));

    // Pins already applied above — skip settle so we don't clear holdNowEdge.
    animateZoomTo([toL, toR], { stickRight: alreadyAtRightEdge, skipSettle: true });
  }, [following, onCatchUp, dataMin, dataMax, domainMax, activeRange, leftFollow, animateZoomTo]);

  // A click in a chart pauses following, like a click on a row of the telegram
  // list does. Delayed, so a double-click (which resets the zoom) cancels it.
  const pauseTimerRef = useRef<number | null>(null);
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const cancelPendingPause = () => {
    if (pauseTimerRef.current === null) return;
    window.clearTimeout(pauseTimerRef.current);
    pauseTimerRef.current = null;
  };
  useEffect(() => () => {
    if (pauseTimerRef.current !== null) window.clearTimeout(pauseTimerRef.current);
  }, []);

  const handleChartAreaMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    pressRef.current = { x: e.clientX, y: e.clientY };
  };
  const handleChartAreaClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!following || !onPauseFollow) return;
    const target = e.target as HTMLElement;
    // Only the charts themselves, not their legend toggle or resize handle.
    if (!target.closest('[data-chart-root]') || target.closest('button, [role="separator"]')) return;
    // The end of a drag that selected a range to zoom into.
    const press = pressRef.current;
    if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) >= CLICK_SLOP) return;
    cancelPendingPause();
    if (e.detail > 1) return;
    pauseTimerRef.current = window.setTimeout(() => {
      pauseTimerRef.current = null;
      onPauseFollow();
    }, PAUSE_CLICK_DELAY_MS);
  };

  // The ruler's track spans exactly the charts' plot area: it starts where the
  // shared left gutter ends and stops where the current-value band begins. A
  // scrollbar on the chart list narrows the charts, so it counts on the right.
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  useLayoutEffect(() => {
    const el = chartWrapperRef.current;
    if (!el) return;
    const obs = new ResizeObserver(() => setScrollbarWidth(el.offsetWidth - el.clientWidth));
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  // Cards fill the sheet edge-to-edge (and flush under the TimeBrush row).
  const chartsPad = 0;
  const rulerLeftInset = chartsPad + CHART_CARD_INSET + leftGutter;
  const rulerRightInset = chartsPad + CHART_CARD_INSET + RIGHT_VALUE_BAND + scrollbarWidth;
  // Like the telegram list's sheetMinWidth: keep a usable chart width when the
  // mid column is squeezed by the filter SP or Focus pane; the outer scrolls.
  const sheetMinWidth = leftGutter + PLOT_MIN_WIDTH + RIGHT_VALUE_BAND + 2 * chartsPad + 2 * CHART_CARD_INSET;

  const ruler = (
    <TimeBrush
      minTime={rulerDomain[0]}
      maxTime={domainMax ?? rulerDomain[1]}
      value={activeRange}
      onChange={setZoomRange}
      onAnimatedChange={animateZoomTo}
      onGestureStart={cancelFfAnim}
      onLeaveLiveEdge={onPauseFollow}
      telegrams={telegrams}
      leftFollow={leftFollow}
      onToggleLeftFollow={toggleLeftFollow}
      following={following}
      rightPinned={edgePinned.right}
      onJumpToNow={jumpToNow}
      isManualPause={isManualPause}
      compact
      disabled={rulerDisabled}
      markedKeys={markedKeys}
      markColorIndices={markColorIndices}
      selectedKeys={selectedKeys}
      lastSelectedKey={lastSelectedKey}
      contextKeys={contextKeys}
      contextDimmed={contextDimmed}
    />
  );

  const setSteppedMode = (next: boolean) => {
    setStepped(next);
    setPref('chartStepped', String(next));
  };

  const toggleDots = () => {
    setShowDots(d => {
      const next = !d;
      setPref('chartDots', String(next));
      return next;
    });
  };

  const toggleVlines = () => {
    setShowVlines(v => {
      const next = !v;
      setPref('chartVlines', String(next));
      return next;
    });
  };

  const exportPng = () => {
    window.print();
  };

  const copyShareLink = async () => {
    if (!getShareLink) return;
    const absolute = new URL(getShareLink(), window.location.href).toString();
    try {
      await navigator.clipboard.writeText(absolute);
      setLinkCopied(true);
      setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', absolute);
    }
  };

  // With no active zoom the charts should track the data as the buffer grows, so
  // a new (or history-loaded) telegram that extends the range stays on screen
  // instead of dropping off a frozen scale (#340). A user zoom freezes it (#281).
  const autoFollow = currentZoomRange === null;

  const charts = (
    <div
      ref={chartWrapperRef}
      data-testid="visualization-chart-area"
      onMouseDown={handleChartAreaMouseDown}
      onClick={handleChartAreaClick}
      style={{ flex: 1, overflowY: 'auto', padding: chartsPad }}
    >
      {displayBuckets.map(g => {
        // A time click is answered from the series of the chart it happened in.
        const handleTimeClick = (ms: number) => onTimeClick?.(ms, g.bucket.series.map(s => s.address));
        return g.bucket.isBinary ? (
          <TimelineChart key={g.key} bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime} showDots={showDots} showVlines={showVlines} autoFollow={autoFollow} onZoomRangeChange={setZoomRange} onTimeClick={handleTimeClick} onMarkedDotClick={handleMarkedDotClick} leftGutter={leftGutter} onGaClick={onShowGaTelegrams} showCurrentValueBand markedKeys={markedKeys} markedDots={markedDots} markColorIndices={markColorIndices} />
        ) : g.bucket.isEvents ? (
          <EventDotsChart key={g.key} bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime} showVlines={showVlines} autoFollow={autoFollow} onZoomRangeChange={setZoomRange} onTimeClick={handleTimeClick} onMarkedDotClick={handleMarkedDotClick} leftGutter={leftGutter} onGaClick={onShowGaTelegrams} showCurrentValueBand markedKeys={markedKeys} markedDots={markedDots} markColorIndices={markColorIndices} />
        ) : (
          <MixedChart
            key={g.key} bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime}
            leftGutter={leftGutter} heightKey={g.key}
            stepped={stepped} showDots={showDots} showVlines={showVlines} autoFollow={autoFollow} onZoomRangeChange={setZoomRange}
            groupLabel={g.groupCount > 1 ? `${g.groupIndex}/${g.groupCount}` : undefined}
            // Only the unit's currently-open chart is lockable; earlier ones are permanently closed (#349).
            locked={g.isLatest ? (lockThresholds[g.bucket.unit]?.at(-1) === g.bucket.series.length) : undefined}
            onToggleLock={g.isLatest ? () => toggleLock(g.bucket.unit, g.bucket.series.length) : undefined}
            onTimeClick={handleTimeClick}
            onMarkedDotClick={handleMarkedDotClick}
            showCurrentValueBand
            markedKeys={markedKeys}
            markedDots={markedDots}
            markColorIndices={markColorIndices}
          />
        );
      })}

      {buckets.length === 0 && selectedTargets.length > 0 && (
        <div style={{ color: 'var(--text-dim)', textAlign: 'center', marginTop: '3rem' }}>
          No plottable values (numeric or continuous) found for the selected targets.
        </div>
      )}
    </div>
  );

  if (embed) {
    return (
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden', background: 'var(--bg-subtle)' }}>
        {/* Pan & zoom timeline sits above the charts it controls (#308). */}
        <div style={{ padding: `${chartsPad}px ${rulerRightInset}px 0 ${rulerLeftInset}px`, flexShrink: 0 }}>
          {ruler}
        </div>
        {charts}
      </div>
    );
  }

  return (
    // Scrollport: when SP/Focus narrow the mid column below sheetMinWidth,
    // scroll horizontally instead of crushing the charts (same idea as TT).
    <div
      data-viz-h-scroll=""
      style={{
        flex: 1,
        minWidth: 0,
        minHeight: 0,
        overflowX: 'auto',
        overflowY: 'hidden',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <div
        style={{
          flex: 1,
          minWidth: sheetMinWidth,
          minHeight: 0,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {headerActionsEl && createPortal(
          <>
            <div
              className="tt-header-action-group"
              role="group"
              aria-label="Line interpolation"
              title="Stepped holds the last value; Linear interpolates between telegrams"
            >
              <button
                type="button"
                className="tt-header-action tt-header-action-quiet"
                aria-pressed={stepped}
                onClick={() => setSteppedMode(true)}
              >
                Stepped
              </button>
              <button
                type="button"
                className="tt-header-action tt-header-action-quiet"
                aria-pressed={!stepped}
                onClick={() => setSteppedMode(false)}
              >
                Linear
              </button>
            </div>
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              aria-pressed={showDots}
              onClick={toggleDots}
              title={showDots ? 'Hide telegram dots' : 'Show a dot at each telegram (makes cyclic repeats visible)'}
            >
              Dots
            </button>
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              aria-pressed={showVlines}
              onClick={toggleVlines}
              title={showVlines
                ? 'Event lines span the whole chart — click for bar-local only'
                : 'Event lines stay on the bar that changed — click for full-height guides'}
            >
              Vlines
            </button>
            <button
              type="button"
              className="tt-header-action"
              onClick={exportPng}
              title="Print / PDF Export"
            >
              <ExportIcon size={14} strokeWidth={2.25} />
              Export
            </button>
          </>,
          headerActionsEl,
        )}
        <div style={{ flex: 1, display: 'flex', overflow: 'hidden', minHeight: 0 }}>
          {/* Same surface as the active panel tab / list column header: --bg-tag
              on the glass panel, so the tab opens into a continuous sheet. */}
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', background: 'var(--bg-tag)', minWidth: 0, minHeight: 0 }}>
            {/* One row: left gutter spacer, pan & zoom timeline over the plot
                area (#308), clock and share link over the current-value band. */}
            <div style={{ padding: `1rem ${chartsPad}px`, display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border-color)', flexShrink: 0 }}>
              <div
                style={{
                  // Date/time hugs the TimeBrush left edge (flex-end). Trailing
                  // LEFT_EDGE_ICON_SLOT leaves room for the Pause icon glued to
                  // the left of the handle (TimeBrush: right: 100%).
                  width: rulerLeftInset - chartsPad, flexShrink: 0, boxSizing: 'border-box',
                  paddingLeft: '0.75rem', paddingRight: LEFT_EDGE_ICON_SLOT,
                  display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                  gap: '0.35rem',
                  minWidth: 0,
                }}
              >
                <span title="Left TimeBrush handle" style={{ minWidth: 0, maxWidth: '100%', textAlign: 'right' }}>
                  <DateTimeInline
                    timestamp={activeRange[0]}
                    style={{ fontSize: '0.72rem' }}
                  />
                </span>
              </div>

              <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                {ruler}
              </div>

              <div style={{
                width: rulerRightInset - chartsPad, flexShrink: 0, boxSizing: 'border-box',
                paddingLeft: '0.75rem',
                paddingRight: '0.75rem',
                display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.35rem',
                minWidth: 0,
              }}>
                {getShareLink && buckets.length > 0 && (
                  <button
                    className="icon-button"
                    onClick={() => void copyShareLink()}
                    aria-label={linkCopied ? 'Link copied' : 'Copy link'}
                    title={linkCopied ? 'Link copied' : 'Copy a shareable link to this visualization (filters, targets and time range)'}
                    style={{
                      display: 'flex', padding: '0.4rem',
                      border: '1px solid var(--border-color)', borderRadius: '7px',
                      color: linkCopied ? 'var(--success)' : undefined,
                    }}
                  >
                    {linkCopied ? <Check size={16} /> : <Link2 size={16} />}
                  </button>
                )}
                <span
                  title={holdNowEdge || atLiveEdge
                    ? 'Live now — right edge of the charts'
                    : 'Right TimeBrush handle'}
                >
                  <DateTimeInline
                    timestamp={(holdNowEdge || atLiveEdge) ? liveNowMs : activeRange[1]}
                    style={{ fontSize: '0.72rem' }}
                  />
                </span>
              </div>
            </div>

            {charts}
          </div>
        </div>
      </div>
    </div>
  );
};
