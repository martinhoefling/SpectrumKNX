import { memo, useMemo, type MouseEvent } from 'react';
import { ChevronLeft } from 'lucide-react';
import { countFilterOptions, type FilterCounts, type FilterOption, type FilterableTelegram } from '../types/filters';
import {
  mergeFocusEntries,
  resolveFocusBufferAssociation,
  unionActiveAddresses,
  type AssocTelegram,
} from '../utils/focusBufferAssociation';
import { panePropsEqual } from '../utils/paneMemo';
import { clearTargetColors, useTargetColors } from '../utils/targetColors';
import { FocusList } from './FocusList';

/** Own-side list, limited to the armed filter when that switch is on. */
function clipToArmed(addresses: readonly string[], armed: readonly string[] | undefined): string[] {
  if (!armed) return addresses as string[];
  const allowed = new Set(armed);
  return addresses.filter(address => allowed.has(address));
}

export interface FocusPanelProps {
  /** The pane is open. While it is closed, new counts/telegrams alone do not render it. */
  active?: boolean;
  /** Close the right focus pane (ChevronLeft in the header). */
  onTogglePanel?: () => void;
  /**
   * Parent draws the chevron at a fixed position (App overlay). The header
   * keeps "Focus" and the Sources/Targets tabs; a trailing spacer clears the
   * overlay.
   */
  omitHeaderChevron?: boolean;
  focusTab: 'ga' | 'pa';
  onFocusTabChange: (tab: 'ga' | 'pa') => void;
  /** Project targets (GA) and sources (PA) — names/DPT for buffer rows. */
  targets: FilterOption[];
  sources: FilterOption[];
  /**
   * SP+QF-matched telegrams (no Δt-context). Without a project they are the
   * list. With a project the list is the union of the project and these
   * addresses; badges and opposite-side association still come from them.
   */
  telegrams?: readonly AssocTelegram[];
  /** Loaded ETS project: list every project PA/GA, plus buffer-only addresses. */
  projectLoaded?: boolean;
  focusGas: string[];
  onFocusGasChange: (addresses: string[]) => void;
  focusDevices: string[];
  onFocusDevicesChange: (addresses: string[]) => void;
  focusGaSearch: string;
  onFocusGaSearchChange: (search: string) => void;
  focusDeviceSearch: string;
  onFocusDeviceSearchChange: (search: string) => void;
  /** Verdichten: hide zero-count entries. */
  focusGaVerdichten: boolean;
  onFocusGaVerdichtenChange: (compact: boolean) => void;
  focusDeviceVerdichten: boolean;
  onFocusDeviceVerdichtenChange: (compact: boolean) => void;
  /** Compact: show only focused / sticky rows. */
  focusGaCompact: boolean;
  onFocusGaCompactChange: (checkedOnly: boolean) => void;
  focusDeviceCompact: boolean;
  onFocusDeviceCompactChange: (checkedOnly: boolean) => void;
  /**
   * Fallback tallies when `telegrams` is omitted (tests / project listing).
   * With a buffer, badges count SP+QF-matched telegrams instead.
   */
  counts?: FilterCounts;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  lastSeenGas?: string[];
  onLastSeenGasChange?: (addresses: string[]) => void;
  lastSeenDevices?: string[];
  onLastSeenDevicesChange?: (addresses: string[]) => void;
  visualizedGas?: string[];
  onVisualizedGasChange?: (addresses: string[]) => void;
  visualizedDevices?: string[];
  onVisualizedDevicesChange?: (addresses: string[]) => void;
  /**
   * Clear's plot / visualized-devices part. When given, Clear calls it instead
   * of `onVisualizedGasChange([])` / `onVisualizedDevicesChange([])`, so the
   * owner can clear a different visualization than the one the pane's
   * Visualize toggles write to.
   */
  onClearVisualized?: (mode: 'ga' | 'pa') => void;
  focusFilterGas?: string[];
  onFocusFilterGasChange?: (addresses: string[]) => void;
  focusFilterDevices?: string[];
  onFocusFilterDevicesChange?: (addresses: string[]) => void;
  /**
   * Column-header Focus-filter power. Armed filter toggles narrow these lists
   * only while the matching switch is on — the same rule as the telegram list.
   */
  sourceFocusOn?: boolean;
  targetFocusOn?: boolean;
  onNavigateFocus?: () => void;
  onNavigateList?: () => void;
  /** Focus-filter Alt reached the telegram list; arm the column header when set. */
  onFocusFilterNavigate?: (armed: boolean) => void;
  onNavigateVisualizer?: () => void;
  onNavigateLastSeen?: () => void;
  /** Checkbox + widest address + toggles + badge — drives the pane's min width. */
  onContentMinWidthChange?: (px: number) => void;
}

/**
 * Right-hand Focus pane shell: 35px header (close chevron + title + GA/PA tabs)
 * and a FocusList body. Search / Compact / Verdichten state is per side
 * (Sources vs Targets), swapped in with the active tab.
 *
 * Memoized like the Filter pane: while closed, buffer-driven props do not
 * render it; it reads the current values when it opens.
 */
