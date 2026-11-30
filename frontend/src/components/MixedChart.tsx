import React, { useEffect, useRef, useLayoutEffect, useState, useMemo } from 'react';
import UplotReact from 'uplot-react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { ChartBucket } from '../hooks/useChartData';
import { useThemeTick } from '../hooks/useTheme';
import { useRightSideHover } from '../hooks/useRightSideHover';
import { ChartCollapseHeader } from './ChartCollapseHeader';
import { ChartLockButton } from './ChartLockButton';
import { ChartGroupSelect } from './ChartGroupSelect';
import { ChartGroupedShell } from './ChartGroupedShell';
import { ChartLegendRow } from './ChartLegendRow';
import { ChartBusValue } from './ChartBusValue';
import { useChartSections } from '../hooks/useChartSections';
import type { ChartGroupBy, ChartGroupIndex } from '../utils/chartGrouping';
import type { GroupFoldOpts } from './ChartSectionLabel';
import { MetricYFacetLabel } from './MetricYFacetLabel';
import {
  ChartHoverPill,
  ChartHoverTimeStrip,
  hoverTimeFromCursor,
  sameHoverTime,
  type ChartHoverTime,
} from './ChartHoverTimePill';
import { allocateChartSeriesColors } from '../utils/seriesColors';
import { isSeriesHidden, setSeriesHidden } from '../utils/legendVisibility';
import { listLegendPinned, toggleLegendPinned } from '../utils/legendPins';
import { useTargetColors } from '../utils/targetColors';
import {
  colorGroupLegendClick,
  enforceColorGroupVisibility,
  groupAddressesByColor,
} from '../utils/chartColorGroups';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { metricAxisWidth, metricLegendWidth } from '../utils/chartGutter';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import { clampChartHeight, readChartHeight, writeChartHeight } from '../utils/chartHeight';
import { floorDataIdx } from '../utils/chartCursor';
import { getChartLive, isChartScaleLive, subscribeChartScale } from '../utils/chartLiveScale';
import {
  columnHidesNormalDot,
  drawMarkedDotsFromSpecs,
  mergeMarkTimesByAddress,
  mergeMarkedKeySet,
  pickMarkedDot,
  syncMarkedHoverCursorPoints,
  unmarkedRealIndices,
  type MarkedDotSpec,
} from '../utils/chartMarkedDots';
import type { MarkColorIndexMap } from '../utils/markColors';
import { isRightSideHoverActive } from '../utils/rightSideHoverSync';
import { RIGHT_VALUE_BAND, attachChartPointer, chartCursorSyncKey, pickDotTime, selectedTimeRange } from '../utils/chartPointer';
import { thinPlotVlineXs, VLINE_MIN_GAP_CSS } from '../utils/chartVlines';
import { paintHoldToPlotRightEdge } from '../utils/chartHoldToEdge';
import {
  CHART_SERIES_WIDTH_CSS,
  CHART_SERIES_WIDTH_EMPHASIS_CSS,
} from '../utils/chartSeriesStyle';
import {
  metricYRangeForVisibleWindow,
  padMetricYRange,
  resolveMetricYView,
} from '../utils/metricYScale';
import {
  buildValueDisplayModes,
  nextValueDisplayMode,
  type ValueDisplayMode,
} from '../utils/dptValues';
import { enrichTelegramValueDisplay } from '../utils/telegramValueDisplay';

interface MixedChartProps {
  bucket: ChartBucket;
  minTime: number | null;
  maxTime: number | null;
  stepped: boolean;
  /** Draw a dot at each telegram timestamp so cyclic repeats are visible (#195). */
  showDots: boolean;
  /** Full-height vertical guides at each real telegram (off → dots only). */
  showVlines?: boolean;
  /** When true (no active zoom), let the chart re-fit to new data so a telegram
   * that extends the range stays visible instead of falling off a frozen scale
   * (#340). When zoomed, stays false to preserve the app-controlled range (#281). */
  autoFollow?: boolean;
  onZoomRangeChange?: (value: [number, number] | null) => void;
  /** "2/3" when this is one of several charts split off this metric by locking (#349). */
  groupLabel?: string;
  /** Locked against further GAs of this metric (#349). */
  locked?: boolean;
  onToggleLock?: () => void;
  /** Ctrl+fold: apply the new folded state to peer charts in the same outer group. */
  onFoldPeers?: (collapsed: boolean) => void;
  /** Bumped when a peer Ctrl-folds; re-read fold prefs. */
  foldSync?: number;
  /** Series grouping into labeled sections. */
  groupBy?: ChartGroupBy;
  onGroupByChange?: (next: ChartGroupBy, opts?: GroupFoldOpts) => void;
  groupIndex?: ChartGroupIndex | null;
  /**
   * Section plot inside {@link ChartGroupedShell}: no card chrome / header.
   */
  embedded?: boolean;
  /** Permanent Trenner on the bottom drag handle (between grouped sections). */
  sectionSep?: boolean;
  /** Click on a telegram dot or on the time ruler below the plot: navigate to
   * the telegram list around this timestamp (#308). */
  onTimeClick?: (ms: number) => void;
  /** Click on a mark dot: jump to that telegram. */
  onMarkedDotClick?: (dot: MarkedDotSpec) => void;
  /** Left gutter shared with the other charts on screen, so all time axes
   * start at the same column. Holds the legend and, right of it, the y-axis
   * tick labels. Defaults to what this chart needs on its own. */
  leftGutter?: number;
  /** Identifies this chart for remembering the height the user dragged it to (#185). */
  heightKey?: string;
  /** Pref key for fold state; defaults to `heightKey`. */
  collapseKey?: string;
  /** Mark each series' current value in the band right of the plot. On while
   * the view follows live data. */
  showCurrentValueBand?: boolean;
  /** Rail-marked telegram keys — always shown as larger mark-coloured dots. */
  markedKeys?: readonly string[];
  /** Precomputed mark overlays (from telegrams ∩ marks); preferred over keys alone. */
  markedDots?: readonly MarkedDotSpec[];
  markColorIndices?: MarkColorIndexMap;
  /**
   * Shared colour map for every Untergruppe of a grouped card (unique palette
   * across sections). Same-colour radio still uses only this plot's series.
   */
  sharedColorMap?: Record<string, string>;
  /** Isolates legend hide / colour-group state per plot / Untergruppe. */
  visibilityScope?: string;
}

const PLOT_TOP = 8;
const PLOT_BOTTOM = 4;
/** Height of the time axis below the plot (tick + single-line label). */
const X_AXIS_SIZE = 30;

