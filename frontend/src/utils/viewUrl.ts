import { DIRECTIONS, clampQfDeltaToMax, type ActiveFilters, type FilterSet } from '../types/filters';
import type { LoadedRange } from './historyLoad';
import { compressAddressQuery, decodeAddressList } from './addressListUrl';
import { getBasePath } from './basePath';
import {
  parseIndexedFilterSets,
  readFilterParams,
  readFiltersEnabled,
  writeFilterParams,
  writeFiltersEnabled,
  writeIndexedFilterSets,
} from './filterUrl';

/** A visualization view encoded in the URL (#150). */
export interface VizViewState {
  /** Group addresses to plot (selectedVisualizationTargets). */
  plot: string[];
  filters: ActiveFilters;
  /** OR filter sets when the share has more than one set. */
  filterSets?: FilterSet[];
  activeFilterSetId?: string;
  /** Master filter; absent → on. */
  filtersEnabled?: boolean;
  range: LoadedRange;
  limit?: number;
  /** Render only the chart area (iframe/dashboard embedding). */
  embed: boolean;
  /** Embed only: re-fetch interval for relative windows, seconds. */
  refresh?: number;
  /**
   * `theme=light|dark`. A whole-view embed restyles the page.
   * A chart link recolours text only; the background stays, unless `bg=0`.
   */
  theme?: 'dark' | 'light';
  /** One chart card, without the app chrome. */
  chart: boolean;
  /** Left edge is the oldest telegram of the plotted GAs. */
  fromOldest: boolean;
  /** Right edge stays on the live edge (`follow=1`, `right`, or `both`). */
  follow: boolean;
  /** Left edge keeps `span` and runs with the right edge (`follow=left` or `both`). */
  followLeft: boolean;
  /** Window width in seconds while the left edge follows. */
  span?: number;
  /** Series listed but not drawn. */
  hide: string[];
  /** How the chart card is drawn. Absent on a whole-view link. */
  frame?: ChartShareFrame;
}

/** Which regions of a shared chart card are drawn. */
export type ChartBandMode = 'both' | 'chart' | 'right';

/** Where the GA list sits relative to the plot. */
export type LegendPlace = 'left' | 'right' | 'in-left' | 'in-right' | 'over-left' | 'over-right';

export interface ChartShareFrame {
  /** GA list. */
  legend: boolean;
  /** `left` / `right` sit outside the plot. `in-*` sits in the plot. `over-*` is painted on top of the rest. */
  legendPlace: LegendPlace;
  /** Stepped line. Off draws linear. */
  stepped: boolean;
  /** Small series dots. Mark dots are not part of a chart link. */
  dots: boolean;
  /** Full-height event guides. */
  vlines: boolean;
  /** Y-axis labels. */
  yScale: boolean;
  /** Time axis under the plot. */
  timeAxis: boolean;
  /** Plot and the value band, the plot alone, or the value band alone. */
  band: ChartBandMode;
  /**
   * Minimum value-band width in px when the plot is also drawn.
   * Absent: the on-screen band width. Ignored when the plot is hidden —
   * the band then uses whatever the window leaves after the legend and scale.
   */
  bandMin?: number;
  /** Card and page background are transparent. Absent: the normal background. */
  clearBg?: boolean;
  /** Horizontal chart grid. Absent: on. */
  hGrid?: boolean;
  /** Vertical chart grid. Absent: on. */
  vGrid?: boolean;
  /** Translucent plate behind an overlaid legend. Absent: on. */
  legendBg?: boolean;
  /** Value under each GA name. Absent: on. */
  legendValue?: boolean;
  /** Name and value alignment. Absent: the right-hand places are right-aligned. */
  legendAlign?: 'left' | 'right';
  /**
   * One palette index for every series stroke. The legend dot beside each GA
   * is not painted with it.
   */
  tint?: number;
  /** Palette index per plotted GA, in `plot` order. Strokes only, not the legend dots. */
  colors?: number[];
}

