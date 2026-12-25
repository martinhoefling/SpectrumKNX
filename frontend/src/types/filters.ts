// ─── Shared types ────────────────────────────────────────────────────────────

import {
  classifyReadsInBuffer,
  isGroupRead,
  isGroupResponse,
  readFollowKey,
  type ReadOutcome,
} from '../utils/groupValueEvents';
import { edgeMembers } from '../utils/listEdge';
import { createListMemo } from '../utils/listMemo';

export interface FilterOption {
  address?: string;
  name?: string;
  main?: number;
  sub?: number;
  label?: string;
  /** Physical unit from xknx (e.g. "°C"), when known for this DPT. */
  unit?: string | null;
  // For static-list items (types):
  value?: string;
  /**
   * ETS sending highlight (full yellow frame):
   * - Device → GA leaves: GA is the ETS sending address for a transmitting KO.
   * - Source Association GA → device leaves: device KO transmits on that GA.
   */
  sending?: boolean;
  /**
   * Buffer-observed link (dimmed yellow frame): address pair seen on the bus.
   * Independent of `sending` — both may be set when ETS and buffer agree.
   */
  observed?: boolean;
}

export interface FilterOptions {
  sources: FilterOption[];
  targets: FilterOption[];
  types: string[];
  dpts: FilterOption[];
  /** GA group names keyed by address prefix: {"0": "Zentral", "0/1": "Wetter"} */
  ga_group_names: Record<string, string>;
  /** PA area/line names keyed by address prefix: {"1": "Area 1", "1.0": "Line EG"} */
  pa_line_names: Record<string, string>;
}

/** The filter lists a single entry can be switched off in. */
export type FilterCategory = 'sources' | 'targets' | 'types' | 'directions' | 'dpts';
const FILTER_CATEGORIES: FilterCategory[] = ['sources', 'targets', 'types', 'directions', 'dpts'];

/**
 * Edit-filters section toggles. `types` covers Write/Read/Response and the
 * Incoming/Outgoing direction rows that share that section.
 */
export type FilterSection = 'sources' | 'targets' | 'types' | 'dpts';
export const FILTER_SECTIONS: FilterSection[] = ['sources', 'targets', 'types', 'dpts'];

/** Master Power over Edit-filters categories: all on, mixed, or all off. */
export type CategoryMasterState = 'all' | 'some' | 'none';

export interface ActiveFilters {
  sources: string[];       // source_address values
  targets: string[];       // target_address values
  /**
   * simplified_type values (Write/Read/Response) plus optional Read outcome
   * tokens (`Read:unanswered`, `Read:answered:one`, `Read:answered:multi`).
   * Plain `Read` matches every Read; outcome tokens narrow to that outcome.
   */
  types: string[];
  directions: string[];    // telegram direction values (Incoming/Outgoing), orthogonal to types (#194)
  dpts: string[];          // DPT keys: "1.001" for one subtype, bare "1" for all subtypes of a major DPT
  /**
   * Sidepanel Time-Delta-Context window (ms before an anchor).
   * Applied while the Quick Filter is off; while QF is on it caps
   * `qfDeltaBeforeMs` (see {@link effectiveDeltaContext}).
   */
  deltaBeforeMs: number;
  /** Sidepanel Time-Delta-Context window (ms after an anchor). */
  deltaAfterMs: number;
  /**
   * Quick-Filter Time-Delta-Context window around anchors while QF is on.
   * Clamped to the sidepanel window only while that window is in play (SP
   * filters + its Power on, see {@link spCapsQfDelta}); otherwise free (≥ 0).
   */
  qfDeltaBeforeMs: number;
  qfDeltaAfterMs: number;
  /**
   * Sidepanel Time-Delta-Context Power: applied window on/off while QF is off.
   * Independent of `qfDeltaContextEnabled`.
   */
  deltaContextEnabled: boolean;
  /**
   * Quick-Filter Time-Delta-Context Power: applied window on/off while QF is on
   * (#318). Independent of `deltaContextEnabled`. Defaults to true so old
   * links/workspaces without a stored flag keep behaving as "on".
   */
  qfDeltaContextEnabled: boolean;
  /**
   * @deprecated All active filters combine with AND (#275); this no longer affects
   * matching. Retained only so old shared links / workspaces carrying `rel_st=OR`
   * still parse without error — they load and apply as AND. Cross-category OR returns
   * later as multiple filter instances (#370). Do not read this for matching.
   */
  sourceTargetRelation: 'AND' | 'OR';
  /**
   * Selections that are kept in the set but switched off (#437), as
   * `filterKey()` strings. A switched-off entry stays listed under "Active
   * filters" and can be switched back on, but does not filter anything —
   * consumers apply `enabledFilters()` rather than reading the lists directly.
   */
  disabled: string[];
  /**
   * Whole filter categories switched off without clearing their selections.
   * The Edit-filters pane shows a Power toggle per category; while a category
   * is listed here its selections stay in the set but do not filter. The UI
   * "Type" category covers both `types` and `directions`.
   */
  disabledCategories: FilterSection[];
}

/** Identity of one selected entry inside `ActiveFilters.disabled`. */
export const filterKey = (category: FilterCategory, value: string): string => `${category}:${value}`;

export const isFilterDisabled = (f: ActiveFilters, category: FilterCategory, value: string): boolean =>
  f.disabled.includes(filterKey(category, value));

/** Switches one selected entry off, or back on. */
export function toggleFilterDisabled(f: ActiveFilters, category: FilterCategory, value: string): ActiveFilters {
  const key = filterKey(category, value);
  return { ...f, disabled: f.disabled.includes(key) ? f.disabled.filter(k => k !== key) : [...f.disabled, key] };
}

export const isCategoryEnabled = (f: ActiveFilters, section: FilterSection): boolean =>
  !(f.disabledCategories ?? []).includes(section);

/** True when at least one side-panel filter category Power is on (selections + not disabled).
 * Time-Delta alone does not count — its Power may only be on while an SP filter is active. */
export function hasActiveCategoryPower(f: ActiveFilters): boolean {
  return FILTER_SECTIONS.some(s => isCategoryEnabled(f, s) && categoryHasSelections(f, s));
}

/** Switches a whole Edit-filters category off, or back on. */
export function toggleCategoryEnabled(f: ActiveFilters, section: FilterSection): ActiveFilters {
  const current = f.disabledCategories ?? [];
  const off = current.includes(section);
  return {
    ...f,
    disabledCategories: off
      ? current.filter(c => c !== section)
      : [...current, section],
  };
}

export function categoryMasterState(f: ActiveFilters): CategoryMasterState {
  const off = new Set(f.disabledCategories ?? []);
  const disabled = FILTER_SECTIONS.filter(s => off.has(s)).length;
  // Time-Delta is global — not part of the filter-set master.
  if (disabled === 0) return 'all';
  if (disabled === FILTER_SECTIONS.length) return 'none';
  return 'some';
}

/**
 * Enable or disable every Edit-filters category (selections kept).
 * Time-Delta Power is global and is left alone.
 */
export function setAllCategoriesEnabled(f: ActiveFilters, enabled: boolean): ActiveFilters {
  return {
    ...f,
    disabledCategories: enabled ? [] : [...FILTER_SECTIONS],
  };
}

/** Whether a category currently has checkbox / delta selections. */
export function categoryHasSelections(
  f: ActiveFilters,
  section: FilterSection | 'delta',
): boolean {
  return countCategorySelections(f, section) > 0;
}

/** Number of checked entries in a filter category (types includes directions). */
export function countCategorySelections(
  f: ActiveFilters,
  section: FilterSection | 'delta',
): number {
  if (section === 'delta') {
    return (f.deltaBeforeMs > 0 ? 1 : 0) + (f.deltaAfterMs > 0 ? 1 : 0);
  }
  if (section === 'types') return f.types.length + f.directions.length;
  if (section === 'sources') return f.sources.length;
  if (section === 'targets') return f.targets.length;
  return f.dpts.length;
}

/**
 * Keeps category Power coherent with selections:
 * - no selections ⇒ Power off
 * - first selection(s) into a previously empty category ⇒ Power on
 * - still has selections ⇒ leave Power as the user left it
 * Returns the same object when nothing changes.
 */
