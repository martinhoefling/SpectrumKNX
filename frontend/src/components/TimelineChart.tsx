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
import { ChartBusValue } from './ChartBusValue';
import { useChartSections } from '../hooks/useChartSections';
import type { ChartGroupBy, ChartGroupIndex } from '../utils/chartGrouping';
import type { GroupFoldOpts } from './ChartSectionLabel';
import {
  ChartHoverTimeStrip,
  hoverTimeFromCursor,
  sameHoverTime,
  type ChartHoverTime,
} from './ChartHoverTimePill';
import { allocateChartSeriesColors, seriesColorWash } from '../utils/seriesColors';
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
import { formatBusValueForDpt } from '../utils/dptValues';
import type { ChartValueView } from '../hooks/useChartData';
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
  /** Click on a telegram dot or on the time ruler below the plot: navigate to
   * the telegram list around this timestamp (#308). */
  onTimeClick?: (ms: number) => void;
  /** Click on a mark dot: jump to that telegram. */
  onMarkedDotClick?: (dot: MarkedDotSpec) => void;
  /** Left gutter shared with the other charts on screen, so all time axes
   * start at the same column. Defaults to this chart's own label gutter. */
  leftGutter?: number;
  /** Click on a GA name in the legend: show that GA's telegrams in the list (#521). */
  onGaClick?: (address: string, jump?: boolean) => void;
  /** Show each row's current state in the band right of the plot. On while
   * the view follows live data. */
  showCurrentValueBand?: boolean;
  /** Rail-marked telegram keys — always shown as larger mark-coloured dots. */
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
}

/** CSS height of one legend row (GA name + value). Bars and h-grid use this pitch. */
const ROW_HEIGHT = 40;
const ROW_GAP = 4;
/** Vertical pitch of one bar lane (= legend row height + gap). */
const ROW_PITCH = ROW_HEIGHT + ROW_GAP;
const PLOT_TOP = 10;
/** Height of the time axis below the plot (tick + single-line label). */
const X_AXIS_SIZE = 30;

export const TimelineChart: React.FC<TimelineChartProps> = (props) => {
  const {
    bucket, groupBy = 'none', groupIndex, embedded, collapseKey,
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
            collapseKey={undefined}
          />
        )}
      />
    );
  }
  return <TimelineChartPlot {...props} />;
};