/** One card; when grouped, each section is its own plot area. */
export const MixedChart: React.FC<MixedChartProps> = (props) => {
  const {
    bucket, groupBy = 'none', groupIndex, embedded, groupLabel,
    locked, onToggleLock, onGroupByChange, onFoldPeers, foldSync, collapseKey, heightKey,
  } = props;
  const targetColors = useTargetColors();
  const { sections } = useChartSections(bucket, groupBy, groupIndex);
  const groupedColorMap = useMemo(() => {
    if (embedded || groupBy === 'none') return undefined;
    const addresses = sections.flatMap(sec => sec.series.map(s => s.address));
    return allocateChartSeriesColors(addresses, targetColors);
  }, [embedded, groupBy, sections, targetColors]);
  if (!embedded && groupBy !== 'none') {
    const title = bucket.isBinary ? 'Binary States (Ein/Aus)' : `Metrics (${bucket.unit})`;
    const cardKey = collapseKey ?? heightKey ?? `mixed:${bucket.unit}`;
    return (
      <ChartGroupedShell
        title={title}
        groupLabel={groupLabel}
        collapseKey={collapseKey ?? heightKey}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        locked={locked}
        onToggleLock={onToggleLock}
        onFoldPeers={onFoldPeers}
        foldSync={foldSync}
        sections={sections}
        renderSection={(sec, { isLast }) => {
          const sectionScope = `${cardKey}::${sec.key}`;
          return (
            <MixedChartPlot
              {...props}
              bucket={{ ...bucket, series: sec.series }}
              groupBy="none"
              onGroupByChange={undefined}
              onToggleLock={undefined}
              onFoldPeers={undefined}
              embedded
              sectionSep={!isLast}
              collapseKey={undefined}
              heightKey={heightKey ? `${heightKey}::${sec.key}` : sectionScope}
              sharedColorMap={groupedColorMap}
              visibilityScope={sectionScope}
            />
          );
        }}
      />
    );
  }
  return (
    <MixedChartPlot
      {...props}
      visibilityScope={props.visibilityScope ?? collapseKey ?? heightKey ?? `mixed:${bucket.unit}`}
    />
  );
};

