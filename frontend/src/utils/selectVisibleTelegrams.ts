import type { Telegram } from '../hooks/useWebSocket';
import { anchorKey } from './anchorKey';
import { expandWithDeltaContext, type ContextSideFlags } from './deltaContextExpansion';
import { forceIncludeKeys } from './forceIncludeKeys';
import { visibleMarkedKeysFrom, type MarkReasonsMap } from './markReasons';
import { classifyReadsInBuffer } from './groupValueEvents';
import {
  activeQuickFilter,
  quickFilterNeedsReadOutcomes,
  type QuickFilterColumnEnabled,
  type QuickPatterns,
} from './quickFilter';
import {
  DEFAULT_FILTERS,
  buildTelegramMatchContext,
  deltaFlagsActive,
  deltaFlagsActiveAcrossSets,
  effectiveDeltaContext,
  effectiveDeltaContextAcrossSets,
  matchesAnyFilterSet,
  needsReadOutcomeContext,
  quickFilterOwnsDelta,
  type ActiveFilters,
  type DeltaContextOpts,
} from '../types/filters';

const EMPTY_KEY_SET: ReadonlySet<string> = new Set();

export interface SelectVisibleOpts {
  /**
   * Applied filter sets (each already through `enabledFilters`, empty sets
   * omitted). OR'd together. A single set preserves classic AND behaviour.
   * Master off or an empty list ⇒ every row matches (classic “no filter”).
   * Empty sets never OR-widen: they are dropped before this list is built.
   */
  filterSets: ActiveFilters[];
  /**
   * Active set (for QF-owned Time-Delta window). Falls back to `filterSets[0]`.
   */
  activeFilters?: ActiveFilters;
  /** Master filter toggle (#370). When false, every row matches. */
  filtersEnabled: boolean;
  quickFilterOpen: boolean;
  quickFilterEnabled: boolean;
  quickPatterns: QuickPatterns;
  quickColumnEnabled?: QuickFilterColumnEnabled;
  flaggedBeforeKeys: readonly string[];
  flaggedAfterKeys: readonly string[];
  contextForAllMatches: boolean;
  markReasons: MarkReasonsMap;
  /**
   * Devices whose Focus filter is on. Absent or empty: source focus is not
   * filtering. Callers pass this only while the header power is on.
   */
  focusSources?: readonly string[];
  /**
   * Group addresses whose Focus filter is on. Absent or empty: target focus
   * is not filtering. Callers pass this only while the header power is on.
   */
  focusTargets?: readonly string[];
}

/**
 * Master off or zero applied sets ⇒ every row passes (classic allow-all).
 * Callers still drop empty sets from OR so they cannot widen other sets.
 */
function noMainFilter(opts: SelectVisibleOpts): boolean {
  return !opts.filtersEnabled || opts.filterSets.length === 0;
}

function deltaSourceFilters(opts: SelectVisibleOpts): ActiveFilters[] {
  if (opts.filterSets.length === 0) return [];
  return opts.filterSets;
}

function activeDeltaFilters(opts: SelectVisibleOpts): ActiveFilters | undefined {
  return opts.activeFilters ?? opts.filterSets[0];
}

function focusIsFiltering(opts: SelectVisibleOpts): boolean {
  return (opts.focusSources?.length ?? 0) > 0 || (opts.focusTargets?.length ?? 0) > 0;
}

/** Address predicate, or null when neither Focus header is filtering. */
function focusPredicate(opts: SelectVisibleOpts): ((t: Telegram) => boolean) | null {
  const src = opts.focusSources?.length ? new Set(opts.focusSources) : null;
  const tgt = opts.focusTargets?.length ? new Set(opts.focusTargets) : null;
  if (!src && !tgt) return null;
  return (t) => (!src || src.has(t.source_address)) && (!tgt || tgt.has(t.target_address));
}

/**
 * Open Quick Filter owns the window while it filters, and also while Focus
 * filters and the bar is open (never the side-panel window). Closed bar:
 * the side-panel window, including when only Focus filters.
 */