const TimelineChartPlot: React.FC<TimelineChartProps> = ({
  bucket, minTime, maxTime, showDots, showVlines = true, autoFollow = false, onZoomRangeChange, onTimeClick, onMarkedDotClick,
  leftGutter, onGaClick, showCurrentValueBand = false,
  markedKeys, markedDots, markColorIndices, collapseKey, locked, onToggleLock, onFoldPeers, foldSync,
  groupBy = 'none', onGroupByChange, embedded = false, sectionSep = false,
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
  const legendHoverIdxRef = useRef(-1);
  const [pinnedAddresses, setPinnedAddresses] = useState<string[]>(() => listLegendPinned());
  const pinnedAddressesRef = useRef<string[]>(pinnedAddresses);
  const [hoverTime, setHoverTime] = useState<ChartHoverTime | null>(null);
  const pointerOverRef = useRef(false);
  const targetColors = useTargetColors();
  const seriesAddresses = useMemo(() => bucket.series.map(s => s.address), [bucket.series]);
  const colorMap = useMemo(
    () => allocateChartSeriesColors(seriesAddresses, targetColors),
    [seriesAddresses, targetColors],
  );
  const colorOf = useMemo(
    () => (address: string) => colorMap[address] ?? '#3b82f6',
    [colorMap],
  );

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
  // eslint-disable-next-line react-hooks/refs
  realRef.current = bucket.series.map(s => s.real);
  // eslint-disable-next-line react-hooks/refs
  keysRef.current = bucket.series.map(s => s.keys);
  // eslint-disable-next-line react-hooks/refs
  addressesRefForMarks.current = bucket.series.map(s => s.address);
  // eslint-disable-next-line react-hooks/refs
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
  // Bus views + DPT for on-bar labels (same words as BusValueText decoded).
  const viewsRef = useRef<(ChartValueView | null)[][]>([]);
  // eslint-disable-next-line react-hooks/refs
  viewsRef.current = bucket.series.map(s => s.views);
  const dptRef = useRef<(string | undefined)[]>([]);
  // eslint-disable-next-line react-hooks/refs
  dptRef.current = bucket.series.map(s => s.dpt);
  const bitWidthRef = useRef<(1 | 2)[]>([]);
  // eslint-disable-next-line react-hooks/refs
  bitWidthRef.current = bucket.series.map(s => s.bitWidth === 2 ? 2 : 1);
  const colorOfRef = useRef(colorOf);
  // eslint-disable-next-line react-hooks/refs
  colorOfRef.current = colorOf;
  const addressesRef = useRef(seriesAddresses);
  // eslint-disable-next-line react-hooks/refs
  addressesRef.current = seriesAddresses;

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

  const { timestamps, series } = bucket;
  // Memoized so a render without new telegrams — the right edge moving on
  // with the clock — hands uPlot no new data.
  const data: uPlot.AlignedData = useMemo(
    () => [timestamps.map(t => t / 1000), ...series.map(s => s.data)],
    [timestamps, series],
  );

  // Show a date alongside times once the visible range crosses midnight (#281).
  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
  // With both ends given, the x-range is the caller's; otherwise uPlot fits it to the data.
  const fixedRange = minTime != null && maxTime != null;
  // Shared with the other charts on screen so all time axes line up.
  const LEFT_GUTTER = leftGutter ?? labelGutterWidth(bucket.series);

  // The plot area holds exactly the rows, so the legend left of it and the
  // current-value band right of it line up with them.
  const rowsHeight = series.length * ROW_PITCH;
  const chartHeight = PLOT_TOP + rowsHeight + X_AXIS_SIZE;

  // Rebuild `options` only on structural changes (size, theme, series identity),
  // never on data — so a new telegram updates the chart via setData rather than
  // recreating it, keeping the cursor/hover alive (#207). The draw plugin below
  // therefore reads timestamps/values from `u.data`, not from this closure.
  // minTime/maxTime are left out for the same reason: they are applied with
  // setScale below, so a right edge that follows the clock does not rebuild
  // the chart every second.
  const structureKey = [
    width, themeTick, showDots, showVlines, LEFT_GUTTER, multiDay, fixedRange,
    series.map(s => s.name).join('|'),
  ].join('§');

  // Hover column for BusValueText (null = latest / not hovering the plot).
  const clearGaHighlight = () => {
    legendHoverIdxRef.current = -1;
    if (hotSeriesIdxRef.current !== -1) {
      hotSeriesIdxRef.current = -1;
      setHotSeriesIdx(-1);
    }
  };

  const setLegendRowHover = (sIdx: number, hovering: boolean) => {
    if (!pointerOverRef.current && hovering) return;
    const next = hovering ? sIdx : -1;
    legendHoverIdxRef.current = next;
    if (hotSeriesIdxRef.current !== next) {
      hotSeriesIdxRef.current = next;
      setHotSeriesIdx(next);
    }
  };

  const toggleLegendPin = (sIdx: number) => {
    const addr = series[sIdx]?.address;
    if (!addr) return;
    toggleLegendPinned(addr);
    const next = listLegendPinned();
    pinnedAddressesRef.current = next;
    setPinnedAddresses(next);
  };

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
      clearGaHighlight();
      return;
    }
    // Legend-row hover owns the wash; plot cursor fills it otherwise.
    if (legendHoverIdxRef.current >= 0) return;
    let hot = -1;
    if (hovering) {
      const y = u.cursor.top ?? -1;
      if (y >= 0) {
        const row = Math.floor(y / ROW_PITCH);
        if (row >= 0 && row < series.length) hot = row;
      }
    }
    if (hotSeriesIdxRef.current !== hot) {
      hotSeriesIdxRef.current = hot;
      setHotSeriesIdx(hot);
    }
  };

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
      return sIdx * ROW_PITCH + ROW_GAP + ROW_HEIGHT / 2;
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
          const rowHeight = ROW_HEIGHT * px;
          const rowPitch = ROW_PITCH * px;

          // Horizontal guides: one lane per legend row (GA + value height).
          ctx.strokeStyle = gridStroke;
          ctx.lineWidth = px;
          for (let i = 0; i <= seriesCount; i++) {
            const y = top + i * rowPitch;
            ctx.beginPath();
            ctx.moveTo(left, y);
            ctx.lineTo(left + width, y);
            ctx.stroke();
          }

          // Shared timestamps + forward-fill would otherwise paint a new rect at
          // every column on every row, leaving hairline seams that look like
          // full-chart event lines. Coalesce consecutive equal values first.
          const eventXs: number[] = [];

          for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
            const yData = u.data[sIdx + 1];
            const yTop = top + (sIdx * ROW_PITCH + ROW_GAP) * px;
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
            // Bar-local ticks when full-height guides are off (also density-thinned).
            if (!showVlines) {
              ctx.lineWidth = px;
              ctx.strokeStyle = 'rgba(255,255,255,0.45)';
              for (const x of thinPlotVlineXs(rowEventXs, left, left + width, VLINE_MIN_GAP_CSS * px)) {
                ctx.beginPath();
                ctx.moveTo(x, yTop);
                ctx.lineTo(x, yTop + rowHeight);
                ctx.stroke();
              }
            }
          }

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

          // Rail marks: always a larger mark-coloured dot (Dots on/off irrelevant).
          drawMarkedDotsFromSpecs(
            u,
            markedDotsRef.current,
            addressToSeriesIdxRef.current,
            markColorIndicesRef.current,
            {
              yForSeries: sIdx => {
                const yTop = top + (sIdx * ROW_PITCH + ROW_GAP) * px;
                return yTop + rowHeight / 2;
              },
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
        sync: { key: uPlot.sync(chartCursorSyncKey('binary')).key },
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
      plugins: [timelinePlugin()],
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
          // Wider tick spacing for the longer "MM-DD HH:mm" labels so the ruler
          // stays readable instead of overlapping when zoomed out (#314).
          space: multiDay ? 95 : 55,
          size: X_AXIS_SIZE,
          stroke: axisStroke,
          grid: { stroke: gridStroke },
          values: (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDay))
        },
        {
          show: true,
          stroke: axisStroke,
          // Default y splits ignore bar lanes; h-lines are drawn in the plugin.
          grid: { show: false },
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
      pickMarkedDot: (x, y) => pickMarkedDot(
        u, x, y, markedDotsRef.current, addressToSeriesIdxRef.current,
        { yCssForSeries: sIdx => sIdx * ROW_PITCH + ROW_GAP + ROW_HEIGHT / 2 },
      ),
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
  // Bars fill to the plot's physical right edge in the draw plugin, so a
  // clock-driven maxTime follows live now without rewriting series data.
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

  // Legend / Focus colours / marks are read from refs in the draw plugin —
  // redraw when they change so paint updates without rebuilding the chart.
  useEffect(() => {
    plotRef.current?.redraw();
  }, [colorMap, markedKeys, markedDots, markColorIndices]);

  const body = (
        <>
      <ChartHoverTimeStrip hover={hoverTime} />
      <div style={{ position: 'relative', width: '100%' }}>
        {/* Legend left of the rows. It ignores the mouse, except for the GA names (#521). */}
        <div style={{
          position: 'absolute',
          left: '8px',
          top: `${PLOT_TOP + ROW_GAP}px`,
          width: `${LEFT_GUTTER - 16}px`,
          height: `${rowsHeight}px`,
          display: 'flex',
          flexDirection: 'column',
          pointerEvents: 'none',
          zIndex: 10,
        }}>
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
                color={colorOf(s.address)}
                focusColored={!!targetColors[s.address]}
                highlighted={sIdx === hotSeriesIdx}
                selected={pinnedAddresses.includes(s.address)}
                onHoverChange={(hovering) => setLegendRowHover(sIdx, hovering)}
                onSelectToggle={() => toggleLegendPin(sIdx)}
                value={<ChartBusValue value={view} dpt={s.dpt} />}
                onGaClick={onGaClick}
                style={{ height: ROW_HEIGHT, marginBottom: ROW_GAP, flexShrink: 0, boxSizing: 'border-box', borderRadius: 4, transition: 'background 0.1s' }}
              />
            );
          })}
        </div>
        {/* Each row's current state, in the band right of the plot. */}
        {showCurrentValueBand && (
          <div style={{
            position: 'absolute',
            left: `calc(100% - ${RIGHT_VALUE_BAND - 14}px)`,
            top: `${PLOT_TOP + ROW_GAP}px`,
            width: `${RIGHT_VALUE_BAND - 22}px`,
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
              const color = colorOf(s.address);
              if (bitWidth === 2 && known && lastVal != null) {
                const controlOn = (lastVal & 2) !== 0;
                const valueOn = (lastVal & 1) !== 0;
                return (
                  <div
                    key={s.address}
                    style={{
                      height: `${ROW_HEIGHT}px`,
                      marginBottom: `${ROW_GAP}px`,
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
                    height: `${ROW_HEIGHT}px`,
                    marginBottom: `${ROW_GAP}px`,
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
        <div ref={containerRef} data-chart-root style={{ width: '100%', overflow: 'visible' }}>
           {/* Re-fit to new data only while not zoomed (#340): keeps a new telegram
               visible instead of dropping off a frozen scale. When the user has
               zoomed, autoFollow is false so the range is preserved (#281).
               key=series list: uplot-react recreates on options change using a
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
        title="Binary States Timeline"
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
