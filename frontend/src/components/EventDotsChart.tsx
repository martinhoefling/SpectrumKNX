/* eslint-disable react-hooks/refs -- uPlot draw hooks read the latest series after render */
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
import { ChartLegendRow, LegendActionRail, legendStackHeight } from './ChartLegendRow';
import { ChartBusValue, viewUpTo } from './ChartBusValue';
import { useChartSections } from '../hooks/useChartSections';
import { usePacedChartHover } from '../hooks/usePacedChartHover';
import type { ChartGroupBy, ChartGroupIndex } from '../utils/chartGrouping';
import type { GroupFoldOpts } from './ChartSectionLabel';
import { applyShellFold } from '../utils/branchFold';
import {
  ChartHoverTimeStrip,
  hoverTimeFromCursor,
} from './ChartHoverTimePill';
import { PinnedTimeAxis } from './PinnedTimeAxis';
import { OverflowScrollport } from './FloatingScrollArea';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';
import { applyWheelScrollY } from '../utils/wheelScroll';
import { allocateChartSeriesColors } from '../utils/seriesColors';
import { useTargetColors } from '../utils/targetColors';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { fitShareInsets, labelGutterWidth, legendContentWidth } from '../utils/chartGutter';
import { useLiveGutterPlot, type LiveGutterLayout } from '../hooks/useLiveGutterPlot';
import { cssLiveGutter, cssLiveGutterMinus } from '../utils/liveGutterCss';
import { observeContentBox } from '../utils/observeContentBox';
import { scheduleOnNextFrame } from '../utils/scheduleOnNextFrame';
import { chartPerfTime } from '../devChartPerf';
import { TEXT_TONE, type TextTone } from '../utils/chartChrome';
import type { ChartBandMode, LegendPlace } from '../utils/viewUrl';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import { CHART_HEIGHT_HANDLE_TITLE, useChartHeightFit, useChartResizeGesture } from '../utils/chartHeightFit';
import { cursorFloorDataIdx, floorDataIdx } from '../utils/chartCursor';
import {
  markedDotTimeSecAtColumn,
  paintPrecedingEventHover,
  precedingEventHoverKey,
} from '../utils/chartHoverEventDot';
import { getChartLive, subscribeChartScale } from '../utils/chartLiveScale';
import { isRightSideHoverActive } from '../utils/rightSideHoverSync';
import { CURSOR_BIND_NO_DBLCLICK_RESET, RIGHT_VALUE_BAND, attachChartPointer, chartCursorSyncKey, pickDotTime } from '../utils/chartPointer';
import { thinPlotVlineXs, VLINE_MIN_GAP_CSS } from '../utils/chartVlines';
import { useLegendListSelection } from '../hooks/useLegendListSelection';
import { commitLegendSwatch, legendSwatchAction, legendSwatchTitle } from '../utils/chartColorGroups';
import { eventDotRadiusCss } from '../utils/chartSeriesStyle';
import type { LegendListActions } from './legendListActions';
import { parseDptKey } from '../utils/knxSend';
import {
  columnHidesNormalDot,
  drawMarkedDotsFromSpecs,
  mergeMarkTimesByAddress,
  mergeMarkedKeySet,
  pickMarkedDot,
  type MarkedDotSpec,
} from '../utils/chartMarkedDots';
import type { MarkColorIndexMap } from '../utils/markColors';
import {
  clampChartSpan,
  readChartHeight,
  resolveChartViewport,
  writeChartHeight,
} from '../utils/chartHeight';
interface EventDotsChartProps {
  bucket: ChartBucket;
  minTime: number | null;
  maxTime: number | null;
  /**
   * Ignored for event lanes: event dots are always drawn (small), with marked
   * receipts larger. Kept so the Visualizer can pass the shared dots toggle.
   */
  showDots?: boolean;
  /** Full-height guides at each event (off → row-local ticks only). */
  showVlines?: boolean;
  autoFollow?: boolean;
  onZoomRangeChange?: (value: [number, number] | null) => void;
  /** Double-click on the plot or its time ruler, after the zoom reset. */
  onResumeLive?: () => void;
  /** Click on an event dot or on the time ruler below the plot: navigate to
   * the telegram list around this timestamp (#308). */
  onTimeClick?: (ms: number) => void;
  /** Click on a mark dot: jump to that telegram. */
  onMarkedDotClick?: (dot: MarkedDotSpec) => void;
  /** Left gutter shared with the other charts on screen, so all time axes
   * start at the same column. Defaults to this chart's own label gutter. */
  leftGutter?: number;
  /**
   * Empty slot between the GA names and the plot, matching the metrics
   * y-scale. The legend scrollbar hangs into this slot.
   */
  scalePlaceholderPx?: number;
  /** Send / filter / focus / visualize / last-seen for each legend row. */
  legendActions?: LegendListActions;
  /** Show each row's latest value in the band right of the plot. On while
   * the view follows live data. */
  showCurrentValueBand?: boolean;
  /** Rail-marked telegram keys — drawn larger in the mark colour. */
  markedKeys?: readonly string[];
  markedDots?: readonly MarkedDotSpec[];
  markColorIndices?: MarkColorIndexMap;
  /** Pref key for fold state. */
  collapseKey?: string;
  /** Pref key for the dragged chart height. */
  heightKey?: string;
  /** Locked against further GAs of this metric (#349). */
  locked?: boolean;
  onToggleLock?: () => void;
  /** Header control to the right of the lock (chart share). */
  headerExtra?: React.ReactNode;
  /** Ctrl+fold: apply the new folded state to peer charts in the same outer group. */
  onFoldPeers?: (collapsed: boolean, deep?: boolean) => void;
  /** Bumped when a peer Ctrl-folds; re-read fold prefs. */
  foldSync?: number;
  groupBy?: ChartGroupBy;
  onGroupByChange?: (next: ChartGroupBy, opts?: GroupFoldOpts) => void;
  groupIndex?: ChartGroupIndex | null;
  /** Section plot inside {@link ChartGroupedShell}. */
  embedded?: boolean;
  /** Bottom Trenner between grouped sections (same line as MixedChart drag handle). */
  sectionSep?: boolean;
  /**
   * `events` = unchartable dots (#341).
   * `scenes` = DPT 17/18 scene number in a green (recall) / red (store) ring.
   */
  mode?: 'events' | 'scenes';
  /** GA list left of the rows. A shared card can omit it. */
  showLegend?: boolean;
  /** `left` / `right` outside the plot, `in-left` / `in-right` over it. */
  legendPlace?: LegendPlace;
  /** Stroke colours for the plot. The legend dot beside each GA is not painted with these. */
  strokeColors?: Record<string, string>;
  /** Legend dots stay a plain neutral point. */
  plainLegendDots?: boolean;
  /** Colour dot before each GA name. Off on a shared chart. */
  showLegendSwatch?: boolean;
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
  /** Recolours text only. */
  textTone?: TextTone;
  /** Plate behind an overlaid legend. */
  legendBg?: boolean;
  /** Value under each GA name. */
  legendValue?: boolean;
  /** Name alignment. Absent follows the legend place. */
  legendAlign?: 'left' | 'right';
}