function qfWindowOwns(qfFiltering: boolean, opts: SelectVisibleOpts): boolean {
  return qfFiltering || (opts.quickFilterOpen && focusIsFiltering(opts));
}

function deltaContextOpts(opts: SelectVisibleOpts, qfFiltering: boolean): DeltaContextOpts {
  return {
    quickFilterActive: qfFiltering,
    quickFilterOpen: opts.quickFilterOpen,
    filtersEnabled: opts.filtersEnabled,
    quickFilterOpenPowerOff: opts.quickFilterOpen && !opts.quickFilterEnabled,
    contextPowerHidesSp: true,
    focusFilterActive: focusIsFiltering(opts),
  };
}

/**
 * Whether a filter decides which rows are shown: a main (side panel) filter
 * that is switched on and has a selection, or a Quick Filter that is open,
 * enabled and has a pattern. The buffer count then reads "shown / total".
 */
function qfOpts(sorted: readonly Telegram[] | undefined, opts: SelectVisibleOpts) {
  if (!quickFilterNeedsReadOutcomes(opts.quickPatterns, opts.quickColumnEnabled)) return undefined;
  if (!sorted) return undefined;
  return { readOutcomes: classifyReadsInBuffer(sorted) };
}

function activeQf(opts: SelectVisibleOpts, sorted?: readonly Telegram[]) {
  return activeQuickFilter(
    opts.quickFilterOpen,
    opts.quickFilterEnabled,
    opts.quickPatterns,
    opts.quickColumnEnabled,
    qfOpts(sorted, opts),
  );
}

export function filtersVisibleRows(opts: SelectVisibleOpts): boolean {
  if (!noMainFilter(opts)) return true;
  if (focusIsFiltering(opts)) return true;
  return activeQf(opts) !== null;
}

/**
 * Filter / delta / flag opts that decide the matched list before force-include.
 * Selection and rail marks only change `markReasons` and can re-apply
 * `forceIncludeKeys` without rescanning the buffer.
 */
export function sameStructuralVisibleOpts(a: SelectVisibleOpts, b: SelectVisibleOpts): boolean {
  return a.filterSets === b.filterSets
    && a.activeFilters === b.activeFilters
    && a.filtersEnabled === b.filtersEnabled
    && a.quickFilterOpen === b.quickFilterOpen
    && a.quickFilterEnabled === b.quickFilterEnabled
    && a.quickPatterns === b.quickPatterns
    && a.quickColumnEnabled === b.quickColumnEnabled
    && a.flaggedBeforeKeys === b.flaggedBeforeKeys
    && a.flaggedAfterKeys === b.flaggedAfterKeys
    && a.contextForAllMatches === b.contextForAllMatches
    && a.focusSources === b.focusSources
    && a.focusTargets === b.focusTargets;
}

/**
 * How a live prepend can update the visible list.
 * `identity` — every row stays, return the sorted array itself.
 * `incremental` — window is off and nothing pulls older rows back in, so only
 * the new and dropped rows need the predicate.
 * `full` — a delta window or per-row flags can change rows that were already published.
 *
 * Rail / mouse marks alone do not force `full`: they are re-applied with
 * `forceIncludeKeys` on top of the matched list.
 */
export function visibleSelectionMode(opts: SelectVisibleOpts): 'identity' | 'incremental' | 'full' {
  const quick = activeQf(opts);
  const qfFiltering = quickFilterOwnsDelta(quick !== null);
  const deltaOpts = deltaContextOpts(opts, qfFiltering);
  const useQfWindow = qfWindowOwns(qfFiltering, opts);
  const { before, after } = useQfWindow
    ? effectiveDeltaContext(activeDeltaFilters(opts) ?? DEFAULT_FILTERS, deltaOpts)
    : effectiveDeltaContextAcrossSets(deltaSourceFilters(opts), deltaOpts);
  const flags = (useQfWindow
    ? deltaFlagsActive(activeDeltaFilters(opts) ?? DEFAULT_FILTERS, deltaOpts)
    : deltaFlagsActiveAcrossSets(deltaSourceFilters(opts), deltaOpts))
    && (opts.flaggedBeforeKeys.length > 0 || opts.flaggedAfterKeys.length > 0);
  // Read outcome filters (SP or Type QF) are relational — a Response reclassifies older Reads.
  if (!noMainFilter(opts) && needsReadOutcomeContext(opts.filterSets)) return 'full';
  if (quickFilterNeedsReadOutcomes(opts.quickPatterns, opts.quickColumnEnabled)) return 'full';
  if (before > 0 || after > 0 || flags) return 'full';
  if (noMainFilter(opts) && !quick && !focusIsFiltering(opts)) return 'identity';
  return 'incremental';
}