export function syncCategoryPowers(f: ActiveFilters, prev: ActiveFilters): ActiveFilters {
  const off = new Set(f.disabledCategories ?? []);
  let changed = false;
  for (const section of FILTER_SECTIONS) {
    const has = categoryHasSelections(f, section);
    const had = categoryHasSelections(prev, section);
    if (!has) {
      if (!off.has(section)) {
        off.add(section);
        changed = true;
      }
    } else if (!had) {
      if (off.has(section)) {
        off.delete(section);
        changed = true;
      }
    }
  }
  // Time-Delta checkbox: only depends on whether a window is set (no SP/buffer gate).
  // Empty window ⇒ Power off; first values ⇒ Power on; otherwise leave user choice.
  const hasDelta = categoryHasSelections(f, 'delta');
  const hadDelta = categoryHasSelections(prev, 'delta');
  let deltaContextEnabled = f.deltaContextEnabled;
  if (!hasDelta) {
    if (deltaContextEnabled) {
      deltaContextEnabled = false;
      changed = true;
    }
  } else if (!hadDelta) {
    if (!deltaContextEnabled) {
      deltaContextEnabled = true;
      changed = true;
    }
  }
  // QF applied-window Power follows QF value transitions (independent of SP).
  // Empty+already-on is left alone so DEFAULT_FILTERS stays URL-clean.
  const hasQfDelta = (f.qfDeltaBeforeMs || 0) > 0 || (f.qfDeltaAfterMs || 0) > 0;
  const hadQfDelta = (prev.qfDeltaBeforeMs || 0) > 0 || (prev.qfDeltaAfterMs || 0) > 0;
  let qfDeltaContextEnabled = f.qfDeltaContextEnabled;
  if (!hasQfDelta && hadQfDelta) {
    if (qfDeltaContextEnabled) {
      qfDeltaContextEnabled = false;
      changed = true;
    }
  } else if (hasQfDelta && !hadQfDelta) {
    if (!qfDeltaContextEnabled) {
      qfDeltaContextEnabled = true;
      changed = true;
    }
  }
  if (!changed) return f;
  return {
    ...f,
    disabledCategories: FILTER_SECTIONS.filter(s => off.has(s)),
    deltaContextEnabled,
    qfDeltaContextEnabled,
  };
}

/** Empty categories ⇒ Power off (same as `syncCategoryPowers(f, f)`). */
export function ensureEmptyCategoriesDisabled(f: ActiveFilters): ActiveFilters {
  return syncCategoryPowers(f, f);
}

/**
 * Clears the selections (checkboxes) of one Edit-filters category.
 * Type clears both `types` and `directions`. Time-Delta clears before/after ms.
 * Empty categories are forced inactive.
 */
export function clearCategorySelections(
  f: ActiveFilters,
  section: FilterSection | 'delta',
): ActiveFilters {
  let next: ActiveFilters;
  if (section === 'delta') {
    next = {
      ...f,
      deltaBeforeMs: 0,
      deltaAfterMs: 0,
      qfDeltaBeforeMs: 0,
      qfDeltaAfterMs: 0,
      qfDeltaContextEnabled: false,
    };
  } else if (section === 'types') {
    next = pruneDisabled({ ...f, types: [], directions: [] });
  } else if (section === 'sources') {
    next = pruneDisabled({ ...f, sources: [] });
  } else if (section === 'targets') {
    next = pruneDisabled({ ...f, targets: [] });
  } else {
    next = pruneDisabled({ ...f, dpts: [] });
  }
  return syncCategoryPowers(next, f);
}

/**
 * Drops switched-off markers whose entry is no longer selected. Without this a
 * removed entry would come back switched off the next time it is selected.
 * Returns the same object when there is nothing to drop.
 */
export function pruneDisabled(f: ActiveFilters): ActiveFilters {
  if (f.disabled.length === 0) return f;
  const selected = new Set(FILTER_CATEGORIES.flatMap(c => f[c].map(v => filterKey(c, v))));
  const kept = f.disabled.filter(k => selected.has(k));
  return kept.length === f.disabled.length ? f : { ...f, disabled: kept };
}

/**
 * The filters actually in effect: every selection that is not switched off,
 * with whole categories cleared while their section toggle is off.
 * This is what matching, history loads and the "N filters" badges work on.
 * Returns the same object when nothing is switched off.
 */
export function enabledFilters(f: ActiveFilters): ActiveFilters {
  const catsOff = new Set(f.disabledCategories ?? []);
  const entriesOff = (f.disabled ?? []).length > 0;
  if (catsOff.size === 0 && !entriesOff) return f;
  const off = new Set(f.disabled);
  const on = (c: FilterCategory) => {
    if (c === 'directions' ? catsOff.has('types') : catsOff.has(c as FilterSection)) return [];
    return f[c].filter(v => !off.has(filterKey(c, v)));
  };
  return {
    ...f,
    sources: on('sources'),
    targets: on('targets'),
    types: on('types'),
    directions: on('directions'),
    dpts: on('dpts'),
    disabled: [],
    disabledCategories: [],
  };
}

/** Number of selected entries, switched off or not. */
export const countSelections = (f: ActiveFilters): number =>
  FILTER_CATEGORIES.reduce((n, c) => n + f[c].length, 0);

/** The two telegram direction values, as set by the backend daemon. */
export const DIRECTIONS = ['Incoming', 'Outgoing'];

/** Read subtype tokens stored in `ActiveFilters.types`. */
export const READ_OUTCOME_UNANSWERED = 'Read:unanswered';
export const READ_OUTCOME_ANSWERED_ONE = 'Read:answered:one';
export const READ_OUTCOME_ANSWERED_MULTI = 'Read:answered:multi';
export const READ_OUTCOME_TYPES = [
  READ_OUTCOME_UNANSWERED,
  READ_OUTCOME_ANSWERED_ONE,
  READ_OUTCOME_ANSWERED_MULTI,
] as const;
export type ReadOutcomeType = (typeof READ_OUTCOME_TYPES)[number];

export function isReadOutcomeType(value: string): value is ReadOutcomeType {
  return (READ_OUTCOME_TYPES as readonly string[]).includes(value);
}

/** Map a classified outcome to its filter token. */
export function readOutcomeTypeToken(outcome: ReadOutcome): ReadOutcomeType {
  if (outcome === 'unanswered') return READ_OUTCOME_UNANSWERED;
  if (outcome === 'answered-one') return READ_OUTCOME_ANSWERED_ONE;
  return READ_OUTCOME_ANSWERED_MULTI;
}

/** True when any set needs Read outcome classification for matching. */
export function needsReadOutcomeContext(filters: readonly ActiveFilters[]): boolean {
  return filters.some(f => f.types.some(isReadOutcomeType));
}

/** Types to send to the history API (outcome tokens collapse to plain Read). */
export function typesForHistoryApi(types: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of types) {
    const mapped = isReadOutcomeType(t) ? 'Read' : t;
    if (seen.has(mapped)) continue;
    seen.add(mapped);
    out.push(mapped);
  }
  return out;
}

/** Parent Read checkbox: plain Read or every outcome leaf. */
export function readTypeSelectionState(types: readonly string[]): 'on' | 'partial' | 'off' {
  if (types.includes('Read')) return 'on';
  const n = READ_OUTCOME_TYPES.filter(t => types.includes(t)).length;
  if (n === 0) return 'off';
  if (n === READ_OUTCOME_TYPES.length) return 'on';
  return 'partial';
}

/** Answered mid-node: both one-KO and multi-KO, or plain Read. */
export function answeredReadSelectionState(types: readonly string[]): 'on' | 'partial' | 'off' {
  if (types.includes('Read')) return 'on';
  const one = types.includes(READ_OUTCOME_ANSWERED_ONE);
  const multi = types.includes(READ_OUTCOME_ANSWERED_MULTI);
  if (one && multi) return 'on';
  if (one || multi) return 'partial';
  return 'off';
}

export function readOutcomeSelected(types: readonly string[], token: ReadOutcomeType): boolean {
  return types.includes('Read') || types.includes(token);
}

/** Toggle plain Read parent (all outcomes on ↔ off). */
export function toggleReadTypeParent(types: string[]): string[] {
  if (readTypeSelectionState(types) === 'on') {
    return types.filter(t => t !== 'Read' && !isReadOutcomeType(t));
  }
  return [...types.filter(t => t !== 'Read' && !isReadOutcomeType(t)), 'Read'];
}

/** Toggle answered mid-node (both answered leaves). */
export function toggleAnsweredReadParent(types: string[]): string[] {
  const state = answeredReadSelectionState(types);
  const rest = types.filter(
    t => t !== 'Read' && t !== READ_OUTCOME_ANSWERED_ONE && t !== READ_OUTCOME_ANSWERED_MULTI,
  );
  if (state === 'on') return rest;
  const next = [...rest, READ_OUTCOME_ANSWERED_ONE, READ_OUTCOME_ANSWERED_MULTI];
  if (READ_OUTCOME_TYPES.every(t => next.includes(t))) {
    return [...next.filter(t => !isReadOutcomeType(t)), 'Read'];
  }
  return next;
}