const MixedChartPlot: React.FC<MixedChartProps> = ({
  bucket, minTime, maxTime, stepped, showDots, showVlines = true, autoFollow = false, onZoomRangeChange,
  groupLabel, locked, onToggleLock, onFoldPeers, foldSync, groupBy = 'none', onGroupByChange,
  onTimeClick, onMarkedDotClick, leftGutter: sharedGutter, heightKey,
  collapseKey,
  embedded = false,
  sectionSep = false,
  showCurrentValueBand = false,
  markedKeys, markedDots, markColorIndices,
  sharedColorMap,
  visibilityScope,
}) => {
  const foldKey = embedded ? undefined : (collapseKey ?? heightKey);
  const hideScope = visibilityScope ?? foldKey ?? heightKey ?? `mixed:${bucket.unit}`;
  const [collapsed, setCollapsed] = useState(() => (foldKey ? readChartCollapsed(foldKey) : false));
  const [seenFoldSync, setSeenFoldSync] = useState(foldSync);
  if (seenFoldSync !== foldSync) {
    setSeenFoldSync(foldSync);
    if (foldSync != null && foldKey) setCollapsed(readChartCollapsed(foldKey));
  }
  const toggleCollapsed = (opts?: GroupFoldOpts) => {
    if (opts?.exclusive) {
      setCollapsed(false);
      if (foldKey) writeChartCollapsed(foldKey, false);
      onFoldPeers?.(true);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    if (foldKey) writeChartCollapsed(foldKey, next);
    if (opts?.all) onFoldPeers?.(next);
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const detachPointerRef = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(800);
  // Which series are hidden lives outside React (legendVisibility); this
  // re-renders the legend when the chart reports a toggle.
  const [, setLegendVersion] = useState(0);
  const themeTick = useThemeTick();
  const targetColors = useTargetColors();

  // Resize observer to keep chart fluid. Re-bind when expanding: the plot
  // root unmounts while folded, so a mount-only observer stays on a detached node.
  useLayoutEffect(() => {
    if (collapsed) return;
    const el = containerRef.current;
    if (!el) return;
    const apply = (w: number) => {
      if (w > 0) setWidth(w);
    };
    apply(el.getBoundingClientRect().width);
    const obs = new ResizeObserver(entries => {
      apply(entries[0]!.contentRect.width);
    });
    obs.observe(el);
    return () => obs.disconnect();
  }, [collapsed]);

  const { unit, isBinary, timestamps, series } = bucket;
  const seriesAddresses = useMemo(() => series.map(s => s.address), [series]);
  const colorMap = useMemo(
    () => sharedColorMap ?? allocateChartSeriesColors(seriesAddresses, targetColors),
    [sharedColorMap, seriesAddresses, targetColors],
  );
  const colorOf = useMemo(
    () => (address: string) => colorMap[address] ?? '#3b82f6',
    [colorMap],
  );
  const colorKey = useMemo(
    () => seriesAddresses.map(a => `${a}:${colorOf(a)}`).join('|'),
    [seriesAddresses, colorOf],
  );
  const colorGroupSizes = useMemo(() => {
    const sizes = new Map<string, number>();
    for (const [, group] of groupAddressesByColor(seriesAddresses, colorOf)) {
      for (const address of group) sizes.set(address, group.length);
    }
    return sizes;
  }, [seriesAddresses, colorOf]);

  // Chart height (#185): draggable at the bottom edge, remembered per chart.
  const defaultHeight = isBinary ? Math.max(150, series.length * 50) : 300;
  const [userHeight, setUserHeight] = useState<number | null>(() => (heightKey ? readChartHeight(heightKey) : null));
  const height = userHeight ?? defaultHeight;
  const dragRef = useRef<{ startY: number; startHeight: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const handleResizeStart = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = { startY: e.clientY, startHeight: height };
    setResizing(true);
  };
  const handleResizeMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    setUserHeight(clampChartHeight(drag.startHeight + e.clientY - drag.startY));
  };
  const handleResizeEnd = () => {
    if (!dragRef.current) return;
    dragRef.current = null;
    setResizing(false);
    if (heightKey && userHeight !== null) writeChartHeight(heightKey, userHeight);
  };
  const handleResizeReset = () => {
    setUserHeight(null);
    if (heightKey) writeChartHeight(heightKey, null);
  };
  // The tick labels take the right part of the gutter, the legend what is left of it.
  const axisWidth = useMemo(() => metricAxisWidth(series, unit), [series, unit]);
  const leftGutter = useMemo(
    () => sharedGutter ?? metricLegendWidth(series) + axisWidth,
    [sharedGutter, series, axisWidth],
  );
  const legendWidth = Math.max(0, leftGutter - axisWidth);

  // Show a date alongside times once the visible range crosses midnight (#281).
  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
  // With both ends given, the x-range is the caller's; otherwise uPlot fits it to the data.
  const fixedRange = minTime != null && maxTime != null;

  // Prepare data array: [ [x], [y1], [y2] ] — unix seconds for uPlot.
  // Keep series data free of a synthetic "now" point (same as TimelineChart /
  // EventDotsChart): a clock tick only moves the scale via setScale, and the
  // hold-to-edge draw plugin paints the last value out to the plot's right
  // edge so metrics track live now as robustly as binary state bars.
  const data: uPlot.AlignedData = useMemo(() => {
    const xs = timestamps.map(t => t / 1000);
    return [xs, ...series.map(s => s.data)];
  }, [timestamps, series]);

  // Only the chart's *structure* (size, theme, series identity, unit) should
  // rebuild `options`; a new telegram changes `data`, not `options`, so
  // uplot-react updates via setData instead of destroying and recreating the
  // chart — which would drop the cursor/hover on every telegram (#207).
  // minTime/maxTime are left out for the same reason: they are applied with
  // setScale below, so a right edge that follows the clock does not rebuild
  // the chart every second.
  const structureKey = [
    width, isBinary, unit, stepped, showDots, showVlines, themeTick, leftGutter, multiDay, fixedRange,
    series.map(s => `${s.address}~${s.name}`).join('|'),
    colorKey,
  ].join('§');

  // Same-colour GAs in this plot / Untergruppe only (Ctrl can add extras).
  useLayoutEffect(() => {
    if (!enforceColorGroupVisibility(seriesAddresses, colorOf, hideScope)) return;
    const u = plotRef.current;
    let changed = false;
    seriesAddresses.forEach((address, sIdx) => {
      const show = !isSeriesHidden(address, hideScope);
      if (u && u.series[sIdx + 1] && u.series[sIdx + 1].show !== show) {
        u.setSeries(sIdx + 1, { show });
        changed = true;
      }
    });
    // Visibility may have dropped extremes — re-fit y like a legend hide/unhide.
    if (changed && u && !isBinary) {
      const x = u.scales.x;
      if (x?.min != null && x?.max != null) {
        u.setScale('x', { min: x.min, max: x.max });
      } else if (minTime != null && maxTime != null) {
        u.setScale('x', { min: minTime / 1000, max: maxTime / 1000 });
      }
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- redraw the legend after uPlot took the new colours
    setLegendVersion(v => v + 1);
  }, [seriesAddresses, colorOf, colorKey, hideScope, isBinary, minTime, maxTime]);

  // Indices (per series) where an actual telegram was received, so dots mark
  // real receipts rather than every forward-filled column (#195). Held in a ref
  // that is refreshed every render, so the points.filter (kept in the stable
  // memoized options for #207) reads live data instead of a stale snapshot.
  const realIndicesRef = useRef<number[][]>([]);
  const dotIndicesRef = useRef<number[][]>([]);
  const markedKeySetRef = useRef<Set<string>>(new Set());
  const markTimesByAddrRef = useRef<Map<string, number[]>>(new Map());
  // Written in render (not an effect) so it is fresh before uPlot's child draw
  // effect runs on this commit; only ever read inside the imperative points
  // filter, never during React render.
  const markedKeySet = mergeMarkedKeySet(markedKeys, markedDots);
  // eslint-disable-next-line react-hooks/refs
  markedKeySetRef.current = markedKeySet;
  // eslint-disable-next-line react-hooks/refs
  markTimesByAddrRef.current = mergeMarkTimesByAddress(
    markedDots,
    timestamps,
    series.map(s => s.keys),
    series.map(s => s.address),
    markedKeySet,
  );
  // eslint-disable-next-line react-hooks/refs
  realIndicesRef.current = series.map(s => s.real.flatMap((r, i) => (r ? [i] : [])));
  // eslint-disable-next-line react-hooks/refs
  dotIndicesRef.current = series.map(s => unmarkedRealIndices(
    s.address, s.real, s.keys, timestamps, markedKeySetRef.current, markTimesByAddrRef.current,
    markedDots, data[0] as number[],
  ));
  const markedDotsRef = useRef(markedDots ?? []);
  // eslint-disable-next-line react-hooks/refs
  markedDotsRef.current = markedDots ?? [];
  const markColorIndicesRef = useRef(markColorIndices);
  // eslint-disable-next-line react-hooks/refs
  markColorIndicesRef.current = markColorIndices;
  const addressToSeriesIdx = useMemo(() => {
    const m = new Map<string, number>();
    series.forEach((s, i) => m.set(s.address, i));
    return m;
  }, [series]);
  const addressToSeriesIdxRef = useRef(addressToSeriesIdx);
  // eslint-disable-next-line react-hooks/refs
  addressToSeriesIdxRef.current = addressToSeriesIdx;

  // Fixed legend (#349) in the gutter left of the plot: unlike uPlot's native
  // legend, this doesn't move around under the cursor. Each row's value tracks
  // the hovered x-position (or the series' last value while not hovering), and
  // the row whose plotted y-position is nearest the cursor is highlighted so a
  // crowded chart's hovered line is identifiable.
  // Hover column for BusValueText (null = latest / not hovering the plot).
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hoverIdxRef = useRef<number | null>(null);
  /** Effective emphasis (pinned ∪ legend hover) for legend wash + line width. */
  const [hotSeriesIdxs, setHotSeriesIdxs] = useState<number[]>([]);
  const hotSeriesIdxsRef = useRef<number[]>([]);
  /** Click-pinned GA addresses — survive mouse leave and page reload. */
  const [pinnedAddresses, setPinnedAddresses] = useState<string[]>(() => listLegendPinned());
  const pinnedAddressesRef = useRef<string[]>(pinnedAddresses);
  /** Shared BusValue facet for legend GAs, y-guide label and y-axis ticks. */
  const [legendFacet, setLegendFacet] = useState<ValueDisplayMode>('decoded');
  /** HTML overlays sharing {@link MetricYFacetLabel} with the legend facet. */
  const [yFacetOverlay, setYFacetOverlay] = useState<{
    ticks: { value: number; topCss: number }[];
    guide: { value: number; topCss: number; place: 'above' | 'below' } | null;
    overLeft: number;
    overTop: number;
    overWidth: number;
  } | null>(null);
  const [hoverTime, setHoverTime] = useState<ChartHoverTime | null>(null);
  /** Legend row under the pointer (temporary; cleared on leave). */
  const legendHoverIdxRef = useRef(-1);
  /** Plot-cursor series under the pointer (legend wash only — not line width). */
  const plotHoverIdxsRef = useRef<number[]>([]);
  /** True only while the pointer is over this card — synced uPlot cursors must not highlight other cards. */
  const pointerOverRef = useRef(false);
  /** Series redrawn last (above others) after uPlot's normal series pass. */
  const topDrawIdxsRef = useRef<number[]>([]);
  /** Lines within this many px of the nearest hit count as stacked under the cursor. */
  const OVERLAP_PX = 10;

  const sameHotIdxs = (a: number[], b: number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  const pinnedSeriesIdxs = () =>
    pinnedAddressesRef.current
      .map(addr => series.findIndex(s => s.address === addr))
      .filter((i): i is number => i >= 0)
      .sort((a, b) => a - b);

  /** Line width / z-order: pin + legend-row hover only (never plot scrub). */
  const mergeEmphasisIdxs = () => {
    const set = new Set(pinnedSeriesIdxs());
    if (legendHoverIdxRef.current >= 0) set.add(legendHoverIdxRef.current);
    return [...set].sort((a, b) => a - b);
  };

  /** Temporary legend wash: legend-row hover ∪ plot-cursor hits (not pin). */
  const mergeLegendHoverIdxs = () => {
    const set = new Set(plotHoverIdxsRef.current);
    if (legendHoverIdxRef.current >= 0) set.add(legendHoverIdxRef.current);
    return [...set].sort((a, b) => a - b);
  };

  const paintSeriesEmphasis = (focus: ReadonlyArray<number>) => {
    const u = plotRef.current;
    if (!u) return;
    const hotSet = focus.length === 0 ? null : new Set(focus);
    topDrawIdxsRef.current = focus.slice();
    // uPlot.setSeries only handles show/focus — width/stroke must be written onto
    // the series object and redrawn (stroke is a fn after init via fnOrSelf).
    for (let sIdx = 0; sIdx < series.length; sIdx++) {
      const address = series[sIdx]?.address;
      if (!address || isSeriesHidden(address, hideScope)) continue;
      const s = u.series[sIdx + 1] as (uPlot.Series & { _paths?: unknown; _stroke?: unknown }) | undefined;
      if (!s) continue;
      const base = colorOf(address);
      const hot = !!hotSet?.has(sIdx);
      // Hot GA: slightly thicker stroke — other lines stay full colour / normal width.
      s.width = hot ? CHART_SERIES_WIDTH_EMPHASIS_CSS : CHART_SERIES_WIDTH_CSS;
      s.stroke = () => base;
      s._paths = null;
      s._stroke = undefined;
    }
    u.redraw?.(false);
  };
  const paintSeriesEmphasisRef = useRef(paintSeriesEmphasis);
  // eslint-disable-next-line react-hooks/refs -- effects and uPlot hooks call the latest painter
  paintSeriesEmphasisRef.current = paintSeriesEmphasis;

  const syncLegendEmphasis = () => {
    const legendHot = mergeLegendHoverIdxs();
    if (!sameHotIdxs(hotSeriesIdxsRef.current, legendHot)) {
      hotSeriesIdxsRef.current = legendHot;
      setHotSeriesIdxs(legendHot);
    }
    paintSeriesEmphasis(mergeEmphasisIdxs());
  };

  const setLegendRowHover = (sIdx: number, hovering: boolean) => {
    if (!pointerOverRef.current && hovering) return;
    legendHoverIdxRef.current = hovering ? sIdx : -1;
    if (hovering) plotHoverIdxsRef.current = [];
    syncLegendEmphasis();
  };

  const toggleLegendPin = (sIdx: number) => {
    const addr = series[sIdx]?.address;
    if (!addr) return;
    toggleLegendPinned(addr);
    const next = listLegendPinned();
    pinnedAddressesRef.current = next;
    setPinnedAddresses(next);
    syncLegendEmphasis();
  };

  // Show or hide a series (plain = colour-group radio; Ctrl/Cmd = force extra;
  // Alt = this GA only).
  const toggleSeries = (sIdx: number, e: React.MouseEvent) => {
    const address = series[sIdx]?.address;
    if (!address) return;
    const { visibility } = colorGroupLegendClick(address, seriesAddresses, colorOf, e, hideScope);
    const u = plotRef.current;
    const indexByAddress = new Map(seriesAddresses.map((a, i) => [a, i]));
    for (const [addr, show] of visibility) {
      const idx = indexByAddress.get(addr);
      if (idx == null) continue;
      if (u) u.setSeries(idx + 1, { show });
    }
    // Re-apply x so y auto-ranges to visible GAs (invalidates extrema caches;
    // setSeries alone can leave a stale y when extremes were on the toggled GA).
    // setScale hooks refresh the HTML y-facet overlay.
    if (u && !isBinary) {
      const x = u.scales.x;
      if (x?.min != null && x?.max != null) {
        u.setScale('x', { min: x.min, max: x.max });
      } else if (minTime != null && maxTime != null) {
        u.setScale('x', { min: minTime / 1000, max: maxTime / 1000 });
      }
    }
    setLegendVersion(v => v + 1);
    // Keep emphasis in sync if a colour-group radio hide/show just ran.
    syncLegendEmphasis();
  };

  // Reads the values from the live chart, not from this render: the uPlot
  // hooks that call it outlive many data updates.
  const syncHoverCursorDots = (u: uPlot) => {
    syncMarkedHoverCursorPoints(u, {
      seriesUiCount: series.length,
      addressAt: i => series[i]?.address ?? '',
      keysAt: i => series[i]?.keys,
      timestampsMs: timestamps,
      markedKeys: markedKeySetRef.current,
      markTimesByAddr: markTimesByAddrRef.current,
      markedDots: markedDotsRef.current,
    });
  };
  const syncHoverCursorDotsRef = useRef(syncHoverCursorDots);
  // eslint-disable-next-line react-hooks/refs
  syncHoverCursorDotsRef.current = syncHoverCursorDots;

  const writeLegend = (u: uPlot) => {
    syncHoverCursorDotsRef.current(u);
    const hovering = !isRightSideHoverActive() && (u.cursor.left ?? -1) >= 0;
    const overThisCard = pointerOverRef.current;
    // Time pill only on the card under the mouse (not synced peers).
    const nextPill = overThisCard && hovering ? hoverTimeFromCursor(u) : null;
    setHoverTime(prev => (sameHoverTime(prev, nextPill) ? prev : nextPill));
    // The telegram preceding the hovered time, not the nearest one: uPlot's
    // own cursor.idx can round up to a telegram that came after it.
    const idx = hovering ? floorDataIdx(u.data[0] as number[], u.posToVal(u.cursor.left!, 'x')) : null;
    if (hoverIdxRef.current !== idx) {
      hoverIdxRef.current = idx;
      setHoverIdx(idx);
    }
    // No GA highlight unless the pointer is on this card.
    if (!overThisCard) {
      plotHoverIdxsRef.current = [];
      if (legendHoverIdxRef.current >= 0) legendHoverIdxRef.current = -1;
      syncLegendEmphasis();
      return;
    }
    // Legend-row hover owns the wash; plot cursor fills it otherwise.
    if (legendHoverIdxRef.current >= 0) {
      plotHoverIdxsRef.current = [];
      syncLegendEmphasis();
      return;
    }
    const hot: number[] = [];
    if (hovering && idx !== null) {
      let nearestDist = Infinity;
      const cursorY = u.cursor.top ?? -Infinity;
      const dists: { sIdx: number; dist: number }[] = [];
      for (let sIdx = 0; sIdx < u.data.length - 1; sIdx++) {
        const ys = u.data[sIdx + 1] as (number | null)[];
        const val = idx >= 0 ? ys[idx] : null;
        if (val == null || isSeriesHidden(series[sIdx]?.address ?? '', hideScope)) continue;
        const dist = Math.abs(u.valToPos(val, 'y') - cursorY);
        dists.push({ sIdx, dist });
        if (dist < nearestDist) nearestDist = dist;
      }
      // Nearest line, plus any that stack within OVERLAP_PX of it (same hover spot).
      if (Number.isFinite(nearestDist)) {
        const limit = nearestDist + OVERLAP_PX;
        for (const { sIdx, dist } of dists) {
          if (dist <= limit) hot.push(sIdx);
        }
        hot.sort((a, b) => a - b);
      }
    }
    if (!sameHotIdxs(plotHoverIdxsRef.current, hot)) {
      plotHoverIdxsRef.current = hot;
    }
    syncLegendEmphasis();
  };

  // A click on a telegram dot. Without dots there is nothing to hit.
  const timestampsMsRef = useRef(timestamps);
  const seriesRef = useRef(series);
  // eslint-disable-next-line react-hooks/refs
  timestampsMsRef.current = timestamps;
  // eslint-disable-next-line react-hooks/refs
  seriesRef.current = series;

  const pickDot = (u: uPlot, x: number, y: number) => {
    if (!showDots) return null;
    const xs = u.data[0] as number[];
    return pickDotTime(u, x, y, (sIdx, idx) => {
      const s = seriesRef.current[sIdx];
      if (!s || isSeriesHidden(s.address, hideScope) || !s.real[idx]) return null;
      if (columnHidesNormalDot(
        s.address, idx, xs, timestampsMsRef.current, s.keys[idx],
        markedKeySetRef.current, markTimesByAddrRef.current, markedDotsRef.current,
      )) return null;
      const val = (u.data[sIdx + 1] as (number | null)[])[idx];
      return val == null ? null : u.valToPos(val, 'y');
    });
  };

  // Read inside the stable uPlot hooks and DOM listeners, so a new prop or a
  // new render neither rebuilds the chart nor goes stale there.
  // Right-edge sample: value at the right TimeBrush handle / live edge (`maxTime`),
  // not the absolute latest telegram in the buffer when the window sits earlier.
  const edgeIdx = maxTime != null ? floorDataIdx(timestamps, maxTime) : timestamps.length - 1;

  const latestRef = useRef({ onTimeClick, onMarkedDotClick, onZoomRangeChange, showCurrentValueBand, writeLegend, pickDot, maxTime });
  // eslint-disable-next-line react-hooks/refs
  latestRef.current = { onTimeClick, onMarkedDotClick, onZoomRangeChange, showCurrentValueBand, writeLegend, pickDot, maxTime };

  // Y-scale range / tick labels read live brush + facet without rebuilding options.
  const yScaleRef = useRef({ minTime, maxTime, timestamps, series, unit, legendFacet });
  // eslint-disable-next-line react-hooks/refs -- the stable y-range callback reads the latest data
  yScaleRef.current = { minTime, maxTime, timestamps, series, unit, legendFacet };

  // While the pointer is in any chart's current-value band, the legend shows
  // the current values; redraw it when that changes.
  const setRightBandHovering = useRightSideHover(() => {
    if (plotRef.current) latestRef.current.writeLegend(plotRef.current);
  });

  const syncYFacetOverlay = (u: uPlot) => {
    // Brush-drag setScale already redraws the canvas. Rebuilding the HTML
    // tick overlay each frame re-renders the whole card.
    if (isChartScaleLive()) return;
    if (isBinary || !u.axes?.[1] || !u.over) {
      setYFacetOverlay(null);
      return;
    }
    const axis = u.axes[1] as uPlot.Axis & { _splits?: number[] };
    const splits = (axis._splits ?? []).filter((v): v is number => Number.isFinite(v));
    const ticks = splits
      .map(value => ({ value, topCss: u.valToPos(value, 'y') }))
      .filter(t => Number.isFinite(t.topCss));
    const topCss = u.cursor?.top ?? -1;
    let guide: { value: number; topCss: number; place: 'above' | 'below' } | null = null;
    if (topCss >= 0) {
      const value = u.posToVal(topCss, 'y');
      if (Number.isFinite(value)) {
        // Keep the pill off the h-crosshair: below in the upper half, above
        // in the lower half so it also stays inside the plot at the edges.
        const place = topCss < u.over.offsetHeight * 0.5 ? 'below' : 'above';
        guide = { value, topCss, place };
      }
    }
    const next = {
      ticks,
      guide,
      overLeft: u.over.offsetLeft,
      overTop: u.over.offsetTop,
      overWidth: u.over.offsetWidth,
    };
    // Bail when nothing moved — brush-drag setScale storms must not re-render the chart card.
    setYFacetOverlay(prev => {
      if (
        prev
        && prev.overLeft === next.overLeft
        && prev.overTop === next.overTop
        && prev.overWidth === next.overWidth
        && prev.ticks.length === next.ticks.length
        && prev.ticks.every((t, i) => t.value === next.ticks[i]?.value && t.topCss === next.ticks[i]?.topCss)
        && ((prev.guide == null && next.guide == null)
          || (prev.guide != null && next.guide != null
            && prev.guide.value === next.guide.value
            && prev.guide.topCss === next.guide.topCss
            && prev.guide.place === next.guide.place))
      ) {
        return prev;
      }
      return next;
    });
  };
  const syncYFacetOverlayRef = useRef(syncYFacetOverlay);
  // eslint-disable-next-line react-hooks/refs -- uPlot hooks and effects call the latest overlay sync
  syncYFacetOverlayRef.current = syncYFacetOverlay;

  const baseOptions: uPlot.Options = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const gridStroke = style.getPropertyValue('--border-subtle').trim();
    const axisStroke = style.getPropertyValue('--text-dim').trim();

    // Metrics: y always fits the visible TimeBrush window (max zoom into that
    // value span), including the held step into the left edge.
    let scaleConfig: uPlot.Scale = {};
    if (!isBinary) {
      scaleConfig = {
        auto: true,
        range: (_u, dataMin, dataMax) => {
          const { minTime: left, maxTime: right, timestamps: ts, series: ss } = yScaleRef.current;
          const windowed = metricYRangeForVisibleWindow({
            minTimeMs: left,
            maxTimeMs: right,
            timestampsMs: ts,
            seriesValues: ss.map(s => s.data),
            includeSeries: sIdx => !isSeriesHidden(ss[sIdx]?.address ?? '', hideScope),
          });
          const lo = windowed?.[0] ?? dataMin;
          const hi = windowed?.[1] ?? dataMax;
          return padMetricYRange(lo, hi);
        },
      };
    } else if (isBinary) {
      scaleConfig = { auto: false, range: [-0.1, 1.1] };
    }

    // Metrics: hold the last in-scale sample out to the plot's physical right
    // edge — same robustness as TimelineChart bars (scale follows now; data
    // does not gain a synthetic tick every second).
    const holdToRightEdge: uPlot.Plugin = {
      hooks: {
        draw: [(u) => {
          if (isBinary) return;
          paintHoldToPlotRightEdge(
            u,
            series.map((s, sIdx) => {
              const up = u.series[sIdx + 1];
              return {
                stroke: colorOf(s.address),
                widthCss: (typeof up?.width === 'number' ? up.width : CHART_SERIES_WIDTH_CSS),
                show: up?.show !== false && !isSeriesHidden(s.address, hideScope),
              };
            }),
          );
        }],
      },
    };

    // Marks each series' value at the right edge (TB handle / live) in the band
    // right of the plot, at the height of its line. Also extends the cursor's
    // horizontal crosshair through the y-scale and into the value band.
    const currentValueMarkers: uPlot.Plugin = {
      hooks: {
        draw: [(u) => {
          if (isBinary) return;
          const { ctx } = u;
          const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
          const px = uPlot.pxRatio;
          const bandX1 = left + plotWidth + 14 * px;
          const bandX2 = ctx.canvas.width - 8 * px;
          const showBand = latestRef.current.showCurrentValueBand && bandX2 > bandX1;

          if (showBand) {
            const xs = u.data[0] as number[];
            const edgeMs = latestRef.current.maxTime;
            const atEdge = edgeMs != null ? floorDataIdx(xs, edgeMs / 1000) : xs.length - 1;
            ctx.save();
            ctx.lineWidth = CHART_SERIES_WIDTH_EMPHASIS_CSS * px;
            series.forEach((s, sIdx) => {
              if (isSeriesHidden(s.address, hideScope)) return;
              const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
              const val = atEdge >= 0 ? ys?.[atEdge] : null;
              if (val == null) return;
              const yRaw = u.valToPos(val, 'y', true);
              if (!Number.isFinite(yRaw)) return;
              const y = Math.max(top + 1, Math.min(top + plotHeight - 1, yRaw));
              ctx.beginPath();
              ctx.moveTo(bandX1, y);
              ctx.lineTo(bandX2, y);
              ctx.strokeStyle = colorOf(s.address);
              ctx.stroke();
            });
            ctx.restore();
          }

          // Hover h-crosshair: plot has uPlot's segment; extend through the
          // y-scale ticks only (not the legend) and into the value band.
          const topCss = u.cursor?.top ?? -1;
          if (topCss < 0) return;
          const yCan = Math.max(top, Math.min(top + plotHeight - 1, top + topCss * px));
          const scaleLeft = Math.max(0, left - axisWidth * px);
          ctx.save();
          ctx.strokeStyle = axisStroke || 'rgba(148, 163, 184, 0.85)';
          ctx.lineWidth = px;
          ctx.setLineDash([4 * px, 3 * px]);
          if (left > scaleLeft + 1) {
            ctx.beginPath();
            ctx.moveTo(scaleLeft, yCan);
            ctx.lineTo(left, yCan);
            ctx.stroke();
          }
          if (showBand) {
            ctx.beginPath();
            ctx.moveTo(left + plotWidth, yCan);
            ctx.lineTo(bandX2, yCan);
            ctx.stroke();
          }
          ctx.restore();
        }],
      },
    };

    const eventVlines: uPlot.Plugin = {
      hooks: {
        draw: [(u) => {
          if (!showVlines) return;
          const { ctx } = u;
          const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
          const xs = u.data[0] as number[];
          const px = uPlot.pxRatio;
          const eventXs: number[] = [];
          for (const indices of realIndicesRef.current) {
            for (const i of indices) eventXs.push(u.valToPos(xs[i], 'x', true));
          }
          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, plotWidth, plotHeight);
          ctx.clip();
          ctx.lineWidth = px;
          ctx.strokeStyle = 'rgba(255,255,255,0.18)';
          for (const x of thinPlotVlineXs(eventXs, left, left + plotWidth, VLINE_MIN_GAP_CSS * px)) {
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, top + plotHeight);
            ctx.stroke();
          }
          ctx.restore();
        }],
      },
    };

    // Emphasized (pinned/hover) lines re-stroked after the normal series pass so
    // they sit on top when several GAs overlap.
    const emphasizeOnTop: uPlot.Plugin = {
      hooks: {
        draw: [(u) => {
          const tops = topDrawIdxsRef.current;
          if (tops.length === 0) return;
          const { ctx } = u;
          const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
          const px = uPlot.pxRatio;
          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, plotWidth, plotHeight);
          ctx.clip();
          ctx.lineJoin = 'round';
          ctx.lineCap = 'round';
          for (const sIdx of tops) {
            const s = u.series[sIdx + 1] as (uPlot.Series & {
              _paths?: { stroke?: Path2D | null };
              _stroke?: CanvasRenderingContext2D['strokeStyle'];
            }) | undefined;
            if (!s?.show || !s._paths?.stroke) continue;
            const addr = series[sIdx]?.address;
            ctx.strokeStyle = s._stroke ?? (addr ? colorOf(addr) : '#fff');
            ctx.lineWidth = (s.width ?? CHART_SERIES_WIDTH_CSS) * px;
            ctx.stroke(s._paths.stroke);
          }
          ctx.restore();
        }],
      },
    };

    return {
      width,
      height: 300, // overridden below with the chart's current height
      padding: [PLOT_TOP, RIGHT_VALUE_BAND, PLOT_BOTTOM, 0],
      legend: { show: false }, // replaced by the fixed legend left of the plot (#349)
      cursor: {
        sync: { key: uPlot.sync(chartCursorSyncKey(isBinary ? 'binary' : 'metrics', unit)).key },
        // Horizontal crosshair: read y against the scale (also driven from the
        // right value band via chartPointer).
        x: true,
        y: true,
        drag: { x: true, y: false, setScale: false }
      },
      plugins: [holdToRightEdge, eventVlines, currentValueMarkers, emphasizeOnTop, {
        hooks: {
          draw: [(u) => {
            const addrs = series.map(s => s.address);
            drawMarkedDotsFromSpecs(
              u,
              markedDotsRef.current,
              addressToSeriesIdxRef.current,
              markColorIndicesRef.current,
              { skipSeries: sIdx => isSeriesHidden(addrs[sIdx] ?? '', hideScope) },
            );
          }],
        },
      }],
      hooks: {
        // Record legend show/hide toggles so they survive chart recreation (#192).
        // Use the requested value from `opts.show` rather than reading it back
        // off `u.series[idx].show`, which uPlot only commits after this hook —
        // reading the stale value lagged the store by one click and made the
        // legend appear to need a second click to stick (#205).
        setSeries: [(_u, idx, opts) => {
          if (idx == null || idx === 0 || !('show' in opts)) return;
          const addr = series[idx - 1]?.address;
          if (addr) setSeriesHidden(addr, !opts.show, hideScope);
          setLegendVersion(v => v + 1);
        }],
        setCursor: [(u) => {
          latestRef.current.writeLegend(u);
          syncYFacetOverlayRef.current(u);
        }],
        setScale: [(u) => { syncYFacetOverlayRef.current(u); }],
        setSelect: [
          (u) => {
            const range = selectedTimeRange(u);
            if (range) latestRef.current.onZoomRangeChange?.(range);
          }
        ],
      },
      scales: {
        x: {
          time: true,
          // A fixed range must survive new data, which would otherwise re-fit it.
          auto: !fixedRange,
          min: minTime ? minTime / 1000 : undefined,
          max: maxTime ? maxTime / 1000 : undefined,
        },
        y: scaleConfig
      },
      axes: [
        {
          // Wider minimum tick spacing when labels carry a date, so the
          // "MM-DD HH:mm" ticks don't overlap into an unreadable ruler (#314).
          space: multiDay ? 95 : 55,
          size: X_AXIS_SIZE,
          grid: { stroke: gridStroke, width: 1 },
          stroke: axisStroke,
          values: (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDay))
        },
        {
          space: 30,
          grid: { stroke: gridStroke, width: 1 },
          stroke: axisStroke,
          size: leftGutter,
          // Metrics y labels are HTML {@link MetricYFacetLabel} overlays (same as guide).
          values: isBinary
            ? (_u, splits) => splits.map(v => v === 1 ? 'ON' : v === 0 ? 'OFF' : '')
            : (_u, splits) => splits.map(() => '')
        }
      ],
      series: [
        {
          value: (_u, v) => v == null ? '-' : formatFullTime(v * 1000, multiDay)
        },
        ...series.map(s => ({
          label: s.name,
          show: !isSeriesHidden(s.address, hideScope),
          stroke: colorOf(s.address),
          width: CHART_SERIES_WIDTH_CSS,
          spanGaps: true,
          paths: (isBinary || stepped) ? uPlot.paths.stepped?.({ align: 1 }) : undefined,
          fill: isBinary ? colorOf(s.address) + '33' : undefined,
          points: showDots
            ? {
              show: true,
              size: 5,
              space: 0,
              filter: (u: uPlot, seriesIdx: number) => {
                const si = seriesIdx - 1;
                const s = seriesRef.current[si];
                if (!s) return null;
                const xs = u.data[0] as number[];
                return unmarkedRealIndices(
                  s.address, s.real, s.keys, timestampsMsRef.current,
                  markedKeySetRef.current, markTimesByAddrRef.current, markedDotsRef.current, xs,
                );
              },
            }
            : { show: false },
          value: (_u: uPlot, v: number | null) => {
            if (v === null) return '-';
            if (isBinary) return v === 1 ? 'On' : 'Off';
            return v + ' ' + unit;
          }
        }))
      ]
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  // Height is applied on top of the stable options: with every other option
  // unchanged, uplot-react resizes the existing chart instead of rebuilding
  // it, which keeps dragging the handle smooth. (It compares the option
  // values, so a fresh wrapper object per render costs nothing.)
  const options: uPlot.Options = { ...baseOptions, height };

  const handleCreate = (u: uPlot) => {
    plotRef.current = u;
    detachPointerRef.current = attachChartPointer(u, {
      pickDot: (x, y) => latestRef.current.pickDot(u, x, y),
      pickMarkedDot: (x, y) => pickMarkedDot(
        u, x, y, markedDotsRef.current, addressToSeriesIdxRef.current,
        { skipSeries: sIdx => isSeriesHidden(series[sIdx]?.address ?? '', hideScope) },
      ),
      onMarkedDotClick: dot => latestRef.current.onMarkedDotClick?.(dot),
      onTimeClick: ms => latestRef.current.onTimeClick?.(ms),
      onResetZoom: () => latestRef.current.onZoomRangeChange?.(null),
      onRightBandHover: setRightBandHovering,
    });
    syncYFacetOverlayRef.current(u);
  };
  const handleDelete = () => {
    detachPointerRef.current?.();
    detachPointerRef.current = null;
    plotRef.current = null;
    setYFacetOverlay(null);
  };

  // Apply the caller's x-range after uPlot has the latest data. A live brush
  // gesture owns the scale until it commits — props can lag a frame behind.
  useLayoutEffect(() => {
    const live = getChartLive();
    const minMs = live?.[0] ?? minTime;
    const maxMs = live?.[1] ?? maxTime;
    if (minMs == null || maxMs == null) return;
    yScaleRef.current.minTime = minMs;
    yScaleRef.current.maxTime = maxMs;
    plotRef.current?.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
    if (plotRef.current && !live) syncYFacetOverlayRef.current(plotRef.current);
  }, [minTime, maxTime, data]);

  useLayoutEffect(() => subscribeChartScale((minMs, maxMs) => {
    yScaleRef.current.minTime = minMs;
    yScaleRef.current.maxTime = maxMs;
    plotRef.current?.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
  }), []);

  // setData restores default stroke widths — re-apply GA line emphasis then.
  useLayoutEffect(() => {
    paintSeriesEmphasisRef.current(mergeEmphasisIdxs());
  }, [data, series]);

  // Markers / facet paint — not on every brush-edge move (setScale already redraws).
  useEffect(() => {
    const u = plotRef.current;
    if (!u) return;
    for (let si = 1; si < u.series.length; si++) {
      const points = u.series[si]?.points as { _paths?: unknown } | undefined;
      // uPlot caches point paths on the series; drop them so mark dots redraw.
      // eslint-disable-next-line react-hooks/immutability -- this is the uPlot series object, not React state
      if (points) points._paths = null;
    }
    u.redraw(false);
    syncHoverCursorDotsRef.current(u);
    syncYFacetOverlayRef.current(u);
  }, [showCurrentValueBand, legendFacet, data, markedKeys, markedDots, markColorIndices]);

  const title = isBinary ? 'Binary States (Ein/Aus)' : `Metrics (${unit})`;
  const headerTrailing = (!embedded && (onGroupByChange || onToggleLock)) ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
      {onGroupByChange && <ChartGroupSelect value={groupBy} onChange={onGroupByChange} />}
      {onToggleLock && <ChartLockButton locked={!!locked} onToggle={onToggleLock} />}
    </div>
  ) : undefined;

  const body = (
        <>
      <ChartHoverTimeStrip hover={hoverTime} />
      <div style={{ position: 'relative' }}>
      {/* Fixed legend (#349) in the gutter, left of the y-axis tick labels:
          stays put while hovering, unlike uPlot's native legend, and shows
          each GA's value at the hovered x-position. The dot shows or hides
          the series. Scrolls when the GAs outgrow the plot's height. */}
      <div style={{
        position: 'absolute',
        left: 4,
        top: PLOT_TOP,
        width: Math.max(0, legendWidth - 4),
        maxHeight: Math.max(0, height - PLOT_TOP - PLOT_BOTTOM - X_AXIS_SIZE),
        overflowY: 'auto',
        scrollbarWidth: 'thin',
        display: 'flex',
        flexDirection: 'column',
        gap: '0.15rem',
        zIndex: 10,
      }}>
        {series.map((s, sIdx) => {
          // Idle / right-band: value at the right TB handle (or live edge).
          // Plot cursor: value at the hovered time.
          const col = hoverIdx == null
            ? edgeIdx
            : hoverIdx >= 0 ? hoverIdx : -1;
          const view = col >= 0 ? s.views[Math.min(col, s.views.length - 1)] ?? null : null;
          return (
            <ChartLegendRow
              key={s.address}
              address={s.address}
              name={s.name}
              color={colorOf(s.address)}
              focusColored={!!targetColors[s.address]}
              highlighted={hotSeriesIdxs.includes(sIdx)}
              selected={pinnedAddresses.includes(s.address)}
              value={(
                <ChartBusValue
                  value={view}
                  dpt={s.dpt}
                  mode={!isBinary ? legendFacet : undefined}
                  onModeChange={!isBinary ? setLegendFacet : undefined}
                />
              )}
              onToggle={(e) => toggleSeries(sIdx, e)}
              onHoverChange={(hovering) => setLegendRowHover(sIdx, hovering)}
              onSelectToggle={() => toggleLegendPin(sIdx)}
              hidden={isSeriesHidden(s.address, hideScope)}
              toggleTitle={(() => {
                const hidden = isSeriesHidden(s.address, hideScope);
                const alt = 'Alt-click: only this GA';
                if ((colorGroupSizes.get(s.address) ?? 1) > 1) {
                  return hidden
                    ? `Show this series (Ctrl/Cmd-click to show alongside the same colour · ${alt})`
                    : `Hide all series of this colour (Ctrl/Cmd-click toggles only this one · ${alt})`;
                }
                if (series.length > 1) {
                  return hidden
                    ? `Show this series (${alt})`
                    : `Hide this series (${alt})`;
                }
                return undefined;
              })()}
              style={{ flexShrink: 0, padding: '0.1rem 0.25rem', borderRadius: 4, transition: 'background 0.1s' }}
            />
          );
        })}
      </div>
      <div ref={containerRef} data-chart-root style={{ width: '100%', overflow: 'hidden', position: 'relative' }}>
         {/* Re-fit to new data only while not zoomed (#340): keeps a new telegram
             visible instead of dropping off a frozen scale. When the user has
             zoomed, autoFollow is false so the range is preserved (#281).
             key=series list: uplot-react recreates on options change using a
             stale data ref when series count grows in the same commit — leaving
             a blank plot until the next setData. Remount with matching refs. */}
         <UplotReact key={seriesAddresses.join('|')} options={options} data={data} resetScales={autoFollow} onCreate={handleCreate} onDelete={handleDelete} />

         {/* Y-scale ticks + right-band guide: same MetricYFacetLabel as each other. */}
         {!isBinary && yFacetOverlay && (() => {
           const guideDpt = series.find(s => !isSeriesHidden(s.address, hideScope))?.dpt ?? series[0]?.dpt;
           const formattedValues = series.flatMap(s => s.views.map(v => v?.value_formatted));
           // Real telegram view so tick clicks can cycle into hex/bin (synthetic ticks lack raw_hex).
           const facetSeed = series.flatMap(s => s.views).find(v => v != null) ?? null;
           const cycleFacet = (e: React.MouseEvent) => {
             e.stopPropagation();
             if (!facetSeed) return;
             const enriched = enrichTelegramValueDisplay(facetSeed, guideDpt);
             const modes = buildValueDisplayModes(enriched.value, enriched.dptKey, {
               allowDecoded: enriched.allowDecoded,
             });
             setLegendFacet(nextValueDisplayMode(modes, legendFacet));
           };
           const viewOpts = {
             facet: legendFacet,
             unit,
             formattedValues,
             series,
           };
           return (
             <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}>
               {yFacetOverlay.ticks.map(tick => {
                 const view = resolveMetricYView(tick.value, viewOpts);
                 if (!view) return null;
                 return (
                   <div
                     key={`yt-${tick.value}`}
                     role="button"
                     tabIndex={-1}
                     title="Cycle value facet"
                     onClick={cycleFacet}
                     style={{
                       position: 'absolute',
                       left: yFacetOverlay.overLeft - 4,
                       top: yFacetOverlay.overTop + tick.topCss,
                       transform: 'translate(-100%, -50%)',
                       maxWidth: Math.max(48, yFacetOverlay.overLeft - 8),
                       overflow: 'hidden',
                       pointerEvents: 'auto',
                       cursor: facetSeed ? 'pointer' : 'default',
                     }}
                   >
                     <MetricYFacetLabel value={view} dpt={guideDpt} mode={legendFacet} />
                   </div>
                 );
               })}
               {yFacetOverlay.guide && (() => {
                 const view = resolveMetricYView(yFacetOverlay.guide.value, viewOpts);
                 if (!view) return null;
                 // Offset off the h-crosshair; flip above/below at mid-plot so
                 // the pill stays inside and does not cover the dashed line.
                 const above = yFacetOverlay.guide.place === 'above';
                 return (
                   <ChartHoverPill
                     style={{
                       position: 'absolute',
                       left: yFacetOverlay.overLeft + yFacetOverlay.overWidth + 6,
                       top: yFacetOverlay.overTop + yFacetOverlay.guide.topCss,
                       transform: above ? 'translateY(calc(-100% - 6px))' : 'translateY(6px)',
                       zIndex: 7,
                     }}
                   >
                     <MetricYFacetLabel
                       value={view}
                       dpt={guideDpt}
                       mode={legendFacet}
                       style={{ fontSize: '0.72rem' }}
                     />
                   </ChartHoverPill>
                 );
               })()}
             </div>
           );
         })()}

         {/* Right edge of the plot; the current-value band lies beyond it. */}
         <div style={{ position: 'absolute', top: 0, bottom: 0, right: RIGHT_VALUE_BAND, width: 1, background: 'var(--border-subtle)', pointerEvents: 'none' }} />

         {/* Drag the bottom edge to change the chart's height (#185). */}
         <div
           className={`chart-resize-handle${resizing ? ' dragging' : ''}${sectionSep ? ' section-sep' : ''}`}
           role="separator"
           aria-orientation="horizontal"
           aria-label="Chart height"
           title="Drag to change the chart height · double-click to reset"
           onPointerDown={handleResizeStart}
           onPointerMove={handleResizeMove}
           onPointerUp={handleResizeEnd}
           onPointerCancel={handleResizeEnd}
           onDoubleClick={handleResizeReset}
         />
      </div>
      </div>
        </>
  );

  const resizeHandleCss = `
          .chart-resize-handle {
            position: absolute;
            left: 0;
            bottom: 0;
            width: 100%;
            height: 7px;
            cursor: row-resize;
            z-index: 11;
            user-select: none;
            touch-action: none;
          }
          .chart-resize-handle::after {
            content: '';
            position: absolute;
            left: 0;
            bottom: 0;
            width: 100%;
            height: 2px;
            background: var(--accent-primary);
            opacity: 0;
            transition: opacity 0.15s, background 0.15s;
          }
          .chart-resize-handle.section-sep::after {
            background: var(--border-color);
            opacity: 1;
          }
          .chart-resize-handle:hover::after,
          .chart-resize-handle.dragging::after {
            background: var(--accent-primary);
            opacity: 0.7;
          }
        `;

  if (embedded) {
    return (
      <div
        onMouseEnter={() => { pointerOverRef.current = true; }}
        onMouseLeave={() => {
          pointerOverRef.current = false;
          legendHoverIdxRef.current = -1;
          plotHoverIdxsRef.current = [];
          syncLegendEmphasis();
          setHoverTime(null);
        }}
      >
        {body}
        <style>{resizeHandleCss}</style>
      </div>
    );
  }

  return (
    <div
      style={{ marginBottom: collapsed ? '0.35rem' : '0.5rem', background: 'var(--bg-inset)', border: '1px solid var(--border-color)' }}
      onMouseEnter={() => { pointerOverRef.current = true; }}
      onMouseLeave={() => {
        pointerOverRef.current = false;
        legendHoverIdxRef.current = -1;
        plotHoverIdxsRef.current = [];
        syncLegendEmphasis();
        setHoverTime(null);
      }}
    >
      <ChartCollapseHeader
        title={title}
        groupLabel={groupLabel}
        collapsed={collapsed}
        onToggle={toggleCollapsed}
        trailing={headerTrailing}
      />
      {!collapsed && body}
      <style>{resizeHandleCss}</style>
    </div>
  );
};
