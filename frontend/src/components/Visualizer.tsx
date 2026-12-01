/* eslint-disable react-hooks/refs -- the brush reads the latest buffer edge during render */
import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import type { Telegram } from '../hooks/useWebSocket';
import { useChartData } from '../hooks/useChartData';
import { useThrottledValue } from '../hooks/useThrottledValue';
import { ChartGroupSelect } from './ChartGroupSelect';
import { MixedChart } from './MixedChart';
import { TimelineChart } from './TimelineChart';
import { EventDotsChart } from './EventDotsChart';
import { TimeBrush } from './TimeBrush';
import { Link2, Check } from 'lucide-react';
import { getPref, setPref } from '../utils/prefs';
import { expandDegenerateRange, telegramTimeSpan } from '../utils/timeRange';
import { telegramTimeMs } from '../utils/telegramTime';
import {
  MAX_CHART_COLUMNS,
  chartPaceMs,
  telegramsForChartMatrix,
} from '../utils/chartPlotWindow';
import {
  clearLiveScales,
  getChartLive,
  publishChartScale,
  publishLiveWindow,
} from '../utils/chartLiveScale';
import {
  splitLockedBuckets,
  toggleSegmentLock,
  type ChartLocks,
  type DisplayBucket,
} from '../utils/chartLock';
import {
  anyChartGrouping,
  buildChartGroupIndex,
  EMPTY_CHART_GROUP_INDEX,
  partitionChartsByOuterGroup,
  type ChartGroupBy,
  type ChartGroupIndex,
} from '../utils/chartGrouping';
import { ChartOuterGroup } from './ChartOuterGroup';
import { TABLE_BAR_H } from './ResizablePane';
import type { GroupFoldOpts } from './ChartSectionLabel';
import { notePeerDeep } from '../utils/branchFold';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import { sharedLeftGutter } from '../utils/chartGutter';
import { CLICK_SLOP, RIGHT_VALUE_BAND } from '../utils/chartPointer';
import { useHeaderActionsSlot } from './HeaderActionsSlot';
import { ExportIcon } from './ExportIcon';
import { DateTimeInline } from './TelegramWhenJump';
import { markedDotsFromTelegrams, type MarkedDotSpec } from '../utils/chartMarkedDots';
import { anchorKey } from '../utils/anchorKey';
import type { MarkColorIndexMap } from '../utils/markColors';
import type { FilterOptions } from '../types/filters';
import type { BuildingData } from './BuildingOverlay';

/** From a chart card's outer edge to its plot: border only (cards have no padding). */
const CHART_CARD_INSET = 1;
/** Room the header's title and target count take left of the pan & zoom timeline. */
const HEADER_TITLE_WIDTH = 150;
/**
 * Room between the left date/time and the TimeBrush track. The left handle
 * hangs 4px past the track; Pause sits on its left and Rewind another icon
 * further left (14px each). The extra gap keeps the clock off those icons.
 */
const LEFT_EDGE_ICON_SLOT = 44;
/** A click in a chart waits this long before it pauses, so a double-click can cancel it. */
const PAUSE_CLICK_DELAY_MS = 220;
/** Floor for the plot area when SP/Focus squeeze the mid column — scroll instead of crush. */
const PLOT_MIN_WIDTH = 400;

/** Telegram dots (small) and rail-mark dots (large). */
type ChartDotMode = 'all' | 'marks' | 'none';
const CHART_DOT_CYCLE: ChartDotMode[] = ['all', 'marks', 'none'];
const NO_MARKED_DOTS: MarkedDotSpec[] = [];
const DOT_MODE_LABEL: Record<ChartDotMode, string> = {
  all: 'All dots',
  marks: 'Mark dots only',
  none: 'No dots',
};
const DOT_MODE_TITLE: Record<ChartDotMode, string> = {
  all: 'All dots — small telegram dots and large mark dots. Click for mark dots only.',
  marks: 'Mark dots only. Click to hide dots.',
  none: 'No dots. Click to show all dots.',
};

function readChartDotMode(): ChartDotMode {
  const raw = getPref('chartDots');
  if (raw === 'all' || raw === 'marks' || raw === 'none') return raw;
  // Older boolean pref: off hid telegram dots and left mark dots visible.
  if (raw === 'false') return 'marks';
  return 'all';
}