/** Toggle one Read outcome leaf; all three selected normalises to plain Read. */
export function toggleReadOutcome(types: string[], token: ReadOutcomeType): string[] {
  const allOn = types.includes('Read') || READ_OUTCOME_TYPES.every(t => types.includes(t));
  if (allOn) {
    return [
      ...types.filter(t => t !== 'Read' && !isReadOutcomeType(t)),
      ...READ_OUTCOME_TYPES.filter(t => t !== token),
    ];
  }
  if (types.includes(token)) return types.filter(t => t !== token);
  const next = [...types.filter(t => t !== 'Read'), token];
  if (READ_OUTCOME_TYPES.every(t => next.includes(t))) {
    return [...next.filter(t => !isReadOutcomeType(t)), 'Read'];
  }
  return next;
}

export const DEFAULT_FILTERS: ActiveFilters = {
  sources: [],
  targets: [],
  types: [],
  directions: [],
  dpts: [],
  deltaBeforeMs: 0,
  deltaAfterMs: 0,
  qfDeltaBeforeMs: 0,
  qfDeltaAfterMs: 0,
  deltaContextEnabled: true,
  qfDeltaContextEnabled: true,
  sourceTargetRelation: 'AND',
  disabled: [],
  disabledCategories: [],
};

/** Fresh empty filters — never share array refs with `DEFAULT_FILTERS`. */
export function emptyActiveFilters(): ActiveFilters {
  return {
    sources: [],
    targets: [],
    types: [],
    directions: [],
    dpts: [],
    deltaBeforeMs: 0,
    deltaAfterMs: 0,
    qfDeltaBeforeMs: 0,
    qfDeltaAfterMs: 0,
    deltaContextEnabled: true,
    qfDeltaContextEnabled: true,
    sourceTargetRelation: 'AND',
    disabled: [],
    disabledCategories: [],
  };
}

/** Deep-enough clone so set A’s selections cannot leak into set B. */
export function cloneActiveFilters(f: ActiveFilters): ActiveFilters {
  return {
    ...f,
    sources: [...f.sources],
    targets: [...f.targets],
    types: [...f.types],
    directions: [...f.directions],
    dpts: [...f.dpts],
    disabled: [...(f.disabled ?? [])],
    disabledCategories: [...(f.disabledCategories ?? [])],
  };
}

/**
 * Side-panel Time-Delta-Context max window — global for the pane, not per
 * filter-set instance. Still mirrored onto `ActiveFilters` for matching / URL.
 */
export interface TimeDeltaContextMax {
  beforeMs: number;
  afterMs: number;
  /** Power: applied window on/off (while SP filters leave matches). */
  enabled: boolean;
}

export const DEFAULT_TIME_DELTA_CONTEXT: TimeDeltaContextMax = {
  beforeMs: 0,
  afterMs: 0,
  enabled: true,
};

export function timeDeltaFromFilters(f: ActiveFilters): TimeDeltaContextMax {
  return {
    beforeMs: Math.max(0, f.deltaBeforeMs || 0),
    afterMs: Math.max(0, f.deltaAfterMs || 0),
    enabled: f.deltaContextEnabled !== false,
  };
}

/**
 * Overlay global Time-Delta onto a filter set's selections.
 * Always clones leaf arrays so each set keeps its own `sources`/`targets`/….
 */
export function withTimeDelta(f: ActiveFilters, td: TimeDeltaContextMax): ActiveFilters {
  return {
    ...cloneActiveFilters(f),
    deltaBeforeMs: Math.max(0, td.beforeMs || 0),
    deltaAfterMs: Math.max(0, td.afterMs || 0),
    deltaContextEnabled: td.enabled,
  };
}

// ─── Multi filter-set OR (#370 / multi-filter-set-or) ────────────────────────

/** One named AND-combined filter instance; sets OR together when matching. */
export interface FilterSet {
  id: string;
  name: string;
  /** When false the set is kept but excluded from OR matching (Power off). */
  enabled: boolean;
  filters: ActiveFilters;
}

/**
 * Couple filter-set Power to category Power transitions:
 * - first category on (none → some) ⇒ set Power on
 * - last category off (some → none) ⇒ set Power off
 * Manual set Power is left alone while category activity is unchanged.
 */
export function withFilterSetEnabledFromCategories(
  set: FilterSet,
  nextFilters: ActiveFilters,
  prevFilters: ActiveFilters = set.filters,
): FilterSet {
  const wasActive = hasActiveCategoryPower(prevFilters);
  const nowActive = hasActiveCategoryPower(nextFilters);
  let enabled = set.enabled;
  if (!wasActive && nowActive) enabled = true;
  else if (wasActive && !nowActive) enabled = false;
  if (set.filters === nextFilters && enabled === set.enabled) return set;
  return { ...set, filters: nextFilters, enabled };
}

let filterSetSeq = 0;

/** Stable-enough id for a new set in this session (not a UUID dependency). */
export function newFilterSetId(): string {
  filterSetSeq += 1;
  return `fs-${Date.now().toString(36)}-${filterSetSeq}`;
}

/** Name of the initial / URL-materialized filter set. */
export const DEFAULT_FILTER_SET_NAME = 'Default';

/**
 * Empty-name fallback and input placeholder (`Set 1`).
 * Not the initial set — that is {@link DEFAULT_FILTER_SET_NAME}. New sets from
 * "+" use the next free `Set N` via `nextFilterSetName`.
 */
export const FILTER_SET_NAME_PLACEHOLDER = 'Set 1';

/**
 * Named filter set owned by the Telegram List row filter icons.
 * Created on first icon toggle when missing.
 */
export const TELEGRAM_LIST_FILTER_SET_NAME = 'Telegram List';
export const BUILDING_STRUCTURE_FILTER_SET_NAME = 'Building Structure';
export const HISTORY_SEARCH_FILTER_SET_NAME = 'History Search';
export const LAST_SEEN_FILTER_SET_NAME = 'Last Seen';
export const VISUALIZATION_FILTER_SET_NAME = 'Visualization';

export function findFilterSetByName(
  sets: readonly FilterSet[],
  name: string,
): FilterSet | undefined {
  const want = name.trim();
  if (!want) return undefined;
  return sets.find(s => s.name.trim() === want);
}

/**
 * Toggle a category value on the named filter set. Creates the set (empty,
 * then with the value) when it is missing. Returns the updated list and the
 * set id to select.
 */
export function toggleNamedFilterSetValue(
  sets: FilterSet[],
  name: string,
  key: 'sources' | 'targets' | 'types' | 'dpts',
  value: string | number,
  opts?: { exclusive?: boolean },
): { sets: FilterSet[]; activeId: string } {
  return writeNamedFilterSetValues(sets, name, key, [value], opts?.exclusive ? 'exclusive' : 'toggle');
}

/**
 * Write one or many category values on a named set. Creates the set when missing.
 * `exclusive` replaces the category with `values` (clears it when that is already
 * the whole category). `add` unions. `toggle` flips a single value.
 */
export function writeNamedFilterSetValues(
  sets: FilterSet[],
  name: string,
  key: 'sources' | 'targets' | 'types' | 'dpts',
  values: readonly (string | number)[],
  mode: 'exclusive' | 'add' | 'toggle' | 'collect',
): { sets: FilterSet[]; activeId: string } {
  const existing = findFilterSetByName(sets, name);
  const target = existing ?? createFilterSet({ name: name.trim() || FILTER_SET_NAME_PLACEHOLDER });
  const list = existing ? sets : [...sets, target];
  const prevFilters = target.filters;
  const current = prevFilters[key] as (string | number)[];
  let nextValues: (string | number)[];
  if (mode === 'add' || mode === 'collect') {
    const allOn = values.length > 0 && values.every(v => current.includes(v as never));
    nextValues = mode === 'collect' && allOn
      ? current.filter(v => !values.includes(v as never))
      : [...new Set([...current, ...values])];
  } else if (mode === 'exclusive') {
    const same = values.length === current.length && values.every(v => current.includes(v as never));
    nextValues = same ? [] : [...values];
  } else {
    const value = values[0];
    const present = value !== undefined && current.includes(value as never);
    nextValues = present ? current.filter(v => v !== value) : (value === undefined ? current : [...current, value]);
  }
  const nextFilters = pruneDisabled({ ...prevFilters, [key]: nextValues as ActiveFilters[typeof key] });
  const updated = withFilterSetEnabledFromCategories(
    { ...target, filters: nextFilters },
    nextFilters,
    prevFilters,
  );
  return {
    sets: list.map(s => (s.id === updated.id ? updated : s)),
    activeId: updated.id,
  };
}

