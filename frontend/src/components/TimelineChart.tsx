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
import { ChartLegendRow, LegendActionRail, legendBarHeight } from './ChartLegendRow';
import { ChartBusValue } from './ChartBusValue';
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
import { applyWheelScrollY } from '../utils/wheelScroll';
import { allocateChartSeriesColors, seriesColorWash } from '../utils/seriesColors';
import { useTargetColors } from '../utils/targetColors';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { fitShareInsets, labelGutterWidth, legendContentWidth } from '../utils/chartGutter';
import { useLiveGutterPlot, type LiveGutterLayout } from '../hooks/useLiveGutterPlot';
import { cssLiveGutter, cssLiveGutterMinus } from '../utils/liveGutterCss';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';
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
import { formatBusValueForDpt } from '../utils/dptValues';
import type { ChartValueView } from '../hooks/useChartData';
import { useLegendListSelection } from '../hooks/useLegendListSelection';
import { commitLegendSwatch, legendSwatchAction, legendSwatchTitle } from '../utils/chartColorGroups';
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
interface TimelineChartProps {
  bucket: ChartBucket;
  minTime: number | null;
  maxTime: number | null;
  /** Draw a tick at each telegram timestamp so cyclic repeats are visible (#195). */
  showDots: boolean;
  /**
   * Full-height vertical guides at every real telegram across the plot.
   * Off: only the bar that changed shows an event edge (coalesced holds).
   */
  showVlines?: boolean;
  /** When true (no active zoom), let the chart re-fit to new data so a telegram
   * that extends the range stays visible instead of falling off a frozen scale
   * (#340). When zoomed, stays false to preserve the app-controlled range (#281). */
  autoFollow?: boolean;
  onZoomRangeChange?: (value: [number, number] | null) => void;
  /** Double-click on the plot or its time ruler, after the zoom reset. */
  onResumeLive?: () => void;
  /** Click on a telegram dot or on the time ruler below the plot: navigate to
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
  /** Show each row's current state in the band right of the plot. On while
   * the view follows live data. */
  showCurrentValueBand?: boolean;
  /** Rail-marked telegram keys — always shown as larger mark-coloured dots. */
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

/** Gap between binary bar lanes. The lane itself follows the legend row. */
const ROW_GAP = 4;
/** The first GA sits on the header; the lane gap stays between rows. */
const PLOT_TOP = 0;
/** Height of the time axis below the plot (tick + single-line label). */
const X_AXIS_SIZE = 30;

export const TimelineChart: React.FC<TimelineChartProps> = (props) => {
  const {
    bucket, groupBy = 'none', groupIndex, embedded, collapseKey, heightKey,
    locked, onToggleLock, onGroupByChange, onFoldPeers, foldSync,
  } = props;
  const { sections } = useChartSections(bucket, groupBy, groupIndex);
  if (!embedded && groupBy !== 'none') {
    return (
      <ChartGroupedShell
        title="Binary States Timeline"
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
          <TimelineChartPlot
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
  return <TimelineChartPlot {...props} />;
};

const TimelineChartPlot: React.FC<TimelineChartProps> = ({
  bucket, minTime, maxTime, showDots, showVlines = true, autoFollow = false, onZoomRangeChange, onResumeLive, onTimeClick, onMarkedDotClick,
  leftGutter, scalePlaceholderPx = 0, showCurrentValueBand = false, legendActions,
  markedKeys, markedDots, markColorIndices, collapseKey, heightKey, locked, onToggleLock, headerExtra, onFoldPeers, foldSync,
  groupBy = 'none', onGroupByChange, embedded = false, sectionSep = false,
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
    chartPerfTime('TimelineChart.hoverRedraw', () => {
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
  const seriesAddresses = useMemo(() => bucket.series.map(s => s.address), [bucket.series]);
  const legendSelection = useLegendListSelection(seriesAddresses);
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

  // Per-series real-telegram flags, refreshed every render and read from the
  // (stable, memoized) draw plugin so dots stay correct on live updates (#195/#207).
  // Written in render so it is fresh before uPlot's child draw effect on this
  // commit; only ever read inside the imperative draw plugin, never in render.
  const realRef = useRef<boolean[][]>([]);
  const keysRef = useRef<(string | null)[][]>([]);
  const markedKeySetRef = useRef<Set<string>>(new Set());
  const markTimesByAddrRef = useRef<Map<string, number[]>>(new Map());
  const timestampsMsRef = useRef<number[]>([]);
  const addressesRefForMarks = useRef<string[]>([]);
   
  realRef.current = bucket.series.map(s => s.real);
   
  keysRef.current = bucket.series.map(s => s.keys);
   
  addressesRefForMarks.current = bucket.series.map(s => s.address);
   
  timestampsMsRef.current = bucket.timestamps;
  const hideNormalDotRef = useRef<boolean[][]>([]);
  // Hide flags do not depend on the visible x scale, so a brush reuses them.
  const markOverlay = useMemo(() => {
    const markedKeySet = mergeMarkedKeySet(markedKeys, markedDots);
    const keys = bucket.series.map(s => s.keys);
    const addresses = bucket.series.map(s => s.address);
    const markTimesByAddr = mergeMarkTimesByAddress(
      markedDots,
      bucket.timestamps,
      keys,
      addresses,
      markedKeySet,
    );
    const xs = bucket.timestamps.map(t => t / 1000);
    const hide = bucket.series.map((s, sIdx) => {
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
  }, [bucket.series, bucket.timestamps, markedKeys, markedDots]);
   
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
  // Bus views + DPT for on-bar labels (same words as BusValueText decoded).
  const viewsRef = useRef<(ChartValueView | null)[][]>([]);
   
  viewsRef.current = bucket.series.map(s => s.views);
  const dptRef = useRef<(string | undefined)[]>([]);
   
  dptRef.current = bucket.series.map(s => s.dpt);
  const bitWidthRef = useRef<(1 | 2)[]>([]);
   
  bitWidthRef.current = bucket.series.map(s => s.bitWidth === 2 ? 2 : 1);
  const colorOfRef = useRef(strokeOf);
   
  colorOfRef.current = strokeOf;
  const addressesRef = useRef(seriesAddresses);
   
  addressesRef.current = seriesAddresses;

  // Re-bind when expanding: the plot root unmounts while folded.
  useLayoutEffect(() => {
    if (collapsed) return;
    const el = containerRef.current;
    if (!el) return;
    return observeContentBox(el, w => {
      if (w > 0) setWidth(prev => (Math.abs(prev - w) < 0.5 ? prev : w));
    });
  }, [collapsed]);

  const { timestamps, series } = bucket;
  // Memoized so a render without new telegrams — the right edge moving on
  // with the clock — hands uPlot no new data.
  const data: uPlot.AlignedData = useMemo(
    () => [timestamps.map(t => t / 1000), ...series.map(s => s.data)],
    [timestamps, series],
  );

  // Show a date alongside times once the visible range crosses midnight (#281).
  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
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
  // between one GA and every GA, and the lanes stay packed at the top.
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

  // Preferred lane size always — resize only changes the card viewport (#185).
  // The time axis stays on the resize handle; only the lanes above it scroll.
  // Hiding the legend value line shortens the row, and the bar with it.
  const rowHeight = legendBarHeight(legendValue);
  const rowPitch = rowHeight + ROW_GAP;
  const rowGap = ROW_GAP;
  const rowsHeight = series.length * rowPitch;
  const lanesHeight = PLOT_TOP + rowsHeight;
  const contentHeight = lanesHeight + xAxisSize;
  const oneGaHeight = PLOT_TOP + rowPitch + xAxisSize;
  const allGaHeight = Math.max(contentHeight, oneGaHeight);
  const heightBounds = { min: oneGaHeight, max: allGaHeight };
  const viewportHeight = (embedded || flowBand)
    ? contentHeight
    : resolveChartViewport(userHeight, oneGaHeight, allGaHeight);
  const pinTimeAxis = !embedded && !flowBand && xAxisSize > 0;
  /** uPlot canvas = lanes (the pinned axis is a separate strip) so resize never changes lane zoom. */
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
  // Read inside the stable draw plugin and pointer hooks.
  const layoutRef = useRef({ rowPitch, rowHeight, rowGap });
  layoutRef.current = { rowPitch, rowHeight, rowGap };

  const resize = useChartResizeGesture({
    height: () => viewportHeightRef.current,
    clamp: (next) => clampChartSpan(next, oneGaHeight, allGaHeight),
    onHeight: setUserHeight,
    onCommit: (height) => {
      if (heightKey) writeChartHeight(heightKey, height, heightBounds);
    },
    onFit: onFitHeight.onDoubleClick,
  });

  // Rebuild `options` only on structural changes (size, theme, series identity),
  // never on data — so a new telegram updates the chart via setData rather than
  // recreating it, keeping the cursor/hover alive (#207). The draw plugin below
  // therefore reads timestamps/values from `u.data`, not from this closure.
  // minTime/maxTime are left out for the same reason: they are applied with
  // setScale below, so a right edge that follows the clock does not rebuild
  // the chart every second. The row size and card height are left out too (see
  // layoutRef): a drag would otherwise rebuild the chart on every pixel.
  // multiDay is read via multiDayRef in axis formatters — keep it out of the
  // options identity so a zoom that drops below one day does not remount.
  const structureKey = [
    themeTick, showDots, showVlines, LEFT_GUTTER, fixedRange, xAxisSize, pinTimeAxis ? 1 : 0, rightPad, hGrid, vGrid, textTone,
    series.map(s => s.name).join('|'),
  ].join('§');

  // Hover column for BusValueText (null = latest / not hovering the plot).
  const clearGaHighlight = () => {
    legendHoverIdxRef.current = -1;
    if (hotSeriesIdxRef.current !== -1 || pendingHotSeriesIdxRef.current != null) {
      clearHotSeriesIdxNow();
    }
  };

  // mouseleave on the card often does not fire on blur / Alt-Tab — drop lane + legend hover.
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
    // The row paints its own wash. Re-rendering every lane on the way down
    // the list only has to happen to clear a plot-cursor highlight.
    if (hovering && (hotSeriesIdxRef.current !== -1 || pendingHotSeriesIdxRef.current != null)) {
      clearHotSeriesIdxNow();
    }
  };
  setLegendRowHoverRef.current = setLegendRowHover;

  const hoverEventKeyRef = useRef('');
  const writeLegend = (u: uPlot) => chartPerfTime('TimelineChart.writeLegend', () => {
    const hovering = !isRightSideHoverActive() && (u.cursor.left ?? -1) >= 0;
    const overThisCard = pointerOverRef.current;
    const active = overThisCard && hovering;
    const nextPill = active ? hoverTimeFromCursor(u) : null;
    // The telegram preceding the hovered time, not the nearest one: uPlot's
    // own cursor.idx can round up to a telegram that came after it.
    const idx = active ? floorDataIdx(u.data[0] as number[], u.posToVal(u.cursor.left!, 'x')) : null;
    commitHover(idx, nextPill);
    if (!overThisCard) {
      clearGaHighlight();
      if (hoverEventKeyRef.current !== '') {
        hoverEventKeyRef.current = '';
        plotRef.current?.redraw(false);
      }
      return;
    }
    // Legend-row hover owns the wash; plot cursor fills it otherwise.
    if (legendHoverIdxRef.current >= 0) return;
    let hot = -1;
    if (hovering) {
      const y = u.cursor.top ?? -1;
      if (y >= 0) {
        const row = Math.floor(y / rowPitch);
        if (row >= 0 && row < series.length) hot = row;
      }
    }
    const eventKey = hovering
      ? precedingEventHoverKey(u, series.length, i => realRef.current[i])
      : '';
    const hotChanged = hotSeriesIdxRef.current !== hot;
    const eventChanged = hoverEventKeyRef.current !== eventKey;
    if (hotChanged) paceHotSeriesIdx(hot);
    if (eventChanged) {
      hoverEventKeyRef.current = eventKey;
      if (import.meta.env.MODE === 'test') plotRef.current?.redraw(false);
      else scheduleOnNextFrame(hoverRedrawJob);
    }
  });

  // A click on a telegram dot. Without dots there is nothing to hit.
  const pickDot = (u: uPlot, x: number, y: number) => {
    if (!showDots) return null;
    return pickDotTime(u, x, y, (sIdx, idx) => {
      if (!realRef.current[sIdx]?.[idx] || u.data[sIdx + 1][idx] == null) return null;
      const addr = addressesRefForMarks.current[sIdx];
      const xs = u.data[0] as number[];
      if (columnHidesNormalDot(
        addr, idx, xs, timestampsMsRef.current,
        keysRef.current[sIdx]?.[idx], markedKeySetRef.current, markTimesByAddrRef.current,
        markedDotsRef.current,
      )) return null;
      return sIdx * rowPitch + rowGap + rowHeight / 2;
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

    const timelinePlugin = () => ({
      hooks: {
        draw: [(u: uPlot) => {
          const { ctx } = u;
          const { left, top, width, height } = u.bbox;

          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, width, height);
          ctx.clip();

          // Read x (seconds) and y from the live uPlot data, not the closure,
          // so the plugin stays correct while `options` is kept stable (#207).
          const xs = u.data[0];
          const seriesCount = u.data.length - 1;
          // The canvas is in device pixels; the rows are sized in CSS pixels,
          // like the legend and the current-value band beside them.
          const px = uPlot.pxRatio || 1;
          // Row size follows the card height, so it is read from a ref: a drag
          // resizes the chart (setSize) without rebuilding it.
          const lay = layoutRef.current;
          const rowHeight = lay.rowHeight * px;
          const rowPitch = lay.rowPitch * px;

          // Horizontal guides: one lane per legend row (GA + value height).
          if (hGrid) {
            ctx.strokeStyle = gridStroke;
            ctx.lineWidth = px;
            for (let i = 0; i <= seriesCount; i++) {
              const y = top + i * rowPitch;
              ctx.beginPath();
              ctx.moveTo(left, y);
              ctx.lineTo(left + width, y);
              ctx.stroke();
            }
          }

          // Shared timestamps + forward-fill would otherwise paint a new rect at
          // every column on every row, leaving hairline seams that look like
          // full-chart event lines. Coalesce consecutive equal values first.
          const eventXs: number[] = [];
          const barTicks: { x: number; y0: number; y1: number }[] = [];

          for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
            const yData = u.data[sIdx + 1];
            const yTop = top + sIdx * rowPitch + lay.rowGap * px;
            const real = realRef.current[sIdx];
            const addr = addressesRef.current[sIdx] ?? '';
            const hideNormal = hideNormalDotRef.current[sIdx];
            const base = colorOfRef.current(addr);
            const rowViews = viewsRef.current[sIdx];
            const rowDpt = dptRef.current[sIdx];

            let runStart = -1;
            let runVal: number | null = null;
            const rowEventXs: number[] = [];
            const dotXs: number[] = [];
            const bitWidth = bitWidthRef.current[sIdx] ?? 1;
            const flushRun = (endIdx: number) => {
              if (runStart < 0 || runVal === null) return;
              const xStart = u.valToPos(xs[runStart], 'x', true);
              const xEnd = endIdx < xs.length
                ? u.valToPos(xs[endIdx], 'x', true)
                : left + width;
              if (xEnd <= xStart) return;
              const visStart = Math.max(xStart, left);
              const visEnd = Math.min(xEnd, left + width);
              const view = rowViews?.[runStart];
              const decoded = view ? formatBusValueForDpt(view, rowDpt).text : '';
              // DPT2: two half-height bars (top = control bit1, bottom = value bit0).
              const laneH = rowHeight / bitWidth;
              for (let lane = 0; lane < bitWidth; lane++) {
                // lane 0 drawn at top for bitWidth 2 → control (bit1); value at bottom.
                const bitIndex = bitWidth === 2 ? (1 - lane) : 0;
                const bitOn = bitWidth === 1
                  ? runVal === 1
                  : ((runVal >> bitIndex) & 1) === 1;
                const yLane = yTop + lane * laneH;
                ctx.fillStyle = bitOn ? base : seriesColorWash(base);
                ctx.fillRect(xStart, yLane, xEnd - xStart, laneH);
                let label: string;
                if (bitWidth === 1) {
                  label = decoded || (bitOn ? 'on' : 'off');
                } else if (bitIndex === 1) {
                  label = bitOn ? 'control' : '';
                } else {
                  label = (decoded || (bitOn ? 'on' : 'off')).replace(/\s*\(control\)\s*$/i, '');
                  if (!bitOn && !decoded) label = 'off';
                }
                if (label && visEnd - visStart > 40 * px) {
                  ctx.fillStyle = 'white';
                  ctx.font = `bold ${Math.max(9, 11 - (bitWidth - 1) * 2) * px}px sans-serif`;
                  ctx.textAlign = 'center';
                  ctx.textBaseline = 'middle';
                  if (ctx.measureText(label).width + 8 * px < visEnd - visStart) {
                    ctx.fillText(label, visStart + (visEnd - visStart) / 2, yLane + laneH / 2);
                  }
                }
              }
            };

            for (let i = 0; i < xs.length; i++) {
              const val = yData[i];
              if (val == null) {
                flushRun(i);
                runStart = -1;
                runVal = null;
                continue;
              }
              if (runStart < 0 || val !== runVal) {
                flushRun(i);
                runStart = i;
                runVal = val;
              }
              if (real?.[i]) {
                const x = u.valToPos(xs[i], 'x', true);
                eventXs.push(x);
                rowEventXs.push(x);
                if (!hideNormal?.[i]) dotXs.push(x);
              }
            }
            flushRun(xs.length);

            // Telegram dots: mark each actual receipt (not forward-filled holds),
            // so cyclic same-value repeats — e.g. a 90 s "server alive" — are
            // visible as ticks along the bar (#195). `real` is read from the ref
            // so it tracks live data while `options` stay stable (#207).
            const yMid = yTop + rowHeight / 2;
            if (showDots) {
              for (const x of dotXs) {
                ctx.beginPath();
                ctx.arc(x, yMid, 2.5 * px, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.fill();
                ctx.lineWidth = px;
                ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                ctx.stroke();
              }
            }
            // Bar-local ticks in both modes. Full-height guides are drawn afterwards
            // and would otherwise cover the tick on the bar that changed.
            for (const x of thinPlotVlineXs(rowEventXs, left, left + width, VLINE_MIN_GAP_CSS * px)) {
              barTicks.push({ x, y0: yTop, y1: yTop + rowHeight });
            }
          }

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
            // Every bar the guide cuts gets the same tick as the bar where the event happened.
            for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
              const yTop = top + sIdx * rowPitch + lay.rowGap * px;
              for (const x of guideXs) barTicks.push({ x, y0: yTop, y1: yTop + rowHeight });
            }
          }

          ctx.lineWidth = px;
          ctx.strokeStyle = 'rgba(255,255,255,0.45)';
          for (const tick of barTicks) {
            ctx.beginPath();
            ctx.moveTo(tick.x, tick.y0);
            ctx.lineTo(tick.x, tick.y1);
            ctx.stroke();
          }

          // Rail marks: always a larger mark-coloured dot (Dots on/off irrelevant).
          drawMarkedDotsFromSpecs(
            u,
            markedDotsRef.current,
            addressToSeriesIdxRef.current,
            markColorIndicesRef.current,
            {
              yForSeries: sIdx => {
                const yTop = top + sIdx * rowPitch + lay.rowGap * px;
                return yTop + rowHeight / 2;
              },
            },
          );

          // Hover: ring centered on the last real/marked event at or before the cursor.
          if ((u.cursor?.left ?? -1) >= 0) {
            paintPrecedingEventHover(u, ctx, {
              seriesCount,
              realAt: i => realRef.current[i],
              showNormalDots: showDots,
              isMarked: (i, col) => !!hideNormalDotRef.current[i]?.[col],
              metricPointRadiusCss: 2.5,
              strokeOf: i => colorOfRef.current(addressesRef.current[i] ?? ''),
              centerAt: (i, col, marked) => {
                const addr = addressesRef.current[i] ?? '';
                let tSec = xs[col]!;
                if (marked) {
                  const markSec = markedDotTimeSecAtColumn(
                    addr, col, xs, timestampsMsRef.current,
                    keysRef.current[i]?.[col], markedDotsRef.current,
                  );
                  if (markSec != null) tSec = markSec;
                }
                const yTop = top + i * rowPitch + lay.rowGap * px;
                return {
                  x: u.valToPos(tSec, 'x', true),
                  y: yTop + rowHeight / 2,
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
        sync: { key: uPlot.sync(chartCursorSyncKey('binary')).key },
        // Hover column: preceding telegram, not nearest (#391). No uPlot hover
        // points — only real telegram dots when Dots is on.
        dataIdx: cursorFloorDataIdx,
        points: { show: false },
        drag: { x: true, y: false, setScale: false },
        bind: CURSOR_BIND_NO_DBLCLICK_RESET,
      },
      hooks: {
        setCursor: [(u) => latestRef.current.writeLegend(u)],
      },
      plugins: [timelinePlugin()],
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
          // Wider tick spacing for multi-day "MM-DD HH:mm" labels (#314). Kept
          // fixed so a single-day zoom does not remount the plot.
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
          // Default y splits ignore bar lanes; h-lines are drawn in the plugin.
          // There is no y scale — those ticks would not line up with the bars.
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
  // Bars fill to the plot's physical right edge in the draw plugin, so a
  // clock-driven maxTime follows live now without rewriting series data.
  const applyXScaleRef = useRef<(minMs: number, maxMs: number) => void>(() => {});
  applyXScaleRef.current = (minMs, maxMs) => {
    const scale = { min: minMs / 1000, max: maxMs / 1000 };
    const plot = plotRef.current;
    if (plot && typeof plot.setScale === 'function') plot.setScale('x', scale);
    const axis = axisPlotRef.current;
    if (axis && typeof axis.setScale === 'function') axis.setScale('x', scale);
  };

  const applyVisibleXScale = () => {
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
      pickMarkedDot: (x, y) => pickMarkedDot(
        u, x, y, markedDotsRef.current, addressToSeriesIdxRef.current,
        {
          yCssForSeries: sIdx => {
            const lay = layoutRef.current;
            return sIdx * lay.rowPitch + lay.rowGap + lay.rowHeight / 2;
          },
        },
      ),
      onMarkedDotClick: dot => latestRef.current.onMarkedDotClick?.(dot),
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
  };
  const handleDelete = () => {
    detachPointerRef.current?.();
    detachPointerRef.current = null;
    plotRef.current = null;
  };

  // Re-pin via our scale helper (brush window + axis plot). Layout covers
  // FF-to-now; the effect covers uplot-react setData after view-clipped zoom.
  useLayoutEffect(() => {
    applyVisibleXScale();
  }, [minTime, maxTime, data]);
  // uplot-react setData runs in useEffect (after layout). Re-pin so a
  // view-clipped resample cannot leave x on the sample extent.
  useEffect(() => {
    applyVisibleXScale();
  }, [minTime, maxTime, data]);
  // A rebuilt chart needs the range again once uplot-react is done (#585).
  const markCreated = useAfterChartCreate(() => {
    applyVisibleXScale();
  });

  useLayoutEffect(() => subscribeChartScale((minMs, maxMs) => {
    applyXScaleRef.current(minMs, maxMs);
  }), []);

  useLiveGutterPlot(plotRef, liveGutterLayoutRef);

  // Legend / Focus colours / marks are read from refs in the draw plugin —
  // redraw when they change so paint updates without rebuilding the chart.
  useEffect(() => {
    plotRef.current?.redraw();
  }, [colorMap, markedKeys, markedDots, markColorIndices]);

  const body = (
        <>
      {!flowBand && <ChartHoverTimeStrip hover={hoverTime} />}
      <div data-chart-viewport="" style={{
        position: 'relative',
        width: '100%',
        // Card viewport: resize handle changes this only (siblings stay put).
        // Pinned time axis is the bottom strip; lanes scroll in the rest.
        height: (!embedded && !flowBand) ? viewportHeight : undefined,
        flexShrink: (!embedded && !flowBand) ? 0 : undefined,
        minWidth: 0,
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
        // The legend starts one row-gap down so it lines up with the bars, and
        // that gap must not lengthen the scrollport once every GA is in view.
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
          top: flowBand ? undefined : PLOT_TOP + rowGap,
          width: embedded
            ? 'max-content'
            : legendWidthLive != null
              ? legendWidthLive
              : legendPlace === 'left' || legendPlace === 'right'
                ? (legendPlace === 'left' ? (flowBand ? LEFT_GUTTER : LEFT_GUTTER - 4) : fit.rightLegend)
                : legendListWidth,
          maxWidth: embedded ? '100%' : undefined,
          height: flowBand ? undefined : rowsHeight,
          flexShrink: 0,
          ...(legendPlace === 'right'
            ? { right: flowBand ? undefined : 4 }
            : legendPlace === 'over-left'
              ? { left: 4, zIndex: 13, ...legendBackdrop }
              : legendPlace === 'over-right'
                ? { right: 4, zIndex: 13, ...legendBackdrop }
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
            // Idle: value at the right TB handle / live edge (`maxTime`).
            const edgeIdx = maxTime != null ? floorDataIdx(timestamps, maxTime) : s.views.length - 1;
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
                style={{ height: rowHeight, marginBottom: rowGap, flexShrink: 0, boxSizing: 'border-box', borderRadius: 4, transition: 'background 0.1s' }}
              />
            );
          })}
          </LegendActionRail>
        </div>}
        {/* Each row's current state, in the band right of the plot. */}
        {showCurrentValueBand && bandMode !== 'chart' && (
          <div style={{
            position: flowBand ? 'relative' : 'absolute',
            left: flowBand ? undefined : `calc(100% - ${bandPad - 14 + fit.rightLegend}px)`,
            top: flowBand ? undefined : `${PLOT_TOP + rowGap}px`,
            width: flowBand ? undefined : `${Math.max(0, bandPad - 22)}px`,
            flex: flowBand ? '1 1 auto' : undefined,
            minWidth: flowBand ? 0 : undefined,
            flexShrink: 0,
            display: 'flex',
            flexDirection: 'column',
            pointerEvents: 'none',
            zIndex: 10,
          }}>
            {series.map(s => {
              // Band shows the state at the right TB handle / live edge.
              const edgeIdx = maxTime != null ? floorDataIdx(timestamps, maxTime) : s.data.length - 1;
              const lastVal = edgeIdx >= 0 ? s.data[Math.min(edgeIdx, s.data.length - 1)] : null;
              const bitWidth = s.bitWidth === 2 ? 2 : 1;
              const known = lastVal != null
                && (bitWidth === 1
                  ? (lastVal === 0 || lastVal === 1)
                  : lastVal >= 0 && lastVal <= 3);
              const lastView = edgeIdx >= 0
                ? s.views[Math.min(edgeIdx, s.views.length - 1)] ?? null
                : null;
              const color = strokeOf(s.address);
              if (bitWidth === 2 && known && lastVal != null) {
                const controlOn = (lastVal & 2) !== 0;
                const valueOn = (lastVal & 1) !== 0;
                return (
                  <div
                    key={s.address}
                    style={{
                      height: `${rowHeight}px`,
                      marginBottom: `${rowGap}px`,
                      boxSizing: 'border-box',
                      display: 'flex',
                      flexDirection: 'column',
                      pointerEvents: 'auto',
                      overflow: 'hidden',
                    }}
                  >
                    <div style={{
                      flex: 1,
                      minHeight: 0,
                      background: controlOn ? color : seriesColorWash(color),
                    }}
                    />
                    <div style={{
                      flex: 1,
                      minHeight: 0,
                      background: valueOn ? color : seriesColorWash(color),
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      overflow: 'hidden',
                      whiteSpace: 'nowrap',
                    }}
                    >
                      <ChartBusValue value={lastView} dpt={s.dpt} color="white" />
                    </div>
                  </div>
                );
              }
              return (
                <div
                  key={s.address}
                  style={{
                    height: `${rowHeight}px`,
                    marginBottom: `${rowGap}px`,
                    boxSizing: 'border-box',
                    background: lastVal === 1
                      ? color
                      : lastVal === 0
                        ? seriesColorWash(color)
                        : 'transparent',
                    border: known ? 'none' : '1px solid var(--border-color)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'auto',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <ChartBusValue
                    value={lastView}
                    dpt={s.dpt}
                    // Filled On/Off pill: white for contrast on the series colour.
                    // Unknown / empty: same TT value colours as the legend.
                    color={known ? 'white' : undefined}
                  />
                </div>
              );
            })}
          </div>
        )}
        {!flowBand && <div data-chart-root style={{ width: '100%', overflow: 'visible' }}>
           {/* Re-fit to new data only while not zoomed (#340): keeps a new telegram
               visible instead of dropping off a frozen scale. When the user has
               zoomed, autoFollow is false so the range is preserved (#281).
               key=series list: uplot-react recreates on options change using a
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
            applyVisibleXScale();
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
        title="Binary States Timeline"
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
