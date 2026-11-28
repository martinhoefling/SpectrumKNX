import React, { useState, useMemo, useEffect, useRef } from 'react';
import { saveDeltaContextPref } from '../utils/deltaContextPref';
import { TelegramTable, type ListGotoRequest, type SortConfig, type SortKey } from './TelegramTable';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel, sortTelegrams } from '../utils/sortConfig';
import { expandWithDeltaContext } from '../utils/deltaContextExpansion';
import { activeQuickFilter, type QuickPatterns } from '../utils/quickFilter';
import { anchorKey } from '../utils/anchorKey';
import type { Telegram } from '../hooks/useWebSocket';
import { History, Download, AlertTriangle, Trash2, SlidersHorizontal, LineChart, RefreshCw } from 'lucide-react';
import { HistoryLoader } from './HistoryLoader';
import { Visualizer } from './Visualizer';
import { FilterPanel } from './FilterPanel';
import { ResizablePane } from './ResizablePane';
import { loadHistoryTelegrams, type LoadedRange } from '../utils/historyLoad';
import { buildViewUrl, type VizViewState } from '../utils/viewUrl';
import {
  countFilterOptions,
  countSelections,
  enabledFilters,
  effectiveDeltaContext,
  withoutSelections,
  hasActiveFilters,
  matchesTelegram,
  type ActiveFilters,
  type FilterOptions,
} from '../types/filters';

// Stable identity so passing "no flags" doesn't churn memo deps (#319).
const EMPTY_FLAG_SET: ReadonlySet<string> = new Set();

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
  loadLimit: number;
  filterOptions: FilterOptions;
  activeFilters: ActiveFilters;
  onFiltersChange: (f: ActiveFilters) => void;
  onOpenSettings: () => void;
  projectLoaded?: boolean;
  selectedVisualizationTargets: string[];
  onVisualizationTargetsChange: (targets: string[] | ((prev: string[]) => string[])) => void;
  /** Shared-view state parsed from the URL — triggers an auto-load on mount (#150). */
  initialView?: VizViewState | null;
  /** Master filter switch, shared with the Group Monitor (#370, #436). */
  filtersEnabled?: boolean;
  onFiltersEnabledChange?: (enabled: boolean) => void;
}