/**
 * Whether a write to the named set added a value in `key` (a filter-icon click
 * that should filter even while the master switch is off).
 */
export function namedFilterWriteAdds(
  prevSets: readonly FilterSet[],
  nextSets: readonly FilterSet[],
  name: string,
  key: 'sources' | 'targets' | 'types' | 'dpts',
): boolean {
  const before = (findFilterSetByName(prevSets, name)?.filters[key] ?? []) as readonly (string | number)[];
  const after = (findFilterSetByName(nextSets, name)?.filters[key] ?? []) as readonly (string | number)[];
  return after.some(v => !before.includes(v));
}

export function createFilterSet(
  partial?: Partial<Pick<FilterSet, 'id' | 'name' | 'enabled' | 'filters'>>,
): FilterSet {
  return {
    id: partial?.id ?? newFilterSetId(),
    name: partial?.name != null && partial.name.trim() !== ''
      ? partial.name
      : FILTER_SET_NAME_PLACEHOLDER,
    enabled: partial?.enabled !== false,
    // Always clone arrays — a shallow `{ ...DEFAULT_FILTERS }` would share
    // `sources`/`targets`/… with the constant; mutating one set then leaked
    // into the next "+" empty set.
    filters: partial?.filters
      ? cloneActiveFilters({ ...emptyActiveFilters(), ...partial.filters })
      : emptyActiveFilters(),
  };
}

/** Single empty set — default workspace / first paint. */
export function defaultFilterSets(): FilterSet[] {
  return [createFilterSet({ id: 'fs-default', name: DEFAULT_FILTER_SET_NAME })];
}

export const DEFAULT_FILTER_SET_ID = 'fs-default';

/** The set that stays first and keeps the name Default. */
export function pinnedFilterSetId(sets: readonly FilterSet[]): string | null {
  if (sets.length === 0) return null;
  const byId = sets.find(s => s.id === DEFAULT_FILTER_SET_ID);
  if (byId) return byId.id;
  const byName = sets.find(s => s.name === DEFAULT_FILTER_SET_NAME);
  if (byName) return byName.id;
  return sets[0]!.id;
}

export function isPinnedFilterSet(sets: readonly FilterSet[], id: string): boolean {
  return pinnedFilterSetId(sets) === id;
}

/**
 * The pinned set is index 0 and named Default. Same array when that already holds.
 */
export function pinDefaultFilterSet(sets: FilterSet[]): FilterSet[] {
  if (sets.length === 0) return sets;
  const id = pinnedFilterSetId(sets);
  const index = sets.findIndex(s => s.id === id);
  if (index < 0) return sets;
  const current = sets[index]!;
  const named = current.name === DEFAULT_FILTER_SET_NAME
    ? current
    : { ...current, name: DEFAULT_FILTER_SET_NAME };
  if (index === 0 && named === current) return sets;
  return [named, ...sets.slice(0, index), ...sets.slice(index + 1)];
}

/** Wrap a legacy single `ActiveFilters` as one set (flat URL target). */
export function filterSetsFromFilters(
  filters: ActiveFilters,
  name = DEFAULT_FILTER_SET_NAME,
): FilterSet[] {
  return [createFilterSet({ id: 'fs-default', name, filters })];
}

/** Deep-enough copy of a set (filters object cloned; arrays shared-safe via spread). */
export function cloneFilterSet(
  set: FilterSet,
  next?: Partial<Pick<FilterSet, 'id' | 'name' | 'enabled'>>,
): FilterSet {
  return {
    id: next?.id ?? newFilterSetId(),
    name: next?.name ?? set.name,
    enabled: next?.enabled ?? set.enabled,
    filters: cloneActiveFilters(set.filters),
  };
}

/** Next free default name (`Set 1`, `Set 2`, …) among existing set names. */
function nextFilterSetName(sets: readonly FilterSet[]): string {
  const used = new Set(sets.map(s => s.name));
  let n = 1;
  while (used.has(`Set ${n}`)) n += 1;
  return `Set ${n}`;
}

function insertAfterFilterSet(
  sets: FilterSet[],
  afterId: string | undefined,
  created: FilterSet,
): FilterSet[] {
  if (!afterId) return [...sets, created];
  const i = sets.findIndex(s => s.id === afterId);
  if (i < 0) return [...sets, created];
  return [...sets.slice(0, i + 1), created, ...sets.slice(i + 1)];
}

export type AddFilterSetOpts = {
  /** Place immediately below this set (row +). */
  afterId?: string;
  /** Clone this set (kept for API callers; UI + always inserts empty). */
  duplicateId?: string;
  /** Insert on the line after the pinned first set. */
  atStart?: boolean;
};

/**
 * Insert a new filter set (empty, or a clone when `duplicateId` is set) and
 * select it. `atStart` inserts after the pinned first set; `afterId` /
 * duplicate → following line; otherwise append.
 */
export function addFilterSet(
  sets: FilterSet[],
  opts?: AddFilterSetOpts,
): {
  sets: FilterSet[];
  activeId: string;
} {
  const src = opts?.duplicateId
    ? sets.find(s => s.id === opts.duplicateId)
    : undefined;
  const created = src
    ? cloneFilterSet(src, { name: nextFilterSetName(sets) })
    : createFilterSet({ name: nextFilterSetName(sets) });
  const base = pinDefaultFilterSet(sets);
  if (opts?.atStart) {
    if (base.length === 0) return { sets: [created], activeId: created.id };
    return { sets: [base[0]!, created, ...base.slice(1)], activeId: created.id };
  }
  const afterId = opts?.afterId ?? opts?.duplicateId;
  return {
    sets: pinDefaultFilterSet(insertAfterFilterSet(base, afterId, created)),
    activeId: created.id,
  };
}

export function removeFilterSet(
  sets: FilterSet[],
  removeId: string,
  currentActiveId?: string,
): {
  sets: FilterSet[];
  activeId: string;
} {
  const pinned = pinDefaultFilterSet(sets);
  if (pinnedFilterSetId(pinned) === removeId || pinned.length <= 1) {
    const only = pinned[0] ?? createFilterSet({ id: DEFAULT_FILTER_SET_ID, name: DEFAULT_FILTER_SET_NAME });
    const list = pinned.length > 0 ? pinned : [only];
    const activeId = currentActiveId && list.some(s => s.id === currentActiveId)
      ? currentActiveId
      : list[0]!.id;
    return { sets: list, activeId };
  }
  const removeIdx = pinned.findIndex(s => s.id === removeId);
  const next = pinned.filter(s => s.id !== removeId);
  const list = pinDefaultFilterSet(next.length > 0 ? next : defaultFilterSets());
  if (currentActiveId && currentActiveId !== removeId && list.some(s => s.id === currentActiveId)) {
    return { sets: list, activeId: currentActiveId };
  }
  // Deleted the active set (or no current id): keep the row above, else the
  // set that slid into the same index.
  const neighborIdx = removeIdx > 0 ? removeIdx - 1 : 0;
  return { sets: list, activeId: list[Math.min(neighborIdx, list.length - 1)]!.id };
}

/**
 * Applied sets for matching: Power-on sets through `enabledFilters`, dropping
 * sets with no selections so an empty set cannot OR-widen to "match all".
 */
export function appliedFilterSets(sets: readonly FilterSet[]): ActiveFilters[] {
  const out: ActiveFilters[] = [];
  for (const set of sets) {
    if (set.enabled === false) continue;
    const applied = enabledFilters(set.filters);
    if (hasActiveFilters(applied)) out.push(applied);
  }
  return out;
}

/**
 * Leaf badge facet filters: only **active** categories (category Power on).
 * Per-entry `disabled` applies. Master / set Power are ignored by callers.
 */
export function filtersForFacetCounts(f: ActiveFilters): ActiveFilters {
  return enabledFilters(f);
}

/**
 * Facet filters for every set (set checkbox ignored; category Power honored).
 * Prefer {@link filtersForFacetCounts} on the open set for leaf badges.
 */
export function appliedFilterSetsForFacets(sets: readonly FilterSet[]): ActiveFilters[] {
  const out: ActiveFilters[] = [];
  for (const set of sets) {
    const applied = filtersForFacetCounts(set.filters);
    if (hasActiveFilters(applied)) out.push(applied);
  }
  return out;
}