const UNIT_SECONDS: Record<string, number> = { s: 1, m: 60, h: 3600, d: 86400 };

/** Parses "24h" / "90m" / "30s" / "7d" into seconds. */
function parseRel(rel: string): number | null {
  const m = rel.match(/^(\d+)([smhd])$/);
  if (!m) return null;
  const seconds = Number(m[1]) * UNIT_SECONDS[m[2]];
  return seconds > 0 ? seconds : null;
}

/** Formats seconds as the largest unit that divides evenly ("86400" → "1d"). */
export function formatRel(seconds: number): string {
  for (const [unit, secs] of [['d', 86400], ['h', 3600], ['m', 60]] as const) {
    if (seconds % secs === 0 && seconds >= secs) return `${seconds / secs}${unit}`;
  }
  return `${seconds}s`;
}

function readFlag(p: URLSearchParams, key: string, fallback: boolean): boolean {
  const v = p.get(key);
  if (v === '1' || v === 'true') return true;
  if (v === '0' || v === 'false') return false;
  return fallback;
}

function readBand(p: URLSearchParams): ChartBandMode {
  const v = p.get('band');
  if (v === '0' || v === 'chart') return 'chart';
  if (v === 'only' || v === 'right') return 'right';
  return 'both';
}

function readDots(p: URLSearchParams): boolean {
  const v = p.get('dots');
  if (v === '0' || v === 'none' || v === 'marks') return false;
  if (v === '1' || v === 'all') return true;
  return true;
}

const FRAME_KEYS = ['legend', 'lpos', 'step', 'dots', 'vlines', 'yscale', 'time', 'band', 'bandw', 'bg', 'hgrid', 'vgrid', 'lbg', 'lval', 'lalign', 'tint', 'col'];
const PALETTE_SIZE = 7;

function readPaletteIndex(raw: string | null | undefined): number | undefined {
  if (raw == null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 0 || n >= PALETTE_SIZE) return undefined;
  return n;
}

function readColorList(raw: string | null): number[] | undefined {
  if (!raw) return undefined;
  const nums = raw.split(',').map(part => readPaletteIndex(part.trim()));
  if (nums.length === 0 || nums.some(n => n === undefined)) return undefined;
  return nums as number[];
}

function readLegendPlace(p: URLSearchParams): LegendPlace {
  const v = p.get('lpos');
  if (v === 'right' || v === 'in-left' || v === 'in-right' || v === 'over-left' || v === 'over-right') return v;
  return 'left';
}

function readBandMin(raw: string | null): number | undefined {
  if (raw == null || raw === '') return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.round(n);
}

function readFrame(p: URLSearchParams): ChartShareFrame | undefined {
  const chart = p.get('chart') === '1';
  if (!chart && !FRAME_KEYS.some(key => p.has(key))) return undefined;
  const tint = readPaletteIndex(p.get('tint'));
  const colors = readColorList(p.get('col'));
  const bandMin = readBandMin(p.get('bandw'));
  const bg = p.get('bg');
  const hGrid = p.get('hgrid');
  const vGrid = p.get('vgrid');
  const lbg = p.get('lbg');
  const lval = p.get('lval');
  const lalign = p.get('lalign');
  return {
    legend: readFlag(p, 'legend', true),
    legendPlace: readLegendPlace(p),
    stepped: readFlag(p, 'step', false),
    dots: readDots(p),
    vlines: readFlag(p, 'vlines', true),
    yScale: readFlag(p, 'yscale', true),
    timeAxis: readFlag(p, 'time', true),
    band: readBand(p),
    ...(bandMin != null ? { bandMin } : {}),
    ...(bg === '0' || bg === 'transparent' ? { clearBg: true } : {}),
    ...(hGrid === '0' || hGrid === 'false' ? { hGrid: false } : {}),
    ...(vGrid === '0' || vGrid === 'false' ? { vGrid: false } : {}),
    ...(lbg === '0' || lbg === 'false' ? { legendBg: false } : {}),
    ...(lval === '0' || lval === 'false' ? { legendValue: false } : {}),
    ...(lalign === 'left' || lalign === 'right' ? { legendAlign: lalign } : {}),
    ...(tint != null ? { tint } : {}),
    ...(colors ? { colors } : {}),
  };
}

