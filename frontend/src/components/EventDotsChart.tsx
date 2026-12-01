/* eslint-disable react-hooks/refs -- uPlot draw hooks read the latest series after render */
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
import { ChartBusValue, viewUpTo } from './ChartBusValue';
import { useChartSections } from '../hooks/useChartSections';
import type { ChartGroupBy, ChartGroupIndex } from '../utils/chartGrouping';
import type { GroupFoldOpts } from './ChartSectionLabel';
import {
  ChartHoverTimeStrip,
  hoverTimeFromCursor,
  sameHoverTime,
  type ChartHoverTime,
} from './ChartHoverTimePill';
import { allocateChartSeriesColors } from '../utils/seriesColors';
import { useTargetColors } from '../utils/targetColors';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { labelGutterWidth } from '../utils/chartGutter';
import {
  readChartCollapsed,
  writeChartCollapsed,
} from '../utils/chartCollapsed';
import { floorDataIdx } from '../utils/chartCursor';
import { getChartLive, subscribeChartScale } from '../utils/chartLiveScale';
import { isRightSideHoverActive } from '../utils/rightSideHoverSync';
import { RIGHT_VALUE_BAND, attachChartPointer, chartCursorSyncKey, pickDotTime, selectedTimeRange } from '../utils/chartPointer';
import { thinPlotVlineXs, VLINE_MIN_GAP_CSS } from '../utils/chartVlines';
import { listLegendPinned, toggleLegendPinned } from '../utils/legendPins';
import {
  columnHidesNormalDot,
  drawMarkedDotsFromSpecs,
  mergeMarkTimesByAddress,
  mergeMarkedKeySet,
  pickMarkedDot,
  type MarkedDotSpec,
} from '../utils/chartMarkedDots';
import type { MarkColorIndexMap } from '../utils/markColors';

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
  /** Click on an event dot or on the time ruler below the plot: navigate to
   * the telegram list around this timestamp (#308). */
  onTimeClick?: (ms: number) => void;
  /** Click on a mark dot: jump to that telegram. */
  onMarkedDotClick?: (dot: MarkedDotSpec) => void;
  /** Left gutter shared with the other charts on screen, so all time axes
   * start at the same column. Defaults to this chart's own label gutter. */
  leftGutter?: number;
  /** Click on a GA name in the legend: show that GA's telegrams in the list (#521). */
  onGaClick?: (address: string, jump?: boolean) => void;
  /** Show each row's latest value in the band right of the plot. On while
   * the view follows live data. */
  showCurrentValueBand?: boolean;
  /** Rail-marked telegram keys — drawn larger in the mark colour. */
  markedKeys?: readonly string[];
  markedDots?: readonly MarkedDotSpec[];
  markColorIndices?: MarkColorIndexMap;
  /** Pref key for fold state. */
  collapseKey?: string;
  /** Locked against further GAs of this metric (#349). */
  locked?: boolean;
  onToggleLock?: () => void;
  /** Ctrl+fold: apply the new folded state to peer charts in the same outer group. */
  onFoldPeers?: (collapsed: boolean) => void;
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
}

/** Height of a row; a single row gets more, so the plot does not shrink to a sliver. */
const ROW_SLOT = 36;
const MIN_PLOT_HEIGHT = 70;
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
    bucket, groupBy = 'none', groupIndex, embedded, collapseKey,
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
            collapseKey={undefined}
          />
        )}
      />
    );
  }
  return <EventDotsChartPlot {...props} />;
};

