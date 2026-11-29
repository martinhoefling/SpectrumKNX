import { DIRECTIONS, clampQfDeltaToMax, type ActiveFilters, type FilterSet } from '../types/filters';
import type { LoadedRange } from './historyLoad';
import { getBasePath } from './basePath';
import {
  csvList,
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
  /** Embed only: force a theme instead of the cookie/system default. */
  theme?: 'dark' | 'light';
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

const list = csvList;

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

  let range: LoadedRange | null = null;
  const rel = p.get('rel');
  if (rel) {
    const seconds = parseRel(rel);
    if (seconds) range = { kind: 'relative', seconds };
  } else if (p.get('start') || p.get('end')) {
    range = { kind: 'absolute', startTime: p.get('start') ?? '', endTime: p.get('end') ?? '' };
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
    plot: list(p.get('plot')),
    filters: activeFilters,
    filterSets: indexed.length > 0 ? indexed : undefined,
    activeFilterSetId: indexed.length > 0 ? activeFilterSetId : undefined,
    filtersEnabled: readFiltersEnabled(p),
    range,
    limit: Number.isFinite(limit) && limit > 0 ? limit : undefined,
    embed: p.get('embed') === '1',
    refresh: Number.isFinite(refresh) && refresh > 0 ? refresh : undefined,
    theme: theme === 'dark' || theme === 'light' ? theme : undefined,
  };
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
  return `${getBasePath()}/?${p.toString()}`;
}