function sanitizeViewFilters(f: ActiveFilters): ActiveFilters {
  return clampQfDeltaToMax({
    ...f,
    directions: f.directions.filter(d => DIRECTIONS.includes(d)),
    dpts: f.dpts.filter(d => /^\d+(\.\d+)?$/.test(d)),
  });
}

/**
 * Parses a shared-view URL query string. Returns null unless `view=viz`
 * is present with a usable time range.
 */
export function parseViewUrl(search: string): VizViewState | null {
  const p = new URLSearchParams(search);
  if (p.get('view') !== 'viz') return null;

  const fromOldest = p.get('from') === 'oldest';
  const followEdge = readFollow(p.get('follow'));
  const follow = followEdge.right;
  const span = parseRel(p.get('span') ?? '') ?? undefined;
  const followLeft = followEdge.left && span != null;
  let range: LoadedRange | null = null;
  const rel = p.get('rel');
  if (rel) {
    const seconds = parseRel(rel);
    if (seconds) range = { kind: 'relative', seconds };
  } else if (p.get('start') || p.get('end') || fromOldest || follow || followLeft) {
    range = {
      kind: 'absolute',
      startTime: fromOldest || followLeft ? '' : (p.get('start') ?? ''),
      endTime: follow ? '' : (p.get('end') ?? ''),
    };
  }
  if (!range) return null;

  const indexed = parseIndexedFilterSets(p).map(s => ({
    ...s,
    filters: sanitizeViewFilters(s.filters),
  }));
  const filters = sanitizeViewFilters(readFilterParams(p));
  const factive = Number(p.get('factive'));
  const activeFilterSetId = indexed.length > 0
    && Number.isFinite(factive)
    && factive >= 0
    && factive < indexed.length
    ? indexed[factive]!.id
    : indexed[0]?.id;
  const activeFilters = indexed.length > 0
    ? (indexed.find(s => s.id === activeFilterSetId) ?? indexed[0]!).filters
    : filters;

  const limit = Number(p.get('limit'));
  const refresh = Number(p.get('refresh'));
  const theme = p.get('theme');

  return {
    plot: decodeAddressList(p.get('plot')),
    filters: activeFilters,
    filterSets: indexed.length > 0 ? indexed : undefined,
    activeFilterSetId: indexed.length > 0 ? activeFilterSetId : undefined,
    filtersEnabled: readFiltersEnabled(p),
    range,
    limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
    embed: p.get('embed') === '1',
    refresh: Number.isFinite(refresh) && refresh > 0 ? refresh : undefined,
    theme: theme === 'dark' || theme === 'light' ? theme : undefined,
    chart: p.get('chart') === '1',
    fromOldest,
    follow,
    followLeft,
    ...(span != null && followLeft ? { span } : {}),
    hide: decodeAddressList(p.get('hide')),
    frame: readFrame(p),
  };
}

/** `1` / `right` is the right edge. `left` and `both` add the sliding left edge. */
function readFollow(raw: string | null): { left: boolean; right: boolean } {
  if (raw == null || raw === '' || raw === '0' || raw === 'false') return { left: false, right: false };
  if (raw === '1' || raw === 'true' || raw === 'right') return { left: false, right: true };
  if (raw === 'left') return { left: true, right: false };
  if (raw === 'both') return { left: true, right: true };
  return { left: false, right: false };
}

function writeFlag(p: URLSearchParams, key: string, on: boolean): void {
  p.set(key, on ? '1' : '0');
}

