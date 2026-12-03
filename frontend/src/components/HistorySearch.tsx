import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import type { ListQfDelta } from '../utils/monitorViews';
import { applyToggleMany, flashLoss, lossGesture, soloExclusiveTurnOn, type ToggleGesture } from '../utils/toggleClick';
import { TelegramTable, type ListGotoRequest, type SortConfig, type SortKey } from './TelegramTable';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel, sortTelegrams } from '../utils/sortConfig';
import {
  DEFAULT_QUICK_FILTER_COLUMN_ENABLED,
  type QuickFilterColumnEnabled,
  type QuickPatterns,
} from '../utils/quickFilter';
import { selectVisibleTelegrams } from '../utils/selectVisibleTelegrams';
import { markReasonsForList } from '../utils/markReasons';
import type { Telegram } from '../hooks/useWebSocket';
import type { BuildingData } from './BuildingOverlay';
import { History, Clock, Download, AlertTriangle, Trash2, ChevronLeft, LineChart, RefreshCw, Link2, Check } from 'lucide-react';
import { HistoryLoader } from './HistoryLoader';
import { Visualizer } from './Visualizer';
import type { LegendListActions } from './legendListActions';
import { FilterPanel } from './FilterPanel';
import { GaReadPhaseProvider } from './GaReadPhase';
import { ResizablePane, PANE_HEADER_H, PANE_SEAM_Z, filterPaneSeamColor, filterStatusSeamFadeStyle, filterStatusSeamFill, filterStatusSeamThickness, isFilterStatusSeamOrange } from './ResizablePane';
import { loadHistoryTelegrams, type LoadedRange } from '../utils/historyLoad';
import { buildViewUrl, type VizViewState } from '../utils/viewUrl';
import { useOptionCounts } from '../hooks/useOptionCounts';
import {
  countFilterSetsSelections,
  enabledFilters,
  appliedFilterSets,
  filterSetsFromFilters,
  findFilterSetByName,
  hasActiveFilters,
  HISTORY_SEARCH_FILTER_SET_NAME,
  writeNamedFilterSetValues,
  DEFAULT_FILTERS,
  withListQfDelta,
  type ActiveFilters,
  type AddFilterSetOpts,
  type FilterOptions,
  type FilterSet,
} from '../types/filters';

function unionAppliedSelections(sets: readonly ActiveFilters[]): Pick<ActiveFilters, 'sources' | 'targets' | 'types' | 'dpts'> {
  const uniq = <T extends string | number>(arr: readonly T[]): T[] => [...new Set(arr)];
  return {
    sources: uniq(sets.flatMap(s => s.sources)),
    targets: uniq(sets.flatMap(s => s.targets)),
    types: uniq(sets.flatMap(s => s.types)),
    dpts: uniq(sets.flatMap(s => s.dpts)),
  };
}

export type LoaderTimeRange = {
  relValue: number;
  relUnit: 'seconds' | 'minutes' | 'hours' | 'days';
  startTime: string;
  endTime: string;
  /** Time point of the "time point ± offset" load (#566), datetime-local with seconds. */
  pointTime?: string;
};

interface HistorySearchProps {
  visibleColumns: { [key: string]: boolean };
  onToggleColumn?: (col: string) => void;
  /** Column-pref namespace for the embedded table (`list.<ns>.*`); absent → legacy global keys. */
  columnPrefNamespace?: string;
  loadLimit: number;
  filterOptions: FilterOptions;
  activeFilters: ActiveFilters;
  onFiltersChange: (f: ActiveFilters) => void;
  filterSets?: FilterSet[];
  activeFilterSetId?: string;
  onActiveFilterSetIdChange?: (id: string) => void;
  onFilterSetsChange?: (sets: FilterSet[]) => void;
  onAddFilterSet?: (opts?: AddFilterSetOpts) => void;
  onRemoveFilterSet?: (id: string) => void;
  onOpenSettings: () => void;
  projectLoaded?: boolean;
  /** Project building from the app. The pane and the charts share it. */
  building?: BuildingData | null;
  legendActions?: LegendListActions;
  selectedVisualizationTargets: string[];
  onVisualizationTargetsChange: (targets: string[] | ((prev: string[]) => string[])) => void;
  /** Shared-view state parsed from the URL — triggers an auto-load on mount (#150). */
  initialView?: VizViewState | null;
  /** Master filter switch, shared with the Group Monitor (#370, #436). */
  filtersEnabled?: boolean;
  onFiltersEnabledChange?: (enabled: boolean) => void;
  /** This History list's Quick-Filter Δt window. Not the side-panel max. */
  qfDelta: ListQfDelta;
  onQfDeltaChange: (next: ListQfDelta) => void;
}

