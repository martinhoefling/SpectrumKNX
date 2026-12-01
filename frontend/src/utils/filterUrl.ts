import {
  DEFAULT_FILTERS,
  createFilterSet,
  pinDefaultFilterSet,
  sanitizeDisabledCategories,
  type ActiveFilters,
  type FilterSet,
} from '../types/filters';
import { decodeAddressList } from './addressListUrl';

/** Max indexed filter-set slots in a monitor/share URL (`f0_*` … `f15_*`). */
export const MAX_INDEXED_FILTER_SETS = 16;

/** Master filter off in a viz/monitor share link. */
export const FILTERS_OFF_PARAM = 'filters_off';

export const csvList = (v: string | null): string[] => (v ? v.split(',').filter(Boolean) : []);

/** Writes one set's filter fields onto `p` with an optional `f{i}_` prefix. */
export function writeFilterParams(p: URLSearchParams, f: ActiveFilters, prefix = ''): void {
  if (f.sources.length > 0) p.set(`${prefix}src`, f.sources.join(','));
  if (f.targets.length > 0) p.set(`${prefix}tgt`, f.targets.join(','));
  if (f.types.length > 0) p.set(`${prefix}type`, f.types.join(','));
  if (f.directions.length > 0) p.set(`${prefix}dir`, f.directions.join(','));
  if (f.dpts.length > 0) p.set(`${prefix}dpt`, f.dpts.join(','));
  if (f.disabled.length > 0) p.set(`${prefix}off`, f.disabled.join(','));
  if (f.disabledCategories.length > 0) p.set(`${prefix}cat_off`, f.disabledCategories.join(','));
  if (f.deltaBeforeMs > 0) {
    p.set(`${prefix}before`, String(f.deltaBeforeMs));
    p.set(`${prefix}qf_before`, String(f.qfDeltaBeforeMs));
  } else if (f.qfDeltaBeforeMs > 0) {
    p.set(`${prefix}qf_before`, String(f.qfDeltaBeforeMs));
  }
  if (f.deltaAfterMs > 0) {
    p.set(`${prefix}after`, String(f.deltaAfterMs));
    p.set(`${prefix}qf_after`, String(f.qfDeltaAfterMs));
  } else if (f.qfDeltaAfterMs > 0) {
    p.set(`${prefix}qf_after`, String(f.qfDeltaAfterMs));
  }
  if (!f.qfDeltaContextEnabled) p.set(`${prefix}delta_off`, '1');
  // Power only matters with a window. Without one the app switches it off by
  // itself, which must not turn the default workspace into a non-empty URL.
  if (!f.deltaContextEnabled && (f.deltaBeforeMs > 0 || f.deltaAfterMs > 0)) {
    p.set(`${prefix}delta_max_off`, '1');
  }
}

export function readFilterParams(p: URLSearchParams, prefix = ''): ActiveFilters {
  return {
    ...DEFAULT_FILTERS,
    sources: decodeAddressList(p.get(`${prefix}src`)),
    targets: decodeAddressList(p.get(`${prefix}tgt`)),
    types: csvList(p.get(`${prefix}type`)),
    directions: csvList(p.get(`${prefix}dir`)),
    dpts: csvList(p.get(`${prefix}dpt`)),
    deltaBeforeMs: Number(p.get(`${prefix}before`)) || 0,
    deltaAfterMs: Number(p.get(`${prefix}after`)) || 0,
    qfDeltaBeforeMs: Number(p.has(`${prefix}qf_before`) ? p.get(`${prefix}qf_before`) : p.get(`${prefix}before`)) || 0,
    qfDeltaAfterMs: Number(p.has(`${prefix}qf_after`) ? p.get(`${prefix}qf_after`) : p.get(`${prefix}after`)) || 0,
    qfDeltaContextEnabled: p.get(`${prefix}delta_off`) !== '1',
    deltaContextEnabled: p.get(`${prefix}delta_max_off`) !== '1',
    sourceTargetRelation: p.get(`${prefix}rel_st`) === 'OR' ? 'OR' : 'AND',
    disabled: csvList(p.get(`${prefix}off`)),
    disabledCategories: sanitizeDisabledCategories(csvList(p.get(`${prefix}cat_off`))),
  };
}

/** Writes `f0_*` / `f1_*` … including `en` so empty sets still round-trip. */
export function writeIndexedFilterSets(
  p: URLSearchParams,
  sets: readonly FilterSet[],
  activeId?: string,
): void {
  sets.forEach((set, i) => {
    if (i >= MAX_INDEXED_FILTER_SETS) return;
    const prefix = `f${i}_`;
    if (set.name && set.name !== String(i + 1)) p.set(`${prefix}name`, set.name);
    p.set(`${prefix}en`, set.enabled === false ? '0' : '1');
    writeFilterParams(p, set.filters, prefix);
  });
  const activeIdx = Math.max(0, sets.findIndex(s => s.id === activeId));
  if (activeIdx > 0) p.set('factive', String(activeIdx));
}

/** Parses indexed `f0_*` / `f1_*` sets; empty when absent. Caps at 16. */
export function parseIndexedFilterSets(p: URLSearchParams): FilterSet[] {
  const keys = [...p.keys()];
  const sets: FilterSet[] = [];
  for (let i = 0; i < MAX_INDEXED_FILTER_SETS; i += 1) {
    const prefix = `f${i}_`;
    const hasAny = keys.some(k => k.startsWith(prefix));
    if (!hasAny) {
      const hasLater = keys.some(k => {
        const m = /^f(\d+)_/.exec(k);
        return m != null && Number(m[1]) > i;
      });
      if (hasLater) continue;
      if (i === 0) continue;
      break;
    }
    const name = p.get(`${prefix}name`) || String(i + 1);
    sets.push(createFilterSet({
      id: `fs-url-${i}`,
      name,
      enabled: p.get(`${prefix}en`) !== '0',
      filters: readFilterParams(p, prefix),
    }));
  }
  return pinDefaultFilterSet(sets);
}

export function writeFiltersEnabled(p: URLSearchParams, enabled: boolean): void {
  if (!enabled) p.set(FILTERS_OFF_PARAM, '1');
}

export function readFiltersEnabled(p: URLSearchParams): boolean {
  return p.get(FILTERS_OFF_PARAM) !== '1';
}