/** Shareable URL for one chart card. `follow` names which edges stay live. */
export function buildChartShareUrl(state: {
  plot: string[];
  hide?: string[];
  fromOldest: boolean;
  /** Right edge live. */
  follow: boolean;
  /** Left edge keeps `spanSeconds` and runs with the right edge. */
  followLeft?: boolean;
  spanSeconds?: number;
  startIso?: string;
  endIso?: string;
  frame: ChartShareFrame;
}): string {
  const p = new URLSearchParams();
  p.set('view', 'viz');
  p.set('embed', '1');
  p.set('chart', '1');
  if (state.plot.length > 0) p.set('plot', state.plot.join(','));
  if (state.hide && state.hide.length > 0) p.set('hide', state.hide.join(','));
  const followLeft = state.followLeft === true && (state.spanSeconds ?? 0) > 0;
  if (!followLeft && state.fromOldest) p.set('from', 'oldest');
  else if (!followLeft && state.startIso) p.set('start', state.startIso);
  if (followLeft && state.follow) p.set('follow', 'both');
  else if (followLeft) p.set('follow', 'left');
  else if (state.follow) p.set('follow', '1');
  if (followLeft && state.spanSeconds) p.set('span', formatRel(state.spanSeconds));
  if (!state.follow && state.endIso) p.set('end', state.endIso);
  writeFlag(p, 'legend', state.frame.legend);
  p.set('lpos', state.frame.legendPlace);
  writeFlag(p, 'step', state.frame.stepped);
  writeFlag(p, 'dots', state.frame.dots);
  writeFlag(p, 'vlines', state.frame.vlines);
  writeFlag(p, 'yscale', state.frame.yScale);
  writeFlag(p, 'time', state.frame.timeAxis);
  p.set('band', state.frame.band === 'chart' ? '0' : state.frame.band === 'right' ? 'only' : '1');
  if (state.frame.bandMin != null) p.set('bandw', String(state.frame.bandMin));
  if (state.frame.clearBg) p.set('bg', '0');
  if (state.frame.hGrid === false) p.set('hgrid', '0');
  if (state.frame.vGrid === false) p.set('vgrid', '0');
  if (state.frame.legendBg === false) p.set('lbg', '0');
  if (state.frame.legendValue === false) p.set('lval', '0');
  if (state.frame.legendAlign) p.set('lalign', state.frame.legendAlign);
  if (state.frame.tint != null) p.set('tint', String(state.frame.tint));
  else if (state.frame.colors && state.frame.colors.length > 0) p.set('col', state.frame.colors.join(','));
  compressAddressQuery(p);
  return `${getBasePath()}/?${p.toString()}`;
}

/** Builds a shareable URL (path + query) for a view. Omits defaults. */
export function buildViewUrl(state: {
  plot: string[];
  filters: ActiveFilters;
  filterSets?: FilterSet[];
  activeFilterSetId?: string;
  filtersEnabled?: boolean;
  range: LoadedRange;
  limit?: number;
  embed?: boolean;
}): string {
  const p = new URLSearchParams();
  p.set('view', 'viz');
  if (state.plot.length > 0) p.set('plot', state.plot.join(','));
  const sets = state.filterSets ?? [];
  if (sets.length > 1) {
    writeIndexedFilterSets(p, sets, state.activeFilterSetId);
  } else {
    writeFilterParams(p, state.filters);
  }
  writeFiltersEnabled(p, state.filtersEnabled !== false);
  // `rel_st` is no longer written — all filters combine with AND (#275). Old links
  // carrying rel_st=OR are still parsed above and load (harmlessly) as AND.
  if (state.range.kind === 'relative') {
    p.set('rel', formatRel(state.range.seconds));
  } else {
    if (state.range.startTime) p.set('start', state.range.startTime);
    if (state.range.endTime) p.set('end', state.range.endTime);
  }
  if (state.limit) p.set('limit', String(state.limit));
  if (state.embed) p.set('embed', '1');
  compressAddressQuery(p);
  return `${getBasePath()}/?${p.toString()}`;
}