export const HistorySearch: React.FC<HistorySearchProps> = ({
  visibleColumns, onToggleColumn, columnPrefNamespace, loadLimit, filterOptions, activeFilters, onFiltersChange,
  filterSets: filterSetsProp, activeFilterSetId, onActiveFilterSetIdChange,
  onFilterSetsChange, onAddFilterSet, onRemoveFilterSet,
  onOpenSettings,
  projectLoaded, building, legendActions, selectedVisualizationTargets, onVisualizationTargetsChange, initialView,
  filtersEnabled = true, onFiltersEnabledChange,
  qfDelta, onQfDeltaChange,
}) => {
  // This list's window over the shared filters. The side-panel max still caps it.
  const listFilters = useMemo(
    () => withListQfDelta(activeFilters, qfDelta),
    [activeFilters, qfDelta],
  );
  const filterSets = filterSetsProp?.length
    ? filterSetsProp
    : filterSetsFromFilters(activeFilters);
  const historyIconFilters = useMemo(
    () => findFilterSetByName(filterSets, HISTORY_SEARCH_FILTER_SET_NAME)?.filters,
    [filterSets],
  );
  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  const [isLoaderOpen, setIsLoaderOpen] = useState(false);
  const [metadata, setMetadata] = useState<{ total_count: number; limit_reached: boolean } | null>(null);
  const [sortConfig, setSortConfig] = useState<SortConfig>(readSortConfigPref);
  // Per-message Time-Delta-Context flags (#319) — local to this view, like marks.
  const [flaggedBeforeKeys, setFlaggedBeforeKeys] = useState<string[]>([]);
  const [flaggedAfterKeys, setFlaggedAfterKeys] = useState<string[]>([]);
  const [contextForAllMatches, setContextForAllMatches] = useState(true);
  // Rail marks + mouse selection — force-included so they stay visible under QF.
  const [markedKeys, setMarkedKeys] = useState<string[]>([]);
  const [mouseSelectedKeys, setMouseSelectedKeys] = useState<string[]>([]);
  // Quick filter / info bar state, lifted so its matches anchor the context (#520)
  // and the filter status seam can meet the QF rule.
  const [quickFilterOpen, setQuickFilterOpen] = useState(false);
  const [quickFilterEnabled, setQuickFilterEnabled] = useState(false);
  const [quickPatterns, setQuickPatterns] = useState<QuickPatterns>({});
  const [quickColumnEnabled, setQuickColumnEnabled] = useState<QuickFilterColumnEnabled>(
    () => ({ ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED }),
  );
  const [infoBarOpen, setInfoBarOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(false);
  const [isVisualizerOpen, setIsVisualizerOpen] = useState(false);

  // Persisted time range — survives HistoryLoader open/close cycles
  const [timeRange, setTimeRange] = useState<LoaderTimeRange>({
    relValue: 1, relUnit: 'hours', startTime: '', endTime: '',
  });

  // Snapshot of filters at the time of the last load — used to detect stale results
  const [filtersAtLoad, setFiltersAtLoad] = useState<ActiveFilters | null>(null);

  // The time window of the last load — basis for shareable links (#150)
  const [loadedRange, setLoadedRange] = useState<LoadedRange | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const copyShareLink = async () => {
    if (!loadedRange) return;
    const absolute = new URL(buildViewUrl({
      plot: selectedVisualizationTargets,
      filters: enabledFilters(listFilters),
      filterSets,
      activeFilterSetId: activeFilterSetId ?? filterSets[0]?.id,
      filtersEnabled,
      range: loadedRange,
      limit: loadLimit,
    }), window.location.href).toString();
    try {
      await navigator.clipboard.writeText(absolute);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2000);
    } catch {
      window.prompt('Copy this link:', absolute);
    }
  };

  // Auto-load a view shared via URL exactly once on mount (#150)
  const initialViewLoaded = useRef(false);
  useEffect(() => {
    if (!initialView || initialViewLoaded.current) return;
    initialViewLoaded.current = true;
    const limit = initialView.limit ?? loadLimit;
    const loadSets = initialView.filtersEnabled === false
      ? []
      : initialView.filterSets?.length
        ? appliedFilterSets(initialView.filterSets)
        : (hasActiveFilters(initialView.filters) ? [initialView.filters] : []);
    loadHistoryTelegrams(initialView.range, limit, loadSets.length > 0 ? loadSets : undefined)
      .then(({ telegrams: loaded, metadata: meta }) => {
        setTelegrams(loaded);
        setMetadata(meta);
        setFiltersAtLoad({ ...DEFAULT_FILTERS, ...unionAppliedSelections(loadSets) });
        setLoadedRange(initialView.range);
        setIsVisualizerOpen(true);
      })
      .catch(err => console.error('Failed to load shared view:', err));
  }, [initialView, loadLimit]);

  const handleSort = (key: SortKey, opts?: { additive?: boolean }) => {
    setSortConfig(prev => {
      const next = toggleSortLevel(prev, key, !!opts?.additive);
      writeSortConfigPref(next);
      return next;
    });
  };

  const handleQuickFilter = (
    key: 'sources' | 'targets' | 'types' | 'dpts',
    value: string | number | readonly (string | number)[],
    gesture?: ToggleGesture,
  ) => {
    if (gesture?.kind === 'navigate') {
      setIsFilterOpen(true);
      return;
    }
    if (gesture?.kind === 'none') return;
    const values = typeof value === 'string' || typeof value === 'number' ? [value] : value;
    const exclusive = !gesture || (gesture.kind === 'toggle' && gesture.exclusive);
    const { sets, activeId } = writeNamedFilterSetValues(
      filterSets,
      HISTORY_SEARCH_FILTER_SET_NAME,
      key,
      values,
      exclusive ? 'exclusive' : 'collect',
    );
    onFilterSetsChange?.(sets);
    onActiveFilterSetIdChange?.(activeId);
    setIsFilterOpen(true);
  };

  const handleQuickVisualize = (
    address: string | readonly string[],
    _mode?: 'ga' | 'pa',
    gesture?: ToggleGesture,
  ) => {
    const addresses = typeof address === 'string' ? [address] : [...address];
    const g = gesture ?? { kind: 'toggle' as const, exclusive: true, navigate: false };
    if (g.kind === 'none') return;
    onVisualizationTargetsChange(prev => {
      if (g.kind !== 'toggle') return prev;
      const turnOn = g.exclusive
        ? soloExclusiveTurnOn(prev, addresses)
        : !addresses.every(a => prev.includes(a));
      return applyToggleMany(prev, addresses, turnOn, g.exclusive);
    });
    if (g.kind === 'navigate' || (g.kind === 'toggle' && g.navigate)) {
      setIsVisualizerOpen(true);
      setIsFilterOpen(false);
    }
  };

  // This History list's window and power. The side-panel max stays on the filters.
  const handleDeltaContextChange = (beforeMs: number, afterMs: number) => {
    onQfDeltaChange({ ...qfDelta, beforeMs, afterMs });
  };

  const handleDeltaContextEnabledChange = (enabled: boolean) => {
    onQfDeltaChange({ ...qfDelta, enabled });
  };

  const sortedTelegrams = useMemo(
    () => sortTelegrams(telegrams, sortConfig),
    [telegrams, sortConfig]
  );

  // Applied sets for in-memory matching (same as live): master is a separate flag.
  const appliedSets = useMemo(() => appliedFilterSets(filterSets), [filterSets]);
  const appliedFilters = useMemo(() => enabledFilters(listFilters), [listFilters]);
  // Master off (#436): next server load is unfiltered; selections stay in the sets.
  // Entries switched off one by one (#437) are already left out of appliedSets.
  const effectiveFilterSets = useMemo(
    () => (filtersEnabled ? appliedSets : []),
    [filtersEnabled, appliedSets],
  );
  const filtering = effectiveFilterSets.length > 0;

  const [gotoRequest, setGotoRequest] = useState<ListGotoRequest | null>(null);
  const gotoSeq = useRef(0);

  const handleLoad = (
    loaded: Telegram[], meta?: { total_count: number; limit_reached: boolean }, range?: LoadedRange, focusMs?: number,
  ) => {
    // A time-point load centers the list on that time once the rows are in (#566).
    if (focusMs != null) {
      gotoSeq.current += 1;
      setGotoRequest({ id: gotoSeq.current, timeMs: focusMs });
    }
    setTelegrams(prev => {
      const existingTs = new Set(prev.map(t => t.timestamp));
      const newUnique = loaded.filter(t => !existingTs.has(t.timestamp));
      const seenNew = new Set<string>();
      const deduped = newUnique.filter(t => {
        if (seenNew.has(t.timestamp)) return false;
        seenNew.add(t.timestamp);
        return true;
      });
      const next = [...prev, ...deduped];
      return next.length > loadLimit ? next.slice(0, loadLimit) : next;
    });
    setMetadata(meta || null);
    // Snapshot the applied OR union so loosening any set can offer a reload.
    setFiltersAtLoad({ ...DEFAULT_FILTERS, ...unionAppliedSelections(effectiveFilterSets) });
    if (range) setLoadedRange(range);
  };

  // In-memory filter pass — mirrors live view filtering so changing filters
  // immediately applies to already-loaded data without a re-fetch. Also
  // applies the Time-Delta-Context window client-side (#309/#319), and
  // force-includes rail marks so they stay visible under filters.
  const markReasons = useMemo(
    () => markReasonsForList(markedKeys, mouseSelectedKeys),
    [markedKeys, mouseSelectedKeys],
  );
  const deltaExpandedHistory = useMemo(() => selectVisibleTelegrams(sortedTelegrams, {
    // Mirror live: pass applied sets + the real master switch (empty sets = allow-all).
    filterSets: appliedSets,
    activeFilters: appliedFilters,
    filtersEnabled,
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    quickColumnEnabled,
    flaggedBeforeKeys,
    flaggedAfterKeys,
    contextForAllMatches,
    markReasons,
  }), [
    sortedTelegrams, appliedSets, appliedFilters, filtersEnabled, flaggedBeforeKeys, flaggedAfterKeys,
    contextForAllMatches, quickFilterOpen, quickFilterEnabled, quickPatterns, quickColumnEnabled,
    markReasons,
  ]);
  const filteredSortedTelegrams = deltaExpandedHistory.items;
  // Keys of rows shown only as unfiltered context around a match/flag (#343).
  const contextTelegramKeys = deltaExpandedHistory.contextKeys;

  // True when current filters are less restrictive than what was used to fetch,
  // meaning some telegrams may be missing from the loaded set.
  const filtersLessRestrictive = useMemo(() => {
    const atLoad = filtersAtLoad;
    if (!atLoad || telegrams.length === 0) return false;
    const now = unionAppliedSelections(effectiveFilterSets);
    // A category became less restrictive if it had selections at load time
    // but now has fewer (or none) — data for the removed entries was never fetched.
    const wasFiltered = (arr: (string | number)[]) => arr.length > 0;
    const nowHasFewer = (nowVals: (string | number)[], then: (string | number)[]) =>
      then.some(v => !nowVals.includes(v as never));
    return (
      (wasFiltered(atLoad.sources) && nowHasFewer(now.sources, atLoad.sources)) ||
      (wasFiltered(atLoad.targets) && nowHasFewer(now.targets, atLoad.targets)) ||
      (wasFiltered(atLoad.types)   && nowHasFewer(now.types,   atLoad.types))   ||
      (wasFiltered(atLoad.dpts)    && nowHasFewer(now.dpts,    atLoad.dpts))
    );
  }, [effectiveFilterSets, filtersAtLoad, telegrams.length]);

  // Unfiltered buffer tallies; FilterPanel derives per-set facet leaf/header y.
  // Tallied only once the pane is open, as in the Group Monitor (#446).
  const filterCounts = useOptionCounts(telegrams, isFilterOpen);

  const activeFilterCount = countFilterSetsSelections(filterSets);
  // Orange only while applied sets actually filter (same as `filtering`).
  const seamColor = filterPaneSeamColor(filtersEnabled, filtering);
  const seamIsOrange = isFilterStatusSeamOrange(seamColor);
  const showCenterHardSeam = !isFilterOpen;
  // Measured from TelegramTable so the seam meets the QF rule exactly.
  const [listFilterSeamTop, setListFilterSeamTop] = useState(PANE_HEADER_H);
  const onFilterStatusSeamTopChange = useCallback((top: number) => {
    setListFilterSeamTop(prev => (prev === top ? prev : top));
  }, []);
  const filterPaneSeamTop = (isVisualizerOpen || telegrams.length === 0)
    ? PANE_HEADER_H
    : listFilterSeamTop;
  const showCenterFadeSeam = seamIsOrange;

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header / Sub-toolbar */}
      <div style={{
        padding: '0.45rem 0 0.35rem',
        boxSizing: 'border-box', height: 39,
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.75rem',
        flexShrink: 0, minWidth: 0,
        background: 'linear-gradient(var(--bg-panel), var(--bg-panel)), var(--bg-dark)',
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem', minWidth: 0 }}>
          <span style={{
            display: 'flex', alignItems: 'center', gap: '0.45rem', flexShrink: 0,
            fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', whiteSpace: 'nowrap',
          }}>
            <Clock size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} aria-hidden />
            History Search
          </span>
          {telegrams.length > 0 && (
            <span style={{
              fontSize: '0.75rem', color: 'var(--text-dim)', background: 'var(--bg-tag)',
              padding: '0.2rem 0.6rem', borderRadius: '999px', border: '1px solid var(--border-color)',
            }}>
              {filtering
                ? <>{filteredSortedTelegrams.length.toLocaleString()}<span style={{ color: 'var(--text-dim)', fontWeight: 400 }}> / {telegrams.length.toLocaleString()}</span></>
                : telegrams.length.toLocaleString()
              } telegrams
            </span>
          )}
          {filtersLessRestrictive && (
            <span
              style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--warning-text)', cursor: 'pointer' }}
              onClick={() => setIsLoaderOpen(true)}
              title="Filters were broadened after the last load — some matching telegrams may not be in the loaded set. Click to reload."
            >
              <RefreshCw size={13} /> Reload for full results
            </span>
          )}
          {metadata?.limit_reached && (
            <span
              style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', fontSize: '0.75rem', color: 'var(--warning-text)', cursor: 'pointer' }}
              onClick={onOpenSettings}
              title={`Limit reached (${loadLimit.toLocaleString()}). Click to adjust in settings.`}
            >
              <AlertTriangle size={13} /> Limit reached
            </span>
          )}
        </div>

        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {/* Filter open-toggle only while closed; open pane uses its header control. */}
          {!isFilterOpen && (
            <button
              className="icon-button"
              onClick={() => { setIsVisualizerOpen(false); setIsFilterOpen(true); }}
              title="Toggle filter panel"
              aria-label="Toggle filter panel"
              style={{
                position: 'relative',
                color: filtering ? 'var(--accent-primary)' : 'var(--text-dim)',
              }}
            >
              <ChevronLeft size={18} />
              {activeFilterCount > 0 && (
                <span style={{
                  position: 'absolute', top: -5, right: -5,
                  fontSize: '0.55rem', fontWeight: 700, minWidth: 14, height: 14,
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                  background: filtersEnabled ? 'var(--accent-primary)' : 'var(--text-dim)',
                  color: 'white', borderRadius: '999px',
                }}>{activeFilterCount}</span>
              )}
            </button>
          )}

          {telegrams.length > 0 && (
            <button
              className="icon-button"
              onClick={() => setIsVisualizerOpen(v => { const next = !v; if (next) setIsFilterOpen(false); return next; })}
              title="Visualize data"
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.15rem 0.85rem',
                border: '1px solid var(--border-color)', borderRadius: '7px', fontSize: '0.8125rem',
                color: isVisualizerOpen ? 'var(--accent-primary)' : 'var(--text-dim)'
              }}
            >
              <LineChart size={16} /> Visualize
            </button>
          )}

          {telegrams.length > 0 && (
            <button
              className="icon-button"
              onClick={e => {
                const gesture = lossGesture(e, 'delete-only');
                if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
                if (gesture !== 'delete') return;
                setTelegrams([]);
                setMetadata(null);
              }}
              title="Alt clears the loaded results"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.15rem 0.85rem', border: '1px solid var(--border-color)', borderRadius: '7px', fontSize: '0.8125rem', color: 'var(--text-dim)' }}
            >
              <Trash2 size={16} /> Clear
            </button>
          )}
          <button
            className="icon-button"
            onClick={() => setIsLoaderOpen(true)}
            title="Load history"
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.15rem 0.85rem', border: '1px solid var(--border-color)', borderRadius: '7px', fontSize: '0.8125rem', color: 'var(--text-dim)' }}
          >
            <Download size={16} />
            {telegrams.length > 0 ? 'Load more' : 'Load history'}
          </button>
          {isVisualizerOpen && loadedRange && (
            <button
              className="icon-button"
              onClick={() => void copyShareLink()}
              aria-label={linkCopied ? 'Link copied' : 'Copy link'}
              title={linkCopied ? 'Link copied' : 'Copy a shareable link to this visualization (filters, targets and time range)'}
              style={{
                display: 'flex', padding: '0.15rem',
                border: '1px solid var(--border-color)', borderRadius: '7px',
                color: linkCopied ? 'var(--success)' : undefined,
              }}
            >
              {linkCopied ? <Check size={16} /> : <Link2 size={16} />}
            </button>
          )}
        </div>
      </div>

      {/* Content row: filter panel + table */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {/* Filter panel (slide-in) */}
        <ResizablePane
          open={isFilterOpen}
          prefKey="filter-pane-width"
          seamTop={filterPaneSeamTop}
          seamColor={seamColor}
        >
            <FilterPanel
              active={isFilterOpen}
              options={filterOptions}
              activeFilters={activeFilters}
              onFiltersChange={onFiltersChange}
              filterSets={filterSets}
              activeFilterSetId={activeFilterSetId ?? filterSets[0]?.id}
              onActiveFilterSetIdChange={onActiveFilterSetIdChange}
              onFilterSetsChange={onFilterSetsChange}
              onAddFilterSet={onAddFilterSet}
              onRemoveFilterSet={onRemoveFilterSet}
              counts={filterCounts}
              telegrams={telegrams}
              filtersEnabled={filtersEnabled}
              onFiltersEnabledChange={onFiltersEnabledChange}
              projectLoaded={projectLoaded}
              building={building}
              onUploadProject={onOpenSettings}
              onTogglePanel={() => setIsFilterOpen(false)}
            />
        </ResizablePane>

        {/* Table/Chart area */}
        <div style={{ flex: 1, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column' }}>
          {!isFilterOpen && filterPaneSeamTop > PANE_HEADER_H && (
            <div
              aria-hidden
              data-pane-seam-cap=""
              style={{
                position: 'absolute',
                left: 0,
                top: PANE_HEADER_H,
                height: filterPaneSeamTop - PANE_HEADER_H,
                width: 1,
                background: 'var(--border-color)',
                pointerEvents: 'none',
                zIndex: PANE_SEAM_Z,
              }}
            />
          )}
          {showCenterHardSeam && (
            <div
              aria-hidden
              data-pane-seam=""
              data-filter-status-seam=""
              style={{
                position: 'absolute',
                left: 0,
                top: filterPaneSeamTop,
                bottom: 0,
                width: filterStatusSeamThickness(seamColor),
                background: filterStatusSeamFill(seamColor),
                transition: 'background-color 0.15s',
                pointerEvents: 'none',
                zIndex: PANE_SEAM_Z,
              }}
            />
          )}
          {showCenterFadeSeam && (
            <div
              aria-hidden
              data-filter-status-seam-fade=""
              style={filterStatusSeamFadeStyle(filterPaneSeamTop)}
            />
          )}
          {isVisualizerOpen && telegrams.length > 0 ? (
            <Visualizer
              telegrams={sortedTelegrams}
              selectedTargets={selectedVisualizationTargets}
              legendActions={legendActions}
              building={building}
            />
          ) : telegrams.length === 0 ? (
            <div style={{ position: 'absolute', inset: 0, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', gap: '1.5rem' }}>
              <History size={52} style={{ color: 'var(--accent-primary)', opacity: 0.35 }} />
              <div style={{ textAlign: 'center' }}>
                <div style={{ fontSize: '1.125rem', fontWeight: 600, marginBottom: '0.4rem' }}>No data loaded</div>
                <div style={{ color: 'var(--text-dim)', fontSize: '0.875rem' }}>
                  {filtering
                    ? 'Filters are set — click "Load history" to fetch matching data.'
                    : 'Select a time range to search historical bus traffic.'}
                </div>
              </div>
              <button
                onClick={() => setIsLoaderOpen(true)}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.75rem',
                  padding: '0.875rem 2rem', background: 'var(--accent-primary)',
                  border: 'none', borderRadius: '10px', color: 'white',
                  fontWeight: 600, fontSize: '1rem', cursor: 'pointer',
                  boxShadow: '0 0 24px rgba(99,102,241,0.35)', transition: 'filter 0.2s',
                }}
              >
                <Download size={20} /> Load History
              </button>
            </div>
          ) : (
            <GaReadPhaseProvider mode="replace" rows={sortedTelegrams}>
              <TelegramTable
                gotoRequest={gotoRequest}
                headerLeading={(
                  <button
                    type="button"
                    className="icon-button"
                    onClick={() => setIsFilterOpen(open => !open)}
                    title="Toggle filter panel"
                    aria-label="Toggle filter panel"
                    style={{
                      position: 'relative',
                      color: isFilterOpen || filtering ? 'var(--accent-primary)' : 'var(--text-dim)',
                    }}
                  >
                    <ChevronLeft size={18} style={{ transform: isFilterOpen ? 'scaleX(-1)' : undefined }} />
                    {activeFilterCount > 0 && (
                      <span style={{
                        position: 'absolute', top: -5, right: -5,
                        fontSize: '0.55rem', fontWeight: 700, minWidth: 14, height: 14,
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        background: filtersEnabled ? 'var(--accent-primary)' : 'var(--text-dim)',
                        color: 'white', borderRadius: '999px',
                      }}>{activeFilterCount}</span>
                    )}
                  </button>
                )}
                headerCenter={(
                  <span style={{
                    fontSize: '0.75rem', color: 'var(--text-dim)', background: 'var(--bg-tag)',
                    padding: '0.2rem 0.6rem', borderRadius: '999px', border: '1px solid var(--border-color)',
                    fontWeight: 500,
                  }}>
                    {filtering
                      ? <>{filteredSortedTelegrams.length.toLocaleString()}<span style={{ fontWeight: 400 }}> / {telegrams.length.toLocaleString()}</span></>
                      : telegrams.length.toLocaleString()}
                  </span>
                )}
                telegrams={filteredSortedTelegrams}
                readPhaseTelegrams={sortedTelegrams}
                visibleColumns={visibleColumns}
                onToggleColumn={onToggleColumn}
                columnPrefNamespace={columnPrefNamespace}
                sortConfig={sortConfig}
                onSort={handleSort}
                activeFilters={listFilters}
                filterIconFilters={historyIconFilters}
                onQuickFilter={handleQuickFilter}
                onQuickVisualize={handleQuickVisualize}
                quickFilterOpen={quickFilterOpen}
                onQuickFilterOpenChange={setQuickFilterOpen}
                quickFilterEnabled={quickFilterEnabled}
                onQuickFilterEnabledChange={setQuickFilterEnabled}
                quickPatterns={quickPatterns}
                onQuickPatternsChange={setQuickPatterns}
                quickColumnEnabled={quickColumnEnabled}
                onQuickColumnEnabledChange={setQuickColumnEnabled}
                onDeltaContextChange={handleDeltaContextChange}
                onDeltaContextEnabledChange={handleDeltaContextEnabledChange}
                flaggedBeforeKeys={flaggedBeforeKeys}
                onFlaggedBeforeKeysChange={setFlaggedBeforeKeys}
                flaggedAfterKeys={flaggedAfterKeys}
                onFlaggedAfterKeysChange={setFlaggedAfterKeys}
                contextForAllMatches={contextForAllMatches}
                onContextForAllMatchesChange={setContextForAllMatches}
                markedKeys={markedKeys}
                onMarkedKeysChange={setMarkedKeys}
                mouseSelectedKeys={mouseSelectedKeys}
                onMouseSelectedKeysChange={setMouseSelectedKeys}
                contextKeys={contextTelegramKeys}
                projectTargets={filterOptions.targets}
                projectSources={filterOptions.sources}
                projectLoaded={projectLoaded === true}
                infoBarOpen={infoBarOpen}
                onInfoBarOpenChange={setInfoBarOpen}
                onFilterStatusSeamTopChange={onFilterStatusSeamTopChange}
              />
            </GaReadPhaseProvider>
          )}
        </div>
      </div>

      {isLoaderOpen && (
        <HistoryLoader
          onClose={() => setIsLoaderOpen(false)}
          onLoad={handleLoad}
          limit={loadLimit}
          filters={effectiveFilterSets.length > 0 ? effectiveFilterSets : undefined}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
        />
      )}
    </div>
  );
};
