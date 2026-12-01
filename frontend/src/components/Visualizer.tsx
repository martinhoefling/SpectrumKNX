/* eslint-disable react-hooks/refs -- the brush reads the latest buffer edge during render */
import React, { useCallback, useDeferredValue, useEffect, useLayoutEffect, useRef, useState, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { Check, Link2 } from 'lucide-react';
import type { Telegram } from '../hooks/useWebSocket';
import { useChartData } from '../hooks/useChartData';
import { useThrottledValue } from '../hooks/useThrottledValue';
import { ChartGroupSelect } from './ChartGroupSelect';
import { MixedChart } from './MixedChart';
import { TimelineChart } from './TimelineChart';
import { EventDotsChart } from './EventDotsChart';
import type { LegendListActions } from './legendListActions';
import { TimeBrush } from './TimeBrush';
import { getPref, setPref } from '../utils/prefs';
import { expandDegenerateRange, telegramTimeSpan } from '../utils/timeRange';
import { telegramTimeMs } from '../utils/telegramTime';
import {
  MAX_CHART_COLUMNS,
  chartPaceMs,
  stableChartMatrix,
  type ChartMatrixHold,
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
import { fitShareInsets, sharedLeftGutter } from '../utils/chartGutter';
import { CLICK_SLOP, RIGHT_VALUE_BAND } from '../utils/chartPointer';
import { useHeaderActionsSlot } from './HeaderActionsSlot';
import { ExportIcon } from './ExportIcon';
import { DateTimeInline } from './TelegramWhenJump';
import { markedDotsFromTelegrams, type MarkedDotSpec } from '../utils/chartMarkedDots';
import { anchorKey } from '../utils/anchorKey';
import type { MarkColorIndexMap } from '../utils/markColors';
import type { FilterOptions } from '../types/filters';
import type { BuildingData } from './BuildingOverlay';
import { textToneVars, type TextTone } from '../utils/chartChrome';
import { buildChartShareUrl, type ChartShareFrame, type LegendPlace } from '../utils/viewUrl';
import { allocateChartSeriesColors } from '../utils/seriesColors';
import { MARK_COLOR_PALETTE } from '../utils/markColors';
import { useTargetColors } from '../utils/targetColors';
import { hiddenAddressesInChart } from '../utils/legendVisibility';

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

function paletteIndex(color: string | undefined): number {
  const idx = (MARK_COLOR_PALETTE as readonly string[]).indexOf(color ?? '');
  return idx < 0 ? 0 : idx;
}

/** Line and bar colours from a share link. Undefined keeps each series' own colour. */
function shareStrokeColors(
  plot: string[],
  frame?: ChartShareFrame,
): Record<string, string> | undefined {
  if (!frame) return undefined;
  if (frame.tint != null) {
    const color = MARK_COLOR_PALETTE[frame.tint];
    if (!color) return undefined;
    return Object.fromEntries(plot.map(address => [address, color]));
  }
  if (!frame.colors || frame.colors.length !== plot.length) return undefined;
  const out: Record<string, string> = {};
  for (let i = 0; i < plot.length; i++) {
    const color = MARK_COLOR_PALETTE[frame.colors[i]!];
    if (!color) return undefined;
    out[plot[i]!] = color;
  }
  return out;
}

const LEGEND_PLACES: { id: LegendPlace; label: string }[] = [
  { id: 'left', label: 'Legend left of the chart' },
  { id: 'right', label: 'Legend right of the chart' },
  { id: 'in-left', label: 'Legend left inside the chart' },
  { id: 'in-right', label: 'Legend right inside the chart' },
  { id: 'over-left', label: 'Legend over the left' },
  { id: 'over-right', label: 'Legend over the right' },
];

/**
 * Bottom edge of the lowest time axis, in viewport px.
 * The y-axis is the tall gutter; the time axis is the short full-width band.
 * Null when the plot is folded away and that band is not in the DOM.
 */
function timeAxisBottom(host: HTMLElement): number | null {
  let best: number | null = null;
  for (const node of host.querySelectorAll<HTMLElement>('.u-axis')) {
    const r = node.getBoundingClientRect();
    if (r.width < 80 || r.height < 8 || r.height > 48) continue;
    if (best == null || r.bottom > best) best = r.bottom;
  }
  return best;
}

/**
 * Pin the share control to the time axis's bottom edge, or hide it when the
 * plot is collapsed. `pending` means the plot is open but uPlot is rebuilding
 * (a GA was added or removed) and the axis is not measurable yet.
 */
function placeShareButton(el: HTMLElement): 'placed' | 'pending' | 'hidden' {
  const host = el.parentElement;
  if (!host) return 'hidden';
  const axisBottom = timeAxisBottom(host);
  if (axisBottom == null) {
    if (host.querySelector('[data-chart-root]') == null) {
      el.style.display = 'none';
      return 'hidden';
    }
    if (host.querySelector('.u-axis') == null) return 'pending';
    if (!el.style.bottom) el.style.bottom = '4px';
    el.style.display = '';
    return 'placed';
  }
  const hostBottom = host.getBoundingClientRect().bottom;
  el.style.bottom = `${Math.round(hostBottom - axisBottom)}px`;
  el.style.display = '';
  return 'placed';
}

/** Keep measuring until the rebuilt time axis is in the layout. Never hide a plot that is still open. */
function bindShareButton(el: HTMLElement): () => void {
  let raf = 0;
  let attempt = 0;
  const stopRaf = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
  };
  const place = () => {
    stopRaf();
    attempt = 0;
    const step = () => {
      raf = 0;
      const result = placeShareButton(el);
      if (result !== 'pending') return;
      attempt += 1;
      if (attempt >= 8) {
        if (!el.style.bottom) el.style.bottom = '4px';
        el.style.display = '';
        return;
      }
      raf = requestAnimationFrame(step);
    };
    step();
  };
  place();
  const host = el.parentElement;
  const ro = new ResizeObserver(() => place());
  if (host) ro.observe(host);
  const mo = new MutationObserver(records => {
    for (const rec of records) {
      const nodes = [...rec.addedNodes, ...rec.removedNodes];
      const axisChanged = nodes.some(n =>
        n instanceof Element && (
          n.matches('.u-axis, .uplot, [data-chart-root]')
          || n.querySelector('.u-axis, .uplot') != null
        ),
      );
      if (axisChanged) {
        place();
        return;
      }
    }
  });
  if (host) mo.observe(host, { childList: true, subtree: true });
  return () => {
    stopRaf();
    ro.disconnect();
    mo.disconnect();
  };
}

function ChartShareButton({
  hrefFor,
  watchKey,
}: {
  hrefFor: (place: LegendPlace, tint: number | null) => string;
  /** Chart GA list. A change rebuilds the plot; the control has to be placed again. */
  watchKey: string;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [place, setPlace] = useState<LegendPlace>('left');
  const [tint, setTint] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    return bindShareButton(el);
  }, [watchKey]);
  const copy = (nextPlace: LegendPlace, nextTint: number | null) => {
    const href = hrefFor(nextPlace, nextTint);
    navigator.clipboard.writeText(href).then(() => {
      setCopied(true);
      setOpen(false);
      window.setTimeout(() => setCopied(false), 2000);
    }).catch(() => {
      window.prompt('Copy this link:', href);
    });
  };
  return (
    <div
      ref={rootRef}
      className="chart-share"
      style={{ position: 'absolute', right: 8, zIndex: 12 }}
      onMouseDown={e => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label={copied ? 'Link copied' : 'Share this chart'}
        aria-expanded={open}
        title={copied ? 'Link copied' : 'Share this chart'}
        onClick={e => {
          e.stopPropagation();
          e.preventDefault();
          setOpen(v => !v);
        }}
        style={{
          width: 22,
          height: 22,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 0,
          border: '1px solid var(--border-color)',
          borderRadius: 4,
          background: 'var(--bg-inset)',
          color: copied ? 'var(--success)' : 'var(--text-dim)',
          cursor: 'pointer',
        }}
      >
        {copied ? <Check size={14} /> : <Link2 size={14} />}
      </button>
      {open && (
        <div
          role="menu"
          style={{
            position: 'absolute',
            right: 0,
            bottom: 26,
            minWidth: 220,
            display: 'flex',
            flexDirection: 'column',
            padding: 4,
            background: 'var(--bg-inset)',
            border: '1px solid var(--border-color)',
            borderRadius: 6,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
          }}
        >
          {LEGEND_PLACES.map(item => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              onClick={e => {
                e.stopPropagation();
                setPlace(item.id);
                copy(item.id, tint);
              }}
              style={{
                textAlign: 'left',
                padding: '0.35rem 0.5rem',
                border: 'none',
                borderRadius: 4,
                background: place === item.id ? 'var(--bg-hover, rgba(127,127,127,0.16))' : 'transparent',
                color: 'var(--text)',
                fontSize: '0.75rem',
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          ))}
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, padding: '0.35rem 0.4rem 0.15rem' }}>
            <button
              type="button"
              title="Each series keeps its colour. Legend dots stay plain."
              aria-pressed={tint == null}
              onClick={e => {
                e.stopPropagation();
                setTint(null);
                copy(place, null);
              }}
              style={{
                border: tint == null ? '1px solid var(--text)' : '1px solid var(--border-color)',
                borderRadius: 4,
                background: 'transparent',
                color: 'var(--text-dim)',
                fontSize: '0.68rem',
                padding: '0.15rem 0.35rem',
                cursor: 'pointer',
              }}
            >
              Series
            </button>
            {MARK_COLOR_PALETTE.map((color, index) => (
              <button
                key={color}
                type="button"
                title="This colour for the chart. Legend dots stay plain."
                aria-pressed={tint === index}
                onClick={e => {
                  e.stopPropagation();
                  setTint(index);
                  copy(place, index);
                }}
                style={{
                  width: 14,
                  height: 14,
                  padding: 0,
                  borderRadius: '50%',
                  border: tint === index ? '2px solid var(--text)' : '1px solid var(--border-color)',
                  background: color,
                  cursor: 'pointer',
                }}
              />
            ))}
          </div>
        </div>
      )}
    </div>
  );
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
  /** Chart-area-only rendering for iframe/dashboard embedding (#150). */
  embed?: boolean;
  /** One shared chart card: no header, no time ruler, no legend icons. */
  bare?: boolean;
  /** Regions and drawing of a shared chart card. */
  frame?: ChartShareFrame;
  /** Chart link: recolour text only. Does not restyle the page. */
  textTone?: TextTone;
  /** Series that stay hidden on a shared chart. */
  pinnedHidden?: readonly string[];
  zoomRange?: [number, number] | null;
  onZoomRangeChange?: (range: [number, number] | null) => void;
  /** Click on a chart's time ruler or a telegram dot: navigate to the telegram
   * list around that timestamp (#308). `chartTargets` are the group addresses
   * plotted in the chart that was clicked. */
  onTimeClick?: (ms: number, chartTargets?: string[]) => void;
  /** Click on a mark dot: open the telegram list on that telegram. */
  onGotoTelegram?: (telegram: Telegram) => void;
  /**
   * Left edge keeps this width (ms) and runs with the right edge.
   * Set on a shared chart whose `follow` includes the left side.
   */
  followSpanMs?: number;
  /** Whether the view follows live data: the charts' right edge moves on with
   * the clock and each series' current value shows right of the plot. */
  following?: boolean;
  /** A click in a chart while following: stop following. */
  onPauseFollow?: () => void;
  /** Legend row actions (send, filter, focus, visualize, last seen). */
  legendActions?: LegendListActions;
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
  telegrams, selectedTargets, embed = false, bare = false, frame, textTone, pinnedHidden,
  zoomRange, onZoomRangeChange, onTimeClick, onGotoTelegram, legendActions,
  followSpanMs,
  following = false, onPauseFollow,
  markedKeys, markColorIndices, selectedKeys, lastSelectedKey, contextKeys, contextDimmed,
  isManualPause = false, onCatchUp, pausedTelegrams = [],
  filterOptions,
  building = null,
}) => {

  const chartWrapperRef = useRef<HTMLDivElement>(null);
  const headerActionsEl = useHeaderActionsSlot();
  const targetColors = useTargetColors();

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

  // The series toggle already shows the new targets. The matrix and the plot
  // follow a frame later so the click is not waiting on uPlot.
  const plotTargets = useDeferredValue(selectedTargets);
  const matrixHold = useRef<ChartMatrixHold | null>(null);
  const matrixTelegrams = useMemo(() => {
    const rows = stableChartMatrix(chartTelegrams, plotTargets, null, matrixHold.current);
    matrixHold.current = { source: chartTelegrams, targets: plotTargets, window: null, rows };
    return rows;
  }, [chartTelegrams, plotTargets]);

  const { buckets, minTime, maxTime, addressToUnit } = useChartData(
    matrixTelegrams,
    plotTargets,
    dptOverrides,
    { maxColumns: MAX_CHART_COLUMNS },
  );

  // Mark overlays from the telegram list (not only series.keys), so colourless
  // rail marks still show when that telegram was omitted from the numeric matrix.
  const markedDots = useMemo(
    () => markedDotsFromTelegrams(matrixTelegrams, markedKeys),
    [matrixTelegrams, markedKeys],
  );
  const handleMarkedDotClick = useCallback((dot: MarkedDotSpec) => {
    const telegram = matrixTelegrams.find(t => anchorKey(t) === dot.key)
      ?? chartTelegrams.find(t => anchorKey(t) === dot.key);
    if (telegram) onGotoTelegram?.(telegram);
  }, [matrixTelegrams, chartTelegrams, onGotoTelegram]);

  const [stepped, setStepped] = useState(() => getPref('chartStepped') !== 'false');
  const [dotMode, setDotMode] = useState<ChartDotMode>(readChartDotMode);
  /** Full-height event guides in addition to the bar-local ticks (off → bar-local only). */
  const [showVlines, setShowVlines] = useState(() => getPref('chartVlines') !== 'false');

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
        plotTargets,
        addressToUnit,
        chartLocks,
        outerScope,
      );
      return { key: sec.key, label: sec.label, items };
    });
  }, [buckets, plotTargets, addressToUnit, chartLocks, headerGroupBy, groupIndex]);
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
    const orderedLen = plotTargets.filter(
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
  const chartMinTime = followSpanMs != null
    ? chartMaxTime - followSpanMs
    : ffAnimating && ffStickRight && currentZoomRange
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

  // Double-click on a TimeBrush handle, a right-handle drag released on FF, and
  // a double-click in a chart resume live. Manual pause stays latched unless
  // the caller passes `goLive` (Ctrl on the blue FF).
  const resumeLive = useCallback((opts?: { goLive?: boolean }) => {
    if (isManualPause && !opts?.goLive) return;
    onCatchUp?.(opts?.goLive ? { goLive: true } : undefined);
  }, [isManualPause, onCatchUp]);

  // A click in a chart pauses following, like a click on a row of the telegram
  // list does. Delayed, so a double-click (which resets the zoom and, when
  // auto-paused, resumes live) cancels it.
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
  const [chartAreaWidth, setChartAreaWidth] = useState(0);
  useLayoutEffect(() => {
    const el = chartWrapperRef.current;
    if (!el) return;
    const apply = () => {
      setScrollbarWidth(el.offsetWidth - el.clientWidth);
      setChartAreaWidth(el.clientWidth);
    };
    apply();
    const obs = new ResizeObserver(apply);
    obs.observe(el);
    return () => obs.disconnect();
  }, []);
  // Cards fill the sheet edge-to-edge (and flush under the TimeBrush row).
  // A narrow window or iframe shrinks the gutter and the value band with it.
  const chartsPad = 0;
  const sheetInner = Math.max(0, chartAreaWidth - 2 * CHART_CARD_INSET);
  const rulerFit = sheetInner > 0
    ? fitShareInsets(sheetInner, leftGutter, 0, RIGHT_VALUE_BAND)
    : { left: 0, rightLegend: 0, band: 0 };
  const rulerLeftInset = chartsPad + CHART_CARD_INSET + rulerFit.left;
  const rulerRightInset = chartsPad + CHART_CARD_INSET + rulerFit.band + scrollbarWidth;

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
      onGoLive={resumeLive}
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
    const steppedOn = bare && frame ? frame.stepped : stepped;
    const seriesDots = bare && frame ? frame.dots : showDots;
    const vlinesOn = bare && frame ? frame.vlines : showVlines;
    const region = bare ? {
      embedded: true as const,
      showLegend: frame?.legend !== false,
      showTimeAxis: frame?.timeAxis !== false,
      bandMode: frame?.band ?? 'both' as const,
      legendPlace: frame?.legendPlace ?? 'left' as const,
      bandMin: frame?.bandMin,
      hGrid: frame?.hGrid !== false,
      vGrid: frame?.vGrid !== false,
      legendBg: frame?.legendBg !== false,
      legendValue: frame?.legendValue !== false,
      legendAlign: frame?.legendAlign,
      textTone,
    } : {};
    // A live share keeps the scale owned here, so a drag cannot leave the live edge.
    const onZoom = bare && following ? undefined : setZoomRange;
    const marks = bare ? NO_MARKED_DOTS : visibleMarkedDots;
    const addresses = g.bucket.series.map(s => s.address);
    const bareStrokes = bare ? shareStrokeColors(addresses, frame) : undefined;
    const paint = bare
      ? { ...(bareStrokes ? { strokeColors: bareStrokes } : {}), plainLegendDots: true as const }
      : {};
    const chart = g.bucket.isBinary ? (
      <TimelineChart
        bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime}
        showDots={seriesDots} showVlines={vlinesOn} autoFollow={autoFollow}
        onZoomRangeChange={onZoom} onResumeLive={resumeLive} onTimeClick={handleTimeClick}
        onMarkedDotClick={bare ? undefined : handleMarkedDotClick}
        leftGutter={bare ? undefined : leftGutter}
        legendActions={bare ? undefined : legendActions}
        showCurrentValueBand={bare ? frame?.band !== 'chart' : true}
        markedKeys={bare ? undefined : markedKeys}
        markedDots={marks}
        markColorIndices={bare ? undefined : markColorIndices}
        collapseKey={g.key}
        {...(bare ? {} : lockProps)}
        {...(bare ? {} : groupProps)}
        {...region}
        {...paint}
      />
    ) : g.bucket.isScenes || g.bucket.isEvents ? (
      <EventDotsChart
        bucket={g.bucket}
        minTime={chartMinTime}
        maxTime={chartMaxTime}
        showVlines={vlinesOn}
        autoFollow={autoFollow}
        onZoomRangeChange={onZoom}
        onResumeLive={resumeLive}
        onTimeClick={handleTimeClick}
        onMarkedDotClick={bare ? undefined : handleMarkedDotClick}
        leftGutter={bare ? undefined : leftGutter}
        legendActions={bare ? undefined : legendActions}
        showCurrentValueBand={bare ? frame?.band !== 'chart' : true}
        markedKeys={bare ? undefined : markedKeys}
        markedDots={bare ? NO_MARKED_DOTS : markedDots}
        markColorIndices={bare ? undefined : markColorIndices}
        collapseKey={g.key}
        mode={g.bucket.isScenes ? 'scenes' : 'events'}
        {...(bare ? {} : lockProps)}
        {...(bare ? {} : groupProps)}
        {...region}
        {...paint}
      />
    ) : (
      <MixedChart
        bucket={g.bucket} minTime={chartMinTime} maxTime={chartMaxTime}
        leftGutter={bare ? undefined : leftGutter} heightKey={g.key} collapseKey={g.key}
        stepped={steppedOn} showDots={seriesDots} showVlines={vlinesOn} autoFollow={autoFollow}
        onZoomRangeChange={onZoom}
        onResumeLive={resumeLive}
        groupLabel={g.groupCount > 1 ? `${g.groupIndex}/${g.groupCount}` : undefined}
        {...(bare ? {} : lockProps)}
        {...(bare ? {} : groupProps)}
        onTimeClick={handleTimeClick}
        onMarkedDotClick={bare ? undefined : handleMarkedDotClick}
        legendActions={bare ? undefined : legendActions}
        showCurrentValueBand={bare ? frame?.band !== 'chart' : true}
        markedKeys={bare ? undefined : markedKeys}
        markedDots={marks}
        markColorIndices={bare ? undefined : markColorIndices}
        showYScale={bare ? frame?.yScale !== false : true}
        pinnedHidden={bare ? pinnedHidden : undefined}
        {...region}
        {...paint}
      />
    );
    const followLive = holdNowEdge || atLiveEdge;
    const windowMs = leftWindowMs > 0
      ? leftWindowMs
      : chartMaxTime != null && chartMinTime != null
        ? chartMaxTime - chartMinTime
        : 0;
    const followLeft = leftFollow && windowMs >= 1000;
    const spanSeconds = followLeft ? Math.max(1, Math.round(windowMs / 1000)) : undefined;
    const fromOldest = !followLeft && (currentZoomRange == null || edgePinned.left);
    const ownColors = allocateChartSeriesColors(addresses, targetColors, g.key);
    const ownColorIdx = addresses.map(address => paletteIndex(ownColors[address]));
    const shareFor = embed ? null : (legendPlace: LegendPlace, tint: number | null) => new URL(buildChartShareUrl({
      plot: addresses,
      hide: hiddenAddressesInChart(addresses, g.key),
      fromOldest,
      follow: followLive,
      followLeft,
      spanSeconds,
      startIso: !fromOldest && !followLeft && chartMinTime != null ? new Date(chartMinTime).toISOString() : undefined,
      endIso: !followLive && chartMaxTime != null ? new Date(chartMaxTime).toISOString() : undefined,
      frame: {
        legend: true,
        legendPlace,
        stepped,
        dots: dotMode === 'all',
        vlines: showVlines,
        yScale: true,
        timeAxis: true,
        band: 'both',
        ...(tint != null ? { tint } : { colors: ownColorIdx }),
      },
    }), window.location.href).toString();
    // Remount when series-grouping changes so the shell matches the new mode.
    // Fold state is not touched: a grouping choice must not open or close charts.
    const seriesGroup = groupByOf(g.key);
    return (
      <div key={`${g.key}:${seriesGroup}`} data-viz-chart="" style={{
        position: 'relative',
        ...(bare ? { flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' as const } : null),
      }}>
        {chart}
        {shareFor && <ChartShareButton hrefFor={shareFor} watchKey={addresses.join('|')} />}
      </div>
    );
  };

  const charts = (
    <div
      ref={chartWrapperRef}
      data-testid="visualization-chart-area"
      onMouseDown={handleChartAreaMouseDown}
      onClick={handleChartAreaClick}
      style={{
        flex: 1,
        minHeight: 0,
        overflowY: bare ? 'hidden' : 'auto',
        display: bare ? 'flex' : undefined,
        flexDirection: bare ? 'column' : undefined,
        padding: chartsPad,
      }}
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

      {buckets.length === 0 && plotTargets.length > 0 && (
        <div style={{ color: 'var(--text-dim)', textAlign: 'center', marginTop: '3rem' }}>
          No plottable values (numeric or continuous) found for the selected targets.
        </div>
      )}
    </div>
  );

  if (embed) {
    return (
      <div style={{
        flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        background: frame?.clearBg ? 'transparent' : 'var(--bg-subtle)',
        ...(textTone ? textToneVars(textTone) : null),
      }}>
        {/* Pan & zoom timeline sits above the charts it controls (#308).
            A single shared chart has no ruler; its right edge stays live in the plot. */}
        {!bare && (
          <div style={{ marginLeft: rulerLeftInset, marginRight: rulerRightInset, flexShrink: 1, minWidth: 0 }}>
            {ruler}
          </div>
        )}
        {charts}
      </div>
    );
  }

  return (
    // The sheet follows the window. Side panes may narrow the charts.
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
          minWidth: 0,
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
                ? 'Event lines span the whole chart, as well as the bar — click for bar-local only'
                : 'Event lines stay on the bar that changed — click to also span the chart'}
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
                area (#308), clocks over the gutter and the current-value band.
                Same height as the telegram-list column header. */}
            <div style={{
              height: TABLE_BAR_H,
              boxSizing: 'border-box',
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
                  flex: `0 1 ${rulerLeftInset - chartsPad}px`,
                  minWidth: 0,
                  overflow: 'hidden',
                  display: 'flex', alignItems: 'center', justifyContent: 'flex-end',
                  gap: '0.35rem',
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
                <div aria-hidden style={{ width: LEFT_EDGE_ICON_SLOT, flex: '0 1 auto', minWidth: 0 }} />
              </div>

              <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
                {ruler}
              </div>

              <div style={{
                flex: `0 1 ${rulerRightInset - chartsPad}px`,
                minWidth: 0,
                overflow: 'hidden',
                display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: '0.35rem',
              }}>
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