const EventDotsChartPlot: React.FC<EventDotsChartProps> = ({
  bucket, minTime, maxTime, showVlines = true, autoFollow = false, onZoomRangeChange, onTimeClick, onMarkedDotClick, leftGutter, onGaClick,
  showCurrentValueBand = false,
  markedKeys, markedDots, markColorIndices, collapseKey, locked, onToggleLock, onFoldPeers, foldSync,
  groupBy = 'none', onGroupByChange, embedded = false, sectionSep = false,
  mode = 'events',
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
    if (opts?.exclusive) {
      setCollapsed(false);
      if (collapseKey) writeChartCollapsed(collapseKey, false);
      onFoldPeers?.(true);
      return;
    }
    const next = !collapsed;
    setCollapsed(next);
    if (collapseKey) writeChartCollapsed(collapseKey, next);
    if (opts?.all) onFoldPeers?.(next);
  };
  const containerRef = useRef<HTMLDivElement>(null);
  const plotRef = useRef<uPlot | null>(null);
  const detachPointerRef = useRef<(() => void) | null>(null);
  const [width, setWidth] = useState(800);
  const themeTick = useThemeTick();
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const hoverIdxRef = useRef<number | null>(null);
  const [hotSeriesIdx, setHotSeriesIdx] = useState(-1);
  const hotSeriesIdxRef = useRef(-1);
  const [hoverTime, setHoverTime] = useState<ChartHoverTime | null>(null);
  const legendHoverIdxRef = useRef(-1);
  const [pinnedAddresses, setPinnedAddresses] = useState<string[]>(() => listLegendPinned());
  const pinnedAddressesRef = useRef<string[]>(pinnedAddresses);
  const pointerOverRef = useRef(false);
  const targetColors = useTargetColors();
  const series = bucket.series;
  const seriesAddresses = useMemo(() => series.map(s => s.address), [series]);
  const colorMap = useMemo(
    () => allocateChartSeriesColors(seriesAddresses, targetColors),
    [seriesAddresses, targetColors],
  );
  const colorOf = useMemo(
    () => (address: string) => colorMap[address] ?? '#3b82f6',
    [colorMap],
  );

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
  // eslint-disable-next-line react-hooks/refs
  realRef.current = series.map(s => s.real);
  // eslint-disable-next-line react-hooks/refs
  keysRef.current = series.map(s => s.keys);
  // eslint-disable-next-line react-hooks/refs
  labelsRef.current = series.map(s => s.labels ?? []);
  // eslint-disable-next-line react-hooks/refs
  sceneLearnRef.current = series.map(s => s.sceneLearn ?? []);
  // eslint-disable-next-line react-hooks/refs
  modeRef.current = mode;
  // eslint-disable-next-line react-hooks/refs
  addressesRefForMarks.current = series.map(s => s.address);
  // eslint-disable-next-line react-hooks/refs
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
  // eslint-disable-next-line react-hooks/refs
  markedKeySetRef.current = markOverlay.markedKeySet;
  // eslint-disable-next-line react-hooks/refs
  markTimesByAddrRef.current = markOverlay.markTimesByAddr;
  // eslint-disable-next-line react-hooks/refs
  hideNormalDotRef.current = markOverlay.hide;
  const markedDotsRef = useRef(markedDots ?? []);
  // eslint-disable-next-line react-hooks/refs
  markedDotsRef.current = markedDots ?? [];
  const markColorIndicesRef = useRef(markColorIndices);
  // eslint-disable-next-line react-hooks/refs
  markColorIndicesRef.current = markColorIndices;
  const addressToSeriesIdx = useMemo(() => {
    const m = new Map<string, number>();
    bucket.series.forEach((s, i) => m.set(s.address, i));
    return m;
  }, [bucket.series]);
  const addressToSeriesIdxRef = useRef(addressToSeriesIdx);
  // eslint-disable-next-line react-hooks/refs
  addressToSeriesIdxRef.current = addressToSeriesIdx;
  const colorOfRef = useRef(colorOf);
  // eslint-disable-next-line react-hooks/refs
  colorOfRef.current = colorOf;
  // Series list for hover-lane → legend highlight (stable draw plugin reads length via u.data).
  const seriesCountRef = useRef(bucket.series.length);
  // eslint-disable-next-line react-hooks/refs
  seriesCountRef.current = bucket.series.length;

  const clearGaHighlight = () => {
    legendHoverIdxRef.current = -1;
    if (hotSeriesIdxRef.current !== -1) {
      hotSeriesIdxRef.current = -1;
      setHotSeriesIdx(-1);
    }
    plotRef.current?.redraw();
  };

  const setLegendRowHover = (sIdx: number, hovering: boolean) => {
    if (!pointerOverRef.current && hovering) return;
    const next = hovering ? sIdx : -1;
    legendHoverIdxRef.current = next;
    if (hotSeriesIdxRef.current !== next) {
      hotSeriesIdxRef.current = next;
      setHotSeriesIdx(next);
    }
    plotRef.current?.redraw();
  };

  const toggleLegendPin = (sIdx: number) => {
    const addr = bucket.series[sIdx]?.address;
    if (!addr) return;
    toggleLegendPinned(addr);
    const next = listLegendPinned();
    pinnedAddressesRef.current = next;
    setPinnedAddresses(next);
  };

  // Re-bind when expanding: the plot root unmounts while folded.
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

  const { timestamps } = bucket;
  // Memoized so a render without new telegrams — the right edge moving on
  // with the clock — hands uPlot no new data.
  const data: uPlot.AlignedData = useMemo(
    () => [timestamps.map(t => t / 1000), ...series.map(s => s.data)],
    [timestamps, series],
  );

  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
  // With both ends given, the x-range is the caller's; otherwise uPlot fits it to the data.
  const fixedRange = minTime != null && maxTime != null;
  // Shared with the other charts on screen so all time axes line up.
  const LEFT_GUTTER = leftGutter ?? labelGutterWidth(bucket.series);

  // The rows share the plot area evenly, in the draw plugin below as in the
  // legend left of it and the current-value band right of it.
  const plotHeight = Math.max(MIN_PLOT_HEIGHT, series.length * ROW_SLOT);
  const chartHeight = PLOT_TOP + plotHeight + X_AXIS_SIZE;

  // minTime/maxTime are left out: they are applied with setScale below, so a
  // right edge that follows the clock does not rebuild the chart every second.
  const structureKey = [
    width, themeTick, showVlines, LEFT_GUTTER, multiDay, fixedRange, mode,
    series.map(s => s.name).join('|'),
  ].join('§');

  const writeLegend = (u: uPlot) => {
    const hovering = !isRightSideHoverActive() && (u.cursor.left ?? -1) >= 0;
    const overThisCard = pointerOverRef.current;
    const nextPill = overThisCard && hovering ? hoverTimeFromCursor(u) : null;
    setHoverTime(prev => (sameHoverTime(prev, nextPill) ? prev : nextPill));
    // The telegram preceding the hovered time, not the nearest one: uPlot's
    // own cursor.idx can round up to a telegram that came after it.
    const idx = hovering ? floorDataIdx(u.data[0] as number[], u.posToVal(u.cursor.left!, 'x')) : null;
    if (hoverIdxRef.current !== idx) {
      hoverIdxRef.current = idx;
      setHoverIdx(idx);
    }
    if (!overThisCard) {
      if (hotSeriesIdxRef.current !== -1 || legendHoverIdxRef.current >= 0) clearGaHighlight();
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
    if (hotSeriesIdxRef.current !== hot) {
      hotSeriesIdxRef.current = hot;
      setHotSeriesIdx(hot);
      plotRef.current?.redraw();
    }
  };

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
  const latestRef = useRef({ onTimeClick, onMarkedDotClick, onZoomRangeChange, writeLegend, pickDot });
  // eslint-disable-next-line react-hooks/refs
  latestRef.current = { onTimeClick, onMarkedDotClick, onZoomRangeChange, writeLegend, pickDot };

  // While the pointer is in any chart's current-value band, the legend shows
  // the current values; redraw it when that changes.
  const setRightBandHovering = useRightSideHover(() => {
    if (plotRef.current) latestRef.current.writeLegend(plotRef.current);
  });

  const options: uPlot.Options = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const gridStroke = style.getPropertyValue('--border-subtle').trim();
    const axisStroke = style.getPropertyValue('--text-dim').trim();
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
          const legendHot = legendHoverIdxRef.current >= 0
            ? legendHoverIdxRef.current
            : hotSeriesIdxRef.current;
          // eslint-disable-next-line react-hooks/refs -- the draw hook runs after render and reads the latest colours
          const colorFor = colorOfRef.current;

          for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
            const yMid = top + sIdx * rowSlot + rowSlot / 2;
            const yTop = top + sIdx * rowSlot;
            const color = colorFor(series[sIdx]?.address ?? String(sIdx));

            // Baseline for the row, so an empty stretch still reads as "this GA's lane".
            ctx.strokeStyle = gridStroke;
            ctx.lineWidth = px;
            ctx.beginPath();
            ctx.moveTo(left, yMid);
            ctx.lineTo(left + width, yMid);
            ctx.stroke();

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
              if (scenesMode) {
                const learn = rowLearn?.[i] === true;
                const ring = learn ? sceneStore : sceneRecall;
                const r = (legendHot === sIdx ? 9 : 8) * px;
                ctx.beginPath();
                ctx.arc(x, yMid, r, 0, Math.PI * 2);
                ctx.fillStyle = dotOutline;
                ctx.fill();
                ctx.lineWidth = 1.75 * px;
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
                ctx.arc(x, yMid, (legendHot === sIdx ? 3 : 2.5) * px, 0, Math.PI * 2);
                ctx.fillStyle = color;
                ctx.fill();
                ctx.lineWidth = px;
                ctx.strokeStyle = dotOutline;
                ctx.stroke();
              }
            }
            if (!showVlines) {
              ctx.lineWidth = px;
              ctx.strokeStyle = 'rgba(255,255,255,0.35)';
              for (const x of thinPlotVlineXs(rowEventXs, left, left + width, VLINE_MIN_GAP_CSS * px)) {
                ctx.beginPath();
                ctx.moveTo(x, yTop + 2 * px);
                ctx.lineTo(x, yTop + rowSlot - 2 * px);
                ctx.stroke();
              }
            }
          }

          ctx.globalAlpha = 1;
          if (showVlines && eventXs.length > 0) {
            ctx.lineWidth = px;
            ctx.strokeStyle = 'rgba(255,255,255,0.22)';
            for (const x of thinPlotVlineXs(eventXs, left, left + width, VLINE_MIN_GAP_CSS * px)) {
              ctx.beginPath();
              ctx.moveTo(x, top);
              ctx.lineTo(x, top + height);
              ctx.stroke();
            }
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

          ctx.restore();
        }]
      }
    });

    return {
      width,
      height: chartHeight,
      padding: [PLOT_TOP, RIGHT_VALUE_BAND, 0, 0],
      // The legend left of the rows shows the values; uPlot's own would show
      // the nearest telegram's instead of the preceding one's.
      legend: { show: false },
      cursor: {
        sync: { key: uPlot.sync(chartCursorSyncKey(mode === 'scenes' ? 'scenes' : 'events')).key },
        drag: { x: true, y: false, setScale: false }
      },
      hooks: {
        setCursor: [(u) => latestRef.current.writeLegend(u)],
        setSelect: [
          (u) => {
            const range = selectedTimeRange(u);
            if (range) latestRef.current.onZoomRangeChange?.(range);
          }
        ],
      },
      plugins: [eventsPlugin()],
      scales: {
        x: {
          time: true,
          // A fixed range must survive new data, which would otherwise re-fit it.
          auto: !fixedRange,
          min: minTime ? minTime / 1000 : undefined,
          max: maxTime ? maxTime / 1000 : undefined,
        },
        y: { auto: false, range: [0, 1] }
      },
      axes: [
        {
          space: multiDay ? 95 : 55,
          size: X_AXIS_SIZE,
          stroke: axisStroke,
          grid: { stroke: gridStroke },
          values: (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDay))
        },
        {
          show: true,
          stroke: axisStroke,
          grid: { stroke: gridStroke },
          size: LEFT_GUTTER,
          values: () => []
        }
      ],
      series: [
        {
          value: (_u, v) => v == null ? '-' : formatFullTime(v * 1000, multiDay)
        },
        ...series.map((s) => ({
          label: s.name,
          show: false,
        }))
      ]
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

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
      onResetZoom: () => latestRef.current.onZoomRangeChange?.(null),
      onRightBandHover: setRightBandHovering,
    });
  };
  const handleDelete = () => {
    detachPointerRef.current?.();
    detachPointerRef.current = null;
    plotRef.current = null;
  };

  // Apply the caller's x-range after uPlot has the latest data. Layout effect
  // so FF-to-now lands before paint; `data` in the deps covers setData resets.
  // Clock/now ticks only change minTime/maxTime — series data stay put (same
  // robustness as TimelineChart / MixedChart hold-to-edge).
  useLayoutEffect(() => {
    const live = getChartLive();
    const minMs = live?.[0] ?? minTime;
    const maxMs = live?.[1] ?? maxTime;
    if (minMs == null || maxMs == null) return;
    plotRef.current?.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
  }, [minTime, maxTime, data]);

  useLayoutEffect(() => subscribeChartScale((minMs, maxMs) => {
    plotRef.current?.setScale('x', { min: minMs / 1000, max: maxMs / 1000 });
  }), []);

  // Focus swatch colours / marks are read from refs in the draw plugin —
  // redraw when they change so paint updates without rebuilding the chart.
  useEffect(() => {
    plotRef.current?.redraw();
  }, [targetColors, markedKeys, markedDots, markColorIndices]);

  const body = (
        <>
      <ChartHoverTimeStrip hover={hoverTime} />
      <div style={{ position: 'relative', width: '100%' }}>
        {/* Legend left of the rows. It ignores the mouse, except for the GA names (#521). */}
        <div style={{
          position: 'absolute',
          left: '8px',
          top: `${PLOT_TOP}px`,
          width: `${LEFT_GUTTER - 16}px`,
          height: `${plotHeight}px`,
          display: 'flex',
          flexDirection: 'column',
          pointerEvents: 'none',
          zIndex: 10,
        }}>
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
                color={colorOf(s.address)}
                focusColored={!!targetColors[s.address]}
                highlighted={sIdx === hotSeriesIdx}
                selected={pinnedAddresses.includes(s.address)}
                onHoverChange={(hovering) => setLegendRowHover(sIdx, hovering)}
                onSelectToggle={() => toggleLegendPin(sIdx)}
                value={<ChartBusValue value={view} dpt={s.dpt} />}
                onGaClick={onGaClick}
                style={{ flex: 1, minHeight: 0, borderRadius: 4, transition: 'background 0.1s' }}
              />
            );
          })}
        </div>
        {/* Each row's latest value, in the band right of the plot. */}
        {showCurrentValueBand && (
          <div style={{
            position: 'absolute',
            left: `calc(100% - ${RIGHT_VALUE_BAND - 14}px)`,
            top: `${PLOT_TOP}px`,
            width: `${RIGHT_VALUE_BAND - 22}px`,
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
        <div ref={containerRef} data-chart-root style={{ width: '100%', overflow: 'visible' }}>
           {/* key=series list: uplot-react recreates on options change using a
               stale data ref when series count grows in the same commit — leaving
               a blank plot until the next setData. Remount with matching refs. */}
           <UplotReact key={seriesAddresses.join('|')} options={options} data={data} resetScales={autoFollow} onCreate={handleCreate} onDelete={handleDelete} />
        </div>
        {/* Right edge of the plot; the current-value band lies beyond it. */}
        <div style={{ position: 'absolute', top: 0, bottom: 0, right: RIGHT_VALUE_BAND, width: 1, background: 'var(--border-subtle)', pointerEvents: 'none' }} />
      </div>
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
          setHoverTime(null);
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
      style={{ marginBottom: collapsed ? '0.35rem' : '0.5rem', background: 'var(--bg-inset)', border: '1px solid var(--border-color)', overflow: 'visible' }}
      onMouseEnter={() => { pointerOverRef.current = true; }}
      onMouseLeave={() => {
        pointerOverRef.current = false;
        clearGaHighlight();
        setHoverTime(null);
      }}
    >
      <ChartCollapseHeader
        title={mode === 'scenes' ? 'Scenes' : 'Events (unchartable values)'}
        collapsed={collapsed}
        onToggle={toggleCollapsed}
        trailing={(onGroupByChange || onToggleLock) ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            {onGroupByChange && <ChartGroupSelect value={groupBy} onChange={onGroupByChange} />}
            {onToggleLock && <ChartLockButton locked={!!locked} onToggle={onToggleLock} />}
          </div>
        ) : undefined}
      />
      {!collapsed && body}
    </div>
  );
};