/** Sum of leaf selections across all sets (badge total). */
export function countFilterSetsSelections(sets: readonly FilterSet[]): number {
  return sets.reduce((n, s) => n + countSelections(s.filters), 0);
}

/** True when at least one filter set has its Power on (independent of selections). */
export function hasAnyFilterSetEnabled(sets: readonly FilterSet[]): boolean {
  return sets.some(s => s.enabled !== false);
}

/**
 * Master filter Power from set-Power transitions:
 * - first set on (none → some) ⇒ master on
 * - last set off (some → none) ⇒ master off
 * Returns the next master value, or `null` when unchanged.
 */
export function masterEnabledFromFilterSetTransition(
  prevSets: readonly FilterSet[],
  nextSets: readonly FilterSet[],
): boolean | null {
  const wasAny = hasAnyFilterSetEnabled(prevSets);
  const nowAny = hasAnyFilterSetEnabled(nextSets);
  if (!wasAny && nowAny) return true;
  if (wasAny && !nowAny) return false;
  return null;
}

/**
 * Filter-set checkboxes are independent of leaf selections (checked / unchecked
 * only). Kept as an identity hook at former call sites.
 */
export function ensureSoleFilterSetActive(sets: readonly FilterSet[]): FilterSet[] {
  return sets as FilterSet[];
}

/** Unique union of source or target addresses across applied filter sets (Focus). */
export function unionAppliedFilterAddresses(
  applied: readonly ActiveFilters[],
  category: 'sources' | 'targets',
): string[] {
  return [...new Set(applied.flatMap(s => s[category]))];
}

/**
 * Unique source/target addresses of telegrams matching any applied SP filter set
 * (OR). Ignores Quick Filter and delta-context neighbours — only SP matches.
 */
export function addressesFromSpMatchingTelegrams(
  telegrams: readonly FilterableTelegram[],
  applied: readonly ActiveFilters[],
): { sources: string[]; targets: string[] } {
  if (applied.length === 0) return { sources: [], targets: [] };
  const known = spMatches.get(telegrams);
  if (known?.applied === applied) return known.addresses;
  return spMatches.set(
    telegrams,
    spMatchesFromPredecessor(telegrams, applied) ?? allSpMatches(telegrams, applied),
  ).addresses;
}

/** What the applied sets match in one buffer. */
interface SpMatches {
  applied: readonly ActiveFilters[];
  /** Matching telegrams per address. */
  sources: Map<string, number>;
  targets: Map<string, number>;
  /**
   * The addresses, as handed out. The same object for as long as the same
   * addresses match, so what is built on it (the Focus pane) is left alone.
   */
  addresses: { sources: string[]; targets: string[] };
}

// The matches per buffer, so that a live buffer is not matched in full again
// for every telegram that arrives.
const spMatches = createListMemo<FilterableTelegram, SpMatches>();

function allSpMatches(
  telegrams: readonly FilterableTelegram[],
  applied: readonly ActiveFilters[],
): SpMatches {
  const ctx = buildTelegramMatchContext(telegrams, applied);
  const sources = new Map<string, number>();
  const targets = new Map<string, number>();
  for (const t of telegrams) {
    if (!matchesAnyFilterSet(t, applied, ctx)) continue;
    if (t.source_address) sources.set(t.source_address, (sources.get(t.source_address) ?? 0) + 1);
    if (t.target_address) targets.set(t.target_address, (targets.get(t.target_address) ?? 0) + 1);
  }
  return { applied, sources, targets, addresses: { sources: [...sources.keys()], targets: [...targets.keys()] } };
}

/**
 * The matches of the buffer `telegrams` was edited from, adjusted by the edit.
 * Null when there is no such buffer with matches for the same sets, or when
 * the sets filter by Read outcome and the edit holds a Read or Response (a
 * Response changes the outcome of a Read that stayed).
 */
function spMatchesFromPredecessor(
  telegrams: readonly FilterableTelegram[],
  applied: readonly ActiveFilters[],
): SpMatches | null {
  const before = spMatches.before(telegrams);
  if (!before || before.value.applied !== applied) return null;
  const { added, removed } = edgeMembers(telegrams, before.edge);
  if (needsReadOutcomeContext(applied)) {
    for (const t of added) if (isGroupRead(t) || isGroupResponse(t)) return null;
    for (const t of removed) if (isGroupRead(t) || isGroupResponse(t)) return null;
  }
  const ctx = buildTelegramMatchContext(telegrams, applied);
  let { sources, targets } = before.value;
  let counted = false;
  let reshaped = false;
  const step = (map: Map<string, number>, address: string, delta: number): boolean => {
    const next = (map.get(address) ?? 0) + delta;
    if (next < 0) return false;
    if (next === 0) {
      map.delete(address);
      reshaped = true;
    } else {
      if (!map.has(address)) reshaped = true;
      map.set(address, next);
    }
    return true;
  };
  const apply = (t: FilterableTelegram, delta: number): boolean => {
    if (!matchesAnyFilterSet(t, applied, ctx)) return true;
    if (!counted) {
      sources = new Map(sources);
      targets = new Map(targets);
      counted = true;
    }
    return (!t.source_address || step(sources, t.source_address, delta))
      && (!t.target_address || step(targets, t.target_address, delta));
  };
  for (const t of added) if (!apply(t, 1)) return null;
  for (const t of removed) if (!apply(t, -1)) return null;
  if (!counted) return before.value;
  return {
    applied,
    sources,
    targets,
    addresses: reshaped
      ? { sources: [...sources.keys()], targets: [...targets.keys()] }
      : before.value.addresses,
  };
}

// The limits last made from one set of matched addresses.
const focusLimits = new WeakMap<object, {
  applied: readonly ActiveFilters[];
  limits: { sources: string[]; targets: string[] };
}>();

/**
 * Focus limits: filter-set selections ∪ addresses from SP-matched telegrams.
 * The same object for as long as the sets and the matched addresses are.
 */
export function focusAddressesFromAppliedFilters(
  applied: readonly ActiveFilters[],
  telegrams: readonly FilterableTelegram[] = [],
): { sources: string[]; targets: string[] } {
  const selectedSources = unionAppliedFilterAddresses(applied, 'sources');
  const selectedTargets = unionAppliedFilterAddresses(applied, 'targets');
  if (applied.length === 0) {
    return { sources: selectedSources, targets: selectedTargets };
  }
  const fromSp = addressesFromSpMatchingTelegrams(telegrams, applied);
  const known = focusLimits.get(fromSp);
  if (known?.applied === applied) return known.limits;
  const limits = {
    sources: [...new Set([...selectedSources, ...fromSp.sources])],
    targets: [...new Set([...selectedTargets, ...fromSp.targets])],
  };
  focusLimits.set(fromSp, { applied, limits });
  return limits;
}

/**
 * Telegram matches when it matches any applied set (OR).
 * No applied sets ⇒ false (OR of zero predicates). Display paths treat an
 * empty applied list as unfiltered via `noMainFilter` / master-off instead.
 */
export function matchesAnyFilterSet(
  t: FilterableTelegram,
  applied: readonly ActiveFilters[],
  ctx?: TelegramMatchContext,
): boolean {
  if (applied.length === 0) return false;
  return applied.some(f => matchesTelegram(t, f, ctx));
}

/**
 * Effective SP Time-Delta window for live expansion across OR sets: max
 * before/after among sets that are filtering and have SP delta Power in play.
 * Falls back to zeros when none qualify.
 */
export function effectiveDeltaContextAcrossSets(
  applied: readonly ActiveFilters[],
  opts?: DeltaContextOpts,
): { before: number; after: number } {
  if (opts?.quickFilterActive) {
    // QF owns the window globally — callers pass the active set alone in that case.
    const first = applied[0];
    return first ? effectiveDeltaContext(first, opts) : { before: 0, after: 0 };
  }
  let before = 0;
  let after = 0;
  for (const f of applied) {
    const w = effectiveDeltaContext(f, opts);
    if (w.before > before) before = w.before;
    if (w.after > after) after = w.after;
  }
  return { before, after };
}

/** True when any applied set has per-message delta flags armed. */
export function deltaFlagsActiveAcrossSets(
  applied: readonly ActiveFilters[],
  opts?: DeltaContextOpts,
): boolean {
  return applied.some(f => deltaFlagsActive(f, opts));
}

/**
 * True when the side-panel Time-Delta-Context window is in play: the SP filters,
 * its Time-Delta Power is on and a window is set. Only then does it cap the
 * Quick-Filter window; otherwise the QF window is free.
 */