/** Side-panel and Quick Filter match. Ignores Focus, delta windows, and marks. */
export function matchFilterTelegram(opts: SelectVisibleOpts): (t: Telegram) => boolean {
  const sets = opts.filterSets;
  const noFilter = noMainFilter(opts);
  const quick = activeQf(opts);
  if (noFilter && !quick) return () => true;
  // Incremental path never has Read outcome tokens (see visibleSelectionMode).
  return (t) => (noFilter || matchesAnyFilterSet(t, sets)) && (!quick || quick(t));
}

/** Primary match for an incremental prepend. Ignores delta windows and marks. */
export function matchVisibleTelegram(opts: SelectVisibleOpts): (t: Telegram) => boolean {
  const base = matchFilterTelegram(opts);
  const focus = focusPredicate(opts);
  if (!focus) return base;
  return (t) => base(t) && focus(t);
}

export interface SelectVisibleResult {
  /** Matched (+ delta-expanded) rows before force-including marks/selection. */
  matchedItems: Telegram[];
  /**
   * Side-panel and Quick Filter matches before Focus and before delta
   * expansion. The Focus pane counts these, including rows Focus hides.
   */
  filterMatches: Telegram[];
  /** Final visible rows, including force-included marks/selection. */
  items: Telegram[];
  contextKeys: Set<string>;
}

/** Apply non-hidden mark / mouse-selection keys on top of a matched list. */
export function applyForceIncludedMarks(
  sorted: readonly Telegram[],
  matchedItems: readonly Telegram[],
  markReasons: MarkReasonsMap,
): Telegram[] {
  const forcedMarks = new Set(visibleMarkedKeysFrom(markReasons));
  return forceIncludeKeys(sorted, matchedItems, anchorKey, forcedMarks);
}

/**
 * Force-included marks/selection that are not filter matches or flagged
 * anchors must not become ± context anchors (#343). Fold them into
 * `contextKeys` so the table hides context buttons (and can wash them as
 * context). Structural context keys from delta expansion stay as they are.
 *
 * Force-only keys are in `contextKeys` but not in `matchedItems`; expanded
 * context keys are in both — callers that care about relational delta
 * (live prepend stepping) should use {@link hasExpandedContextKeys}.
 */
export function withForceIncludedContextKeys(
  matchedItems: readonly Telegram[],
  structuralContextKeys: ReadonlySet<string>,
  markReasons: MarkReasonsMap,
): Set<string> {
  const forced = visibleMarkedKeysFrom(markReasons);
  if (forced.length === 0) {
    return structuralContextKeys instanceof Set
      ? structuralContextKeys
      : new Set(structuralContextKeys);
  }
  const next = new Set(structuralContextKeys);
  const anchors = new Set<string>();
  for (const t of matchedItems) {
    const k = anchorKey(t);
    if (!structuralContextKeys.has(k)) anchors.add(k);
  }
  for (const k of forced) {
    if (!anchors.has(k)) next.add(k);
  }
  return next;
}

/**
 * True when `contextKeys` still contains a delta-expanded context row
 * (present in `matchedItems`). Force-include-only overlays do not count —
 * they must not block incremental live prepends.
 */
export function hasExpandedContextKeys(
  matchedItems: readonly Telegram[],
  contextKeys: ReadonlySet<string>,
): boolean {
  if (contextKeys.size === 0) return false;
  for (const t of matchedItems) {
    if (contextKeys.has(anchorKey(t))) return true;
  }
  return false;
}