const PLOT_TOP = 10;
/** Height of the time axis below the plot (tick + single-line label). */
const X_AXIS_SIZE = 30;

/**
 * Discrete event dots for GAs that never resolve to a number or boolean —
 * text (DPT16) and other unchartable/complex payloads — grouped in one lane
 * group like the binary timeline (#341). Each dot is a standalone occurrence
 * (no forward-fill/held state); its tooltip/legend shows the telegram's
 * formatted value.
 *
 * With `mode="scenes"`, DPT 17/18 receipts show the scene number inside a
 * green (abrufen) or red (speichern) ring instead of a plain coloured dot.
 */
export const EventDotsChart: React.FC<EventDotsChartProps> = (props) => {
  const {
    bucket, groupBy = 'none', groupIndex, embedded, collapseKey, heightKey,
    locked, onToggleLock, onGroupByChange, onFoldPeers, foldSync,
    mode = 'events',
  } = props;
  const chartTitle = mode === 'scenes' ? 'Scenes' : 'Events (unchartable values)';
  const { sections } = useChartSections(bucket, groupBy, groupIndex);
  if (!embedded && groupBy !== 'none') {
    return (
      <ChartGroupedShell
        title={chartTitle}
        collapseKey={collapseKey}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        locked={locked}
        onToggleLock={onToggleLock}
        headerExtra={props.headerExtra}
        onFoldPeers={onFoldPeers}
        foldSync={foldSync}
        sections={sections}
        renderSection={(sec, { isLast }) => (
          <EventDotsChartPlot
            {...props}
            bucket={{ ...bucket, series: sec.series }}
            groupBy="none"
            onGroupByChange={undefined}
            onToggleLock={undefined}
            onFoldPeers={undefined}
            embedded
            sectionSep={!isLast}
            collapseKey={collapseKey ? `${collapseKey}::${sec.key}` : undefined}
            heightKey={heightKey ? `${heightKey}::${sec.key}` : undefined}
          />
        )}
      />
    );
  }
  return <EventDotsChartPlot {...props} />;
};