export function spCapsQfDelta(f: ActiveFilters): boolean {
  return f.deltaContextEnabled
    && categoryHasSelections(f, 'delta')
    && hasActiveFilters(enabledFilters(f));
}

/**
 * Keeps Quick-Filter before/after ≥ 0. While the SP Time-Delta-Context window is
 * in play ({@link spCapsQfDelta}), also clamps to it (`deltaBeforeMs` /
 * `deltaAfterMs`). Otherwise QF may use any window.
 */
export function clampQfDeltaToMax(f: ActiveFilters): ActiveFilters {
  const before = Math.max(0, f.qfDeltaBeforeMs || 0);
  const after = Math.max(0, f.qfDeltaAfterMs || 0);
  const capped = spCapsQfDelta(f);
  const qfDeltaBeforeMs = capped
    ? Math.min(before, Math.max(0, f.deltaBeforeMs || 0))
    : before;
  const qfDeltaAfterMs = capped
    ? Math.min(after, Math.max(0, f.deltaAfterMs || 0))
    : after;
  if (qfDeltaBeforeMs === f.qfDeltaBeforeMs && qfDeltaAfterMs === f.qfDeltaAfterMs) return f;
  return { ...f, qfDeltaBeforeMs, qfDeltaAfterMs };
}

/**
 * Overlay one telegram list's Quick-Filter Δt window onto filter state.
 * The side-panel max (`deltaBeforeMs` / `deltaAfterMs` / Power) stays as it is
 * and still caps the list window while that max is in play.
 */
export function withListQfDelta(
  f: ActiveFilters,
  d: { beforeMs: number; afterMs: number; enabled: boolean },
): ActiveFilters {
  return clampQfDeltaToMax({
    ...f,
    qfDeltaBeforeMs: Math.max(0, d.beforeMs || 0),
    qfDeltaAfterMs: Math.max(0, d.afterMs || 0),
    qfDeltaContextEnabled: d.enabled,
  });
}

/** Keeps only known Edit-filters section ids (URL / workspace sanitising). */
export function sanitizeDisabledCategories(values: unknown): FilterSection[] {
  if (!Array.isArray(values)) return [];
  return values.filter((v): v is FilterSection =>
    typeof v === 'string' && (FILTER_SECTIONS as string[]).includes(v));
}

/**
 * Whether the Quick Filter owns the Time-Delta-Context window.
 * Only while QF is actively filtering (open + enabled + pattern); otherwise
 * the side panel window and Power apply. Pass
 * `activeQuickFilter(...) !== null` as `filtering`.
 */
export function quickFilterOwnsDelta(filtering: boolean): boolean {
  return filtering;
}

/** Inputs for which Time-Delta window is shown. */
export interface DeltaContextOpts {
  /** `activeQuickFilter(...) !== null` — the Quick Filter is filtering. */
  quickFilterActive?: boolean;
  /**
   * Quick-Filter bar is open. The side-panel window is not a context source
   * while it is open: context is the Quick-Filter window, or nothing.
   */
  quickFilterOpen?: boolean;
  /** Side-panel filter master. False blocks the side-panel window. */
  filtersEnabled?: boolean;
  /**
   * Quick-Filter bar is open and its power is off. No context is shown,
   * including the side-panel window, unless the Focus filter is filtering.
   * The side-panel checkbox is separate.
   */
  quickFilterOpenPowerOff?: boolean;
  /**
   * Telegram-table display: context-power off hides the side-panel window too.
   * It does not change the side-panel checkbox. Absent leaves that window to
   * the side-panel power alone (history load).
   */
  contextPowerHidesSp?: boolean;
  /**
   * A Focus header power is on and has at least one address. Focus matches
   * are anchors. An open Quick Filter still uses its own window; a closed
   * one uses the side-panel window.
   */
  focusFilterActive?: boolean;
}

/**
 * The Quick-Filter window is the context source: the Quick Filter is
 * filtering, or its bar is open and the Focus filter is. An open bar never
 * falls back to the side-panel window.
 */
function qfWindowOwnsContext(opts?: DeltaContextOpts): boolean {
  return !!opts?.quickFilterActive || !!(opts?.quickFilterOpen && opts.focusFilterActive);
}

/**
 * A Time-Delta context exists only while something is actually filtering:
 * the side panel (master on and a selection), the Quick Filter, or the
 * Focus filter. An open Quick Filter never uses the side-panel window.
 * If it filters nothing and Focus does not either, there is no context.
 * `quickFilterActive` is `activeQuickFilter(...) !== null`.
 */
export function deltaContextPossible(
  f: ActiveFilters,
  opts?: DeltaContextOpts,
): boolean {
  if (opts?.quickFilterOpen && !opts.quickFilterActive && !opts.focusFilterActive) return false;
  if (opts?.quickFilterOpenPowerOff && !opts.focusFilterActive) return false;
  if (opts?.quickFilterActive || opts?.focusFilterActive) return true;
  if (opts?.filtersEnabled === false) return false;
  return hasActiveFilters(enabledFilters(f));
}

/**
 * The before/after window actually in effect. No window while context is not
 * possible ({@link deltaContextPossible}).
 * - Quick Filter filtering, or its bar open while Focus filters, with
 *   context-power on → QF values (SP-capped only while the SP window is in
 *   play). An open Quick Filter never falls back to the side-panel window.
 * - Context-power off hides the side-panel window in the table
 *   ({@link DeltaContextOpts.contextPowerHidesSp}).
 * - Otherwise the side-panel window, and only while its context-power is on.
 *   Focus filtering is enough; a side-panel selection is not required.
 */
export function effectiveDeltaContext(
  f: ActiveFilters,
  opts?: DeltaContextOpts,
): { before: number; after: number } {
  if (!deltaContextPossible(f, opts)) return { before: 0, after: 0 };
  if (qfWindowOwnsContext(opts) && f.qfDeltaContextEnabled) {
    const clamped = clampQfDeltaToMax(f);
    return { before: clamped.qfDeltaBeforeMs, after: clamped.qfDeltaAfterMs };
  }
  if (opts?.quickFilterOpen) return { before: 0, after: 0 };
  if (opts?.contextPowerHidesSp && !f.qfDeltaContextEnabled) return { before: 0, after: 0 };
  if (!f.deltaContextEnabled) return { before: 0, after: 0 };
  return {
    before: Math.max(0, f.deltaBeforeMs || 0),
    after: Math.max(0, f.deltaAfterMs || 0),
  };
}

/**
 * Whether per-message delta flags / ± controls participate.
 * Same gate and Power as {@link effectiveDeltaContext}.
 */
export function deltaFlagsActive(
  f: ActiveFilters,
  opts?: DeltaContextOpts,
): boolean {
  if (!deltaContextPossible(f, opts)) return false;
  if (qfWindowOwnsContext(opts) && f.qfDeltaContextEnabled) return true;
  if (opts?.quickFilterOpen) return false;
  if (opts?.contextPowerHidesSp && !f.qfDeltaContextEnabled) return false;
  return f.deltaContextEnabled;
}

/** Minimal telegram shape needed for in-memory filtering. */
export interface FilterableTelegram {
  source_address: string;
  target_address: string;
  /** Needed to classify Read outcomes (`timestamp|target` key). */
  timestamp?: string;
  simplified_type?: string | null;
  direction?: string | null;
  dpt_main?: number | null;
  dpt_sub?: number | null;
}

/** Optional buffer context for relational filters (Read outcomes). */
export interface TelegramMatchContext {
  readOutcomes?: ReadonlyMap<string, ReadOutcome>;
}

export function buildTelegramMatchContext(
  buffer: readonly FilterableTelegram[],
  filters: readonly ActiveFilters[],
): TelegramMatchContext | undefined {
  if (!needsReadOutcomeContext(filters)) return undefined;
  return { readOutcomes: classifyReadsInBuffer(buffer as { timestamp: string; target_address: string; source_address?: string; simplified_type?: string | null; telegram_type?: string | null }[]) };
}

function typeMatchesTelegram(
  t: FilterableTelegram,
  selected: readonly string[],
  ctx?: TelegramMatchContext,
): boolean {
  if (selected.length === 0) return true;
  const st = t.simplified_type ?? '';
  if (st === 'Read') {
    const plain = selected.includes('Read');
    const subs = selected.filter(isReadOutcomeType);
    if (subs.length === 0) return plain;
    if (plain) return true;
    if (!t.timestamp || !ctx?.readOutcomes) return false;
    const outcome = ctx.readOutcomes.get(readFollowKey({ timestamp: t.timestamp, target_address: t.target_address }));
    if (!outcome) return false;
    return subs.includes(readOutcomeTypeToken(outcome));
  }
  return selected.includes(st);
}

