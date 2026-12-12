/* eslint-disable react-hooks/refs -- uPlot hooks read the latest series during render */
import React, { useCallback, useEffect, useRef, useLayoutEffect, useState, useMemo } from 'react';
import UplotReact from 'uplot-react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { useAfterChartCreate } from '../hooks/useAfterChartCreate';
import type { ChartBucket } from '../hooks/useChartData';
import { useThemeTick } from '../hooks/useTheme';
import { useRightSideHover } from '../hooks/useRightSideHover';
import { ChartCollapseHeader } from './ChartCollapseHeader';
import { ChartLockButton } from './ChartLockButton';
import { ChartGroupSelect } from './ChartGroupSelect';
import { ChartGroupedShell } from './ChartGroupedShell';
import { ChartLegendRow, LegendActionRail, legendBarHeight } from './ChartLegendRow';
import { OverflowScrollport } from './FloatingScrollArea';
import { useChartSections } from '../hooks/useChartSections';
import type { ChartGroupBy, ChartGroupIndex } from '../utils/chartGrouping';
import type { GroupFoldOpts } from './ChartSectionLabel';
import { applyShellFold } from '../utils/branchFold';
import { MetricYFacetLabel } from './MetricYFacetLabel';
import {
  ChartHoverTimeStrip,
  chartHoverPillStyle,
  hoverTimeFromCursor,
} from './ChartHoverTimePill';
import { allocateChartSeriesColors } from '../utils/seriesColors';
import { isSeriesHidden, setSeriesHidden } from '../utils/legendVisibility';
import { TEXT_TONE, type TextTone } from '../utils/chartChrome';
import type { ChartBandMode, LegendPlace } from '../utils/viewUrl';
import { useLegendListSelection } from '../hooks/useLegendListSelection';
import { usePacedChartHover } from '../hooks/usePacedChartHover';
import { type LegendListActions } from './legendListActions';
import { parseDptKey } from '../utils/knxSend';
import { useTargetColors } from '../utils/targetColors';
import {
  commitLegendSwatch,
  legendSwatchAction,
  legendSwatchTitle,
  toggleLegendSeries,
} from '../utils/chartColorGroups';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { fitShareInsets, legendContentWidth, metricAxisWidth, metricLegendWidth } from '../utils/chartGutter';
import { isGutterLive } from '../utils/chartGutterLive';
import { useLiveGutterPlot, type LiveGutterLayout } from '../hooks/useLiveGutterPlot';
import { cssLiveGutterMinus } from '../utils/liveGutterCss';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import { CHART_HEIGHT_HANDLE_TITLE, useChartHeightFit, useChartResizeGesture } from '../utils/chartHeightFit';
import {
  DEFAULT_CHART_HEIGHT,
  MAX_CHART_HEIGHT,
  clampChartSpan,
  readChartHeight,
  resolveChartViewport,
  writeChartHeight,
} from '../utils/chartHeight';
import { observeContentBox } from '../utils/observeContentBox';
import { cursorFloorDataIdx, floorDataIdx } from '../utils/chartCursor';
import {
  markedDotTimeSecAtColumn,
  paintPrecedingEventHover,
  precedingEventHoverKey,
} from '../utils/chartHoverEventDot';
import { getChartLive, isChartScaleLive, subscribeChartScale } from '../utils/chartLiveScale';
import { scheduleOnNextFrame } from '../utils/scheduleOnNextFrame';
import { chartPerfTime } from '../devChartPerf';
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
import { CURSOR_BIND_NO_DBLCLICK_RESET, RIGHT_VALUE_BAND, attachChartPointer, chartCursorSyncKey, pickDotTime } from '../utils/chartPointer';
import { thinPlotVlineXs, VLINE_MIN_GAP_CSS } from '../utils/chartVlines';
import { paintHoldToPlotRightEdge, scaleHoldStart, seriesValueAtCursorX } from '../utils/chartHoldToEdge';
import { groupValueBandMarks, VALUE_BAND_COLOR_DASH_CSS, valueBandColorRuns } from '../utils/chartValueBand';
import {
  CHART_SERIES_WIDTH_CSS,
  CHART_SERIES_WIDTH_EMPHASIS_CSS,
  CHART_SERIES_WIDTH_HOVER_CSS,
} from '../utils/chartSeriesStyle';
import {
  metricYRangeForVisibleWindow,
  padMetricYRange,
  resolveMetricYView,
  formatMetricYLabel,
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
  /** Double-click on the plot or its time ruler, after the zoom reset. */
  onResumeLive?: () => void;
  /** "2/3" when this is one of several charts split off this metric by locking (#349). */
  groupLabel?: string;
  /** Locked against further GAs of this metric (#349). */
  locked?: boolean;
  onToggleLock?: () => void;
  /** Header control to the right of the lock (chart share). */
  headerExtra?: React.ReactNode;
  /** Ctrl+fold: apply the new folded state to peer charts in the same outer group. */
  onFoldPeers?: (collapsed: boolean, deep?: boolean) => void;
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
  /** Send / filter / focus / visualize / last-seen for each legend row. */
  legendActions?: LegendListActions;
  /** GA list left of the plot. A shared card can omit it. */
  showLegend?: boolean;
  /** `left` / `right` outside. `in-*` in the plot. `over-*` painted on top of the rest. */
  legendPlace?: LegendPlace;
  /** Stroke colours for the plot. The legend dot beside each GA is not painted with these. */
  strokeColors?: Record<string, string>;
  /** Legend dots stay a plain neutral point. */
  plainLegendDots?: boolean;
  /** Colour dot before each GA name. Off on a shared chart. */
  showLegendSwatch?: boolean;
  /** Y-axis labels. */
  showYScale?: boolean;
  /** Time axis under the plot. */
  showTimeAxis?: boolean;
  /**
   * `both` is the plot plus the value band, `chart` the plot alone,
   * `right` the value band alone. Absent keeps the on-screen layout.
   */
  bandMode?: ChartBandMode;
  /** Value-band width when the plot is also drawn. Absent: the on-screen band. */
  bandMin?: number;
  /** Horizontal chart grid. Absent: on. */
  hGrid?: boolean;
  /** Vertical chart grid. Absent: on. */
  vGrid?: boolean;
  /** Recolours text only. Series strokes and the grid keep their own colours. */
  textTone?: TextTone;
  /** Plate behind an overlaid legend. */
  legendBg?: boolean;
  /** Value under each GA name. */
  legendValue?: boolean;
  /** Name alignment. Absent follows the legend place. */
  legendAlign?: 'left' | 'right';
  /** When set, these addresses stay hidden and every other series stays shown. */
  pinnedHidden?: readonly string[];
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
  const cardKey = collapseKey ?? heightKey ?? `mixed:${bucket.unit}`;
  const groupedColorMap = useMemo(() => {
    if (embedded || groupBy === 'none') return undefined;
    const addresses = sections.flatMap(sec => sec.series.map(s => s.address));
    return allocateChartSeriesColors(addresses, targetColors, cardKey);
  }, [embedded, groupBy, sections, targetColors, cardKey]);
  if (!embedded && groupBy !== 'none') {
    const title = bucket.isBinary ? 'Binary States (Ein/Aus)' : `Metrics (${bucket.unit})`;
    return (
      <ChartGroupedShell
        title={title}
        groupLabel={groupLabel}
        collapseKey={collapseKey ?? heightKey}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        locked={locked}
        onToggleLock={onToggleLock}
        headerExtra={props.headerExtra}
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
  bucket, minTime, maxTime, stepped, showDots, showVlines = true, autoFollow = false, onZoomRangeChange, onResumeLive,
  groupLabel, locked, onToggleLock, headerExtra, onFoldPeers, foldSync, groupBy = 'none', onGroupByChange,
  onTimeClick, onMarkedDotClick, leftGutter: sharedGutter, heightKey,
  collapseKey,
  embedded = false,
  sectionSep = false,
  showCurrentValueBand = false,
  markedKeys, markedDots, markColorIndices,
  sharedColorMap,
  visibilityScope,
  legendActions,
  showLegend = true,
  legendPlace = 'left',
  strokeColors,
  plainLegendDots = false,
  showLegendSwatch = true,
  showYScale = true,
  showTimeAxis = true,
  bandMode,
  bandMin,
  hGrid = true,
  vGrid = true,
  textTone,
  legendBg = true,
  legendValue = true,
  legendAlign,
  pinnedHidden,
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
    applyShellFold(opts, {
      setSelf: next => {
        setCollapsed(next);
        if (foldKey) writeChartCollapsed(foldKey, next);
      },
      foldPeers: onFoldPeers,
    });
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const cursorWorkRef = useRef(0);
  const detachPointerRef = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(800);
  /** Measured card height. A shared chart fills the iframe with this. */
  const [frameHeight, setFrameHeight] = useState(0);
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
    const apply = (w: number, h: number) => {
      if (w > 0) setWidth(prev => (Math.abs(prev - w) < 0.5 ? prev : w));
      if (embedded && h > 0) setFrameHeight(prev => (Math.abs(prev - h) < 0.5 ? prev : h));
    };
    return observeContentBox(el, apply);
  }, [collapsed, embedded]);

  const { unit, isBinary, timestamps, series } = bucket;
  const seriesAddresses = useMemo(() => series.map(s => s.address), [series]);
  const legendSelection = useLegendListSelection(seriesAddresses);
  const colorMap = useMemo(
    () => sharedColorMap ?? allocateChartSeriesColors(seriesAddresses, targetColors, hideScope),
    [sharedColorMap, seriesAddresses, targetColors, hideScope],
  );
  const colorOf = useMemo(
    () => (address: string) => colorMap[address] ?? '#3b82f6',
    [colorMap],
  );
  const strokeOf = useMemo(
    () => (address: string) => strokeColors?.[address] ?? colorMap[address] ?? '#3b82f6',
    [strokeColors, colorMap],
  );
  const legendDotColor = (address: string) => strokeOf(address);
  const colorKey = useMemo(
    () => seriesAddresses.map(a => `${a}:${colorOf(a)}:${strokeOf(a)}`).join('|'),
    [seriesAddresses, colorOf, strokeOf],
  );

  // Chart height (#185). Binary lanes fit the legend stack (capped at the
  // standard height when fresh). Metrics stretch the y-scale to the card, so
  // the bottom handle may grow freely up to {@link MAX_CHART_HEIGHT}.
  const defaultHeight = DEFAULT_CHART_HEIGHT;
  const [userHeight, setUserHeight] = useState<number | null>(() => (heightKey ? readChartHeight(heightKey) : null));
  // One legend row plus the binary lane gap. Without the value line the
  // stack is shorter, so a card that grew to fit the legend can shrink.
  const legendPitch = legendBarHeight(legendValue) + 4;
  const axisChrome = (showTimeAxis && bandMode !== 'right' ? X_AXIS_SIZE : 0) + 8;
  const oneGaHeight = PLOT_TOP + legendPitch + PLOT_BOTTOM + axisChrome;
  const legendFit = PLOT_TOP + series.length * legendPitch + PLOT_BOTTOM + axisChrome;
  const legendStack = Math.max(oneGaHeight, legendFit);
  // Binary: at least the standard plot / legend stack. Metrics: global max so
  // the handle is not stuck at DEFAULT_CHART_HEIGHT.
  const stackMax = Math.max(legendStack, defaultHeight);
  const resizeMax = isBinary ? stackMax : MAX_CHART_HEIGHT;
  const heightBounds = { min: oneGaHeight, max: resizeMax };
  const cardHeight = resolveChartViewport(
    userHeight,
    oneGaHeight,
    resizeMax,
    isBinary ? legendStack : undefined,
  );
  const embeddedHeight = frameHeight > 0 ? frameHeight : Math.max(defaultHeight, legendFit);
  const plotFillsCard = !embedded && !isBinary;
  // Binary plot tracks the card when few GAs shrink it; otherwise stays at
  // the standard plot size while a longer legend scrolls inside the card.
  const height = embedded
    ? embeddedHeight
    : plotFillsCard
      ? cardHeight
      : Math.min(defaultHeight, cardHeight);
  const contentHeight = embedded
    ? embeddedHeight
    : plotFillsCard
      ? cardHeight
      : Math.max(height, legendFit);
  const viewportHeight = embedded ? contentHeight : cardHeight;
  const fitContentRef = useRef(legendFit);
  fitContentRef.current = plotFillsCard ? legendFit : contentHeight;
  const viewportHeightRef = useRef(viewportHeight);
  viewportHeightRef.current = viewportHeight;
  const onFitHeight = useChartHeightFit({
    enabled: !embedded && !collapsed,
    heightKey,
    current: () => viewportHeightRef.current,
    content: () => fitContentRef.current,
    apply: (next) => {
      const height = clampChartSpan(next, oneGaHeight, resizeMax);
      setUserHeight(height);
      if (heightKey) writeChartHeight(heightKey, height, heightBounds);
    },
  });
  const resize = useChartResizeGesture({
    height: () => viewportHeightRef.current,
    clamp: (next) => clampChartSpan(next, oneGaHeight, resizeMax),
    onHeight: setUserHeight,
    onCommit: (height) => {
      if (heightKey) writeChartHeight(heightKey, height, heightBounds);
    },
    onFit: onFitHeight.onDoubleClick,
  });
  // The tick labels take the right part of the gutter, the legend what is left of it.
  const axisWidth = useMemo(
    () => (showYScale ? metricAxisWidth(series, unit) : 0),
    [series, unit, showYScale],
  );
  const bandOnly = bandMode === 'right';
  const legendListWidth = useMemo(
    () => (showLegend
      ? embedded
        ? legendContentWidth(series)
        : metricLegendWidth(series, undefined, bandOnly ? 4000 : undefined)
      : 0),
    [showLegend, series, bandOnly, embedded],
  );
  const legendOutsideLeft = showLegend && legendPlace === 'left';
  const legendOutsideRight = showLegend && legendPlace === 'right';
  const legendOver = legendPlace === 'over-left' || legendPlace === 'over-right';
  const leftGutter = useMemo(() => {
    if (sharedGutter != null && legendOutsideLeft && showYScale && bandMode == null) return sharedGutter;
    const labels = (legendOutsideLeft ? legendListWidth : 0) + axisWidth;
    // A shared chart puts the y-scale on the left edge, with no extra inset.
    return embedded ? labels : Math.max(8, labels);
  }, [sharedGutter, legendOutsideLeft, showYScale, bandMode, legendListWidth, axisWidth, embedded]);
  const xAxisSize = showTimeAxis && bandMode !== 'right' ? X_AXIS_SIZE : 0;
  const bandFloor = bandMin ?? RIGHT_VALUE_BAND;
  const legendRight = legendOutsideRight ? legendListWidth : 0;
  // Preferred gutter and band apply while the window has room. A smaller
  // browser or iframe shrinks them so the card never forces a minimum width.
  const wantedBand = bandMode === 'chart' ? 8 : bandOnly ? width : bandFloor;
  const fit = fitShareInsets(width, leftGutter, legendRight, wantedBand);
  const plotGutter = fit.left;
  const bandPad = bandOnly ? Math.max(0, fit.band - 1) : fit.band;
  const rightPad = bandPad + fit.rightLegend;
  const drawValueBand = showCurrentValueBand && bandMode !== 'chart';
  const plotBoxWidth = width;
  const usesSharedGutter = sharedGutter != null && legendOutsideLeft && showYScale && bandMode == null;
  const legendWidth = legendPlace === 'left'
    ? Math.max(0, plotGutter - axisWidth)
    : fit.rightLegend;
  const legendListWidthCss = usesSharedGutter && legendPlace === 'left'
    ? cssLiveGutterMinus(plotGutter, axisWidth)
    : undefined;
  const liveGutterLayoutRef = useRef<LiveGutterLayout>({
    width: 0, legendRight: 0, wantedBand: 0, leftAxisIdx: 1, usesSharedGutter: false,
  });
  liveGutterLayoutRef.current = {
    width,
    legendRight,
    wantedBand,
    leftAxisIdx: 1,
    usesSharedGutter,
  };

  // Show a date alongside times once the visible range crosses midnight (#281).
  // Kept in a ref so a zoom that drops below one day does not remount options.
  const multiDayRef = useRef(false);
  multiDayRef.current = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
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
  // Width and height are applied on top of these options, the same way the
  // clock edge uses setScale: a resize then resizes the plot instead of
  // rebuilding it.
  // multiDay stays out of the options identity (read via multiDayRef) so a
  // zoom that drops below one day does not remount while resetScales is off.
  const structureKey = [
    isBinary, unit, stepped, showDots, showVlines, themeTick, plotGutter, fixedRange,
    embedded ? 1 : 0,
    hGrid, vGrid, textTone,
    xAxisSize, rightPad, showYScale,
    series.map(s => `${s.address}~${s.name}`).join('|'),
    colorKey,
  ].join('§');

  // A shared chart names the GAs that stay hidden. Every other series stays shown.
  useLayoutEffect(() => {
    if (!pinnedHidden) return;
    const locked = new Set(pinnedHidden);
    let pinnedChanged = false;
    for (const address of seriesAddresses) {
      const shouldHide = locked.has(address);
      if (isSeriesHidden(address, hideScope) === shouldHide) continue;
      setSeriesHidden(address, shouldHide, hideScope);
      pinnedChanged = true;
    }
    if (!pinnedChanged) return;
    const u = plotRef.current;
    let changed = false;
    seriesAddresses.forEach((address, sIdx) => {
      const show = !isSeriesHidden(address, hideScope);
      if (u && u.series[sIdx + 1] && u.series[sIdx + 1].show !== show) {
        u.setSeries(sIdx + 1, { show });
        changed = true;
      }
    });
    if (changed && u && !isBinary && u.scales && typeof u.setScale === 'function') {
      const x = u.scales.x;
      if (x?.min != null && x?.max != null) {
        u.setScale('x', { min: x.min, max: x.max });
      } else if (minTime != null && maxTime != null) {
        u.setScale('x', { min: minTime / 1000, max: maxTime / 1000 });
      }
    }
    // Hide state lives outside React; bump so the legend re-reads it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLegendVersion(v => v + 1);
  }, [seriesAddresses, hideScope, isBinary, minTime, maxTime, pinnedHidden]);

  // Indices (per series) where an actual telegram was received, so dots mark
  // real receipts rather than every forward-filled column (#195). The stable
  // points.filter (#207) reads the ref. The memo skips hover re-renders; a
  // brush frame reads the same arrays without scanning marks again.
  const realIndicesRef = useRef<number[][]>([]);
  const dotIndicesRef = useRef<number[][]>([]);
  const markedKeySetRef = useRef<Set<string>>(new Set());
  const markTimesByAddrRef = useRef<Map<string, number[]>>(new Map());
  const markOverlay = useMemo(() => {
    const markedKeySet = mergeMarkedKeySet(markedKeys, markedDots);
    const markTimesByAddr = mergeMarkTimesByAddress(
      markedDots,
      timestamps,
      series.map(s => s.keys),
      seriesAddresses,
      markedKeySet,
    );
    const xs = timestamps.map(t => t / 1000);
    const dotIndices = series.map(s => unmarkedRealIndices(
      s.address, s.real, s.keys, timestamps, markedKeySet, markTimesByAddr,
      markedDots, xs,
    ));
    return { markedKeySet, markTimesByAddr, dotIndices };
  }, [markedKeys, markedDots, series, seriesAddresses, timestamps]);
   
  markedKeySetRef.current = markOverlay.markedKeySet;
   
  markTimesByAddrRef.current = markOverlay.markTimesByAddr;
   
  realIndicesRef.current = series.map(s => s.real.flatMap((r, i) => (r ? [i] : [])));
   
  dotIndicesRef.current = markOverlay.dotIndices;
  const markedDotsRef = useRef(markedDots ?? []);
   
  markedDotsRef.current = markedDots ?? [];
  const markColorIndicesRef = useRef(markColorIndices);
   
  markColorIndicesRef.current = markColorIndices;
  const addressToSeriesIdx = useMemo(() => {
    const m = new Map<string, number>();
    series.forEach((s, i) => m.set(s.address, i));
    return m;
  }, [series]);
  const addressToSeriesIdxRef = useRef(addressToSeriesIdx);
   
  addressToSeriesIdxRef.current = addressToSeriesIdx;

  // Fixed legend (#349) in the gutter left of the plot: unlike uPlot's native
  // legend, this doesn't move around under the cursor. Each row's value tracks
  // the hovered x-position (or the series' last value while not hovering), and
  // the row whose plotted y-position is nearest the cursor is highlighted so a
  // crowded chart's hovered line is identifiable.
  // Hover column for BusValueText (null = latest / not hovering the plot).
  const { hoverIdx, hoverTime, commitHover, clearHoverTime } = usePacedChartHover();
  /** Effective emphasis (selection ∪ legend hover) for legend wash + line width. */
  const [hotSeriesIdxs, setHotSeriesIdxs] = useState<number[]>([]);
  const hotSeriesIdxsRef = useRef<number[]>([]);
  /** Shared BusValue facet for legend GAs, y-guide label and y-axis ticks. */
  const [legendFacet, setLegendFacet] = useState<ValueDisplayMode>('decoded');
  /** HTML y-tick overlays. The cursor guide is a DOM node, not this state. */
  const [yFacetOverlay, setYFacetOverlay] = useState<{
    ticks: { value: number; topCss: number }[];
    overLeft: number;
    overTop: number;
    overWidth: number;
    overHeight: number;
  } | null>(null);
  const yGuideRef = useRef<HTMLDivElement>(null);
  /** Legend row under the pointer (temporary; cleared on leave). */
  const legendHoverIdxRef = useRef(-1);
  /** Plot-cursor series under the pointer (legend wash + hover stroke overlay). */
  const plotHoverIdxsRef = useRef<number[]>([]);
  /** True only while the pointer is over this card — synced uPlot cursors must not highlight other cards. */
  const pointerOverRef = useRef(false);
  /** Card root. A filter rebuild must not drop a line hover while the pointer is still here. */
  const cardRef = useRef<HTMLDivElement>(null);
  /** Last pointer position over the card. A still mouse emits no setCursor after setData. */
  const lastPointerRef = useRef<{ x: number; y: number } | null>(null);
  const pointerStillOverCardRef = useRef<() => boolean>(() => false);
  const restoreStillPointerRef = useRef<(u: uPlot) => void>(() => {});
  /** Series redrawn last (above others) after uPlot's normal series pass. */
  const topDrawIdxsRef = useRef<ReadonlyArray<number>>([]);
  const emphasisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const emphasisPaintRef = useRef<(u: uPlot) => void>(() => {});
  /** Lines within this many px of the nearest hit count as stacked under the cursor. */
  const OVERLAP_PX = 10;
  /** A click this close to a line selects that GA, as a legend-row click would. */
  const LINE_SELECT_PX = 10;

  const sameHotIdxs = (a: ReadonlyArray<number>, b: ReadonlyArray<number>) =>
    a.length === b.length && a.every((v, i) => v === b[i]);

  /** Stable line width (set colour). Hover thickness uses the overlay path. */
  const mergeEmphasisIdxs = () => {
    const set = new Set<number>();
    series.forEach((s, i) => {
      if (targetColors[s.address]) set.add(i);
    });
    return [...set].sort((a, b) => a - b);
  };

  /** Temporary legend wash: legend-row hover ∪ plot-cursor hits (not pin). */
  const mergeLegendHoverIdxs = () => {
    const set = new Set(plotHoverIdxsRef.current);
    if (legendHoverIdxRef.current >= 0) set.add(legendHoverIdxRef.current);
    return [...set].sort((a, b) => a - b);
  };

  const paintedWidthRef = useRef<number[]>([]);
  const paintedColorRef = useRef<string[]>([]);
  const selectedAddressesRef = useRef<ReadonlySet<string>>(new Set());
  selectedAddressesRef.current = new Set(legendSelection.selected);

  const paintSeriesEmphasis = (_focus: ReadonlyArray<number>, hover: ReadonlyArray<number>) => {
    const u = plotRef.current;
    if (!u || bandOnly) return;
    const draw = new Set(hover);
    series.forEach((s, i) => {
      if (selectedAddressesRef.current.has(s.address)) draw.add(i);
    });
    topDrawIdxsRef.current = [...draw].sort((a, b) => a - b);
    let changed = false;
    for (let sIdx = 0; sIdx < series.length; sIdx++) {
      const address = series[sIdx]?.address;
      if (!address || isSeriesHidden(address, hideScope)) continue;
      const s = u.series[sIdx + 1] as (uPlot.Series & { _paths?: unknown; _stroke?: unknown }) | undefined;
      if (!s) continue;
      const base = strokeOf(address);
      const width = targetColors[address] ? CHART_SERIES_WIDTH_EMPHASIS_CSS : CHART_SERIES_WIDTH_CSS;
      const colorChanged = paintedColorRef.current[sIdx] != null && paintedColorRef.current[sIdx] !== base;
      const widthChanged = s.width !== width;
      paintedWidthRef.current[sIdx] = width;
      paintedColorRef.current[sIdx] = base;
      if (!colorChanged && !widthChanged) continue;
      s.width = width;
      s.stroke = () => base;
      s._paths = null;
      s._stroke = undefined;
      changed = true;
    }
    if (changed) u.redraw?.(false);
    else emphasisPaintRef.current(u);
  };
  const paintSeriesEmphasisRef = useRef(paintSeriesEmphasis);
   
  paintSeriesEmphasisRef.current = paintSeriesEmphasis;

  const paintEmphasisOverlay = (u: uPlot) => chartPerfTime('MixedChart.paintEmphasisOverlay', () => {
    const canvas = emphasisCanvasRef.current;
    if (!canvas) return;
    const src = u.ctx.canvas;
    if (canvas.width !== src.width || canvas.height !== src.height) {
      canvas.width = src.width;
      canvas.height = src.height;
    }
    canvas.style.width = src.style.width;
    canvas.style.height = src.style.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (bandOnly) return;
    const tops = topDrawIdxsRef.current;
    const px = uPlot.pxRatio || 1;
    const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
    if (tops.length > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(left, top, plotWidth, plotHeight);
      ctx.clip();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = CHART_SERIES_WIDTH_HOVER_CSS * px;
      for (const sIdx of tops) {
        const s = u.series[sIdx + 1] as (uPlot.Series & {
          _paths?: { stroke?: Path2D | null };
          _stroke?: CanvasRenderingContext2D['strokeStyle'];
        }) | undefined;
        if (!s?.show || !s._paths?.stroke) continue;
        const addr = series[sIdx]?.address;
        ctx.strokeStyle = s._stroke ?? (addr ? strokeOf(addr) : '#fff');
        ctx.stroke(s._paths.stroke);
      }
      ctx.restore();
      // The series path stops at the last sample. The hold (and the value band
      // it continues into) is a separate stroke — hover has to cover that too.
      const pxRatio = uPlot.pxRatio || 1;
      const plotRight = left + plotWidth;
      const legendRight = (latestRef.current.legendRightPx ?? 0) * pxRatio;
      const bandGap = embedded ? 0 : 14 * pxRatio;
      const bandInset = embedded ? 0 : 8 * pxRatio;
      const bandX2 = u.ctx.canvas.width - bandInset - legendRight;
      const showBand = latestRef.current.showCurrentValueBand && bandX2 > plotRight + bandGap;
      const xEnd = showBand ? bandX2 : plotRight;
      ctx.save();
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.lineWidth = CHART_SERIES_WIDTH_HOVER_CSS * pxRatio;
      for (const sIdx of tops) {
        const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
        if (!ys) continue;
        const hold = scaleHoldStart(u, ys);
        if (!hold || xEnd - hold.x < 0.5 * pxRatio) continue;
        const s = u.series[sIdx + 1] as { _stroke?: CanvasRenderingContext2D['strokeStyle'] } | undefined;
        const addr = series[sIdx]?.address;
        ctx.strokeStyle = s?._stroke ?? (addr ? strokeOf(addr) : '#fff');
        ctx.beginPath();
        ctx.moveTo(hold.x, hold.y);
        ctx.lineTo(xEnd, hold.y);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Ring on the last real/marked event at or before the cursor (visible only).
    // centerAt must match drawMarkedDots / uPlot points so the ring stays concentric.
    if (pointerOverRef.current && (u.cursor?.left ?? -1) >= 0) {
      const xs = u.data[0] as number[];
      paintPrecedingEventHover(u, ctx, {
        seriesCount: series.length,
        realAt: i => seriesRef.current[i]?.real,
        skipSeries: i => isSeriesHidden(seriesRef.current[i]?.address ?? '', hideScope),
        showNormalDots: showDots,
        isMarked: (i, col) => {
          const s = seriesRef.current[i];
          if (!s) return false;
          return columnHidesNormalDot(
            s.address, col, xs, timestampsMsRef.current, s.keys[col],
            markedKeySetRef.current, markTimesByAddrRef.current, markedDotsRef.current,
          );
        },
        centerAt: (i, col, marked) => {
          const s = seriesRef.current[i];
          const ys = u.data[i + 1] as (number | null)[] | undefined;
          if (!s || !ys) return null;
          let tSec = xs[col]!;
          if (marked) {
            const markSec = markedDotTimeSecAtColumn(
              s.address, col, xs, timestampsMsRef.current, s.keys[col], markedDotsRef.current,
            );
            if (markSec != null) tSec = markSec;
          }
          const yCol = marked ? Math.max(0, floorDataIdx(xs, tSec)) : col;
          const yv = ys[yCol];
          if (yv == null) return null;
          return { x: u.valToPos(tSec, 'x', true), y: u.valToPos(yv, 'y', true) };
        },
        strokeOf: i => strokeOf(seriesRef.current[i]?.address ?? ''),
      });
    }
  });
  emphasisPaintRef.current = paintEmphasisOverlay;

  const syncLegendEmphasis = () => {
    const legendHot = mergeLegendHoverIdxs();
    const onLegendRow = legendHoverIdxRef.current >= 0;
    if (onLegendRow) {
      // The row paints its own wash. A chart re-render per crossed row would
      // redo every GA. Drop a plot-cursor highlight once, then leave React alone.
      if (hotSeriesIdxsRef.current.length > 0) {
        hotSeriesIdxsRef.current = [];
        setHotSeriesIdxs([]);
      }
    } else if (!sameHotIdxs(hotSeriesIdxsRef.current, legendHot)) {
      hotSeriesIdxsRef.current = legendHot;
      setHotSeriesIdxs(legendHot);
    }
    // Legend row owns the thick stroke while over a GA; otherwise the same
    // overlay thickens every series the plot cursor hit (nearest + overlaps).
    const hoverIdxs = onLegendRow
      ? [legendHoverIdxRef.current]
      : plotHoverIdxsRef.current;
    paintSeriesEmphasis(mergeEmphasisIdxs(), hoverIdxs);
  };
  const syncLegendEmphasisRef = useRef(syncLegendEmphasis);
  syncLegendEmphasisRef.current = syncLegendEmphasis;
  // Stable identity so scheduleOnNextFrame coalesces setCursor storms.
  const flushLegendEmphasisJob = useRef(() => {
    syncLegendEmphasisRef.current();
  }).current;
  const schedulePlotLegendEmphasis = () => {
    if (import.meta.env.MODE === 'test') {
      syncLegendEmphasisRef.current();
      return;
    }
    scheduleOnNextFrame(flushLegendEmphasisJob);
  };

  // mouseleave of one row and mouseenter of the next run in one turn. One
  // paint after both, instead of a full redraw for the gap in between.
  const emphasisQueuedRef = useRef(false);
  const queueLegendEmphasis = () => {
    if (emphasisQueuedRef.current) return;
    emphasisQueuedRef.current = true;
    queueMicrotask(() => {
      emphasisQueuedRef.current = false;
      syncLegendEmphasis();
    });
  };

  const setLegendRowHoverRef = useRef<(sIdx: number, hovering: boolean) => void>(() => {});
  const onLegendRowHover = useCallback((sIdx: number, hovering: boolean) => {
    setLegendRowHoverRef.current(sIdx, hovering);
  }, []);

  const setLegendRowHover = (sIdx: number, hovering: boolean) => {
    // A row that slid under the pointer reports hover without a fresh mouseenter.
    if (hovering) pointerOverRef.current = true;
    if (!pointerOverRef.current && hovering) return;
    if (!hovering && legendHoverIdxRef.current !== sIdx) return;
    const next = hovering ? sIdx : -1;
    if (legendHoverIdxRef.current === next) return;
    legendHoverIdxRef.current = next;
    if (hovering) plotHoverIdxsRef.current = [];
    queueLegendEmphasis();
  };
  setLegendRowHoverRef.current = setLegendRowHover;

  const clearCursorHoverRef = useRef<() => void>(() => {});
  pointerStillOverCardRef.current = () => {
    const card = cardRef.current;
    const p = lastPointerRef.current;
    if (!card || !p || typeof document.elementFromPoint !== 'function') return false;
    const hit = document.elementFromPoint(p.x, p.y);
    return !!hit && card.contains(hit);
  };
  // A chart rebuild under a still pointer fires pointerout with relatedTarget null.
  // Blur and tab-away still clear. A real leave does too: the hit is outside the card.
  useClearHoverOnBlur((reason) => {
    if (reason === 'pointerout' && pointerStillOverCardRef.current()) return;
    clearCursorHoverRef.current();
  });

  useEffect(() => {
    syncLegendEmphasis();
  // Colour and selection change without a pointer move. Selection no longer
  // thickens the line; the colour map does.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [legendSelection.selected, targetColors]);

  const applyVisibility = (visibility: Map<string, boolean>) => {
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
    syncLegendEmphasis();
  };

  // Alt-click: show or hide the clicked GA, or the selection when the click lands in it.
  const toggleSeries = (sIdx: number) => {
    const address = series[sIdx]?.address;
    if (!address) return;
    const { visibility } = toggleLegendSeries(
      address,
      hideScope,
      legendSelection.targetsFor(address),
    );
    applyVisibility(visibility);
  };

  // Plain click paints the colour. Ctrl/Cmd clears it. Alt shows or hides.
  const onSwatch = (sIdx: number, e: React.MouseEvent) => {
    const address = series[sIdx]?.address;
    if (!address) return;
    const action = legendSwatchAction(e, true);
    if (action === 'none') return;
    if (action === 'hide') {
      toggleSeries(sIdx);
      return;
    }
    commitLegendSwatch(
      action,
      address,
      colorOf(address),
      targetColors,
      [address],
    );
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
   
  syncHoverCursorDotsRef.current = syncHoverCursorDots;

  const hoverEventKeyRef = useRef('');
  const writeLegend = (u: uPlot) => chartPerfTime('MixedChart.writeLegend', () => {
    syncHoverCursorDotsRef.current(u);
    const rightBand = isRightSideHoverActive();
    const cursorOn = (u.cursor.left ?? -1) >= 0;
    // Right-band mode keeps every legend on the edge value (commitHover below).
    // Line picking still runs on this card: the hold and the band are the line.
    const hovering = !rightBand && cursorOn;
    const overThisCard = pointerOverRef.current || import.meta.env.MODE === 'test';
    const active = overThisCard && hovering;
    const pickLine = overThisCard && cursorOn;
    // Time pill only on the card under the mouse (not synced peers).
    const nextPill = active && u.over ? hoverTimeFromCursor(u) : null;
    const idx = active ? floorDataIdx(u.data[0] as number[], u.posToVal(u.cursor.left!, 'x')) : null;
    commitHover(idx, nextPill);
    // No GA highlight unless the pointer is on this card.
    if (!overThisCard) {
      plotHoverIdxsRef.current = [];
      if (legendHoverIdxRef.current >= 0) legendHoverIdxRef.current = -1;
      if (hoverEventKeyRef.current !== '') hoverEventKeyRef.current = '';
      syncLegendEmphasis();
      return;
    }
    // Legend-row hover owns the wash; plot cursor fills it otherwise.
    if (legendHoverIdxRef.current >= 0) {
      plotHoverIdxsRef.current = [];
      if (hoverEventKeyRef.current !== '') hoverEventKeyRef.current = '';
      syncLegendEmphasis();
      return;
    }
    const hot: number[] = [];
    if (pickLine) {
      let nearestDist = Infinity;
      const cursorY = u.cursor.top ?? -Infinity;
      const xs = u.data[0] as number[];
      const xScale = u.scales?.x;
      const xMin = xScale?.min ?? xs[0] ?? 0;
      const xMax = xScale?.max ?? xs[xs.length - 1] ?? 0;
      // In the value band the cursor is parked on the plot's right edge.
      const cursorX = rightBand ? xMax : u.posToVal(u.cursor.left!, 'x');
      const dists: { sIdx: number; dist: number }[] = [];
      for (let sIdx = 0; sIdx < u.data.length - 1; sIdx++) {
        const ys = u.data[sIdx + 1] as (number | null)[];
        const val = seriesValueAtCursorX(xs, ys, cursorX, xMin, xMax, stepped || isBinary);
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
    const eventKey = hovering
      ? precedingEventHoverKey(
        u,
        series.length,
        i => series[i]?.real,
        i => isSeriesHidden(series[i]?.address ?? '', hideScope),
      )
      : '';
    const hotChanged = !sameHotIdxs(plotHoverIdxsRef.current, hot);
    const eventChanged = hoverEventKeyRef.current !== eventKey;
    if (hotChanged) plotHoverIdxsRef.current = hot;
    if (eventChanged) hoverEventKeyRef.current = eventKey;
    // Rings + legend wash only move when the hit set / preceding event changes.
    // Coalesce setCursor storms into one paint per frame.
    if (hotChanged || eventChanged) schedulePlotLegendEmphasis();
  });

  // A click on a telegram dot. Without dots there is nothing to hit.
  const timestampsMsRef = useRef(timestamps);
  const seriesRef = useRef(series);
   
  timestampsMsRef.current = timestamps;
   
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

  // Nearest visible line under a plot click, or null when the pointer is not
  // on a line. Same value rule as the hover pick (floor / interpolate / hold).
  const lineSeriesAt = (u: uPlot, plotX: number, plotY: number): number | null => {
    const xs = u.data[0] as number[] | undefined;
    if (!xs || xs.length === 0) return null;
    const xScale = u.scales?.x;
    const xMin = xScale?.min ?? xs[0] ?? 0;
    const xMax = xScale?.max ?? xs[xs.length - 1] ?? 0;
    const cursorX = u.posToVal(plotX, 'x');
    let nearest = -1;
    let nearestDist = Infinity;
    for (let sIdx = 0; sIdx < u.data.length - 1; sIdx++) {
      const address = seriesRef.current[sIdx]?.address ?? '';
      if (!address || isSeriesHidden(address, hideScope)) continue;
      const ys = u.data[sIdx + 1] as (number | null)[];
      const val = seriesValueAtCursorX(xs, ys, cursorX, xMin, xMax, stepped || isBinary);
      if (val == null) continue;
      const dist = Math.abs(u.valToPos(val, 'y') - plotY);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = sIdx;
      }
    }
    return nearest >= 0 && nearestDist <= LINE_SELECT_PX ? nearest : null;
  };

  const onSeriesClick = (plotX: number, plotY: number, e: MouseEvent) => {
    const u = plotRef.current;
    if (!u || embedded) return false;
    const sIdx = lineSeriesAt(u, plotX, plotY);
    const address = sIdx == null ? undefined : seriesRef.current[sIdx]?.address;
    if (!address) return false;
    legendSelection.rootRef.current?.focus({ preventScroll: true });
    legendSelection.selectRow(address, e);
    return true;
  };

  // Read inside the stable uPlot hooks and DOM listeners, so a new prop or a
  // new render neither rebuilds the chart nor goes stale there.
  // Right-edge sample: value at the right TimeBrush handle / live edge (`maxTime`),
  // not the absolute latest telegram in the buffer when the window sits earlier.
  const edgeIdx = maxTime != null ? floorDataIdx(timestamps, maxTime) : timestamps.length - 1;

  const latestRef = useRef({ onTimeClick, onMarkedDotClick, onZoomRangeChange, onResumeLive, showCurrentValueBand: drawValueBand, writeLegend, pickDot, onSeriesClick, maxTime, legendRightPx: legendOutsideRight ? legendListWidth : 0 });
   
  latestRef.current = { onTimeClick, onMarkedDotClick, onZoomRangeChange, onResumeLive, showCurrentValueBand: drawValueBand, writeLegend, pickDot, onSeriesClick, maxTime, legendRightPx: legendOutsideRight ? legendListWidth : 0 };

  // Y-scale range / tick labels read live brush + facet without rebuilding options.
  const yScaleRef = useRef({ minTime, maxTime, timestamps, series, unit, legendFacet });
   
  yScaleRef.current = { minTime, maxTime, timestamps, series, unit, legendFacet };

  // Brush / live window for scales.x.range — must win over sample extent after
  // view-clipped setData (crosshair zoom), or the axis collapses to first/last hit.
  const xWindowRef = useRef({ min: minTime, max: maxTime });
  xWindowRef.current = { min: minTime, max: maxTime };

  // While the pointer is in any chart's current-value band, the legend shows
  // the current values; redraw it when that changes.
  const setRightBandHovering = useRightSideHover(() => {
    if (plotRef.current) latestRef.current.writeLegend(plotRef.current);
  });

  const guideOptsRef = useRef({
    facet: legendFacet,
    unit,
    dpt: undefined as string | undefined,
    formattedValues: [] as (string | null | undefined)[],
    series,
  });
  guideOptsRef.current = {
    facet: legendFacet,
    unit,
    dpt: series.find(s => !isSeriesHidden(s.address, hideScope))?.dpt ?? series[0]?.dpt,
    formattedValues: series.flatMap(s => s.views.map(v => v?.value_formatted)),
    series,
  };

  const placeYGuide = (u: uPlot) => chartPerfTime('MixedChart.placeYGuide', () => {
    const el = yGuideRef.current;
    if (!el) return;
    const topCss = u.cursor?.top ?? -1;
    if (isBinary || topCss < 0 || !u.over) {
      el.style.display = 'none';
      return;
    }
    const value = u.posToVal(topCss, 'y');
    if (!Number.isFinite(value)) {
      el.style.display = 'none';
      return;
    }
    const opts = guideOptsRef.current;
    const text = formatMetricYLabel(value, opts);
    const above = topCss < u.over.offsetHeight * 0.5;
    el.style.display = 'inline-flex';
    el.style.left = `${u.over.offsetLeft + u.over.offsetWidth + 6}px`;
    el.style.top = `${u.over.offsetTop + topCss}px`;
    el.style.transform = above ? 'translateY(calc(-100% - 6px))' : 'translateY(6px)';
    if (el.textContent !== text) el.textContent = text;
  });

  // Line emphasis and the y-pill follow the latest cursor once per frame.
  // Doing that inside every setCursor redraws the °C plot behind the pointer,
  // so the highlight lands late and then sticks. Leaving the plot clears now.
  const cursorEpochRef = useRef(0);
  const clearCursorHover = () => {
    cursorEpochRef.current += 1;
    if (cursorWorkRef.current) cancelAnimationFrame(cursorWorkRef.current);
    cursorWorkRef.current = 0;
    pointerOverRef.current = false;
    legendHoverIdxRef.current = -1;
    plotHoverIdxsRef.current = [];
    topDrawIdxsRef.current = [];
    const u = plotRef.current;
    if (u) {
      emphasisPaintRef.current(u);
      if ((u.cursor?.left ?? -1) >= 0) u.setCursor({ left: -10, top: -10 });
      placeYGuide(u);
    }
    syncLegendEmphasis();
    clearHoverTime();
  };
  clearCursorHoverRef.current = clearCursorHover;
  const flushCursorWorkRef = useRef<(u: uPlot) => void>(() => {});
  flushCursorWorkRef.current = (u) => chartPerfTime('MixedChart.flushCursor', () => {
    writeLegend(u);
    placeYGuide(u);
  });
  const onPlotCursorRef = useRef<(u: uPlot) => void>(() => {});
  onPlotCursorRef.current = (u) => {
    placeSideCrosshairRef.current(u);
    const left = u.cursor?.left ?? -1;
    if (import.meta.env.MODE === 'test' || left < 0 || !pointerOverRef.current) {
      cursorEpochRef.current += 1;
      if (cursorWorkRef.current) cancelAnimationFrame(cursorWorkRef.current);
      cursorWorkRef.current = 0;
      flushCursorWorkRef.current(u);
      return;
    }
    const epoch = cursorEpochRef.current;
    if (cursorWorkRef.current) return;
    cursorWorkRef.current = requestAnimationFrame(() => {
      cursorWorkRef.current = 0;
      if (epoch !== cursorEpochRef.current || !pointerOverRef.current) return;
      const plot = plotRef.current;
      if (plot) flushCursorWorkRef.current(plot);
    });
  };

  const syncYFacetOverlay = (u: uPlot, force = false) => {
    placeYGuide(u);
    // Brush-drag setScale already redraws the canvas. Rebuilding the HTML
    // tick overlay each frame re-renders the whole card. A card-height change
    // still has to move the ticks with the stretched scale.
    if (!force && (isChartScaleLive() || isGutterLive())) return;
    if (isBinary || !u.axes?.[1] || !u.over) {
      setYFacetOverlay(null);
      return;
    }
    const axis = u.axes[1] as uPlot.Axis & { _splits?: number[] };
    const splits = (axis._splits ?? []).filter((v): v is number => Number.isFinite(v));
    const ticks = splits
      .map(value => ({ value, topCss: u.valToPos(value, 'y') }))
      .filter(t => Number.isFinite(t.topCss));
    const next = {
      ticks,
      overLeft: u.over.offsetLeft,
      overTop: u.over.offsetTop,
      overWidth: u.over.offsetWidth,
      overHeight: u.over.offsetHeight,
    };
    // Bail when nothing moved — brush-drag setScale storms must not re-render the chart card.
    setYFacetOverlay(prev => {
      if (
        prev
        && prev.overLeft === next.overLeft
        && prev.overTop === next.overTop
        && prev.overWidth === next.overWidth
        && prev.overHeight === next.overHeight
        && prev.ticks.length === next.ticks.length
        && prev.ticks.every((t, i) => t.value === next.ticks[i]?.value && t.topCss === next.ticks[i]?.topCss)
      ) {
        return prev;
      }
      return next;
    });
  };
  const syncYFacetOverlayRef = useRef(syncYFacetOverlay);
   
  syncYFacetOverlayRef.current = syncYFacetOverlay;

  // uplot-react applies the new canvas size in an effect, after paint.
  // Size it here so the y-scale and the time axis meet the card before paint,
  // including each frame of a resize-handle drag.
  useLayoutEffect(() => {
    const u = plotRef.current;
    if (!u || !plotFillsCard) return;
    if (u.width !== plotBoxWidth || u.height !== height) {
      u.setSize({ width: plotBoxWidth, height });
    }
    syncYFacetOverlayRef.current(u, true);
  }, [height, plotBoxWidth, plotFillsCard]);

  // Side segments of the horizontal crosshair. The plot segment is a DOM line
  // uPlot moves with the pointer. Painting the extensions on the canvas waits
  // for the next full redraw, so they trail the mouse.
  const sideHairRef = useRef<{ left: HTMLDivElement; right: HTMLDivElement } | null>(null);
  const placeSideCrosshair = (u: uPlot) => {
    const host = u.over?.parentElement;
    if (!host) return;
    let hair = sideHairRef.current;
    if (!hair || !hair.left.isConnected) {
      const make = () => {
        const el = document.createElement('div');
        el.dataset.hCross = '';
        el.style.position = 'absolute';
        el.style.top = '0';
        el.style.height = '0';
        el.style.borderTop = '1px dashed var(--text-dim)';
        el.style.pointerEvents = 'none';
        el.style.zIndex = '4';
        el.style.display = 'none';
        host.appendChild(el);
        return el;
      };
      hair = { left: make(), right: make() };
      sideHairRef.current = hair;
    }
    const top = u.cursor?.top ?? -1;
    if (top < 0) {
      hair.left.style.display = 'none';
      hair.right.style.display = 'none';
      return;
    }
    const y = u.over.offsetTop + top;
    const plotLeft = u.over.offsetLeft;
    const scaleW = Math.min(axisWidth, plotLeft);
    if (scaleW > 1) {
      hair.left.style.display = '';
      hair.left.style.left = `${plotLeft - scaleW}px`;
      hair.left.style.width = `${scaleW}px`;
      hair.left.style.transform = `translateY(${y}px)`;
    } else {
      hair.left.style.display = 'none';
    }
    const bandEnd = embedded ? 0 : 8;
    const bandGap = embedded ? 0 : 14;
    const x1 = plotLeft + u.over.offsetWidth + bandGap;
    const x2 = host.clientWidth - bandEnd - (latestRef.current.legendRightPx ?? 0);
    if (latestRef.current.showCurrentValueBand && x2 > x1) {
      hair.right.style.display = '';
      hair.right.style.left = `${x1}px`;
      hair.right.style.width = `${x2 - x1}px`;
      hair.right.style.transform = `translateY(${y}px)`;
    } else {
      hair.right.style.display = 'none';
    }
  };
  const placeSideCrosshairRef = useRef(placeSideCrosshair);
   
  placeSideCrosshairRef.current = placeSideCrosshair;

  const baseOptions: uPlot.Options = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const gridStroke = style.getPropertyValue('--border-subtle').trim();
    const vlineStroke = style.getPropertyValue('--chart-vline').trim() || gridStroke;
    const axisStroke = (textTone ? TEXT_TONE[textTone].dim : style.getPropertyValue('--text-dim').trim());
    const xGrid = vGrid ? { stroke: gridStroke, width: 1 } : { stroke: 'transparent' as const, width: 0 };
    const yGrid = hGrid ? { stroke: gridStroke, width: 1 } : { stroke: 'transparent' as const, width: 0 };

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
          // A shared chart pins the lowest value to the bottom of the iframe.
          if (embedded) {
            if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
            if (lo === hi) return [lo, hi + Math.max(Math.abs(lo) * 0.02, 0.5)];
            return [lo, hi];
          }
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
        draw: [(u) => chartPerfTime('MixedChart.drawHoldToEdge', () => {
          if (isBinary || bandOnly) return;
          paintHoldToPlotRightEdge(
            u,
            series.map((s, sIdx) => {
              const up = u.series[sIdx + 1];
              return {
                stroke: strokeOf(s.address),
                widthCss: (typeof up?.width === 'number' ? up.width : CHART_SERIES_WIDTH_CSS),
                show: up?.show !== false && !isSeriesHidden(s.address, hideScope),
              };
            }),
          );
        })],
      },
    };

    // Marks each series' value at the right edge (TB handle / live) in the band
    // right of the plot, at the height of its line. The crosshair's side
    // segments are DOM lines moved from setCursor, not drawn here.
    const currentValueMarkers: uPlot.Plugin = {
      hooks: {
        draw: [(u) => chartPerfTime('MixedChart.drawValueMarkers', () => {
          if (isBinary) return;
          const { ctx } = u;
          const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
          const px = uPlot.pxRatio;
          // A shared chart has no gap between the plot and the band, and the
          // band runs to the right edge of the frame.
          const bandGap = embedded ? 0 : 14 * px;
          const bandEnd = embedded ? 0 : 8 * px;
          const bandX1 = left + plotWidth + bandGap;
          const legendRight = latestRef.current.legendRightPx ?? 0;
          const bandX2 = ctx.canvas.width - bandEnd - legendRight * px;
          const showBand = latestRef.current.showCurrentValueBand && bandX2 > bandX1;

          if (showBand) {
            const xs = u.data[0] as number[];
            const edgeMs = latestRef.current.maxTime;
            const atEdge = edgeMs != null ? floorDataIdx(xs, edgeMs / 1000) : xs.length - 1;
            const marks: { y: number; color: string; width: number }[] = [];
            series.forEach((s, sIdx) => {
              if (isSeriesHidden(s.address, hideScope)) return;
              const ys = u.data[sIdx + 1] as (number | null)[] | undefined;
              const val = atEdge >= 0 ? ys?.[atEdge] : null;
              if (val == null) return;
              const yRaw = u.valToPos(val, 'y', true);
              if (!Number.isFinite(yRaw)) return;
              const painted = u.series?.[sIdx + 1]?.width;
              const widthCss = typeof painted === 'number' ? painted : CHART_SERIES_WIDTH_CSS;
              // A shared chart keeps the whole stroke inside the iframe, with
              // its lower edge on the frame when the value is the scale minimum.
              const half = embedded ? widthCss * px / 2 : 1;
              const y = Math.max(top + half, Math.min(top + plotHeight - half, yRaw));
              marks.push({ y, color: strokeOf(s.address), width: widthCss * px });
            });
            ctx.save();
            ctx.lineCap = 'butt';
            for (const group of groupValueBandMarks(marks)) {
              const runs = valueBandColorRuns(
                bandX1,
                bandX2,
                group.y,
                group.strokes,
                VALUE_BAND_COLOR_DASH_CSS * px,
              );
              for (const run of runs) {
                ctx.beginPath();
                ctx.moveTo(run.x1, run.y);
                ctx.lineTo(run.x2, run.y);
                ctx.strokeStyle = run.color;
                ctx.lineWidth = run.width;
                ctx.stroke();
              }
            }
            ctx.restore();
          }

        })],
      },
    };

    const eventVlines: uPlot.Plugin = {
      hooks: {
        draw: [(u) => chartPerfTime('MixedChart.drawEventVlines', () => {
          if (bandOnly) {
            const { ctx } = u;
            const { left, top, width: plotWidth, height: plotHeight } = u.bbox;
            ctx.clearRect(left, top, Math.max(plotWidth, 0), plotHeight);
            return;
          }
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
          ctx.strokeStyle = vlineStroke;
          for (const x of thinPlotVlineXs(eventXs, left, left + plotWidth, VLINE_MIN_GAP_CSS * px)) {
            ctx.beginPath();
            ctx.moveTo(x, top);
            ctx.lineTo(x, top + plotHeight);
            ctx.stroke();
          }
          ctx.restore();
        })],
      },
    };

    // Hover thickness is stroked from the cached path onto an overlay canvas.
    // A full series rebuild would grow with the time span.
    const emphasizeOnTop: uPlot.Plugin = {
      hooks: {
        draw: [(u) => { emphasisPaintRef.current(u); }],
      },
    };

    return {
      width: 0, // real width is applied below so a resize does not rebuild options
      height: 300, // overridden below with the chart's current height
      padding: [embedded ? 0 : PLOT_TOP, rightPad, embedded ? 0 : PLOT_BOTTOM, 0],
      legend: { show: false }, // replaced by the fixed legend left of the plot (#349)
      cursor: {
        sync: { key: uPlot.sync(chartCursorSyncKey(isBinary ? 'binary' : 'metrics', unit)).key },
        // Horizontal crosshair: read y against the scale (also driven from the
        // right value band via chartPointer).
        x: true,
        y: true,
        // Series lookup: preceding telegram, not nearest (#391). No uPlot hover
        // points — only real telegram dots (series.points) when Dots is on.
        dataIdx: cursorFloorDataIdx,
        points: { show: false },
        drag: { x: true, y: false, setScale: false },
        // Keep brush window; do not autorange x to the sample extent.
        bind: CURSOR_BIND_NO_DBLCLICK_RESET,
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
            if (!embedded || xAxisSize === 0) return;
            const splits = (u.axes[0] as uPlot.Axis & { _splits?: number[] })._splits;
            if (!splits?.length) return;
            const { ctx } = u;
            const { left, top, width, height } = u.bbox;
            const px = uPlot.pxRatio || 1;
            ctx.save();
            ctx.font = `${11 * px}px sans-serif`;
            ctx.fillStyle = axisStroke;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            const y = top + height - px;
            for (const v of splits) {
              if (!Number.isFinite(v)) continue;
              const x = u.valToPos(v, 'x', true);
              if (x < left || x > left + width) continue;
              ctx.fillText(formatAxisTime(v * 1000, multiDayRef.current), x, y);
            }
            ctx.restore();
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
          onPlotCursorRef.current(u);
        }],
        setScale: [(u) => { syncYFacetOverlayRef.current(u); }],
      },
      scales: {
        x: {
          time: true,
          // A fixed range must survive new data, which would otherwise re-fit it.
          auto: !fixedRange,
          min: minTime ? minTime / 1000 : undefined,
          max: maxTime ? maxTime / 1000 : undefined,
          // Lock to the TimeBrush window (live gesture or props). Without this,
          // setData/autoScaleX can shrink x to the sample cluster after a zoom.
          range: (_u, dataMin, dataMax) => {
            const live = getChartLive();
            const lo = live?.[0] ?? xWindowRef.current.min;
            const hi = live?.[1] ?? xWindowRef.current.max;
            if (lo != null && hi != null && hi > lo) return [lo / 1000, hi / 1000];
            return [dataMin, dataMax];
          },
        },
        y: scaleConfig
      },
      axes: [
        {
          // Wider minimum tick spacing when labels carry a date, so the
          // "MM-DD HH:mm" ticks don't overlap into an unreadable ruler (#314).
          // A shared chart draws those labels over the plot, so the lowest
          // value sits on the bottom edge of the iframe.
          space: 95,
          size: embedded ? 0 : xAxisSize,
          grid: xGrid,
          stroke: axisStroke,
          values: embedded
            ? () => []
            : (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDayRef.current))
        },
        {
          space: 30,
          gap: embedded ? 0 : undefined,
          grid: yGrid,
          stroke: axisStroke,
          size: plotGutter,
          // Metrics y labels are HTML {@link MetricYFacetLabel} overlays (same as guide).
          values: !showYScale
            ? () => []
            : isBinary
              ? (_u: uPlot, splits: number[]) => splits.map(v => v === 1 ? 'ON' : v === 0 ? 'OFF' : '')
              : () => []
        }
      ],
      series: [
        {
          value: (_u, v) => v == null ? '-' : formatFullTime(v * 1000, multiDayRef.current)
        },
        ...series.map(s => ({
          label: s.name,
          show: !isSeriesHidden(s.address, hideScope),
          stroke: bandOnly ? 'transparent' : strokeOf(s.address),
          width: bandOnly ? 0 : CHART_SERIES_WIDTH_CSS,
          spanGaps: true,
          paths: (isBinary || stepped) ? uPlot.paths.stepped?.({ align: 1 }) : undefined,
          fill: isBinary ? strokeOf(s.address) + '33' : undefined,
          points: showDots && !bandOnly
            ? {
              show: true,
              size: 5,
              space: 0,
              filter: (_u: uPlot, seriesIdx: number) => dotIndicesRef.current[seriesIdx - 1] ?? null,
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

  // Width and height sit on top of the stable options. uplot-react then
  // resizes the existing chart instead of rebuilding it, so dragging a pane
  // or the chart handle stays on setSize.
  const options: uPlot.Options = { ...baseOptions, width: plotBoxWidth, height };

  const applyVisibleXScale = () => {
    const live = getChartLive();
    const minMs = live?.[0] ?? minTime;
    const maxMs = live?.[1] ?? maxTime;
    if (minMs == null || maxMs == null) return;
    yScaleRef.current.minTime = minMs;
    yScaleRef.current.maxTime = maxMs;
    const plot = plotRef.current;
    if (plot && typeof plot.setScale === 'function') {
      plot.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
    }
    if (plot && !live) syncYFacetOverlayRef.current(plot);
  };

  const handleCreate = (u: uPlot) => {
    plotRef.current = u;
    detachPointerRef.current = attachChartPointer(u, {
      pickDot: (x, y) => latestRef.current.pickDot(u, x, y),
      pickMarkedDot: (x, y) => pickMarkedDot(
        u, x, y, markedDotsRef.current, addressToSeriesIdxRef.current,
        { skipSeries: sIdx => isSeriesHidden(series[sIdx]?.address ?? '', hideScope) },
      ),
      onMarkedDotClick: dot => latestRef.current.onMarkedDotClick?.(dot),
      onSeriesClick: (x, y, e) => latestRef.current.onSeriesClick(x, y, e),
      onTimeClick: ms => latestRef.current.onTimeClick?.(ms),
      onResetZoom: () => {
        latestRef.current.onZoomRangeChange?.(null);
        latestRef.current.onResumeLive?.();
        // Re-pin the brush window (full buffer when zoom is already null).
        applyVisibleXScale();
      },
      onRightBandHover: setRightBandHovering,
      onZoomRange: range => latestRef.current.onZoomRangeChange?.(range),
    });
    // Zoomed remounts keep resetScales off — pin x before the first paint.
    applyVisibleXScale();
    syncYFacetOverlayRef.current(u);
    const host = u.over?.parentElement;
    if (host && !emphasisCanvasRef.current) {
      const canvas = document.createElement('canvas');
      canvas.dataset.metricEmphasis = '';
      canvas.style.position = 'absolute';
      canvas.style.inset = '0';
      canvas.style.pointerEvents = 'none';
      canvas.style.zIndex = '2';
      host.appendChild(canvas);
      emphasisCanvasRef.current = canvas;
    }
  };
  const handleDelete = () => {
    if (cursorWorkRef.current) cancelAnimationFrame(cursorWorkRef.current);
    cursorWorkRef.current = 0;
    detachPointerRef.current?.();
    detachPointerRef.current = null;
    emphasisCanvasRef.current?.remove();
    emphasisCanvasRef.current = null;
    sideHairRef.current?.left.remove();
    sideHairRef.current?.right.remove();
    sideHairRef.current = null;
    plotRef.current = null;
    setYFacetOverlay(null);
  };

  // Apply the caller's x-range after uPlot has the latest data. A live brush
  // gesture owns the scale until it commits — props can lag a frame behind.
  // Prefer applyVisibleXScale (y-facet + setScale guards); #585 re-runs after create.
  useLayoutEffect(() => {
    applyVisibleXScale();
  }, [minTime, maxTime, data]);
  // uplot-react setData runs in useEffect (after layout). Re-pin so a
  // view-clipped resample cannot leave x on the sample extent while the
  // TimeBrush still shows the selected window.
  useEffect(() => {
    applyVisibleXScale();
  }, [minTime, maxTime, data]);
  // A rebuilt chart needs the range again once uplot-react is done (#585).
  // uplot-react setData / remount (legend search changes the series key) happens in a
  // child effect, after this component's layout effects. The pointer does not move,
  // so uPlot never emits setCursor and the hover stroke stays gone. Replay the last
  // position once the new chart exists.
  const restoreStillPointer = (u: uPlot) => {
    const p = lastPointerRef.current;
    if (!p || !pointerStillOverCardRef.current() || !u.over || !u.root) return;
    if (typeof u.setCursor !== 'function') return;
    const over = u.over.getBoundingClientRect();
    const root = u.root.getBoundingClientRect();
    const inRows = p.y >= over.top && p.y <= over.bottom;
    if (!inRows) return;
    const inPlot = p.x >= over.left && p.x <= over.right;
    const inRight = p.x > over.right && p.x <= root.right;
    if (!inPlot && !inRight) return;
    pointerOverRef.current = true;
    setRightBandHovering(inRight);
    u.setCursor({
      left: inRight ? over.width : p.x - over.left,
      top: Math.max(0, Math.min(over.height, p.y - over.top)),
    });
    // setCursor's hook coalesces writeLegend to the next frame and skips the
    // paint when the hit set did not change. The rebuilt overlay canvas is empty
    // either way — write and paint now.
    latestRef.current.writeLegend(u);
    syncLegendEmphasisRef.current();
  };
  restoreStillPointerRef.current = restoreStillPointer;

  const markCreated = useAfterChartCreate((u) => {
    applyVisibleXScale();
    restoreStillPointerRef.current(u);
  });

  useLayoutEffect(() => subscribeChartScale((minMs, maxMs) => {
    yScaleRef.current.minTime = minMs;
    yScaleRef.current.maxTime = maxMs;
    plotRef.current?.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
  }), []);

  useLiveGutterPlot(plotRef, liveGutterLayoutRef, (u) => {
    if (!isGutterLive()) syncYFacetOverlayRef.current(u, true);
  });

  // setData restores default stroke widths. Layout runs before uplot-react's
  // setData, so this only refreshes the chart that is about to be replaced.
  // The still-pointer replay below runs after that setData.
  useLayoutEffect(() => {
    const hoverIdxs = legendHoverIdxRef.current >= 0
      ? [legendHoverIdxRef.current]
      : plotHoverIdxsRef.current.slice();
    paintSeriesEmphasisRef.current(mergeEmphasisIdxs(), hoverIdxs);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, series]);
  useEffect(() => {
    const u = plotRef.current;
    if (u) restoreStillPointerRef.current(u);
  }, [data, seriesAddresses]);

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
  const alignRight = legendAlign
    ? legendAlign === 'right'
    : embedded && (legendPlace === 'right' || legendPlace === 'over-right' || legendPlace === 'in-right');
  const legendBackdrop = legendBg
    ? { background: 'color-mix(in srgb, var(--bg-inset) 88%, transparent)', borderRadius: 4 }
    : null;
  const headerTrailing = (!embedded && (onGroupByChange || onToggleLock || headerExtra)) ? (
    <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
      {onGroupByChange && <ChartGroupSelect value={groupBy} onChange={onGroupByChange} />}
      {onToggleLock && <ChartLockButton locked={!!locked} onToggle={onToggleLock} />}
      {headerExtra}
    </div>
  ) : undefined;

  const body = (
        <>
      <ChartHoverTimeStrip hover={hoverTime} />
      <div data-chart-viewport="" style={{
        position: 'relative',
        width: '100%',
        minWidth: 0,
        height: embedded ? undefined : viewportHeight,
        flexShrink: embedded ? undefined : 0,
        overflowY: (!embedded && !plotFillsCard && contentHeight > viewportHeight + 1) ? 'auto' : 'hidden',
        ...(embedded ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' as const } : null),
      }}>
      <div style={{
        position: 'relative', width: '100%', minWidth: 0,
        height: embedded ? undefined : contentHeight,
        minHeight: embedded ? undefined : contentHeight,
        ...(embedded ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' as const } : null),
      }}>
      {/* Fixed legend (#349) in the gutter, left of the y-axis tick labels:
          stays put while hovering, unlike uPlot's native legend, and shows
          each GA's value at the hovered x-position. The dot shows or hides
          the series. Metrics keep the plot full-height; a longer legend scrolls. */}
      {showLegend && (() => {
        const legendBox = {
          position: 'absolute' as const,
          top: embedded ? 0 : PLOT_TOP,
          width: embedded
            ? 'max-content'
            : legendListWidthCss != null
              ? legendListWidthCss
              : Math.max(0, ((legendPlace === 'left' || legendPlace === 'right') ? legendWidth : legendListWidth) - 4),
          maxWidth: embedded ? '100%' : undefined,
          zIndex: legendOver ? 13 : 10,
          outline: 'none' as const,
          ...(legendPlace === 'right'
            ? { right: embedded ? 0 : 4 }
            : legendPlace === 'over-left'
              ? { left: embedded ? 0 : 4, ...legendBackdrop }
              : legendPlace === 'over-right'
                ? { right: embedded ? 0 : 4, ...legendBackdrop }
                : legendPlace === 'in-left'
                  ? { left: plotGutter + (embedded ? 0 : 4), ...legendBackdrop }
                  : legendPlace === 'in-right'
                    ? { right: bandPad + (embedded ? 0 : 4), ...legendBackdrop }
                    : { left: embedded ? 0 : 4 }),
        };
        const legendRows = {
          display: 'flex' as const,
          flexDirection: 'column' as const,
          gap: '0.15rem',
          outline: 'none' as const,
          ...(plotFillsCard ? {
            height: 'auto' as const,
            maxHeight: Math.max(0, viewportHeight - PLOT_TOP - xAxisSize),
            overflowY: (series.length * legendPitch > viewportHeight - PLOT_TOP - xAxisSize + 1
              ? 'auto' as const : 'hidden' as const),
          } : null),
        };
        return (
      <OverflowScrollport
        ref={legendSelection.rootRef}
        active={plotFillsCard}
        alignVerticalThumbTo="[data-legend-list]"
        tabIndex={embedded ? undefined : -1}
        data-legend-list=""
        onMouseDownCapture={embedded ? undefined : legendSelection.onMouseDownCapture}
        frameStyle={plotFillsCard ? legendBox : undefined}
        style={plotFillsCard ? legendRows : { ...legendBox, ...legendRows }}
      >
        <LegendActionRail>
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
              color={legendDotColor(s.address)}
              showSwatch={showLegendSwatch}
              clip={!bandOnly}
              focusColored={!plainLegendDots && !!targetColors[s.address]}
              highlighted={hotSeriesIdxs.includes(sIdx)}
              selected={!embedded && legendSelection.selected.includes(s.address)}
              dptMain={parseDptKey(s.dpt)?.main}
              dptSub={parseDptKey(s.dpt)?.sub}
              busValue={view}
              busDpt={s.dpt}
              busFacetMode={!isBinary ? legendFacet : undefined}
              onBusFacetModeChange={!isBinary ? setLegendFacet : undefined}
              seriesIdx={sIdx}
              onRowHover={onLegendRowHover}
              onToggle={embedded ? undefined : (e) => onSwatch(sIdx, e)}
              onSelect={embedded ? undefined : (e) => legendSelection.selectRow(s.address, e)}
              alignEnd={alignRight}
              hug={embedded}
              showValue={legendValue}
              actions={legendActions}
              actionTargets={legendSelection.targetsFor(s.address)}
              actionTargetsKey={legendSelection.targetsFor(s.address).join('\0')}
              listKey={seriesAddresses.join('\0')}
              hidden={isSeriesHidden(s.address, hideScope)}
              toggleTitle={legendSwatchTitle(!!targetColors[s.address], true, isSeriesHidden(s.address, hideScope))}
              style={{ flexShrink: 0, padding: embedded ? 0 : '0.1rem 0', borderRadius: 4, transition: 'background 0.1s' }}
            />
          );
        })}
        </LegendActionRail>
      </OverflowScrollport>
        );
      })()}
      <div ref={containerRef} data-chart-root style={{
        width: '100%', minWidth: 0, overflow: 'hidden', position: 'relative',
        ...(embedded ? { flex: 1, minHeight: 0, height: '100%' } : null),
      }}>
         {/* Re-fit to new data only while not zoomed (#340): keeps a new telegram
             visible instead of dropping off a frozen scale. When the user has
             zoomed, autoFollow is false so the range is preserved (#281).
             key=series list: uplot-react recreates on options change using a
             stale data ref when series count grows in the same commit — leaving
             a blank plot until the next setData. Remount with matching refs. */}
         <UplotReact key={seriesAddresses.join('|')} options={options} data={data} resetScales={autoFollow} onCreate={u => { handleCreate(u); markCreated(u); }} onDelete={handleDelete} />

         {!isBinary && (
           <div style={{ position: 'absolute', inset: 0, pointerEvents: 'none', zIndex: 6 }}>
           {yFacetOverlay && (() => {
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
             <>
               {showYScale && yFacetOverlay.ticks.map(tick => {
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
                       left: embedded ? 0 : yFacetOverlay.overLeft - 4,
                       top: yFacetOverlay.overTop + tick.topCss,
                       transform: embedded
                         ? (tick.topCss < 10
                           ? 'translateY(0)'
                           : tick.topCss > yFacetOverlay.overHeight - 10
                             ? 'translateY(-100%)'
                             : 'translateY(-50%)')
                         : 'translate(-100%, -50%)',
                       maxWidth: embedded
                         ? Math.max(0, yFacetOverlay.overLeft)
                         : Math.max(48, yFacetOverlay.overLeft - 8),
                       overflow: 'hidden',
                       pointerEvents: 'auto',
                       cursor: facetSeed ? 'pointer' : 'default',
                     }}
                   >
                     <MetricYFacetLabel value={view} dpt={guideDpt} mode={legendFacet} />
                   </div>
                 );
               })}
             </>
           );
           })()}
               <div
                 ref={yGuideRef}
                 data-metric-y-guide=""
                 style={{
                   ...chartHoverPillStyle,
                   position: 'absolute',
                   display: 'none',
                   zIndex: 7,
                   fontSize: '0.72rem',
                 }}
               />
             </div>
         )}

         {/* Right edge of the plot; the current-value band lies beyond it. */}
         {bandMode !== 'chart' && (
           <div style={{ position: 'absolute', top: 0, bottom: 0, right: bandPad + fit.rightLegend, width: 1, background: 'var(--border-subtle)', pointerEvents: 'none' }} />
         )}

      </div>
      </div>
      </div>
         {/* Viewport resize — outside the scrollport so the handle stays put. */}
         {!embedded && <div
           className={`chart-resize-handle${resize.resizing ? ' dragging' : ''}${resize.hot ? ' hot' : ''}${sectionSep ? ' section-sep' : ''}`}
           role="separator"
           aria-orientation="horizontal"
           aria-label="Chart height"
           data-chart-height-key={onFitHeight.key}
           title={CHART_HEIGHT_HANDLE_TITLE}
           onPointerDown={resize.onPointerDown}
           onPointerMove={resize.onPointerMove}
           onPointerUp={resize.onPointerUp}
           onPointerCancel={resize.onPointerCancel}
           onPointerLeave={resize.onPointerLeave}
          onDoubleClick={onFitHeight.onDoubleClick}
        />}
        </>
  );

  if (embedded) {
    return (
      <div
        ref={cardRef}
        data-chart-card=""
        style={{ flex: 1, minHeight: 0, height: '100%', display: 'flex', flexDirection: 'column' }}
        onMouseEnter={() => { pointerOverRef.current = true; }}
        onMouseLeave={() => { clearCursorHover(); }}
        onPointerMove={(e) => { lastPointerRef.current = { x: e.clientX, y: e.clientY }; }}
      >
        {body}
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      data-chart-card=""
      style={{
        marginBottom: collapsed ? '0.35rem' : '0.5rem',
        background: 'var(--bg-inset)',
        border: '1px solid var(--border-color)',
        position: 'relative',
      }}
      onMouseEnter={() => { pointerOverRef.current = true; }}
      onMouseLeave={() => { clearCursorHover(); }}
      onPointerMove={(e) => { lastPointerRef.current = { x: e.clientX, y: e.clientY }; }}
    >
      <ChartCollapseHeader
        title={title}
        groupLabel={groupLabel}
        collapsed={collapsed}
        onToggle={toggleCollapsed}
        trailing={headerTrailing}
      />
      {!collapsed && body}
    </div>
  );
};