const EventDotsChartPlot: React.FC<EventDotsChartProps> = ({
  bucket, minTime, maxTime, showVlines = true, autoFollow = false, onZoomRangeChange, onResumeLive, onTimeClick, onMarkedDotClick, leftGutter, scalePlaceholderPx = 0, legendActions,
  showCurrentValueBand = false,
  markedKeys, markedDots, markColorIndices, collapseKey, heightKey, locked, onToggleLock, headerExtra, onFoldPeers, foldSync,
  groupBy = 'none', onGroupByChange, embedded = false, sectionSep = false,
  mode = 'events',
  showLegend = true, legendPlace = 'left', strokeColors, plainLegendDots = false, showLegendSwatch = true, showTimeAxis = true, bandMode,
  bandMin, hGrid = true, vGrid = true, textTone,
  legendBg = true, legendValue = true, legendAlign,
}) => {
  const [collapsed, setCollapsed] = useState(() => (
    !embedded && collapseKey ? readChartCollapsed(collapseKey) : false
  ));
  const [seenFoldSync, setSeenFoldSync] = useState(foldSync);
  if (seenFoldSync !== foldSync) {
    setSeenFoldSync(foldSync);
    if (foldSync != null && !embedded && collapseKey) setCollapsed(readChartCollapsed(collapseKey));
  }
  const toggleCollapsed = (opts?: GroupFoldOpts) => {
    if (embedded) return;
    applyShellFold(opts, {
      setSelf: next => {
        setCollapsed(next);
        if (collapseKey) writeChartCollapsed(collapseKey, next);
      },
      foldPeers: onFoldPeers,
    });
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const axisPlotRef = useRef<uPlot | null>(null);
  const lanesScrollRef = useRef<HTMLDivElement>(null);
  const detachPointerRef = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(800);
  const themeTick = useThemeTick();
  const { hoverIdx, hoverTime, commitHover, clearHoverTime } = usePacedChartHover();
  const [hotSeriesIdx, setHotSeriesIdx] = useState(-1);
  const hotSeriesIdxRef = useRef(-1);
  const pendingHotSeriesIdxRef = useRef<number | null>(null);
  const legendHoverIdxRef = useRef(-1);
  const pointerOverRef = useRef(false);
  // Stable identity so scheduleOnNextFrame coalesces bursts into one job.
  const flushHotSeriesIdxJob = useRef(() => {
    const next = pendingHotSeriesIdxRef.current;
    if (next == null) return;
    pendingHotSeriesIdxRef.current = null;
    setHotSeriesIdx(prev => (prev === next ? prev : next));
  }).current;
  const hoverRedrawJob = useRef(() => {
    chartPerfTime('EventDotsChart.hoverRedraw', () => {
      plotRef.current?.redraw(false);
    });
  }).current;
  const paceHotSeriesIdx = (hot: number) => {
    hotSeriesIdxRef.current = hot;
    if (import.meta.env.MODE === 'test') {
      setHotSeriesIdx(prev => (prev === hot ? prev : hot));
      return;
    }
    pendingHotSeriesIdxRef.current = hot;
    scheduleOnNextFrame(flushHotSeriesIdxJob);
  };
  const clearHotSeriesIdxNow = () => {
    pendingHotSeriesIdxRef.current = null;
    hotSeriesIdxRef.current = -1;
    setHotSeriesIdx(prev => (prev === -1 ? prev : -1));
  };
  const targetColors = useTargetColors();
  const series = bucket.series;
  const seriesAddresses = useMemo(() => series.map(s => s.address), [series]);
  const legendSelection = useLegendListSelection(seriesAddresses);
  const targetColorsRef = useRef(targetColors);
   
  targetColorsRef.current = targetColors;
  const colorMap = useMemo(
    () => allocateChartSeriesColors(seriesAddresses, targetColors, collapseKey),
    [seriesAddresses, targetColors, collapseKey],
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

  // Ref-read inside the stable draw/cursor plugins (same pattern as the other
  // charts) so live data/callback updates don't force a chart rebuild.
  const realRef = useRef<boolean[][]>([]);
  const keysRef = useRef<(string | null)[][]>([]);
  const labelsRef = useRef<(string | null)[][]>([]);
  const sceneLearnRef = useRef<(boolean | null)[][]>([]);
  const modeRef = useRef(mode);
  const markedKeySetRef = useRef<Set<string>>(new Set());
  const markTimesByAddrRef = useRef<Map<string, number[]>>(new Map());
  const timestampsMsRef = useRef<number[]>([]);
  const addressesRefForMarks = useRef<string[]>([]);
   
  realRef.current = series.map(s => s.real);
   
  keysRef.current = series.map(s => s.keys);
   
  labelsRef.current = series.map(s => s.labels ?? []);
   
  sceneLearnRef.current = series.map(s => s.sceneLearn ?? []);
   
  modeRef.current = mode;
   
  addressesRefForMarks.current = series.map(s => s.address);
   
  timestampsMsRef.current = bucket.timestamps;
  const hideNormalDotRef = useRef<boolean[][]>([]);
  // Hide flags do not depend on the visible x scale, so a brush reuses them.
  const markOverlay = useMemo(() => {
    const markedKeySet = mergeMarkedKeySet(markedKeys, markedDots);
    const keys = series.map(s => s.keys);
    const addresses = series.map(s => s.address);
    const markTimesByAddr = mergeMarkTimesByAddress(
      markedDots,
      bucket.timestamps,
      keys,
      addresses,
      markedKeySet,
    );
    const xs = bucket.timestamps.map(t => t / 1000);
    const hide = series.map((s, sIdx) => {
      const row = new Array<boolean>(s.real.length).fill(false);
      for (let i = 0; i < s.real.length; i++) {
        if (!s.real[i]) continue;
        row[i] = columnHidesNormalDot(
          addresses[sIdx] ?? '', i, xs, bucket.timestamps, keys[sIdx]?.[i],
          markedKeySet, markTimesByAddr, markedDots,
        );
      }
      return row;
    });
    return { markedKeySet, markTimesByAddr, hide };
  }, [series, bucket.timestamps, markedKeys, markedDots]);
   
  markedKeySetRef.current = markOverlay.markedKeySet;
   
  markTimesByAddrRef.current = markOverlay.markTimesByAddr;
   
  hideNormalDotRef.current = markOverlay.hide;
  const markedDotsRef = useRef(markedDots ?? []);
   
  markedDotsRef.current = markedDots ?? [];
  const markColorIndicesRef = useRef(markColorIndices);
   
  markColorIndicesRef.current = markColorIndices;
  const addressToSeriesIdx = useMemo(() => {
    const m = new Map<string, number>();
    bucket.series.forEach((s, i) => m.set(s.address, i));
    return m;
  }, [bucket.series]);
  const addressToSeriesIdxRef = useRef(addressToSeriesIdx);
   
  addressToSeriesIdxRef.current = addressToSeriesIdx;
  const colorOfRef = useRef(strokeOf);
   
  colorOfRef.current = strokeOf;
  // Series list for hover-lane → legend highlight (stable draw plugin reads length via u.data).
  const seriesCountRef = useRef(bucket.series.length);
   
  seriesCountRef.current = bucket.series.length;

  const clearGaHighlight = () => {
    legendHoverIdxRef.current = -1;
    // Legend wash only — canvas rings do not depend on the hot lane.
    if (hotSeriesIdxRef.current !== -1 || pendingHotSeriesIdxRef.current != null) {
      clearHotSeriesIdxNow();
    }
  };

  useClearHoverOnBlur(() => {
    pointerOverRef.current = false;
    clearGaHighlight();
    clearHoverTime();
  });

  const setLegendRowHoverRef = useRef<(sIdx: number, hovering: boolean) => void>(() => {});
  const onLegendRowHover = useCallback((sIdx: number, hovering: boolean) => {
    setLegendRowHoverRef.current(sIdx, hovering);
  }, []);

  const setLegendRowHover = (sIdx: number, hovering: boolean) => {
    if (hovering) pointerOverRef.current = true;
    if (!pointerOverRef.current && hovering) return;
    if (!hovering && legendHoverIdxRef.current !== sIdx) return;
    legendHoverIdxRef.current = hovering ? sIdx : -1;
    // Dots do not change size on legend hover, and the row paints its own wash.
    // Skip the chart redraw and the list re-render while the pointer crosses rows.
    if (hovering && (hotSeriesIdxRef.current !== -1 || pendingHotSeriesIdxRef.current != null)) {
      clearHotSeriesIdxNow();
    }
  };
  setLegendRowHoverRef.current = setLegendRowHover;

  useEffect(() => {
    plotRef.current?.redraw();
  }, [legendSelection.selected]);

  // Re-bind when expanding: the plot root unmounts while folded.
  useLayoutEffect(() => {
    if (collapsed) return;
    const el = containerRef.current;
    if (!el) return;
    return observeContentBox(el, w => {
      if (w > 0) setWidth(prev => (Math.abs(prev - w) < 0.5 ? prev : w));
    });
  }, [collapsed]);

  const { timestamps } = bucket;
  // Memoized so a render without new telegrams — the right edge moving on
  // with the clock — hands uPlot no new data.
  const data: uPlot.AlignedData = useMemo(
    () => [timestamps.map(t => t / 1000), ...series.map(s => s.data)],
    [timestamps, series],
  );

  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
  // Axis label format reads this ref so a multiDay flip (crosshair zoom into
  // one day) does not rebuild options — that remount raced resetScales=false
  // and left a null x scale / empty plot.
  const multiDayRef = useRef(multiDay);
  multiDayRef.current = multiDay;
  // With both ends given, the x-range is the caller's; otherwise uPlot fits it to the data.
  const fixedRange = minTime != null && maxTime != null;
  // Shared with the other charts on screen so all time axes line up.
  const flowBand = bandMode === 'right';
  const legendListWidth = embedded ? legendContentWidth(bucket.series) : labelGutterWidth(bucket.series);
  const alignRight = legendAlign
    ? legendAlign === 'right'
    : embedded && (legendPlace === 'right' || legendPlace === 'over-right' || legendPlace === 'in-right');
  const legendBackdrop = legendBg
    ? { background: 'color-mix(in srgb, var(--bg-inset) 88%, transparent)', borderRadius: 4 }
    : null;
  const legendOutsideLeft = showLegend && legendPlace === 'left';
  const legendOutsideRight = showLegend && legendPlace === 'right';
  const legendOver = legendPlace === 'over-left' || legendPlace === 'over-right';
  const legendSpan = legendOutsideLeft ? (leftGutter ?? legendListWidth) : 12;
  const legendRight = legendOutsideRight ? legendListWidth : 0;
  const xAxisSize = showTimeAxis ? X_AXIS_SIZE : 0;
  // Chart height (#185). Never resized: the standard height. A drag stays
  // between one GA and every GA. The drag ref is filled in once the lanes exist.
  const [userHeight, setUserHeight] = useState<number | null>(() => (heightKey ? readChartHeight(heightKey) : null));
  const bandFloor = bandMin ?? RIGHT_VALUE_BAND;
  // Preferred gutter and band apply while the window has room. A smaller
  // browser or iframe shrinks them so the card never forces a minimum width.
  const wantedBand = bandMode === 'chart' ? 8 : flowBand ? width : bandFloor;
  const fit = fitShareInsets(width, legendSpan, legendRight, wantedBand);
  const LEFT_GUTTER = fit.left;
  const usesSharedGutter = leftGutter != null && legendOutsideLeft;
  const legendWidthLive = usesSharedGutter && !embedded && legendPlace === 'left'
    ? (flowBand ? cssLiveGutter(LEFT_GUTTER) : cssLiveGutterMinus(LEFT_GUTTER, 4))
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
  const bandPad = fit.band;
  const rightPad = bandPad + fit.rightLegend;

  // Preferred row slots — resize never changes lane zoom; the time axis stays
  // on the resize handle and only the lanes above it scroll.
  // Without the legend value line each lane is only the name stack.
  const rowSlot = legendStackHeight(legendValue);
  // One lane per GA, packed from the top. Extra card height stays below the
  // last lane; it is not shared out between the rows.
  const plotHeight = Math.max(series.length, 1) * rowSlot;
  const lanesHeight = PLOT_TOP + plotHeight;
  const contentHeight = lanesHeight + xAxisSize;
  const lane = series.length > 0 ? plotHeight / series.length : plotHeight;
  const oneGaHeight = PLOT_TOP + lane + xAxisSize;
  const allGaHeight = Math.max(contentHeight, oneGaHeight);
  const heightBounds = { min: oneGaHeight, max: allGaHeight };
  const viewportHeight = (embedded || flowBand)
    ? contentHeight
    : resolveChartViewport(userHeight, oneGaHeight, allGaHeight);
  const pinTimeAxis = !embedded && !flowBand && xAxisSize > 0;
  const chartHeight = pinTimeAxis ? lanesHeight : contentHeight;
  const contentHeightRef = useRef(contentHeight);
  contentHeightRef.current = contentHeight;
  const viewportHeightRef = useRef(viewportHeight);
  viewportHeightRef.current = viewportHeight;
  const onFitHeight = useChartHeightFit({
    enabled: !embedded && !collapsed,
    heightKey,
    current: () => viewportHeightRef.current,
    content: () => contentHeightRef.current,
    apply: (next) => {
      const height = clampChartSpan(next, oneGaHeight, allGaHeight);
      setUserHeight(height);
      if (heightKey) writeChartHeight(heightKey, height, heightBounds);
    },
  });

  const resize = useChartResizeGesture({
    height: () => viewportHeightRef.current,
    clamp: (next) => clampChartSpan(next, oneGaHeight, allGaHeight),
    onHeight: setUserHeight,
    onCommit: (height) => {
      if (heightKey) writeChartHeight(heightKey, height, heightBounds);
    },
    onFit: onFitHeight.onDoubleClick,
  });
  // minTime/maxTime / multiDay are left out: applied via setScale + multiDayRef
  // so a right-edge clock tick or a zoom that drops below one day does not
  // rebuild the chart (and race a null x scale while resetScales is off).
  const structureKey = [
    themeTick, showVlines, LEFT_GUTTER, fixedRange, mode, xAxisSize, pinTimeAxis ? 1 : 0, rightPad, hGrid, vGrid, textTone,
    series.map(s => s.name).join('|'),
  ].join('§');

  const hoverEventKeyRef = useRef('');
  const writeLegend = (u: uPlot) => chartPerfTime('EventDotsChart.writeLegend', () => {
    const hovering = !isRightSideHoverActive() && (u.cursor.left ?? -1) >= 0;
    const overThisCard = pointerOverRef.current;
    const active = overThisCard && hovering;
    const nextPill = active ? hoverTimeFromCursor(u) : null;
    // The telegram preceding the hovered time, not the nearest one: uPlot's
    // own cursor.idx can round up to a telegram that came after it.
    const idx = active ? floorDataIdx(u.data[0] as number[], u.posToVal(u.cursor.left!, 'x')) : null;
    commitHover(idx, nextPill);
    if (!overThisCard) {
      if (hotSeriesIdxRef.current !== -1 || legendHoverIdxRef.current >= 0) clearGaHighlight();
      if (hoverEventKeyRef.current !== '') {
        hoverEventKeyRef.current = '';
        plotRef.current?.redraw(false);
      }
      return;
    }
    if (legendHoverIdxRef.current >= 0) return;
    let hot = -1;
    if (hovering) {
      const y = u.cursor.top ?? -1;
      const n = seriesCountRef.current;
      const slot = n > 0 ? (u.over.clientHeight / n) : 0;
      if (y >= 0 && slot > 0) {
        const row = Math.floor(y / slot);
        if (row >= 0 && row < n) hot = row;
      }
    }
    const eventKey = hovering
      ? precedingEventHoverKey(u, seriesCountRef.current, i => realRef.current[i])
      : '';
    const hotChanged = hotSeriesIdxRef.current !== hot;
    const eventChanged = hoverEventKeyRef.current !== eventKey;
    // Legend wash is React-only; pace lane jumps to one paint per frame.
    if (hotChanged) paceHotSeriesIdx(hot);
    // Rings snap to preceding telegrams — redraw only when that set changes,
    // and coalesce setCursor storms into one paint per frame.
    if (eventChanged) {
      hoverEventKeyRef.current = eventKey;
      if (import.meta.env.MODE === 'test') plotRef.current?.redraw(false);
      else scheduleOnNextFrame(hoverRedrawJob);
    }
  });

  // A click on an event dot. Rows share the plot's height evenly, as drawn below.
  // Event dots are always hit-testable (independent of the global dots toggle).
  const pickDot = (u: uPlot, x: number, y: number) => {
    const seriesCount = u.data.length - 1;
    const rowSlot = seriesCount > 0 ? u.over.clientHeight / seriesCount : 0;
    return pickDotTime(u, x, y, (sIdx, idx) => {
      if (!realRef.current[sIdx]?.[idx]) return null;
      const addr = addressesRefForMarks.current[sIdx];
      const xs = u.data[0] as number[];
      if (columnHidesNormalDot(
        addr, idx, xs, timestampsMsRef.current,
        keysRef.current[sIdx]?.[idx], markedKeySetRef.current, markTimesByAddrRef.current,
        markedDotsRef.current,
      )) return null;
      return (sIdx + 0.5) * rowSlot;
    });
  };

  // Read inside the stable uPlot hooks and DOM listeners, so a new prop or a
  // new render neither rebuilds the chart nor goes stale there.
  const latestRef = useRef({ onTimeClick, onMarkedDotClick, onZoomRangeChange, onResumeLive, writeLegend, pickDot });
   
  latestRef.current = { onTimeClick, onMarkedDotClick, onZoomRangeChange, onResumeLive, writeLegend, pickDot };

  // Brush / live window for scales.x.range — keep x on the TimeBrush window after
  // view-clipped setData (not the first/last sample in the zoom).
  const xWindowRef = useRef({ min: minTime, max: maxTime });
  xWindowRef.current = { min: minTime, max: maxTime };

  // While the pointer is in any chart's current-value band, the legend shows
  // the current values; redraw it when that changes.
  const setRightBandHovering = useRightSideHover(() => {
    if (plotRef.current) latestRef.current.writeLegend(plotRef.current);
  });

  const baseOptions = useMemo((): uPlot.Options => {
    const style = getComputedStyle(document.documentElement);
    const gridStroke = style.getPropertyValue('--border-subtle').trim();
    const vlineStroke = style.getPropertyValue('--chart-vline').trim() || gridStroke;
    const axisStroke = textTone ? TEXT_TONE[textTone].dim : style.getPropertyValue('--text-dim').trim();
    const dotOutline = style.getPropertyValue('--bg-inset').trim();
    const textMain = style.getPropertyValue('--text-main').trim() || '#e5e7eb';
    const sceneRecall = '#22c55e';
    const sceneStore = '#ef4444';

    const eventsPlugin = () => ({
      hooks: {
        draw: [(u: uPlot) => {
          const { ctx } = u;
          const { left, top, width, height } = u.bbox;

          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, width, height);
          ctx.clip();

          const xs = u.data[0];
          const seriesCount = u.data.length - 1;
          // Row positions are derived from uPlot's *actual* plot area (bbox),
          // not a value computed independently on our side — the bottom time
          // axis + padding reserve a fixed amount of space regardless of the
          // container height, so a row position computed from a static offset
          // can land outside the real (and clipped) plot rect for a small
          // series count, silently drawing nothing.
          const rowSlot = seriesCount > 0 ? height / seriesCount : height;
          // The canvas is in device pixels.
          const px = uPlot.pxRatio || 1;
          const scenesMode = modeRef.current === 'scenes';

          const eventXs: number[] = [];
          const barTicks: { x: number; y0: number; y1: number }[] = [];
           
          const colorFor = colorOfRef.current;
          const colorsForDots = targetColorsRef.current;

          // Horizontal separators between GA lanes (not mid-row baselines).
          if (hGrid) {
            ctx.strokeStyle = gridStroke;
            ctx.lineWidth = px;
            for (let i = 0; i <= seriesCount; i++) {
              const y = top + i * rowSlot;
              ctx.beginPath();
              ctx.moveTo(left, y);
              ctx.lineTo(left + width, y);
              ctx.stroke();
            }
          }

          for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
            const yMid = top + sIdx * rowSlot + rowSlot / 2;
            const yTop = top + sIdx * rowSlot;
            const color = colorFor(series[sIdx]?.address ?? String(sIdx));

            const real = realRef.current[sIdx];
            const rowLabels = labelsRef.current[sIdx];
            const rowLearn = sceneLearnRef.current[sIdx];
            const hideNormal = hideNormalDotRef.current[sIdx];
            const rowEventXs: number[] = [];
            for (let i = 0; i < xs.length; i++) {
              if (!real?.[i]) continue;
              const x = u.valToPos(xs[i], 'x', true);
              eventXs.push(x);
              rowEventXs.push(x);
              // Always draw event dots (small). Marked receipts skip this and
              // get the larger mark overlay below — same sizes as Timeline.
              if (hideNormal?.[i]) continue;
              const colored = !!colorsForDots[addressesRefForMarks.current[sIdx] ?? ''];
              const r = eventDotRadiusCss(colored, scenesMode) * px;
              if (scenesMode) {
                const learn = rowLearn?.[i] === true;
                const ring = learn ? sceneStore : sceneRecall;
                ctx.beginPath();
                ctx.arc(x, yMid, r, 0, Math.PI * 2);
                ctx.fillStyle = dotOutline;
                ctx.fill();
                ctx.lineWidth = 1.15 * px;
                ctx.strokeStyle = ring;
                ctx.stroke();
                const label = rowLabels?.[i];
                if (label) {
                  ctx.fillStyle = textMain;
                  ctx.font = `600 ${Math.max(9, 10 * px)}px ui-sans-serif, system-ui, sans-serif`;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';
                  ctx.fillText(label, x, yMid + 0.5 * px);
                }
              } else {
                ctx.beginPath();
                ctx.arc(x, yMid, r, 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
                ctx.lineWidth = px;
                ctx.strokeStyle = dotOutline;
                ctx.stroke();
              }
            }
            for (const x of thinPlotVlineXs(rowEventXs, left, left + width, VLINE_MIN_GAP_CSS * px)) {
              barTicks.push({ x, y0: yTop + 2 * px, y1: yTop + rowSlot - 2 * px });
            }
          }

          ctx.globalAlpha = 1;
          if (showVlines && eventXs.length > 0) {
            const guideXs = thinPlotVlineXs(eventXs, left, left + width, VLINE_MIN_GAP_CSS * px);
            ctx.lineWidth = px;
            ctx.strokeStyle = vlineStroke;
            for (const x of guideXs) {
              ctx.beginPath();
              ctx.moveTo(x, top);
              ctx.lineTo(x, top + height);
              ctx.stroke();
            }
            // Every lane the guide cuts gets the same tick as the lane where the event happened.
            for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
              const yTop = top + sIdx * rowSlot;
              for (const x of guideXs) {
                barTicks.push({ x, y0: yTop + 2 * px, y1: yTop + rowSlot - 2 * px });
              }
            }
          }

          ctx.lineWidth = px;
          ctx.strokeStyle = 'rgba(255,255,255,0.35)';
          for (const tick of barTicks) {
            ctx.beginPath();
            ctx.moveTo(tick.x, tick.y0);
            ctx.lineTo(tick.x, tick.y1);
            ctx.stroke();
          }

          // Rail marks replace the normal event dot at the same receipt.
          drawMarkedDotsFromSpecs(
            u,
            markedDotsRef.current,
            addressToSeriesIdxRef.current,
            markColorIndicesRef.current,
            {
              yForSeries: sIdx => top + sIdx * rowSlot + rowSlot / 2,
            },
          );

          // Hover: ring centered on the last real/marked event at or before the cursor.
          if ((u.cursor?.left ?? -1) >= 0) {
            paintPrecedingEventHover(u, ctx, {
              seriesCount,
              realAt: i => realRef.current[i],
              showNormalDots: true,
              isMarked: (i, col) => !!hideNormalDotRef.current[i]?.[col],
              laneDots: true,
              scenes: scenesMode,
              colored: i => !!colorsForDots[addressesRefForMarks.current[i] ?? ''],
              strokeOf: i => colorFor(series[i]?.address ?? String(i)),
              centerAt: (i, col, marked) => {
                const addr = addressesRefForMarks.current[i] ?? '';
                let tSec = xs[col]!;
                if (marked) {
                  const markSec = markedDotTimeSecAtColumn(
                    addr, col, xs, timestampsMsRef.current,
                    keysRef.current[i]?.[col], markedDotsRef.current,
                  );
                  if (markSec != null) tSec = markSec;
                }
                return {
                  x: u.valToPos(tSec, 'x', true),
                  y: top + i * rowSlot + rowSlot / 2,
                };
              },
            });
          }

          ctx.restore();
        }]
      }
    });

    return {
      width: 0, // real width and height are applied below so a resize does not rebuild options
      height: 0,
      padding: [PLOT_TOP, rightPad, 0, 0],
      // The legend left of the rows shows the values; uPlot's own would show
      // the nearest telegram's instead of the preceding one's.
      legend: { show: false },
      cursor: {
        sync: { key: uPlot.sync(chartCursorSyncKey(mode === 'scenes' ? 'scenes' : 'events')).key },
        // Hover column: preceding telegram, not nearest (#391). No uPlot hover
        // points — only real event/scene dots on the plot.
        dataIdx: cursorFloorDataIdx,
        points: { show: false },
        drag: { x: true, y: false, setScale: false },
        // Keep brush window; do not autorange x to the sample extent.
        bind: CURSOR_BIND_NO_DBLCLICK_RESET,
      },
      hooks: {
        setCursor: [(u) => latestRef.current.writeLegend(u)],
      },
      plugins: [eventsPlugin()],
      scales: {
        x: {
          time: true,
          // A fixed range must survive new data, which would otherwise re-fit it.
          auto: !fixedRange,
          min: minTime ? minTime / 1000 : undefined,
          max: maxTime ? maxTime / 1000 : undefined,
          range: (_u, dataMin, dataMax) => {
            const live = getChartLive();
            const lo = live?.[0] ?? xWindowRef.current.min;
            const hi = live?.[1] ?? xWindowRef.current.max;
            if (lo != null && hi != null && hi > lo) return [lo / 1000, hi / 1000];
            return [dataMin, dataMax];
          },
        },
        y: { auto: false, range: [0, 1] }
      },
      axes: [
        {
          // Room for multi-day labels; single-day zooms keep this spacing via
          // multiDayRef instead of rebuilding options.
          space: 95,
          // Pinned axis is drawn under the scrollport. Size 0 keeps this
          // chart's vertical grid without painting a second ruler.
          size: pinTimeAxis ? 0 : xAxisSize,
          stroke: axisStroke,
          grid: vGrid ? { stroke: gridStroke } : { show: false },
          ...(pinTimeAxis ? { ticks: { show: false as const } } : null),
          values: pinTimeAxis
            ? () => []
            : (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDayRef.current))
        },
        {
          show: true,
          stroke: axisStroke,
          // Separators are drawn in the plugin (between GAs); no uPlot y-grid.
          // There is no y scale — those ticks would not line up with the lanes.
          grid: { show: false },
          ticks: { show: false },
          size: LEFT_GUTTER,
          values: () => []
        }
      ],
      series: [
        {
          value: (_u, v) => v == null ? '-' : formatFullTime(v * 1000, multiDayRef.current)
        },
        ...series.map((s) => ({
          label: s.name,
          show: false,
        }))
      ]
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);
  // Width and height sit on top of the stable options. uplot-react then
  // resizes the existing chart instead of rebuilding it, so dragging the
  // chart handle stays on setSize.
  const options: uPlot.Options = { ...baseOptions, width, height: chartHeight };

  // Apply the caller's x-range after uPlot has the latest data. Layout effect
  // so FF-to-now lands before paint; `data` in the deps covers setData resets.
  // Clock/now ticks only change minTime/maxTime — series data stay put (same
  // robustness as TimelineChart / MixedChart hold-to-edge).
  const applyXScaleRef = useRef<(minMs: number, maxMs: number) => void>(() => {});
  applyXScaleRef.current = (minMs, maxMs) => {
    const scale = { min: minMs / 1000, max: maxMs / 1000 };
    const plot = plotRef.current;
    if (plot && typeof plot.setScale === 'function') plot.setScale('x', scale);
    const axis = axisPlotRef.current;
    if (axis && typeof axis.setScale === 'function') axis.setScale('x', scale);
  };

  const applyVisibleXScaleRef = useRef<() => void>(() => {});
  applyVisibleXScaleRef.current = () => {
    const live = getChartLive();
    const minMs = live?.[0] ?? minTime;
    const maxMs = live?.[1] ?? maxTime;
    if (minMs == null || maxMs == null) return;
    applyXScaleRef.current(minMs, maxMs);
  };

  const handleCreate = (u: uPlot) => {
    plotRef.current = u;
    detachPointerRef.current = attachChartPointer(u, {
      pickDot: (x, y) => latestRef.current.pickDot(u, x, y),
      pickMarkedDot: (x, y) => {
        const n = u.data.length - 1;
        const rowSlot = n > 0 ? u.over.clientHeight / n : 0;
        return pickMarkedDot(
          u, x, y, markedDotsRef.current, addressToSeriesIdxRef.current,
          { yCssForSeries: sIdx => (sIdx + 0.5) * rowSlot },
        );
      },
      onMarkedDotClick: dot => latestRef.current.onMarkedDotClick?.(dot),
      onTimeClick: ms => latestRef.current.onTimeClick?.(ms),
      onResetZoom: () => {
        latestRef.current.onZoomRangeChange?.(null);
        latestRef.current.onResumeLive?.();
        // Re-pin the brush window (full buffer when zoom is already null).
        applyVisibleXScaleRef.current();
      },
      onRightBandHover: setRightBandHovering,
      onZoomRange: range => latestRef.current.onZoomRangeChange?.(range),
    });
    // Zoomed remounts keep resetScales off — pin x before the first paint.
    applyVisibleXScaleRef.current();
  };
  const handleDelete = () => {
    detachPointerRef.current?.();
    detachPointerRef.current = null;
    plotRef.current = null;
  };

  // Re-pin via our scale helper (brush window + axis plot). Layout covers
  // FF-to-now; the effect covers uplot-react setData after view-clipped zoom.
  useLayoutEffect(() => {
    applyVisibleXScaleRef.current();
  }, [minTime, maxTime, data]);
  // Crosshair zoom resamples scene/event columns while resetScales is off.
  // Re-apply after setData so a transient null x scale cannot stick.
  useEffect(() => {
    applyVisibleXScaleRef.current();
  }, [minTime, maxTime, data]);
  // A rebuilt chart needs the range again once uplot-react is done (#585).
  const markCreated = useAfterChartCreate(() => {
    applyVisibleXScaleRef.current();
  });

  useLayoutEffect(() => subscribeChartScale((minMs, maxMs) => {
    applyXScaleRef.current(minMs, maxMs);
  }), []);

  useLiveGutterPlot(plotRef, liveGutterLayoutRef);

  // Focus swatch colours / marks are read from refs in the draw plugin —
  // redraw when they change so paint updates without rebuilding the chart.
  useEffect(() => {
    plotRef.current?.redraw();
  }, [targetColors, markedKeys, markedDots, markColorIndices]);

  const body = (
        <>
      {!flowBand && <ChartHoverTimeStrip hover={hoverTime} />}
      <div data-chart-viewport="" style={{
        position: 'relative',
        width: '100%',
        minWidth: 0,
        height: (!embedded && !flowBand) ? viewportHeight : undefined,
        flexShrink: (!embedded && !flowBand) ? 0 : undefined,
        ...(pinTimeAxis ? {
          display: 'flex' as const,
          flexDirection: 'column' as const,
          overflow: 'hidden' as const,
        } : {
          overflowY: (!embedded && !flowBand && contentHeight > viewportHeight) ? 'auto' as const : undefined,
          overflowX: bandMode != null ? 'hidden' as const : undefined,
        }),
      }}>
      <OverflowScrollport
        ref={lanesScrollRef}
        active={pinTimeAxis}
        data-chart-scroll={pinTimeAxis ? '' : undefined}
        alignVerticalThumbTo="[data-legend-list]"
        thumbSeamTo="[data-legend-seam]"
        frameStyle={pinTimeAxis ? { flex: '1 1 auto', minHeight: 0, minWidth: 0 } : undefined}
        style={pinTimeAxis ? {
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-start',
          overflowY: lanesHeight > viewportHeight - xAxisSize ? 'auto' : 'hidden',
        } : { display: 'contents' }}
      >
      <div ref={containerRef} style={{
        position: 'relative', width: '100%',
        flex: pinTimeAxis ? '0 0 auto' : undefined,
        height: (!embedded && !flowBand) ? (pinTimeAxis ? lanesHeight : contentHeight) : undefined,
        minHeight: (!embedded && !flowBand) ? (pinTimeAxis ? lanesHeight : contentHeight) : undefined,
        minWidth: 0,
        overflow: pinTimeAxis || bandMode != null ? 'hidden' : undefined,
        display: flowBand ? 'flex' : undefined,
        flexDirection: flowBand && (legendPlace === 'right' || legendPlace === 'in-right') ? 'row-reverse' : undefined,
        alignItems: 'flex-start',
      }}>
        {/* Legend left of the rows. It ignores the mouse, except for the GA names (#521). */}
        {showLegend && <div
          ref={legendSelection.rootRef}
          tabIndex={embedded ? undefined : -1}
          data-legend-list=""
          onMouseDownCapture={embedded ? undefined : legendSelection.onMouseDownCapture}
          style={{
          position: flowBand && !legendOver ? 'relative' : 'absolute',
          top: flowBand ? undefined : PLOT_TOP,
          width: embedded
            ? 'max-content'
            : legendWidthLive != null
              ? legendWidthLive
              : legendPlace === 'left' || legendPlace === 'right'
                ? (legendPlace === 'left' ? (flowBand ? LEFT_GUTTER : LEFT_GUTTER - 4) : fit.rightLegend)
                : legendListWidth,
          maxWidth: embedded ? '100%' : undefined,
          flexShrink: 0,
          height: flowBand ? undefined : plotHeight,
          ...(legendPlace === 'right'
            ? { right: flowBand ? undefined : 4 }
            : legendPlace === 'over-left'
              ? { left: 4, ...legendBackdrop }
              : legendPlace === 'over-right'
                ? { right: 4, ...legendBackdrop }
                : legendPlace === 'in-left'
                  ? { left: flowBand ? undefined : LEFT_GUTTER + 4, ...legendBackdrop }
                  : legendPlace === 'in-right'
                    ? { right: flowBand ? undefined : bandPad + 4, ...legendBackdrop }
                    : { left: flowBand ? undefined : 4 }),
          display: 'flex',
          flexDirection: 'column',
          pointerEvents: 'none',
          zIndex: legendOver ? 13 : 10,
          outline: 'none',
        }}>
          {scalePlaceholderPx > 0 && legendPlace === 'left' && !flowBand && (
            <div
              data-legend-seam=""
              aria-hidden
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `calc(100% - ${scalePlaceholderPx}px)`,
                width: 0,
                pointerEvents: 'none',
              }}
            />
          )}
          <LegendActionRail>
          {series.map((s, sIdx) => {
            // Idle / right-band: value at the right TB handle / live edge.
            const edgeIdx = maxTime != null ? floorDataIdx(timestamps, maxTime) : Infinity;
            const col = hoverIdx == null ? edgeIdx : hoverIdx;
            const view = viewUpTo(s.views, col);
            return (
              <ChartLegendRow
                key={s.address}
                address={s.address}
                name={s.name}
                color={legendDotColor(s.address)}
                showSwatch={showLegendSwatch}
                hug={embedded}
                alignEnd={alignRight}
                showValue={legendValue}
                focusColored={!plainLegendDots && !!targetColors[s.address]}
                highlighted={sIdx === hotSeriesIdx}
                selected={!embedded && legendSelection.selected.includes(s.address)}
                dptMain={parseDptKey(s.dpt)?.main}
                dptSub={parseDptKey(s.dpt)?.sub}
                onToggle={(e) => {
                  const action = legendSwatchAction(e, false);
                  if (action !== 'paint' && action !== 'clear') return;
                  commitLegendSwatch(
                    action,
                    s.address,
                    colorOf(s.address),
                    targetColors,
                    [s.address],
                  );
                }}
                toggleTitle={legendSwatchTitle(!!targetColors[s.address], false)}
                seriesIdx={sIdx}
                onRowHover={onLegendRowHover}
                onSelect={embedded ? undefined : (e) => legendSelection.selectRow(s.address, e)}
                actions={legendActions}
                actionTargets={legendSelection.targetsFor(s.address)}
                actionTargetsKey={legendSelection.targetsFor(s.address).join('\0')}
                actionSeamPx={scalePlaceholderPx > 0 && legendPlace === 'left' && !flowBand ? scalePlaceholderPx : 0}
                listKey={seriesAddresses.join('\0')}
                busValue={view}
                busDpt={s.dpt}
                style={{ flex: 1, minHeight: 0, borderRadius: 4, transition: 'background 0.1s' }}
              />
            );
          })}
          </LegendActionRail>
        </div>}
        {/* Each row's latest value, in the band right of the plot. */}
        {showCurrentValueBand && bandMode !== 'chart' && (
          <div style={{
            position: flowBand ? 'relative' : 'absolute',
            left: flowBand ? undefined : `calc(100% - ${bandPad - 14 + fit.rightLegend}px)`,
            top: flowBand ? undefined : `${PLOT_TOP}px`,
            width: flowBand ? undefined : `${Math.max(0, bandPad - 22)}px`,
            flex: flowBand ? '1 1 auto' : undefined,
            minWidth: flowBand ? 0 : undefined,
            flexShrink: 0,
            height: `${plotHeight}px`,
            display: 'flex',
            flexDirection: 'column',
            pointerEvents: 'none',
            zIndex: 10,
          }}>
            {series.map(s => (
              <div
                key={s.address}
                style={{
                  flex: 1,
                  minHeight: 0,
                  display: 'flex',
                  alignItems: 'center',
                  pointerEvents: 'auto',
                  overflow: 'hidden',
                  whiteSpace: 'nowrap',
                }}
              >
                <ChartBusValue
                  value={viewUpTo(
                    s.views,
                    maxTime != null ? floorDataIdx(timestamps, maxTime) : Infinity,
                  )}
                  dpt={s.dpt}
                />
              </div>
            ))}
          </div>
        )}
        {!flowBand && <div data-chart-root style={{ width: '100%', overflow: 'visible' }}>
           {/* key=series list: uplot-react recreates on options change using a
               stale data ref when series count grows in the same commit — leaving
               a blank plot until the next setData. Remount with matching refs. */}
           <UplotReact key={seriesAddresses.join('|')} options={options} data={data} resetScales={autoFollow} onCreate={u => { handleCreate(u); markCreated(u); }} onDelete={handleDelete} />
        </div>}
        {/* Right edge of the plot; the current-value band lies beyond it. */}
        {!flowBand && bandMode !== 'chart' && (
          <div style={{ position: 'absolute', top: 0, bottom: 0, right: bandPad + fit.rightLegend, width: 1, background: 'var(--border-subtle)', pointerEvents: 'none' }} />
        )}
      </div>
      </OverflowScrollport>
      {pinTimeAxis && (
        <PinnedTimeAxis
          axisRef={axisPlotRef}
          plotRef={plotRef}
          width={width}
          size={xAxisSize}
          left={LEFT_GUTTER}
          right={rightPad}
          minTime={minTime}
          maxTime={maxTime}
          multiDay={multiDay}
          textTone={textTone}
          themeTick={themeTick}
          xs={data[0] as number[]}
          onTimeClick={ms => latestRef.current.onTimeClick?.(ms)}
          onResetZoom={() => {
            latestRef.current.onZoomRangeChange?.(null);
            latestRef.current.onResumeLive?.();
            applyVisibleXScaleRef.current();
          }}
          onWheel={(e) => {
            const el = lanesScrollRef.current;
            if (!el || el.scrollHeight <= el.clientHeight + 1) return;
            // Residual bank so Surface Dial / precision deltas are not lost.
            if (applyWheelScrollY(el, e.deltaY).consumed) e.preventDefault();
          }}
        />
      )}
      </div>
        {/* Viewport resize — outside the scrollport so the handle stays put. */}
        {!embedded && <div
          className={`chart-resize-handle${resize.resizing ? ' dragging' : ''}${resize.hot ? ' hot' : ''}`}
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
        style={{
          overflow: 'visible',
          position: 'relative',
          paddingBottom: sectionSep ? 7 : 0,
        }}
        onMouseEnter={() => { pointerOverRef.current = true; }}
        onMouseLeave={() => {
          pointerOverRef.current = false;
          clearGaHighlight();
          clearHoverTime();
        }}
      >
        {body}
        {sectionSep && (
          <div
            aria-hidden
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              height: 2,
              background: 'var(--border-color)',
              pointerEvents: 'none',
            }}
          />
        )}
      </div>
    );
  }

  return (
    <div
      style={{
        marginBottom: collapsed ? '0.35rem' : '0.5rem',
        background: 'var(--bg-inset)',
        border: '1px solid var(--border-color)',
        overflow: 'visible',
        position: 'relative',
      }}
      onMouseEnter={() => { pointerOverRef.current = true; }}
      onMouseLeave={() => {
        pointerOverRef.current = false;
        clearGaHighlight();
        clearHoverTime();
      }}
    >
      <ChartCollapseHeader
        title={mode === 'scenes' ? 'Scenes' : 'Events (unchartable values)'}
        collapsed={collapsed}
        onToggle={toggleCollapsed}
        trailing={(onGroupByChange || onToggleLock || headerExtra) ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            {onGroupByChange && <ChartGroupSelect value={groupBy} onChange={onGroupByChange} />}
            {onToggleLock && <ChartLockButton locked={!!locked} onToggle={onToggleLock} />}
            {headerExtra}
          </div>
        ) : undefined}
      />
      {!collapsed && body}
    </div>
  );
};