/**
 * Canonical DPT filter key: "1.001" with the sub, bare "1" without.
 * Matches the grammar of the backend's dpt_main query parameter.
 */
export function dptKey(main: number, sub?: number | null): string {
  return sub != null ? `${main}.${String(sub).padStart(3, '0')}` : `${main}`;
}

/** True if the telegram's DPT matches any key ("1" matches every 1.x). */
export function matchesDpt(keys: string[], main?: number | null, sub?: number | null): boolean {
  if (main == null) return false;
  return keys.some(k => k === `${main}` || k === dptKey(main, sub));
}

/**
 * Returns true if the telegram passes the active filters.
 * Used for both live in-memory filtering and history client-side filtering.
 * Pass `ctx` when any set uses Read outcome tokens so those can resolve.
 */
export function matchesTelegram(
  t: FilterableTelegram,
  f: ActiveFilters,
  ctx?: TelegramMatchContext,
): boolean {
  return matchesTelegramOmitting(t, f, null, ctx);
}

/**
 * Like {@link matchesTelegram}, but skips one filter category so facet badges
 * can count “buffer hits for this leaf given the other categories”.
 * Omitting `types` also skips directions (same Type category in the pane).
 */
export function matchesTelegramOmitting(
  t: FilterableTelegram,
  f: ActiveFilters,
  omit: FilterSection | null,
  ctx?: TelegramMatchContext,
): boolean {
  const srcOk = omit === 'sources'
    || f.sources.length === 0
    || f.sources.includes(t.source_address);
  const tgtOk = omit === 'targets'
    || f.targets.length === 0
    || f.targets.includes(t.target_address);
  const typeOk = omit === 'types' || typeMatchesTelegram(t, f.types, ctx);
  // Telegrams without a direction (older stored data) only pass when unfiltered.
  const dirOk = omit === 'types'
    || f.directions.length === 0
    || f.directions.includes(t.direction ?? '');
  const dptOk = omit === 'dpts'
    || f.dpts.length === 0
    || matchesDpt(f.dpts, t.dpt_main, t.dpt_sub);

  // All active filters combine with AND (#275). `sourceTargetRelation` is retained
  // on the type only for backward-compatible parsing of old `rel_st=OR` links; it no
  // longer affects matching. OR returns later as multiple filter instances (#370).
  return srcOk && tgtOk && typeOk && dirOk && dptOk;
}

export function hasActiveFilters(f: ActiveFilters): boolean {
  return (
    f.sources.length > 0 ||
    f.targets.length > 0 ||
    f.types.length > 0 ||
    f.directions.length > 0 ||
    f.dpts.length > 0
  );
}

export interface FilterCounts {
  sources: Record<string, number>;
  targets: Record<string, number>;
  types: Record<string, number>;
  directions: Record<string, number>;
  dpts: Record<string, number>;
}

export function emptyCounts(): FilterCounts {
  return { sources: {}, targets: {}, types: {}, directions: {}, dpts: {} };
}

function bump(bucket: Record<string, number>, key: string, delta: number) {
  const next = (bucket[key] ?? 0) + delta;
  if (next === 0) delete bucket[key];
  else bucket[key] = next;
}

function tally(
  counts: FilterCounts,
  t: FilterableTelegram,
  delta: number,
  outcomes?: ReadonlyMap<string, ReadOutcome>,
) {
  bump(counts.sources, t.source_address, delta);
  bump(counts.targets, t.target_address, delta);
  if (t.simplified_type === 'Read') {
    bump(counts.types, 'Read', delta);
    if (t.timestamp && outcomes) {
      const outcome = outcomes.get(readFollowKey({ timestamp: t.timestamp, target_address: t.target_address }));
      if (outcome) bump(counts.types, readOutcomeTypeToken(outcome), delta);
    }
  } else if (t.simplified_type) {
    bump(counts.types, t.simplified_type, delta);
  }
  if (t.direction) bump(counts.directions, t.direction, delta);
  if (t.dpt_main != null) {
    bump(counts.dpts, dptKey(t.dpt_main, t.dpt_sub), delta);
    // A bare-main option ("all 1.x") counts every subtype
    if (t.dpt_sub != null) bump(counts.dpts, `${t.dpt_main}`, delta);
  }
}

// The tallies per buffer: the filter pane and the app count the same published
// buffer in one render and share one result.
const countedBuffers = createListMemo<FilterableTelegram, FilterCounts>();

/**
 * The tallies of the buffer `telegrams` was edited from, adjusted by the edit.
 * Null when there is no such buffer, its tallies are not known, or the edit
 * holds a Read or Response (their outcome buckets need the whole buffer).
 */
function countsFromPredecessor(telegrams: readonly FilterableTelegram[]): FilterCounts | null {
  const before = countedBuffers.before(telegrams);
  if (!before) return null;
  const { added, removed } = edgeMembers(telegrams, before.edge);
  for (const t of added) if (isGroupRead(t) || isGroupResponse(t)) return null;
  for (const t of removed) if (isGroupRead(t) || isGroupResponse(t)) return null;
  return adjustFilterCounts(before.value, added, removed);
}

/**
 * Telegrams per filter option, for the count bubbles in the filter pane.
 * The result is shared between callers and must not be modified.
 */
export function countFilterOptions(telegrams: readonly FilterableTelegram[]): FilterCounts {
  return countedBuffers.get(telegrams)
    ?? countedBuffers.set(telegrams, countsFromPredecessor(telegrams) ?? countAllFilterOptions(telegrams));
}

function countAllFilterOptions(telegrams: readonly FilterableTelegram[]): FilterCounts {
  const outcomes = classifyReadsInBuffer(
    telegrams as { timestamp: string; target_address: string; source_address?: string; simplified_type?: string | null }[],
  );
  const counts = emptyCounts();
  for (const t of telegrams) tally(counts, t, 1, outcomes);
  return counts;
}

/**
 * Side-panel badge **x** (legacy dual badges): option tallies over the
 * SP-filtered buffer (`buffer` matched by one set or OR across applied sets).
 * Prefer {@link countFacetFilterOptions} for single-number leaf badges.
 */
export function countFilteredBufferOptions(
  buffer: readonly FilterableTelegram[],
  filters: ActiveFilters | readonly ActiveFilters[],
): FilterCounts {
  const applied = Array.isArray(filters) ? filters : [filters];
  if (applied.length === 0) return emptyCounts();
  const outcomes = classifyReadsInBuffer(
    buffer as { timestamp: string; target_address: string; source_address?: string; simplified_type?: string | null }[],
  );
  const ctx: TelegramMatchContext = { readOutcomes: outcomes };
  const filtered = buffer.filter(t => matchesAnyFilterSet(t, applied, ctx));
  const counts = emptyCounts();
  for (const t of filtered) tally(counts, t, 1, outcomes);
  return counts;
}

/**
 * Per-set category truths once, then leave-one-out for each facet section.
 * Same result as four leave-one-out matcher passes — far fewer includes.
 */
type FacetLookups = {
  sources: ReadonlySet<string> | null;
  targets: ReadonlySet<string> | null;
  directions: ReadonlySet<string> | null;
  filters: ActiveFilters;
};

function facetLookupsFor(f: ActiveFilters): FacetLookups {
  return {
    sources: f.sources.length > 0 ? new Set(f.sources) : null,
    targets: f.targets.length > 0 ? new Set(f.targets) : null,
    directions: f.directions.length > 0 ? new Set(f.directions) : null,
    filters: f,
  };
}

function facetHitsOmitting(
  t: FilterableTelegram,
  lookups: readonly FacetLookups[],
  ctx: TelegramMatchContext,
): Record<FilterSection, boolean> {
  const hit: Record<FilterSection, boolean> = {
    sources: false,
    targets: false,
    types: false,
    dpts: false,
  };
  for (const look of lookups) {
    const f = look.filters;
    const srcOk = look.sources == null || look.sources.has(t.source_address);
    const tgtOk = look.targets == null || look.targets.has(t.target_address);
    const typeOk = typeMatchesTelegram(t, f.types, ctx);
    const dirOk = look.directions == null || look.directions.has(t.direction ?? '');
    const dptOk = f.dpts.length === 0 || matchesDpt(f.dpts, t.dpt_main, t.dpt_sub);
    // omit sources → other categories must pass
    if (!hit.sources && tgtOk && typeOk && dirOk && dptOk) hit.sources = true;
    if (!hit.targets && srcOk && typeOk && dirOk && dptOk) hit.targets = true;
    // omit types also skips directions (same pane category)
    if (!hit.types && srcOk && tgtOk && dptOk) hit.types = true;
    if (!hit.dpts && srcOk && tgtOk && typeOk && dirOk) hit.dpts = true;
    if (hit.sources && hit.targets && hit.types && hit.dpts) break;
  }
  return hit;
}

