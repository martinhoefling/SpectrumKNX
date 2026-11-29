import { memo, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { ChevronLeft } from 'lucide-react';
import type { FilterCounts, FilterOption } from '../types/filters';
import { apiUrl } from '../utils/basePath';
import {
  buildDeviceToGasMap,
  buildGaToDevicesMap,
  relatedFocusAddresses,
} from '../utils/filterProjectTrees';
import { panePropsEqual } from '../utils/paneMemo';
import { clearTargetColors, useTargetColors } from '../utils/targetColors';
import type { BuildingData } from './BuildingOverlay';
import { FocusList } from './FocusList';

export interface FocusPanelProps {
  /** The pane is open. While it is closed, new counts alone do not render it. */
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
  /** Project targets (GA) and sources (PA). */
  targets: FilterOption[];
  sources: FilterOption[];
  /**
   * Source / target addresses from applied filter sets ∪ SP-matched telegrams
   * (Focus limit; QF ignored). `undefined` = master off / no limit.
   * `[]` = none until Association expands the empty side. Non-empty = those
   * addresses (+ KO-related when the other side is still empty).
   */
  filterSources?: readonly string[];
  filterTargets?: readonly string[];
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
   * Option counts of the unfiltered buffer, the same object the Filter pane
   * gets. The Targets tab reads its targets, the Sources tab its sources.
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
  focusFilterGas?: string[];
  onFocusFilterGasChange?: (addresses: string[]) => void;
  focusFilterDevices?: string[];
  onFocusFilterDevicesChange?: (addresses: string[]) => void;
  onNavigateFocus?: () => void;
  onNavigateList?: () => void;
  onNavigateVisualizer?: () => void;
  onNavigateLastSeen?: () => void;
}

/**
 * Right-hand Focus pane shell: 35px header (close chevron + title + GA/PA tabs)
 * and a FocusList body. Search / Compact / Verdichten state is per side
 * (Sources vs Targets), swapped in with the active tab.
 *
 * Memoized like the Filter pane: it lists every address of the project, and
 * renders for its own props, not with each render of the page around it.
 */
export const FocusPanel = memo(function FocusPanel({
  onTogglePanel,
  omitHeaderChevron = false,
  focusTab,
  onFocusTabChange,
  targets,
  sources,
  filterSources,
  filterTargets,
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
  focusFilterGas,
  onFocusFilterGasChange,
  focusFilterDevices,
  onFocusFilterDevicesChange,
  onNavigateFocus,
  onNavigateList,
  onNavigateVisualizer,
  onNavigateLastSeen,
}: FocusPanelProps) {
  const targetColors = useTargetColors();
  const isGa = focusTab === 'ga';
  const filterActive = filterSources != null && filterTargets != null;
  const [building, setBuilding] = useState<BuildingData | null>(null);

  useEffect(() => {
    if (!filterActive) {
      setBuilding(null);
      return;
    }
    let cancelled = false;
    fetch(apiUrl('/api/building'))
      .then(r => r.json())
      .then((data: BuildingData) => {
        if (!cancelled && data?.status === 'ok') setBuilding(data);
      })
      .catch(() => {
        if (!cancelled) setBuilding(null);
      });
    return () => { cancelled = true; };
  }, [filterActive]);

  const deviceToGas = useMemo(
    () => (building ? buildDeviceToGasMap(building, targets) : undefined),
    [building, targets],
  );
  const gaToDevices = useMemo(
    () => (building ? buildGaToDevicesMap(building, sources) : undefined),
    [building, sources],
  );

  const focusLimits = useMemo(() => {
    if (!filterActive) return { sources: undefined as string[] | undefined, targets: undefined as string[] | undefined };
    return relatedFocusAddresses(filterSources, filterTargets, { deviceToGas, gaToDevices });
  }, [filterActive, filterSources, filterTargets, deviceToGas, gaToDevices]);

  const clearSide = (tab: 'ga' | 'pa') => {
    const entries = tab === 'ga' ? targets : sources;
    if (tab === 'ga') {
      onFocusGasChange([]);
      onFocusFilterGasChange?.([]);
      onVisualizedGasChange?.([]);
      if (lastSeenGas != null) onLastSeenGasChange?.([]);
    } else {
      onFocusDevicesChange([]);
      onFocusFilterDevicesChange?.([]);
      onVisualizedDevicesChange?.([]);
      if (lastSeenDevices != null) onLastSeenDevicesChange?.([]);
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
              ? 'Group addresses · Ctrl-click clears target checkboxes, toggles and colours'
              : 'Devices · Ctrl-click clears source checkboxes, toggles and colours'}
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
          title="Ctrl-click clears source and target checkboxes, toggles and colours"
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
        entries={isGa ? targets : sources}
        limitTo={isGa ? focusLimits.targets : focusLimits.sources}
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
        counts={isGa ? counts?.targets : counts?.sources}
        lastSeen={isGa ? lastSeenGas : lastSeenDevices}
        onLastSeenChange={isGa ? onLastSeenGasChange : onLastSeenDevicesChange}
        visualized={isGa ? visualizedGas : visualizedDevices}
        onVisualizedChange={isGa ? onVisualizedGasChange : onVisualizedDevicesChange}
        quickFilter={isGa ? focusFilterGas : focusFilterDevices}
        onQuickFilterChange={isGa ? onFocusFilterGasChange : onFocusFilterDevicesChange}
        onNavigateFocus={onNavigateFocus}
        onNavigateList={onNavigateList}
        onNavigateVisualizer={onNavigateVisualizer}
        onNavigateLastSeen={onNavigateLastSeen}
      />
    </div>
  );
}, panePropsEqual);