export const FocusPanel = memo(function FocusPanel({
  onTogglePanel,
  omitHeaderChevron = false,
  focusTab,
  onFocusTabChange,
  targets,
  sources,
  telegrams,
  projectLoaded = false,
  focusGas,
  onFocusGasChange,
  focusDevices,
  onFocusDevicesChange,
  focusGaSearch,
  onFocusGaSearchChange,
  focusDeviceSearch,
  onFocusDeviceSearchChange,
  focusGaVerdichten,
  onFocusGaVerdichtenChange,
  focusDeviceVerdichten,
  onFocusDeviceVerdichtenChange,
  focusGaCompact,
  onFocusGaCompactChange,
  focusDeviceCompact,
  onFocusDeviceCompactChange,
  counts,
  writeEnabled,
  sendPanelAddresses,
  activeSendJobAddresses,
  lastSeenGas,
  onLastSeenGasChange,
  lastSeenDevices,
  onLastSeenDevicesChange,
  visualizedGas,
  onVisualizedGasChange,
  visualizedDevices,
  onVisualizedDevicesChange,
  onClearVisualized,
  focusFilterGas,
  onFocusFilterGasChange,
  focusFilterDevices,
  onFocusFilterDevicesChange,
  sourceFocusOn = false,
  targetFocusOn = false,
  onNavigateFocus,
  onNavigateList,
  onFocusFilterNavigate,
  onNavigateVisualizer,
  onNavigateLastSeen,
  onContentMinWidthChange,
}: FocusPanelProps) {
  const targetColors = useTargetColors();
  const isGa = focusTab === 'ga';
  // Armed filter toggles count only while that column's switch is on.
  const armedSources = sourceFocusOn && focusFilterDevices?.length ? focusFilterDevices : undefined;
  const armedTargets = targetFocusOn && focusFilterGas?.length ? focusFilterGas : undefined;
  const activeSources = useMemo(
    () => unionActiveAddresses(focusDevices, visualizedDevices, armedSources, lastSeenDevices),
    [focusDevices, visualizedDevices, armedSources, lastSeenDevices],
  );
  const activeTargets = useMemo(
    () => unionActiveAddresses(focusGas, visualizedGas, armedTargets, lastSeenGas),
    [focusGas, visualizedGas, armedTargets, lastSeenGas],
  );
  // Both switches on: association sees only telegrams that satisfy both filters.
  const assocTelegrams = useMemo(() => {
    if (telegrams == null || !armedSources || !armedTargets) return telegrams;
    const src = new Set(armedSources);
    const tgt = new Set(armedTargets);
    return telegrams.filter(t =>
      !!t.source_address && src.has(t.source_address)
      && !!t.target_address && tgt.has(t.target_address),
    );
  }, [telegrams, armedSources, armedTargets]);
  const projectSources = useMemo(
    () => sources.flatMap(entry => entry.address ? [entry.address] : []),
    [sources],
  );
  const projectTargets = useMemo(
    () => targets.flatMap(entry => entry.address ? [entry.address] : []),
    [targets],
  );
  const listed = useMemo(() => {
    if (projectLoaded) {
      const associated = assocTelegrams == null
        ? { sources: [] as string[], targets: [] as string[] }
        : resolveFocusBufferAssociation({
          telegrams: assocTelegrams,
          activeSources,
          activeTargets,
        });
      const sourceBase = activeTargets.length === 0
        ? unionActiveAddresses(projectSources, associated.sources)
        : associated.sources;
      const targetBase = activeSources.length === 0
        ? unionActiveAddresses(projectTargets, associated.targets)
        : associated.targets;
      return {
        sources: clipToArmed(sourceBase, armedSources),
        targets: clipToArmed(targetBase, armedTargets),
      };
    }
    if (assocTelegrams == null) {
      return { sources: projectSources, targets: projectTargets };
    }
    const associated = resolveFocusBufferAssociation({
      telegrams: assocTelegrams,
      activeSources,
      activeTargets,
    });
    return {
      sources: clipToArmed(associated.sources, armedSources),
      targets: clipToArmed(associated.targets, armedTargets),
    };
  }, [
    projectLoaded, assocTelegrams, activeSources, activeTargets,
    projectSources, projectTargets, armedSources, armedTargets,
  ]);
  const targetEntries = useMemo(
    () => mergeFocusEntries(targets, listed.targets),
    [targets, listed.targets],
  );
  const sourceEntries = useMemo(
    () => mergeFocusEntries(sources, listed.sources),
    [sources, listed.sources],
  );
  const badgeCounts = useMemo((): FilterCounts | undefined => {
    if (telegrams != null) return countFilterOptions(telegrams as readonly FilterableTelegram[]);
    return counts;
  }, [telegrams, counts]);

  const clearSide = (tab: 'ga' | 'pa') => {
    const entries = tab === 'ga' ? targetEntries : sourceEntries;
    if (tab === 'ga') {
      onFocusGasChange([]);
      onFocusFilterGasChange?.([]);
      if (onClearVisualized) onClearVisualized('ga');
      else onVisualizedGasChange?.([]);
      if (lastSeenGas != null) onLastSeenGasChange?.([]);
      onFocusGaCompactChange(false);
      onFocusGaVerdichtenChange(false);
    } else {
      onFocusDevicesChange([]);
      onFocusFilterDevicesChange?.([]);
      if (onClearVisualized) onClearVisualized('pa');
      else onVisualizedDevicesChange?.([]);
      if (lastSeenDevices != null) onLastSeenDevicesChange?.([]);
      onFocusDeviceCompactChange(false);
      onFocusDeviceVerdichtenChange(false);
    }
    clearTargetColors(entries.flatMap(entry => entry.address ? [entry.address] : []));
  };
  const isClearClick = (e: MouseEvent) =>
    (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;

  const tabs = (
    <div style={{
      flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.15rem',
      padding: '0.1rem', borderRadius: '8px',
      background: 'var(--bg-subtle)', border: '1px solid var(--border-color)',
    }}>
      {(['pa', 'ga'] as const).map(tab => {
        const selected = focusTab === tab;
        const label = tab === 'ga' ? 'Targets' : 'Sources';
        return (
          <button
            key={tab}
            type="button"
            onClick={e => {
              if (isClearClick(e)) {
                e.preventDefault();
                clearSide(tab);
                return;
              }
              onFocusTabChange(tab);
            }}
            title={tab === 'ga'
              ? 'Group addresses · Ctrl-click clears target checkboxes, toggles, colours, Compact and Verdichten'
              : 'Devices · Ctrl-click clears source checkboxes, toggles, colours, Compact and Verdichten'}
            aria-pressed={selected}
            style={{
              flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              padding: '0.2rem 0.3rem', border: 'none', cursor: 'pointer',
              background: selected ? 'rgba(99,102,241,0.15)' : 'transparent',
              borderRadius: '6px',
              fontSize: '0.875rem', fontWeight: 700, lineHeight: 1,
              color: selected ? 'var(--accent-primary)' : 'var(--text-dim)',
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div style={{
      height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
    }}>
      <div style={{
        height: 35, padding: '0 0.75rem', borderBottom: '1px solid var(--border-color)',
        display: 'flex', alignItems: 'center', gap: '0.5rem',
        flexShrink: 0, boxSizing: 'border-box',
      }}>
        {!omitHeaderChevron && onTogglePanel && (
          <button
            type="button"
            className="icon-button"
            onClick={onTogglePanel}
            title="Toggle focus panel"
            aria-label="Toggle focus panel"
            style={{ color: 'var(--accent-primary)', flexShrink: 0 }}
          >
            <ChevronLeft size={18} />
          </button>
        )}
        <span
          title="Ctrl-click clears source and target checkboxes, toggles, colours, Compact and Verdichten"
          onClick={e => {
            if (!isClearClick(e)) return;
            e.preventDefault();
            clearSide('pa');
            clearSide('ga');
          }}
          style={{ fontWeight: 700, fontSize: '0.875rem', lineHeight: 1, flexShrink: 0 }}
        >
          Focus
        </span>
        {tabs}
        {/* Reserve room for the App overlay's 18px chevron. */}
        {omitHeaderChevron && (
          <span aria-hidden style={{ width: 18, height: 18, flexShrink: 0 }} />
        )}
      </div>

      {/* key remounts so each side keeps its own list chrome instance. */}
      <FocusList
        key={focusTab}
        mode={focusTab}
        entries={isGa ? targetEntries : sourceEntries}
        focused={isGa ? focusGas : focusDevices}
        onFocusedChange={isGa ? onFocusGasChange : onFocusDevicesChange}
        writeEnabled={writeEnabled}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        targetColors={targetColors}
        search={isGa ? focusGaSearch : focusDeviceSearch}
        onSearchChange={isGa ? onFocusGaSearchChange : onFocusDeviceSearchChange}
        compact={isGa ? focusGaVerdichten : focusDeviceVerdichten}
        onCompactChange={isGa ? onFocusGaVerdichtenChange : onFocusDeviceVerdichtenChange}
        checkedOnly={isGa ? focusGaCompact : focusDeviceCompact}
        onCheckedOnlyChange={isGa ? onFocusGaCompactChange : onFocusDeviceCompactChange}
        counts={isGa ? badgeCounts?.targets : badgeCounts?.sources}
        lastSeen={isGa ? lastSeenGas : lastSeenDevices}
        onLastSeenChange={isGa ? onLastSeenGasChange : onLastSeenDevicesChange}
        visualized={isGa ? visualizedGas : visualizedDevices}
        onVisualizedChange={isGa ? onVisualizedGasChange : onVisualizedDevicesChange}
        quickFilter={isGa ? focusFilterGas : focusFilterDevices}
        onQuickFilterChange={isGa ? onFocusFilterGasChange : onFocusFilterDevicesChange}
        onNavigateFocus={onNavigateFocus}
        onNavigateList={onNavigateList}
        onFocusFilterNavigate={onFocusFilterNavigate}
        onNavigateVisualizer={onNavigateVisualizer}
        onNavigateLastSeen={onNavigateLastSeen}
        onContentMinWidthChange={onContentMinWidthChange}
      />
    </div>
  );
}, panePropsEqual);