/** Tally only the keys for one filter category (facet leaf / group badges). */
function tallySection(
  counts: FilterCounts,
  section: FilterSection,
  t: FilterableTelegram,
  delta: number,
  outcomes?: ReadonlyMap<string, ReadOutcome>,
): void {
  if (section === 'sources') {
    bump(counts.sources, t.source_address, delta);
    return;
  }
  if (section === 'targets') {
    bump(counts.targets, t.target_address, delta);
    return;
  }
  if (section === 'dpts') {
    if (t.dpt_main != null) {
      bump(counts.dpts, dptKey(t.dpt_main, t.dpt_sub), delta);
      if (t.dpt_sub != null) bump(counts.dpts, `${t.dpt_main}`, delta);
    }
    return;
  }
  // types (+ directions): same category header in the pane.
  if (t.simplified_type === 'Read') {
    bump(counts.types, 'Read', delta);
    if (t.timestamp && outcomes) {
      const outcome = outcomes.get(readFollowKey({ timestamp: t.timestamp, target_address: t.target_address }));
      if (outcome) bump(counts.types, readOutcomeTypeToken(outcome), delta);
    }
  } else if (t.simplified_type) {
    bump(counts.types, t.simplified_type, delta);
  }
  if (t.direction) bump(counts.directions, t.direction, delta);
}

// The facet tallies per buffer, each for the filters they were made with.
const facetCounted = createListMemo<FilterableTelegram, { filters: string; counts: FilterCounts }>();

/**
 * Side-panel leaf badge **y**: per-option tallies over the buffer after the
 * *other* categories filter (leave-one-category-out). OR across applied sets.
 * Empty applied sets ⇒ same as {@link countFilterOptions}.
 * The result is shared between callers and must not be modified.
 */
export function countFacetFilterOptions(
  buffer: readonly FilterableTelegram[],
  filters: ActiveFilters | readonly ActiveFilters[],
): FilterCounts {
  const applied = Array.isArray(filters) ? filters : [filters];
  if (applied.length === 0) return countFilterOptions(buffer);
  // The pane builds its facet filters anew for every tally: told apart by content.
  const key = JSON.stringify(applied);
  const known = facetCounted.get(buffer);
  if (known?.filters === key) return known.counts;
  const counts = facetCountsFromPredecessor(buffer, applied, key) ?? countAllFacetOptions(buffer, applied);
  facetCounted.set(buffer, { filters: key, counts });
  return counts;
}

function tallyFacets(
  counts: FilterCounts,
  t: FilterableTelegram,
  delta: number,
  applied: readonly ActiveFilters[],
  ctx: TelegramMatchContext,
  lookups?: readonly FacetLookups[],
): void {
  const hit = facetHitsOmitting(
    t,
    lookups ?? applied.map(facetLookupsFor),
    ctx,
  );
  for (const section of FILTER_SECTIONS) {
    if (hit[section]) tallySection(counts, section, t, delta, ctx.readOutcomes);
  }
}

function countAllFacetOptions(
  buffer: readonly FilterableTelegram[],
  applied: readonly ActiveFilters[],
): FilterCounts {
  const outcomes = classifyReadsInBuffer(
    buffer as { timestamp: string; target_address: string; source_address?: string; simplified_type?: string | null }[],
  );
  const ctx: TelegramMatchContext = { readOutcomes: outcomes };
  const lookups = applied.map(facetLookupsFor);
  const counts = emptyCounts();
  for (const t of buffer) tallyFacets(counts, t, 1, applied, ctx, lookups);
  return counts;
}

/**
 * The facet tallies of the buffer `buffer` was edited from, adjusted by the
 * edit. Null when there is no such buffer with tallies for the same filters,
 * or when the edit holds a Read or Response (a Response changes the outcome of
 * a Read that stayed, and with it what that Read matches and counts as).
 */
function facetCountsFromPredecessor(
  buffer: readonly FilterableTelegram[],
  applied: readonly ActiveFilters[],
  key: string,
): FilterCounts | null {
  const before = facetCounted.before(buffer);
  if (!before || before.value.filters !== key) return null;
  const { added, removed } = edgeMembers(buffer, before.edge);
  if (added.length === 0 && removed.length === 0) return before.value.counts;
  for (const t of added) if (isGroupRead(t) || isGroupResponse(t)) return null;
  for (const t of removed) if (isGroupRead(t) || isGroupResponse(t)) return null;
  const base = before.value.counts;
  const counts: FilterCounts = {
    sources: { ...base.sources },
    targets: { ...base.targets },
    types: { ...base.types },
    directions: { ...base.directions },
    dpts: { ...base.dpts },
  };
  // No Read among them, so their matches need no outcomes.
  const ctx: TelegramMatchContext = {};
  const lookups = applied.map(facetLookupsFor);
  for (const t of added) tallyFacets(counts, t, 1, applied, ctx, lookups);
  for (const t of removed) tallyFacets(counts, t, -1, applied, ctx, lookups);
  return counts;
}

/**
 * True when the side-panel filter leaves nothing of a non-empty buffer:
 * `counts` (y, whole buffer) has telegrams, `filteredCounts` (x, SP-filtered)
 * has none. Every telegram is tallied under exactly one source, so the source
 * buckets tell whether any telegram was counted. Unknown tallies ⇒ false.
 */
export function spFilterLeavesNothing(
  counts: FilterCounts | null | undefined,
  filteredCounts: FilterCounts | null | undefined,
): boolean {
  if (!counts || !filteredCounts) return false;
  const any = (bucket: Record<string, number>) => Object.keys(bucket).length > 0;
  return any(counts.sources) && !any(filteredCounts.sources);
}

/** True when the side panel should compute/show full-SP filtered tallies. */
export function needFilteredBufferCounts(
  filtersEnabled: boolean,
  filters: ActiveFilters | readonly ActiveFilters[],
): boolean {
  if (!filtersEnabled) return false;
  if (Array.isArray(filters)) return filters.length > 0;
  return hasActiveFilters(enabledFilters(filters as ActiveFilters));
}

/** Counts as last produced, and whether they still follow their list. */
export interface TrackedCounts {
  counts: FilterCounts;
  live: boolean;
}

/**
 * Option counts for `list`: the one path the Group Monitor and History take.
 * Only an open side pane (Filter, Focus) reads them, so `need` says whether
 * one is open.
 *
 * - `need` false: nothing is tallied and the last counts come back unchanged.
 * - `need` true, the last counts are live, and `edit` is how `list` differs
 *   from their list: only the edit is tallied.
 * - otherwise `list` is counted in full, as when a pane opens again.
 */
export function resolveFilterCounts(
  prev: TrackedCounts | null,
  list: readonly FilterableTelegram[],
  need: boolean,
  edit?: { added: readonly FilterableTelegram[]; removed: readonly FilterableTelegram[] } | null,
): FilterCounts {
  if (!need) return prev?.counts ?? emptyCounts();
  if (prev?.live && edit) {
    // Read outcome buckets are relational — a Response can reclassify an older
    // Read. Fall back to a full recount when the edit touches Read/Response.
    const relational = [...edit.added, ...edit.removed].some(
      t => isGroupRead(t) || isGroupResponse(t),
    );
    if (!relational) return adjustFilterCounts(prev.counts, edit.added, edit.removed);
  }
  return countFilterOptions(list);
}

/**
 * Same tallies as `countFilterOptions` after a short head insert and tail drop.
 * Zeroed keys are removed so the result matches a full recount.
 * Does not refresh relational Read outcome buckets — callers must full-recount
 * when the edit includes Read/Response telegrams.
 */
export function adjustFilterCounts(
  base: FilterCounts,
  added: readonly FilterableTelegram[],
  removed: readonly FilterableTelegram[],
): FilterCounts {
  if (added.length === 0 && removed.length === 0) return base;
  const counts: FilterCounts = {
    sources: { ...base.sources },
    targets: { ...base.targets },
    types: { ...base.types },
    directions: { ...base.directions },
    dpts: { ...base.dpts },
  };
  for (const t of added) tally(counts, t, 1);
  for (const t of removed) tally(counts, t, -1);
  return counts;
}