const vizIconBtnStyle: React.CSSProperties = {
  width: 22,
  padding: 0,
  justifyContent: 'center',
};

function VizGlyph({ children }: { children: React.ReactNode }) {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

function SteppedIcon() {
  return <VizGlyph><path d="M1.5 11.5H5V7.5H9V3.5H12.5" /></VizGlyph>;
}

function LinearIcon() {
  return <VizGlyph><path d="M1.5 11.5L12.5 2.5" /></VizGlyph>;
}

function DotsModeIcon({ mode }: { mode: ChartDotMode }) {
  if (mode === 'none') {
    return (
      <VizGlyph>
        <circle cx="7" cy="7" r="3.2" />
        <path d="M4.2 9.8L9.8 4.2" />
      </VizGlyph>
    );
  }
  if (mode === 'marks') {
    return (
      <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
        <circle cx="7" cy="7" r="3.1" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <circle cx="4.2" cy="8.4" r="1.45" fill="currentColor" />
      <circle cx="9.4" cy="5.4" r="2.55" fill="currentColor" />
    </svg>
  );
}

function VlineIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden>
      <line x1="7" y1="1.2" x2="7" y2="12.8" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <circle cx="7" cy="7" r="2.35" fill="currentColor" />
    </svg>
  );
}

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
  onShowGaTelegrams?: (address: string, jump?: boolean) => void;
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
  /**
   * Pause-backlog rows (newest first). FF only appears when some telegram —
   * published or still paused — is strictly after the right handle.
   */
  pausedTelegrams?: readonly Telegram[];
  /** Project filter options — names + line/hierarchy prefixes for chart grouping. */
  filterOptions?: FilterOptions;
  /** Project building from the app. Grouping by location, trades, and function reads it. */
  building?: BuildingData | null;
}

/** True when any telegram timestamp is strictly after `ms`. */
function hasTelegramAfter(list: readonly { timestamp: string }[], ms: number): boolean {
  for (const t of list) {
    const ts = telegramTimeMs(t);
    if (!Number.isNaN(ts) && ts > ms) return true;
  }
  return false;
}