export const HistorySearch: React.FC<HistorySearchProps> = ({
  visibleColumns, loadLimit, filterOptions, activeFilters, onFiltersChange, onOpenSettings,
  projectLoaded, selectedVisualizationTargets, onVisualizationTargetsChange, initialView,
  filtersEnabled = true, onFiltersEnabledChange,
}) => {
  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  const [isLoaderOpen, setIsLoaderOpen] = useState(false);
  const [metadata, setMetadata] = useState<{ total_count: number; limit_reached: boolean } | null>(null);
  const [sortConfig, setSortConfig] = useState<SortConfig>(readSortConfigPref);
  // Per-message Time-Delta-Context flags (#319) — local to this view, like marks.
  const [flaggedKeys, setFlaggedKeys] = useState<string[]>([]);
  const [contextForAllMatches, setContextForAllMatches] = useState(true);
  // Quick filter bar state, lifted so its matches anchor the context (#520).
  const [quickFilterOpen, setQuickFilterOpen] = useState(false);
  const [quickFilterEnabled, setQuickFilterEnabled] = useState(false);
  const [quickPatterns, setQuickPatterns] = useState<QuickPatterns>({});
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

  // Auto-load a view shared via URL exactly once on mount (#150)
  const initialViewLoaded = useRef(false);
  useEffect(() => {
    if (!initialView || initialViewLoaded.current) return;
    initialViewLoaded.current = true;
    const limit = initialView.limit ?? loadLimit;
    loadHistoryTelegrams(initialView.range, limit, initialView.filters)
      .then(({ telegrams: loaded, metadata: meta }) => {
        setTelegrams(loaded);
        setMetadata(meta);
        setFiltersAtLoad(initialView.filters);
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

  const handleQuickFilter = (key: 'sources' | 'targets' | 'types' | 'dpts', value: string | number) => {
    const current = activeFilters[key] as (string | number)[];
    const isPresent = current.includes(value as never);
    onFiltersChange({
      ...activeFilters,
      [key]: isPresent ? current.filter(v => v !== value) : [...current, value]
    });
    setIsFilterOpen(true);
  };

  const handleQuickVisualize = (targetAddress: string) => {
    onVisualizationTargetsChange(prev =>
      prev.includes(targetAddress) ? prev : [...prev, targetAddress]
    );
    setIsVisualizerOpen(true);
    setIsFilterOpen(false);
  };

  // Time-Delta-Context window, edited from the telegram list's DELTA TIME
  // quick-filter cell rather than the filter pane (#309, #371).
  // Edits are remembered for the next window (#530).
  const handleDeltaContextChange = (deltaBeforeMs: number, deltaAfterMs: number) => {
    const next = { ...activeFilters, deltaBeforeMs, deltaAfterMs };
    saveDeltaContextPref(next);
    onFiltersChange(next);
  };

  // Toggles the window on/off without losing the entered values (#318).
  const handleDeltaContextEnabledChange = (deltaContextEnabled: boolean) => {
    const next = { ...activeFilters, deltaContextEnabled };
    saveDeltaContextPref(next);
    onFiltersChange(next);
  };

  const sortedTelegrams = useMemo(
    () => sortTelegrams(telegrams, sortConfig),
    [telegrams, sortConfig]
  );

  // Master switch off (#436): behave as if no filter were set — for the rows
  // shown and for what the next load asks the server for — but keep the set.
  // Entries switched off one by one (#437) are left out as well.
  const effectiveFilters = useMemo(
    () => (filtersEnabled ? enabledFilters(activeFilters) : withoutSelections(activeFilters)),
    [filtersEnabled, activeFilters]
  );
  const filtering = hasActiveFilters(effectiveFilters);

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
    // Snapshot the filters at load time so we can detect when they diverge
    setFiltersAtLoad(effectiveFilters);
    if (range) setLoadedRange(range);
  };

  // In-memory filter pass — mirrors live view filtering so changing filters
  // immediately applies to already-loaded data without a re-fetch. Also
  // applies the Time-Delta-Context window client-side (#309/#319), since
  // per-message flags are set after the historical load already happened.
  const deltaExpandedHistory = useMemo(() => {
    const noFilter = !filtering;
    const quick = activeQuickFilter(quickFilterOpen, quickFilterEnabled, quickPatterns);
    const matches = sortedTelegrams.map(t =>
      (noFilter || matchesTelegram(t, effectiveFilters)) && (!quick || quick(t))
    );
    const { before, after } = effectiveDeltaContext(activeFilters);
    const flags = activeFilters.deltaContextEnabled ? new Set(flaggedKeys) : EMPTY_FLAG_SET;
    return expandWithDeltaContext(sortedTelegrams, matches, anchorKey, flags, before, after, contextForAllMatches);
  }, [sortedTelegrams, activeFilters, effectiveFilters, filtering, flaggedKeys, contextForAllMatches, quickFilterOpen, quickFilterEnabled, quickPatterns]);
  const filteredSortedTelegrams = deltaExpandedHistory.items;
  // Keys of rows shown only as unfiltered context around a match/flag (#343).
  const contextTelegramKeys = deltaExpandedHistory.contextKeys;

  // True when current filters are less restrictive than what was used to fetch,
  // meaning some telegrams may be missing from the loaded set.
  const filtersLessRestrictive = useMemo(() => {
    const atLoad = filtersAtLoad;
    if (!atLoad || telegrams.length === 0) return false;
    // A category became less restrictive if it had selections at load time
    // but now has fewer (or none) — data for the removed entries was never fetched.
    const wasFiltered = (arr: (string | number)[]) => arr.length > 0;
    const nowHasFewer = (now: (string | number)[], then: (string | number)[]) =>
      then.some(v => !now.includes(v as never));
    return (
      (wasFiltered(atLoad.sources) && nowHasFewer(effectiveFilters.sources, atLoad.sources)) ||
      (wasFiltered(atLoad.targets) && nowHasFewer(effectiveFilters.targets, atLoad.targets)) ||
      (wasFiltered(atLoad.types)   && nowHasFewer(effectiveFilters.types,   atLoad.types))   ||
      (wasFiltered(atLoad.dpts)    && nowHasFewer(effectiveFilters.dpts,    atLoad.dpts))
    );
  }, [effectiveFilters, filtersAtLoad, telegrams.length]);

  // Count bubbles for the filter pane (#446), over everything loaded — not just
  // the rows passing the current filters — so they match the Group Monitor's.
  const filterCounts = useMemo(
    () => (telegrams.length > 0 ? countFilterOptions(telegrams) : undefined),
    [telegrams]
  );

  const activeFilterCount = countSelections(enabledFilters(activeFilters));

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header / Sub-toolbar */}
      <div style={{
        padding: '0 1.25rem', height: '3.5rem', borderBottom: '1px solid var(--border-color)',
        display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexShrink: 0,
      }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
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
          {/* Filter toggle */}
          <button
            className="icon-button"
            onClick={() => setIsFilterOpen(o => { const next = !o; if (next) setIsVisualizerOpen(false); return next; })}
            title="Toggle filter panel"
            style={{
              position: 'relative',
              color: isFilterOpen || filtering ? 'var(--accent-primary)' : 'var(--text-dim)',
            }}
          >
            <SlidersHorizontal size={18} />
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

          {telegrams.length > 0 && (
            <button
              className="icon-button"
              onClick={() => setIsVisualizerOpen(v => { const next = !v; if (next) setIsFilterOpen(false); return next; })}
              title="Visualize data"
              style={{
                display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.85rem',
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
              onClick={() => { setTelegrams([]); setMetadata(null); }}
              title="Clear results"
              style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.85rem', border: '1px solid var(--border-color)', borderRadius: '7px', fontSize: '0.8125rem', color: 'var(--text-dim)' }}
            >
              <Trash2 size={16} /> Clear
            </button>
          )}
          <button
            className="icon-button"
            onClick={() => setIsLoaderOpen(true)}
            title="Load history"
            style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', padding: '0.4rem 0.85rem', border: '1px solid var(--border-color)', borderRadius: '7px', fontSize: '0.8125rem', color: 'var(--text-dim)' }}
          >
            <Download size={16} />
            {telegrams.length > 0 ? 'Load more' : 'Load history'}
          </button>
        </div>
      </div>

      {/* Content row: filter panel + table */}
      <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>
        {/* Filter panel (slide-in) */}
        <ResizablePane open={isFilterOpen} prefKey="filter-pane-width">
            <FilterPanel
              options={filterOptions}
              activeFilters={activeFilters}
              onFiltersChange={onFiltersChange}
              counts={filterCounts}
              filtersEnabled={filtersEnabled}
              onFiltersEnabledChange={onFiltersEnabledChange}
              projectLoaded={projectLoaded}
              onUploadProject={onOpenSettings}
            />
        </ResizablePane>

        {/* Table/Chart area */}
        <div style={{ flex: 1, overflow: 'hidden', position: 'relative', display: 'flex', flexDirection: 'column' }}>
          {isVisualizerOpen && telegrams.length > 0 ? (
            <Visualizer
              telegrams={sortedTelegrams}
              selectedTargets={selectedVisualizationTargets}
              onTargetsChange={onVisualizationTargetsChange}
              onClose={() => setIsVisualizerOpen(false)}
              getShareLink={loadedRange ? () => buildViewUrl({
                plot: selectedVisualizationTargets,
                // A shared link carries what is applied, not what is parked.
                filters: enabledFilters(activeFilters),
                range: loadedRange,
                limit: loadLimit,
              }) : undefined}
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
            <TelegramTable
              gotoRequest={gotoRequest}
              telegrams={filteredSortedTelegrams}
              visibleColumns={visibleColumns}
              sortConfig={sortConfig}
              onSort={handleSort}
              activeFilters={activeFilters}
              onQuickFilter={handleQuickFilter}
              onQuickVisualize={handleQuickVisualize}
              quickFilterOpen={quickFilterOpen}
              onQuickFilterOpenChange={setQuickFilterOpen}
              quickFilterEnabled={quickFilterEnabled}
              onQuickFilterEnabledChange={setQuickFilterEnabled}
              quickPatterns={quickPatterns}
              onQuickPatternsChange={setQuickPatterns}
              onDeltaContextChange={handleDeltaContextChange}
              onDeltaContextEnabledChange={handleDeltaContextEnabledChange}
              flaggedKeys={flaggedKeys}
              onFlaggedKeysChange={setFlaggedKeys}
              contextForAllMatches={contextForAllMatches}
              onContextForAllMatchesChange={setContextForAllMatches}
              contextKeys={contextTelegramKeys}
            />
          )}
        </div>
      </div>

      {isLoaderOpen && (
        <HistoryLoader
          onClose={() => setIsLoaderOpen(false)}
          onLoad={handleLoad}
          limit={loadLimit}
          filters={effectiveFilters}
          timeRange={timeRange}
          onTimeRangeChange={setTimeRange}
        />
      )}
    </div>
  );
};