/**
 * Drops Time-Delta-Context rows when no anchor (match / pin) row remains in
 * `rows`. Pinned keys (marks, table selection) still count as anchors so
 * force-included overlays are not stripped.
 */
export function dropOrphanStructuralContextRows(
  rows: readonly Telegram[],
  contextKeys: ReadonlySet<string> | undefined,
  pinnedRowKeys?: ReadonlySet<string>,
): Telegram[] {
  if (!contextKeys?.size || rows.length === 0) return rows as Telegram[];
  const isStructuralContext = (t: Telegram) => {
    const k = anchorKey(t);
    return contextKeys.has(k) && !pinnedRowKeys?.has(k);
  };
  if (rows.some(t => !isStructuralContext(t))) return rows as Telegram[];
  return rows.filter(t => !isStructuralContext(t));
}

/**
 * Main-filter + QF-anchor + Time-Delta-Context expand + force-include of
 * non-hidden marks. `sorted` must already be in display sort order.
 */
export function selectVisibleTelegrams(
  sorted: readonly Telegram[],
  opts: SelectVisibleOpts,
): SelectVisibleResult {
  // No side-panel filter, no Quick Filter, no Focus filter, no window: the
  // sorted list is the matched list. Returning it avoids a boolean array over
  // the whole buffer. Marks still go through force-include (usually a no-op
  // when every row is already visible).
  if (visibleSelectionMode(opts) === 'identity') {
    const matchedItems = sorted as Telegram[];
    return {
      matchedItems,
      filterMatches: matchedItems,
      items: applyForceIncludedMarks(sorted, matchedItems, opts.markReasons),
      // Every row is a primary match; marks cannot invent non-match context.
      contextKeys: new Set(),
    };
  }

  const sets = opts.filterSets;
  const noFilter = noMainFilter(opts);
  const quick = activeQf(opts, sorted);
  const focus = focusPredicate(opts);
  const matchCtx = noFilter ? undefined : buildTelegramMatchContext(sorted, sets);
  const baseMatches = sorted.map(t =>
    (noFilter || matchesAnyFilterSet(t, sets, matchCtx)) && (!quick || quick(t)),
  );
  // Context expands around rows the list keeps. A side-panel or Quick Filter
  // match that Focus drops is not an anchor.
  const matches = focus
    ? sorted.map((t, i) => baseMatches[i] && focus(t))
    : baseMatches;
  const filterMatches: Telegram[] = [];
  for (let i = 0; i < sorted.length; i++) {
    if (baseMatches[i]) filterMatches.push(sorted[i]);
  }

  const qfFiltering = quickFilterOwnsDelta(quick !== null);
  const deltaOpts = deltaContextOpts(opts, qfFiltering);
  const active = activeDeltaFilters(opts);
  const useQfWindow = qfWindowOwns(qfFiltering, opts);
  const { before, after } = useQfWindow
    ? effectiveDeltaContext(active ?? DEFAULT_FILTERS, deltaOpts)
    : effectiveDeltaContextAcrossSets(deltaSourceFilters(opts), deltaOpts);
  const flagsOn = useQfWindow
    ? deltaFlagsActive(active ?? DEFAULT_FILTERS, deltaOpts)
    : deltaFlagsActiveAcrossSets(deltaSourceFilters(opts), deltaOpts);
  const flags: ContextSideFlags = flagsOn
    ? { before: new Set(opts.flaggedBeforeKeys), after: new Set(opts.flaggedAfterKeys) }
    : { before: EMPTY_KEY_SET, after: EMPTY_KEY_SET };

  const expanded = expandWithDeltaContext(
    sorted as Telegram[], matches, anchorKey, flags, before, after, opts.contextForAllMatches,
  );
  return {
    matchedItems: expanded.items,
    filterMatches,
    items: applyForceIncludedMarks(sorted, expanded.items, opts.markReasons),
    contextKeys: withForceIncludedContextKeys(
      expanded.items, expanded.contextKeys, opts.markReasons,
    ),
  };
}