export const Visualizer: React.FC<VisualizerProps> = ({
  telegrams, selectedTargets, getShareLink, embed = false,
  zoomRange, onZoomRangeChange, onTimeClick, onGotoTelegram, onShowGaTelegrams,
  following = false, onPauseFollow,
  markedKeys, markColorIndices, selectedKeys, lastSelectedKey, contextKeys, contextDimmed,
  isManualPause = false, onCatchUp, pausedTelegrams = [],
  filterOptions,
  building = null,
}) => {

  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const headerActionsEl = useHeaderActionsSlot();

  /** Header dropdown: parent sections in the chart area (metrics nested inside). */
  const [headerGroupBy, setHeaderGroupBy] = useState<ChartGroupBy>('none');
  /** Per-chart series grouping (independent of the header). */
  const [chartGroupBy, setChartGroupBy] = useState<Record<string, ChartGroupBy>>({});
  const groupByOf = (key: string): ChartGroupBy => chartGroupBy[key] ?? 'none';
  const [foldSync, setFoldSync] = useState(0);
  const setGroupBy = (key: string, next: ChartGroupBy, peerKeys?: readonly string[]) => {
    const keys = peerKeys && peerKeys.length > 0 ? peerKeys : [key];
    setChartGroupBy(prev => {
      let changed = false;
      const n = { ...prev };
      for (const k of keys) {
        if (n[k] === next) continue;
        n[k] = next;
        changed = true;
      }
      return changed ? n : prev;
    });
  };
  const foldPeerCharts = (sourceKey: string, nextCollapsed: boolean, peerKeys?: readonly string[]) => {
    const keys = peerKeys && peerKeys.length > 0 ? peerKeys : [sourceKey];
    for (const k of keys) {
      if (k === sourceKey) continue;
      writeChartCollapsed(k, nextCollapsed);
    }
    setFoldSync(n => n + 1);
  };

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

  // Chart matrices walk plotted GAs only (not the whole buffer). Pace off the
  // live frame; slow down further when the buffer is large. Do not slice by the
  // TimeBrush window: TB drag updates scales live before zoom commits, and a
  // windowed matrix goes blank under the live scale / stays empty after drag.
  const paceMs = chartPaceMs(telegrams.length);
  const pacedTelegrams = useThrottledValue(telegrams, paceMs);
  const chartTelegrams = useDeferredValue(pacedTelegrams);

  const groupIndex: ChartGroupIndex = useMemo(
    () => {
      if (!anyChartGrouping(headerGroupBy, chartGroupBy)) return EMPTY_CHART_GROUP_INDEX;
      return buildChartGroupIndex(
        building,
        filterOptions?.sources ?? [],
        filterOptions?.targets ?? [],
        filterOptions?.pa_line_names ?? {},
        filterOptions?.ga_group_names ?? {},
        chartTelegrams,
      );
    },
    [building, filterOptions, chartTelegrams, headerGroupBy, chartGroupBy],
  );

  const matrixTelegrams = useMemo(
    () => telegramsForChartMatrix(chartTelegrams, selectedTargets, null),
    [chartTelegrams, selectedTargets],
  );

  const { buckets, minTime, maxTime, addressToUnit } = useChartData(
    matrixTelegrams,
    selectedTargets,
    dptOverrides,
    { maxColumns: MAX_CHART_COLUMNS },
  );

  // Mark overlays from the telegram list (not only series.keys), so colourless
  // rail marks still show when that telegram was omitted from the numeric matrix.
  const markedDots = useMemo(
    () => markedDotsFromTelegrams(matrixTelegrams, markedKeys),
    [matrixTelegrams, markedKeys],
  );
  const telegramByKey = useMemo(() => {
    const m = new Map<string, Telegram>();
    for (const t of chartTelegrams) m.set(anchorKey(t), t);
    return m;
  }, [chartTelegrams]);
  const handleMarkedDotClick = useCallback((dot: MarkedDotSpec) => {
    const telegram = telegramByKey.get(dot.key)
      ?? telegrams.find(t => anchorKey(t) === dot.key);
    if (telegram) onGotoTelegram?.(telegram);
  }, [telegramByKey, telegrams, onGotoTelegram]);

  const [stepped, setStepped] = useState(() => getPref('chartStepped') !== 'false');
  const [dotMode, setDotMode] = useState<ChartDotMode>(readChartDotMode);
  /** Full-height event guides across binary/timeline charts (off → bar-local only). */
  const [showVlines, setShowVlines] = useState(() => getPref('chartVlines') !== 'false');
  const [linkCopied, setLinkCopied] = useState(false);

  // Per-metric chart lock (#349), scoped to Obergruppe when header grouping is
  // on: unlock merges only with neighboring unlocked segments *inside the same
  // outer section* — never across outer groups of the same metric.
  const [chartLocks, setChartLocks] = useState<ChartLocks>({});
  // Header grouping first (series filtered per Obergruppe), then lock-split
  // within each section so merge cannot cross outer boundaries.
  const outerSections = useMemo(() => {
    const base = buckets.map(b => ({ bucket: b, key: b.unit }));
    const partitioned = partitionChartsByOuterGroup(base, headerGroupBy, groupIndex);
    return partitioned.map(sec => {
      const outerScope = headerGroupBy === 'none' ? null : sec.key;
      const items = splitLockedBuckets(
        sec.items.map(i => i.bucket),
        selectedTargets,
        addressToUnit,
        chartLocks,
        outerScope,
      );
      return { key: sec.key, label: sec.label, items };
    });
  }, [buckets, selectedTargets, addressToUnit, chartLocks, headerGroupBy, groupIndex]);
  const displayBuckets = useMemo(
    () => outerSections.flatMap(s => s.items),
    [outerSections],
  );
  const setHeaderGrouping = (next: ChartGroupBy) => {
    setHeaderGroupBy(next);
    // Old unit-only lock keys would no-op or merge the wrong GAs.
    setChartLocks({});
  };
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
  const toggleLock = (g: DisplayBucket) => {
    const unit = g.bucket.unit;
    const scopeAddrs = new Set(
      displayBuckets
        .filter(d => d.lockKey === g.lockKey)
        .flatMap(d => d.bucket.series.map(s => s.address)),
    );
    const orderedLen = selectedTargets.filter(
      a => addressToUnit[a] === unit && scopeAddrs.has(a),
    ).length;
    setChartLocks(prev => ({
      ...prev,
      [g.lockKey]: toggleSegmentLock(prev[g.lockKey], g.lockEnd, g.locked, orderedLen),
    }));
  };
  // Full buffer span (not only plotted GAs). TimeBrush track + first display.
  const bufferSpan = useMemo(() => telegramTimeSpan(chartTelegrams), [chartTelegrams]);
  const bufferDomain = useMemo(
    () => (bufferSpan ? expandDegenerateRange(bufferSpan[0], bufferSpan[1]) : null),
    [bufferSpan],
  );
  // Newest telegram time seen before the buffer went empty (Clear). Header
  // clocks freeze there instead of jumping to wall-clock now; FF can still
  // mix pause-backlog / load-history once data returns.
  const clearAnchorRef = useRef<number | null>(null);
  if (bufferSpan) clearAnchorRef.current = bufferSpan[1];
  const clearAnchorMs = bufferSpan ? null : clearAnchorRef.current;
  // No plottable data yet: still show the TimeBrush over a padded window so
  // the visu header stays usable (targets / FF / captions) without charts.
  const noPlotDomain = minTime === null || maxTime === null;
  const defaultRange = useMemo<[number, number]>(() => {
    if (bufferDomain) return bufferDomain;
    if (noPlotDomain) {
      const anchor = clearAnchorMs;
      if (anchor != null) return expandDegenerateRange(anchor, anchor);
      // eslint-disable-next-line react-hooks/purity -- first paint with no prior buffer
      const now = Date.now();
      return expandDegenerateRange(now, now);
    }
    // Pad a zero-width extent (a single telegram, or several at the same instant)
    // so the time axis renders real times instead of collapsing to 00:00 (#239).
    return expandDegenerateRange(minTime!, maxTime!);
  }, [bufferDomain, minTime, maxTime, noPlotDomain, clearAnchorMs]);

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
  // Left pin (fixed-in-time only): handle at domain min stays glued when older
  // telegrams are mixed in (Load History / reveal) — otherwise absolute left.
  const [edgePinned, setEdgePinned] = useState<{ left: boolean; right: boolean }>({ left: false, right: false });
  /** Left edge follows now with a constant window width (vs fixed absolute time). */
  const [leftFollow, setLeftFollow] = useState(false);
  /** Locked window width (ms) while leftFollow is on. */
  const [leftWindowMs, setLeftWindowMs] = useState(0);
  // FF snapped the right edge to wall-clock now (even while paused). Cleared
  // when the user pans/zooms the right handle away from that edge.
  const [holdNowEdge, setHoldNowEdge] = useState(false);

  // Buffer cleared: drop zoom/pins so the placeholder sits on the clear anchor
  // and FF can catch up once telegrams return.
  const hadBufferRef = useRef(bufferDomain != null);
  useEffect(() => {
    const had = hadBufferRef.current;
    const has = bufferDomain != null;
    hadBufferRef.current = has;
    if (had && !has) {
      /* eslint-disable react-hooks/set-state-in-effect -- reset zoom when the buffer is cleared */
      setHoldNowEdge(false);
      setEdgePinned({ left: false, right: false });
      setLeftFollow(false);
      if (zoomRange !== undefined) onZoomRangeChange?.(null);
      else setInternalZoomRange(null);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [bufferDomain, zoomRange, onZoomRangeChange]);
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

  // The clock, ticking while the view follows live data. The brush and charts
  // adopt the buffer end on this tick only — a new telegram must not slide the
  // window on its own.
  const [liveNowMs, setLiveNowMs] = useState(() => Date.now());
  const dataMaxRef = useRef<number | null>(null);
  const [pacedDataMax, setPacedDataMax] = useState<number | null>(null);
  useEffect(() => {
    if (!following) return;
    const tick = () => {
      setLiveNowMs(Date.now());
      setPacedDataMax(dataMaxRef.current);
    };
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
  dataMaxRef.current = dataMax;
  // While following, the edge the window wanders with is the last second's
  // buffer end. Between ticks, new telegrams stay inside that edge.
  const shownDataMax = following ? (pacedDataMax ?? dataMax) : dataMax;
  const domainMax = shownDataMax !== null && holdNowEdge
    ? Math.max(shownDataMax, liveNowMs)
    : shownDataMax;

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
      // Fixed-in-time at the outermost left → pin to domain min so Load History
      // / older mixes keep the handle on the then-oldest row.
      const leftAtEdge = !leftFollow && next[0] <= dataMin + eps;
      setEdgePinned(prev => (
        prev.left === leftAtEdge && prev.right === rightAtEdge
          ? prev
          : { left: leftAtEdge, right: rightAtEdge }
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
    if (dataMin === null || shownDataMax === null) return defaultRange;
    // Null zoom (first display / reset) → full buffer. Treat as left-edge pin
    // so older mixes keep the left handle on the new oldest.
    const base = currentZoomRange ?? defaultRange;
    const fullBuffer = currentZoomRange == null;
    const rightBound = domainMax ?? shownDataMax;
    // Pinned/hold-now right tracks the live domain max — including during an FF
    // that started already on the right edge (`ffStickRight`), so the handle
    // stays glued while charts catch up. Other FF anims slide the zoom range.
    const right = (holdNowEdge || edgePinned.right) && (!ffAnimating || ffStickRight)
      ? rightBound
      : Math.max(dataMin + 1000, Math.min(rightBound, base[1]));
    // Follow-now: constant window width → left wanders with right/live; the
    // selection shrinks on the growing buffer track; charts keep a stable span.
    // Fixed + left-edge pin (or full-buffer selection): glue to dataMin when
    // older telegrams arrive. Plain fixed: absolute left from the zoom range.
    // While FF animates, left comes from the sliding range (not follow math).
    const leftPinned = !leftFollow && (edgePinned.left || fullBuffer);
    const left = leftFollow && !ffAnimating
      ? Math.max(dataMin, right - Math.max(1000, leftWindowMs))
      : leftPinned && !ffAnimating
        ? dataMin
        : Math.max(dataMin, Math.min(right - 1000, base[0]));
    return [left, Math.max(left + 1000, right)];
  }, [currentZoomRange, dataMin, shownDataMax, domainMax, defaultRange, edgePinned.left, edgePinned.right, holdNowEdge, ffAnimating, ffStickRight, leftFollow, leftWindowMs]);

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
    const [left, right] = activeRange;
    if (leftFollow) {
      // → fixed: freeze the current left absolute time into the zoom range.
      // At domain min, pin so older mixes keep the handle on the then-oldest.
      // Empty buffer (after Clear): still flip the mode so it applies when data returns.
      setLeftFollow(false);
      const next: [number, number] = [left, right];
      if (dataMin !== null && dataMax !== null) {
        const eps = Math.max(1000, ((domainMax ?? dataMax) - dataMin) * 0.005);
        setEdgePinned(prev => ({ ...prev, left: left <= dataMin + eps }));
        setInternalZoomRange(next);
        onZoomRangeChange?.(next);
      }
      return;
    }
    // → follow now: lock current window width; left will track right − width.
    setLeftWindowMs(Math.max(1000, right - left));
    setLeftFollow(true);
    setEdgePinned(prev => (prev.left ? { ...prev, left: false } : prev));
  }, [leftFollow, dataMin, dataMax, domainMax, activeRange, onZoomRangeChange]);

  // Charts: while following with the right handle on the data edge, run on to
  // wall-clock now (gap after the last telegram). During/after FF the animated
  // activeRange carries both edges (constant window → charts slide left).
  // Stick-right FF: brush handle stays on domain max; charts use the sliding zoom.
  const atLiveEdge = following && dataMax !== null && (currentZoomRange === null || edgePinned.right);
  const chartMaxTime = ffAnimating && ffStickRight && currentZoomRange
    ? currentZoomRange[1]
    : holdNowEdge
      ? activeRange[1]
      : shownDataMax !== null && atLiveEdge
        ? Math.max(shownDataMax, liveNowMs)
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
        const leftAtEdge = !leftFollow && next[0] <= dataMin + eps;
        setEdgePinned(prev => (
          prev.left === leftAtEdge && prev.right === rightAtEdge
            ? prev
            : { left: leftAtEdge, right: rightAtEdge }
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
    // FF must not touch left-edge mode or a left-rail stop: committing zoom
    // would leave "full buffer" pinning, so re-assert the left pin when fixed
    // and already on domain min (or still on the unzoomed full selection).
    const leftAtStop = !leftFollow && (
      edgePinned.left
      || currentZoomRange == null
      || (dataMin !== null && fromL <= dataMin + eps)
    );

    setHoldNowEdge(true);
    setEdgePinned(prev => ({
      left: leftFollow ? false : (prev.left || leftAtStop),
      right: true,
    }));

    const toR = Math.max(fromR, now);
    // Respect left-edge mode: follow-now keeps the same duration (left wanders);
    // fixed keeps the absolute left (or left-rail pin) and the window grows.
    const width = Math.max(1000, fromR - fromL);
    const toL = leftFollow
      ? (dataMin === null ? toR - width : Math.max(dataMin, toR - width))
      : leftAtStop && dataMin !== null
        ? dataMin
        : fromL;
    if (leftFollow) setLeftWindowMs(Math.max(1000, toR - toL));

    // Pins already applied above — skip settle so we don't clear holdNowEdge
    // or the left-rail stop.
    animateZoomTo([toL, toR], { stickRight: alreadyAtRightEdge, skipSettle: true });
  }, [
    following, onCatchUp, dataMin, dataMax, domainMax, activeRange, leftFollow,
    edgePinned.left, currentZoomRange, animateZoomTo,
  ]);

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
    // Only the charts themselves, not their legend toggle, resize handle, or group headers.
    if (
      !target.closest('[data-chart-root]')
      || target.closest('button, [role="separator"], [role="button"]')
    ) return;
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

  // Right-handle clock time (clear freeze uses the pre-clear newest, not the pad).
  const rightHandleMs = clearAnchorMs ?? activeRange[1];
  // FF only when something newer than that handle exists (buffer or pause backlog).
  const showFf = !following && (
    hasTelegramAfter(telegrams, rightHandleMs)
    || hasTelegramAfter(pausedTelegrams, rightHandleMs)
  );

  const ruler = (
    <TimeBrush
      minTime={rulerDomain[0]}
      maxTime={domainMax ?? rulerDomain[1]}
      value={activeRange}
      onChange={setZoomRange}
      onAnimatedChange={animateZoomTo}
      onGestureStart={cancelFfAnim}
      onLeaveLiveEdge={onPauseFollow}
      telegrams={chartTelegrams}
      leftFollow={leftFollow}
      onToggleLeftFollow={toggleLeftFollow}
      following={following}
      rightPinned={edgePinned.right}
      onJumpToNow={jumpToNow}
      showFf={showFf}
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

  const cycleDots = () => {
    setDotMode(mode => {
      const next = CHART_DOT_CYCLE[(CHART_DOT_CYCLE.indexOf(mode) + 1) % CHART_DOT_CYCLE.length];
      setPref('chartDots', next);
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

  const [exporting, setExporting] = useState(false);
  const exportPng = () => {
    if (exporting) return;
    setExporting(true);
    void import('../utils/exportVizPdf')
      .then(({ exportVizChartsPdf }) => exportVizChartsPdf(chartWrapperRef.current ?? document))
      .catch(err => {
        console.error('Visualization PDF export failed', err);
      })
      .finally(() => setExporting(false));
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
  const showDots = dotMode === 'all';
  const visibleMarkedDots = dotMode === 'none' ? NO_MARKED_DOTS : markedDots;

  const outerCollapsePref = useCallback(
    (secKey: string) => `outer:${headerGroupBy}:${secKey}`,
    [headerGroupBy],
  );
  const outerKeysRef = useRef<string[]>([]);
  outerKeysRef.current = outerSections.map(s => s.key);
  const [outerCollapsed, setOuterCollapsed] = useState<Record<string, boolean>>({});
  const outerFoldKey = `${headerGroupBy}\0${outerSections.map(s => s.key).join('\0')}`;
  const [seenOuterFold, setSeenOuterFold] = useState(outerFoldKey);
  if (seenOuterFold !== outerFoldKey) {
    setSeenOuterFold(outerFoldKey);
    if (headerGroupBy === 'none') {
      setOuterCollapsed({});
    } else {
      const m: Record<string, boolean> = {};
      for (const sec of outerSections) m[sec.key] = readChartCollapsed(outerCollapsePref(sec.key));
      setOuterCollapsed(m);
    }
  }

  const toggleOuterGroup = useCallback((secKey: string, opts?: GroupFoldOpts) => {
    if (!opts || opts.open === undefined) return;
    const nextCollapsed = !opts.open;
    const m: Record<string, boolean> = { ...outerCollapsed };
    const writeKey = (key: string, collapsed: boolean, deep: boolean) => {
      m[key] = collapsed;
      writeChartCollapsed(outerCollapsePref(key), collapsed);
      if (!deep) return;
      const sec = outerSections.find(s => s.key === key);
      for (const item of sec?.items ?? []) writeChartCollapsed(item.key, collapsed);
    };
    writeKey(secKey, nextCollapsed, !!opts.deep);
    if (opts.siblings === 'close') {
      for (const key of outerKeysRef.current) {
        if (key !== secKey) writeKey(key, true, false);
      }
    } else if (opts.siblings === 'same') {
      for (const key of outerKeysRef.current) {
        if (key !== secKey) writeKey(key, nextCollapsed, !!opts.deep);
      }
    }
    if (opts.deep) setFoldSync(n => n + 1);
    setOuterCollapsed(m);
  }, [outerCollapsePref, outerCollapsed, outerSections]);

  /** Chart keys in the same Obergruppe as `chartKey` (or all charts if ungrouped). */
  const peerKeysInOuterGroup = (chartKey: string): string[] => {
    for (const sec of outerSections) {
      if (sec.items.some(i => i.key === chartKey)) {
        return sec.items.map(i => i.key);
      }
    }
    return [chartKey];
  };

  const renderDisplayChart = (g: (typeof displayBuckets)[number]) => {
    // A time click is answered from the series of the chart it happened in.
    const handleTimeClick = (ms: number) => onTimeClick?.(ms, g.bucket.series.map(s => s.address));
    const lockProps = {
      locked: g.locked,
      onToggleLock: () => toggleLock(g),
    };
    const groupProps = {
      groupBy: groupByOf(g.key),
      onGroupByChange: (next: ChartGroupBy, opts?: GroupFoldOpts) => {
        setGroupBy(g.key, next, opts?.all ? peerKeysInOuterGroup(g.key) : undefined);
      },
      onFoldPeers: (nextCollapsed: boolean, deep?: boolean) => {
        foldPeerCharts(g.key, nextCollapsed, peerKeysInOuterGroup(g.key));
        if (deep) notePeerDeep(nextCollapsed);
      },
      foldSync,
      groupIndex,
    };
    const chart = g.bucket.isBinary ? (
      <TimelineChart
        bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime}
        showDots={showDots} showVlines={showVlines} autoFollow={autoFollow}
        onZoomRangeChange={setZoomRange} onTimeClick={handleTimeClick}
        onMarkedDotClick={handleMarkedDotClick} leftGutter={leftGutter}
        onGaClick={onShowGaTelegrams} showCurrentValueBand
        markedKeys={markedKeys} markedDots={visibleMarkedDots}
        markColorIndices={markColorIndices} collapseKey={g.key}
        {...lockProps}
        {...groupProps}
      />
    ) : g.bucket.isScenes || g.bucket.isEvents ? (
      <EventDotsChart
        bucket={g.bucket}
        minTime={chartMinTime}
        maxTime={chartMaxTime}
        showVlines={showVlines}
        autoFollow={autoFollow}
        onZoomRangeChange={setZoomRange}
        onTimeClick={handleTimeClick}
        onMarkedDotClick={handleMarkedDotClick}
        leftGutter={leftGutter}
        onGaClick={onShowGaTelegrams}
        showCurrentValueBand
        markedKeys={markedKeys}
        // Event/scene markers always on; marked receipts stay large even when
        // the global dots toggle is "none".
        markedDots={markedDots}
        markColorIndices={markColorIndices}
        collapseKey={g.key}
        mode={g.bucket.isScenes ? 'scenes' : 'events'}
        {...lockProps}
        {...groupProps}
      />
    ) : (
      <MixedChart
        bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime}
        leftGutter={leftGutter} heightKey={g.key} collapseKey={g.key}
        stepped={stepped} showDots={showDots} showVlines={showVlines} autoFollow={autoFollow} onZoomRangeChange={setZoomRange}
        groupLabel={g.groupCount > 1 ? `${g.groupIndex}/${g.groupCount}` : undefined}
        {...lockProps}
        {...groupProps}
        onTimeClick={handleTimeClick}
        onMarkedDotClick={handleMarkedDotClick}
        showCurrentValueBand
        markedKeys={markedKeys}
        markedDots={visibleMarkedDots}
        markColorIndices={markColorIndices}
      />
    );
    // Remount when series-grouping changes so the shell matches the new mode.
    // Fold state is not touched: a grouping choice must not open or close charts.
    const seriesGroup = groupByOf(g.key);
    return (
      <div key={`${g.key}:${seriesGroup}`} data-viz-chart="">
        {chart}
      </div>
    );
  };

  const charts = (
    <div
      ref={chartWrapperRef}
      data-testid="visualization-chart-area"
      onMouseDown={handleChartAreaMouseDown}
      onClick={handleChartAreaClick}
      style={{ flex: 1, overflowY: 'auto', padding: chartsPad }}
    >
      {headerGroupBy === 'none'
        ? (outerSections[0]?.items ?? []).map(g => renderDisplayChart(g))
        : outerSections.map(sec => (
            <ChartOuterGroup
              key={sec.key}
              label={sec.label}
              groupBy={headerGroupBy}
              collapsed={outerCollapsed[sec.key] === true}
              onToggle={opts => toggleOuterGroup(sec.key, opts)}
            >
              {sec.items.map(g => renderDisplayChart(g))}
            </ChartOuterGroup>
          ))}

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
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              style={vizIconBtnStyle}
              aria-pressed={stepped}
              aria-label={stepped ? 'Stepped' : 'Linear'}
              title={stepped
                ? 'Stepped — hold the last value until the next telegram (click for linear)'
                : 'Linear — interpolate between telegrams (click for stepped)'}
              onClick={() => setSteppedMode(!stepped)}
            >
              {stepped ? <SteppedIcon /> : <LinearIcon />}
            </button>
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              style={vizIconBtnStyle}
              aria-pressed={dotMode !== 'none'}
              aria-label={DOT_MODE_LABEL[dotMode]}
              data-dot-mode={dotMode}
              onClick={cycleDots}
              title={DOT_MODE_TITLE[dotMode]}
            >
              <DotsModeIcon mode={dotMode} />
            </button>
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              style={vizIconBtnStyle}
              aria-pressed={showVlines}
              aria-label="Event lines"
              onClick={toggleVlines}
              title={showVlines
                ? 'Event lines span the whole chart — click for bar-local only'
                : 'Event lines stay on the bar that changed — click for full-height guides'}
            >
              <VlineIcon />
            </button>
            <ChartGroupSelect placement="toolbar" value={headerGroupBy} onChange={setHeaderGrouping} />
            <button
              type="button"
              className="tt-header-action tt-header-action-quiet"
              onClick={exportPng}
              disabled={exporting || displayBuckets.length === 0}
              aria-label={exporting ? 'Exporting' : 'Export'}
              title="Export each chart to a landscape PDF page (as on screen)"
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
                area (#308), clock and share link over the current-value band.
                Same height as the telegram-list column header. */}
            <div style={{
              height: TABLE_BAR_H,
              boxSizing: 'border-box',
              padding: `0 ${chartsPad}px`,
              display: 'flex',
              alignItems: 'center',
              borderBottom: '1px solid var(--border-color)',
              flexShrink: 0,
            }}>
              <div
                style={{
                  // Date/time hugs the TimeBrush left edge (flex-end). Trailing
                  // LEFT_EDGE_ICON_SLOT clears Rewind and Pause, both glued to
                  // the left of the handle.
                  width: rulerLeftInset - chartsPad, flexShrink: 0, boxSizing: 'border-box',
                  paddingLeft: '0.75rem', paddingRight: LEFT_EDGE_ICON_SLOT,
                  display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                  gap: '0.35rem',
                  minWidth: 0,
                }}
              >
                <span
                  title={clearAnchorMs != null
                    ? 'Buffer cleared — last newest telegram'
                    : 'Left TimeBrush handle'}
                  style={{ minWidth: 0, maxWidth: '100%', textAlign: 'right' }}
                >
                  <DateTimeInline
                    timestamp={clearAnchorMs ?? activeRange[0]}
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
                  title={clearAnchorMs != null
                    ? 'Buffer cleared — last newest telegram'
                    : holdNowEdge || atLiveEdge
                      ? 'Live now — right edge of the charts'
                      : 'Right TimeBrush handle'}
                >
                  <DateTimeInline
                    timestamp={
                      clearAnchorMs
                      ?? ((holdNowEdge || atLiveEdge) ? liveNowMs : activeRange[1])
                    }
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
