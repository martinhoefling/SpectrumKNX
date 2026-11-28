import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { useWebSocket, type Telegram, type ConnectionStateEvent } from './hooks/useWebSocket';
import { parseViewUrl } from './utils/viewUrl';
import {
  isEmbedded,
  loadWorkspace,
  saveWorkspace,
  parseMonitorSearch,
  applyWorkspaceUrl,
  buildMonitorSearch,
  sameWorkspaceApartFromLayout,
  workspaceFromSearch,
  DEFAULT_WORKSPACE,
  type WorkspaceState,
  type WorkspaceView,
} from './utils/workspaceState';
import {
  loadUiState,
  saveUiState,
  DEFAULT_UI_STATE,
} from './utils/uiState';
import { DeviceStatusOverlay } from './components/DeviceStatusOverlay';
import { TelegramTable, type SortConfig, type SortKey, type ListGotoRequest } from './components/TelegramTable';
import { anchorKey } from './utils/anchorKey';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel } from './utils/sortConfig';
import { deriveLiveTelegramView, type LiveTelegramView } from './utils/liveTelegramView';
import type { MarkReasonsMap } from './utils/markReasons';
import { LayoutDashboard, History, Settings, Play, Pause, Download, Trash2, SlidersHorizontal, LineChart, BarChart2, Building2, Database, ChevronDown, AlertTriangle, Sun, Moon, Monitor, FolderInput, Send, Sparkles, Clock, List } from 'lucide-react';
import { getPref, setPref } from './utils/prefs';
import { getLabel, getFileName } from './utils/labels';
import { useTheme } from './hooks/useTheme';
import { apiUrl, wsUrl } from './utils/basePath';
import { HistoryLoader } from './components/HistoryLoader';
import { useTelegramCache } from './hooks/useTelegramCache';
import {
  type PauseMode,
  pauseModeForListFollow,
  pauseModeForToggle,
  cachePausedForMode,
} from './utils/bufferPauseMode';
import { rangeToMs } from './utils/historyLoad';
import { HistorySearch } from './components/HistorySearch';
import { ImportExportView } from './components/ImportExportView';
import { Visualizer } from './components/Visualizer';
import { FilterPanel } from './components/FilterPanel';
import { ResizablePane } from './components/ResizablePane';
import { ProjectUploadWizard } from './components/ProjectUploadWizard';
import { KeysUploadWizard } from './components/KeysUploadWizard';
import { LastSeenOverlay } from './components/LastSeenOverlay';
import { StatisticsOverlay } from './components/StatisticsOverlay';
import { BuildingOverlay, type DeviceNode } from './components/BuildingOverlay';
import { DatabaseOverlay } from './components/DatabaseOverlay';
import {
  WriteToBusPanel,
  type CtrlSendRequest,
  type SendPanelCommand,
  type LinkedRowStatus,
} from './components/WriteToBusPanel';
import {
  correspondenceKeyFromDraft,
  type SendCorrespondenceKey,
} from './utils/sendCorrespondence';
import type { BusPayload } from './utils/dptValues';
import { DptCatalogProvider } from './components/DptCatalogContext';
import { GaReadPhaseProvider } from './components/GaReadPhase';
import { UpdateNotification } from './components/UpdateNotification';
import { LegacyTimestampBanner } from './components/LegacyTimestampBanner';
import { LoginScreen } from './components/LoginScreen';
import { AuthSettings } from './components/AuthSettings';
import { useAuthStatus, loginRequired } from './hooks/useAuthStatus';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { saveDeltaContextPref, withStoredDeltaContext } from './utils/deltaContextPref';
import {
  DEFAULT_FILTERS,
  hasActiveFilters,
  enabledFilters,
  pruneDisabled,
  countSelections,
  type ActiveFilters,
  type FilterOptions,
} from './types/filters';

declare const __APP_VERSION__: string;

// Remembers the latest version the user already dismissed, so the popup shows
// once per new release rather than on every load.
const DISMISSED_UPDATE_PREF = 'dismissed_update_version';

const EMPTY_FILTER_OPTIONS: FilterOptions = { sources: [], targets: [], types: [], dpts: [], ga_group_names: {}, pa_line_names: {} };

const NavDropdown = ({ activeTab, isSettingsOpen, isDatabaseOpen, onChange }: { activeTab: string, isSettingsOpen: boolean, isDatabaseOpen: boolean, onChange: (id: string) => void }) => {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const items = [
    { id: 'live', label: 'Group Monitor', icon: LayoutDashboard },
    { id: 'history', label: 'History Search', icon: History },
    { id: 'import', label: 'Import / Export', icon: FolderInput },
    { id: 'database', label: 'Database Maintenance', icon: Database },
    { id: 'settings', label: 'Settings', icon: Settings }
  ];

  const currentSelection = isDatabaseOpen ? 'database' : isSettingsOpen ? 'settings' : activeTab;
  const activeItem = items.find(i => i.id === currentSelection) || items[0];
  const ActiveIcon = activeItem.icon;

  return (
    <div ref={dropdownRef} style={{ position: 'relative' }}>
      <button
        onClick={() => setIsOpen(!isOpen)}
        className="glass-input"
        style={{
          display: 'flex', alignItems: 'center', gap: '0.75rem',
          fontSize: '0.95rem', fontWeight: 600, padding: '0.5rem 1rem',
          borderRadius: '8px', border: '1px solid var(--border-color)',
          background: isOpen ? 'var(--bg-hover)' : 'var(--bg-tag)',
          color: 'var(--text-main)', cursor: 'pointer', outline: 'none',
          minWidth: '220px', justifyContent: 'space-between',
          transition: 'all 0.2s ease'
        }}
      >
        <span style={{ display: 'flex', alignItems: 'center', gap: '0.75rem' }}>
          <ActiveIcon size={18} className="accent-primary" />
          {activeItem.label}
        </span>
        <ChevronDown size={18} style={{ color: 'var(--text-dim)', transform: isOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s' }} />
      </button>

      {isOpen && (
        <div
          className="glass"
          style={{
            position: 'absolute', top: '100%', left: 0, marginTop: '0.5rem',
            width: '100%', borderRadius: '8px',
            border: '1px solid var(--border-color)',
            padding: '0.5rem', zIndex: 100,
            display: 'flex', flexDirection: 'column', gap: '0.25rem',
            boxShadow: 'var(--shadow-lg)'
          }}
        >
          {items.map(item => {
            const Icon = item.icon;
            const isActive = item.id === currentSelection;
            return (
              <button
                key={item.id}
                onClick={() => {
                  onChange(item.id);
                  setIsOpen(false);
                }}
                className={`nav-item ${isActive ? 'active' : ''}`}
                style={{
                   display: 'flex', alignItems: 'center', gap: '0.75rem',
                   padding: '0.75rem 1rem', borderRadius: '6px', border: 'none',
                   background: isActive ? 'rgba(99,102,241,0.1)' : 'transparent',
                   color: isActive ? 'var(--accent-primary)' : 'var(--text-main)',
                   cursor: 'pointer', fontWeight: 500, width: '100%', textAlign: 'left',
                   transition: 'all 0.2s ease', fontSize: '0.9rem'
                }}
              >
                <Icon size={18} />
                {item.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  );
};

// The five main panels inside Group Monitor (#374). One switch selects exactly
// one; 'list' is the default every panel's close (X) returns to.
type MainPanel = 'list' | 'visualizer' | 'statistics' | 'building' | 'lastseen';

const MAIN_PANELS: { id: MainPanel; label: string; icon: typeof List }[] = [
  { id: 'list', label: 'Telegram List', icon: List },
  { id: 'visualizer', label: 'Visualization', icon: LineChart },
  { id: 'statistics', label: 'Statistics', icon: BarChart2 },
  { id: 'building', label: 'Building Structure', icon: Building2 },
  { id: 'lastseen', label: 'Last Seen Values', icon: Clock },
];

// Segmented switch across the five main panels, marking the active one (#374).
const PanelSwitch = ({ active, onChange }: { active: MainPanel; onChange: (p: MainPanel) => void }) => (
  <div
    role="tablist"
    aria-label="Main panel"
    style={{
      display: 'flex', alignItems: 'center', gap: '0.15rem',
      padding: '0.2rem', borderRadius: '8px',
      background: 'var(--bg-subtle)', border: '1px solid var(--border-color)',
    }}
  >
    {MAIN_PANELS.map(({ id, label, icon: Icon }) => {
      const isActive = id === active;
      return (
        <button
          key={id}
          role="tab"
          aria-selected={isActive}
          onClick={() => onChange(id)}
          title={label}
          className="icon-button"
          style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            padding: '0.4rem', borderRadius: '6px',
            background: isActive ? 'rgba(99,102,241,0.15)' : 'transparent',
            color: isActive ? 'var(--accent-primary)' : 'var(--text-dim)',
          }}
        >
          <Icon size={18} />
        </button>
      );
    })}
  </div>
);

/** Mark-reason map is unused on this branch; selectVisible still expects the field. */
const EMPTY_MARK_REASONS: MarkReasonsMap = {};

/**
 * Settings-screen timestamp: locale date + time. ETS records its own
 * last-modified string, which is not always parseable — show it verbatim
 * rather than "Invalid Date" (#425).
 */
const formatSettingsDate = (value?: string | null): string | null => {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
};

function App() {
  const [theme, setTheme] = useTheme();
  // A view shared via URL (#150) starts on the History tab with its filters applied.
  const [initialView] = useState(() => parseViewUrl(window.location.search));
  // Workspace restore (#211): a shared viz link wins; otherwise the HA
  // dashboard iframe restores from localStorage and a regular tab from the
  // view=monitor URL it maintains below.
  const [initialWorkspace] = useState(() =>
    initialView ? null : isEmbedded() ? loadWorkspace() : parseMonitorSearch(window.location.search),
  );
  const [initialUiState] = useState(() => loadUiState() ?? DEFAULT_UI_STATE);
  const [quickFilterOpen, setQuickFilterOpen] = useState(initialUiState.quickFilter.open);
  const [quickFilterEnabled, setQuickFilterEnabled] = useState(initialUiState.quickFilter.enabled);
  const [quickPatterns, setQuickPatterns] = useState(initialUiState.quickFilter.patterns);
  const [listFollow, setListFollow] = useState(initialUiState.listFollow);
  const [listAnchorKey, setListAnchorKey] = useState<string | null>(initialUiState.listAnchorKey);
  const [infoBarOpen, setInfoBarOpen] = useState(initialUiState.infoBarOpen);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(initialUiState.zoomRange);
  const [statsSearch, setStatsSearch] = useState(initialUiState.statsSearch);
  const [buildingSearch, setBuildingSearch] = useState(initialUiState.buildingSearch);
  const [lastSeenLimit, setLastSeenLimit] = useState(initialUiState.lastSeenLimit);
  const [lastSeenLive, setLastSeenLive] = useState(initialUiState.lastSeenLive);
  const [lastSeenSearch, setLastSeenSearch] = useState(initialUiState.lastSeenSearch);
  // Master enable/disable of the filter set (#370): when off the list shows all
  // telegrams while activeFilters is preserved.
  const [filtersEnabled, setFiltersEnabled] = useState(initialUiState.filtersEnabled);
  const [activeTab, setActiveTab] = useState<'live' | 'history' | 'import'>(
    initialView ? 'history' : initialWorkspace?.tab ?? 'live',
  );
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isFilterOpen, setIsFilterOpen] = useState(initialWorkspace?.filterOpen ?? true);
  // The active main panel within Group Monitor (#374). Replaces the former
  // isVisualizerOpen/isLastSeenOpen/isStatisticsOpen/isBuildingOpen booleans with
  // one selector so exactly one panel is active and every close returns to 'list'.
  const [activePanel, setActivePanel] = useState<MainPanel>(
    initialWorkspace?.view && initialWorkspace.view !== 'none' && initialWorkspace.view !== 'database'
      ? (initialWorkspace.view as MainPanel)
      : 'list',
  );
  const isVisualizerOpen = activePanel === 'visualizer';
  const isLastSeenOpen = activePanel === 'lastseen';
  const isStatisticsOpen = activePanel === 'statistics';
  const isBuildingOpen = activePanel === 'building';
  const [lastSeenAddresses, setLastSeenAddresses] = useState<string[]>(initialWorkspace?.lastSeenAddresses ?? []);
  const [lastSeenMode, setLastSeenMode] = useState<'ga' | 'pa'>(initialWorkspace?.lastSeenMode ?? 'ga');
  const [statusDevice, setStatusDevice] = useState<DeviceNode | null>(null);
  const [latestTelegram, setLatestTelegram] = useState<Telegram | null>(null);
  const [isDatabaseOpen, setIsDatabaseOpen] = useState(initialWorkspace?.view === 'database');
  const [isSendOpen, setIsSendOpen] = useState(false);
  /** GAs currently present in the send panel (TT send-icon opaque/blue; panel visibility irrelevant). */
  const [sendPanelAddresses, setSendPanelAddresses] = useState<ReadonlySet<string>>(() => new Set());
  /** Ctrl-click send-icon request consumed by WriteToBusPanel (clear or insert top row). */
  const [ctrlSendRequest, setCtrlSendRequest] = useState<CtrlSendRequest | null>(null);
  const ctrlSendNonceRef = useRef(0);
  /** Popover ↔ panel schedule correspondence. */
  const [sendPanelCommand, setSendPanelCommand] = useState<SendPanelCommand | null>(null);
  const sendPanelCmdNonceRef = useRef(0);
  const [popoverLinkedRowId, setPopoverLinkedRowId] = useState<string | null>(null);
  const [linkedRowStatuses, setLinkedRowStatuses] = useState<Record<string, LinkedRowStatus>>({});
  const [gaJobStatuses, setGaJobStatuses] = useState<Record<string, LinkedRowStatus>>({});
  const activeSendJobAddresses = useMemo(
    () => new Set(Object.keys(gaJobStatuses)),
    [gaJobStatuses],
  );
  const pendingEnsureRef = useRef<{
    nonce: number;
    kind: 'write' | 'read';
    payload?: BusPayload;
    response?: boolean;
  } | null>(null);
  const [backendVersion, setBackendVersion] = useState<string>('loading...');
  const [projectStatus, setProjectStatus] = useState<{
    upload_feature_active: boolean;
    upload_writable: boolean;
    project_loaded: boolean;
    upload_required: boolean;
  } | null>(null);
  const [isUploadWizardOpen, setIsUploadWizardOpen] = useState(false);
  const [isKeysWizardOpen, setIsKeysWizardOpen] = useState(false);
  const [knxkeysStatus, setKnxkeysStatus] = useState<{ upload_feature_active: boolean; knxkeys_found: boolean } | null>(null);
  const { status: authStatus, reload: reloadAuth } = useAuthStatus();
  const updateInfo = useUpdateCheck();
  const [isUpdateOpen, setIsUpdateOpen] = useState(false);
  const [updateClosed, setUpdateClosed] = useState(false);
  // Version the user has already been shown, read once at mount. Kept in state
  // (not re-read) so persisting "seen" below doesn't retract the popup mid-view.
  const [seenUpdateVersion] = useState(() => getPref(DISMISSED_UPDATE_PREF));
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const [serverConfig, setServerConfig] = useState<any>(null);

  // ── Settings & Persistence ──────────────────────────────────────────────────
  const [loadLimit, setLoadLimit] = useState(Number(getPref('loadLimit') || 100000));
  const [visibleColumns, setVisibleColumns] = useState<{ [key: string]: boolean }>(() => {
    try {
      const cookie = getPref('visibleColumns');
      if (cookie) return JSON.parse(cookie);
    } catch {
      // Ignore cookie parsing errors
    }
    return {
      time: true, delta: true, source: true, sourceName: true,
      target: true, targetName: true, type: true, dpt: true, data: true, value: true,
    };
  });
  const [rateMode, setRateMode] = useState<'s' | 'm' | 'h'>((getPref('rateMode') as 's' | 'm' | 'h') || 's');
  // Restore the browser telegram cache (and fill the gap from the backend) on
  // startup. On by default; when off the view starts empty and shows only live
  // telegrams and manual history loads (#246).
  const [restoreOnStartup, setRestoreOnStartup] = useState(() => getPref('restoreOnStartup') !== 'false');

  const [isHistoryLoaderOpen, setIsHistoryLoaderOpen] = useState(false);
  const [selectedVisualizationTargets, setSelectedVisualizationTargets] = useState<string[]>(
    initialView?.plot ?? initialWorkspace?.plot ?? [],
  );

  // ── Live State ──────────────────────────────────────────────────────────────
  // Buffer + IndexedDB cache + coverage bookkeeping (#246): cached telegrams
  // reappear instantly after a reload and only the gaps are fetched (#211).
  const {
    telegrams: liveTelegrams,
    ingested: ingestedTelegrams,
    addLive,
    setConnected: setCacheConnected,
    setPaused: setCachePaused,
    pausedCount,
    pausedTelegrams,
    revealPaused,
    loadRange,
    isLoading: isHistoryLoading,
    loadError: historyLoadError,
    clear: clearTelegrams,
  } = useTelegramCache(loadLimit, restoreOnStartup);
  const [pauseMode, setPauseMode] = useState<PauseMode>('playing');
  // Snapshot frozen in auto/manual; flush moves mode to playing without
  // necessarily enabling live-follow (edge flush keeps the viewport + pill).
  const isPaused = cachePausedForMode(pauseMode);
  // Popover, send panel, and list READ color follow the full buffer, including
  // telegrams still sitting in the pause backlog.

  // ── Rate Estimation ─────────────────────────────────────────────────────────
  const [busRate, setBusRate] = useState(0);
  const arrivalTimesRef = useRef<number[]>([]);

  // ── Filter State ────────────────────────────────────────────────────────────
  const [filterOptions, setFilterOptions] = useState<FilterOptions>(EMPTY_FILTER_OPTIONS);
  const [activeFilters, setActiveFilters] = useState<ActiveFilters>(
    // A fresh window starts with the last entered Δt window (#530).
    () => initialView?.filters ?? initialWorkspace?.filters ?? withStoredDeltaContext(DEFAULT_FILTERS),
  );

  // The Visualization is independent of the main filter (#361): editing the
  // filter changes only the telegram list, never the plotted target selection.
  const handleFiltersChange = useCallback((newFilters: ActiveFilters | ((prev: ActiveFilters) => ActiveFilters)) => {
    // Every change passes through here, so a removed entry also loses its
    // switched-off marker (#437) and cannot come back switched off later.
    setActiveFilters(prev => pruneDisabled(typeof newFilters === 'function' ? newFilters(prev) : newFilters));
  }, []);
  // The filters in effect: selections minus the ones switched off (#437).
  const appliedFilters = useMemo(() => enabledFilters(activeFilters), [activeFilters]);

  const refreshServerConfig = useCallback(() => {
    fetch(apiUrl('/api/server/config'))
      .then(r => r.json())
      .then(data => setServerConfig(data))
      .catch(err => console.error("Failed to load server config", err));
  }, []);

  // Load filter options from backend on mount
  useEffect(() => {
    fetch(apiUrl('/api/filter-options'))
      .then(r => r.json())
      .then(data => setFilterOptions({
        sources: data.sources || [],
        targets: data.targets || [],
        types: data.types || ['Write', 'Read', 'Response'],
        dpts: data.dpts || [],
        ga_group_names: data.ga_group_names || {},
        pa_line_names: data.pa_line_names || {},
      }))
      .catch(() => {
        // Fallback: populate only the static types
        setFilterOptions(prev => ({ ...prev, types: ['Write', 'Read', 'Response'] }));
      });

    // Load backend version
    fetch(apiUrl('/api/version'))
      .then(r => r.json())
      .then(data => setBackendVersion(data.version || 'unknown'))
      .catch(() => setBackendVersion('error'));

    // Load project status
    fetch(apiUrl('/api/project/status'))
      .then(r => r.json())
      .then(data => {
        setProjectStatus(data);
        if (data.upload_required) {
          setIsUploadWizardOpen(true);
        }
      })
      .catch(err => console.error("Failed to check project status", err));

    // Load knxkeys status
    fetch(apiUrl('/api/knxkeys/status'))
      .then(r => r.json())
      .then(data => setKnxkeysStatus(data))
      .catch(err => console.error("Failed to check knxkeys status", err));

    // Load server config
    refreshServerConfig();
  }, [refreshServerConfig]);

  // A new release the user hasn't been shown yet (seenUpdateVersion is frozen
  // at mount, so it stays true for the session once detected). Auto-shows once;
  // updateClosed hides it after the user dismisses it, the chip can reopen it.
  const hasNewUpdate =
    !!updateInfo?.update_available && !!updateInfo.latest && updateInfo.latest !== seenUpdateVersion;
  const showUpdate = isUpdateOpen || (hasNewUpdate && !updateClosed);

  // Persist "seen" as soon as a new release is detected, so the popup appears
  // only once across reloads even if the user navigates away without closing it.
  useEffect(() => {
    if (hasNewUpdate && updateInfo?.latest) {
      setPref(DISMISSED_UPDATE_PREF, updateInfo.latest);
    }
  }, [hasNewUpdate, updateInfo?.latest]);

  // ── WebSocket ───────────────────────────────────────────────────────────────
  const handleTelegram = useCallback((t: Telegram) => {
    // Track the newest telegram even while paused — the device status view (#153)
    // stays live independently of the table.
    setLatestTelegram(t);
    const now = Date.now();
    arrivalTimesRef.current.push(now);
    const oneHourAgo = now - 3_600_000;
    while (arrivalTimesRef.current.length > 0 && arrivalTimesRef.current[0] < oneHourAgo) {
      arrivalTimesRef.current.shift();
    }

    // The cache keeps ingesting while paused; only the snapshot is frozen, so
    // nothing is lost and resume simply reveals what arrived in between.
    addLive(t);
  }, [addLive]);

  const handleConnectionState = useCallback((e: ConnectionStateEvent) => {
    // Flip the badge immediately, then refetch for authoritative state
    // (write_enabled depends on the connection and is recomputed server-side).
    setServerConfig((prev: { status?: { connected?: boolean; write_enabled?: boolean } } | null) => prev
      ? {
          ...prev,
          status: {
            ...prev.status,
            connected: e.connected,
            write_enabled: prev.status?.write_enabled && e.connected,
          },
        }
      : prev);
    refreshServerConfig();
  }, [refreshServerConfig]);

  // Companion mode: Home Assistant's store still holds pre-UTC timestamps
  // (#462). Only Home Assistant can convert it, so keep asking until it has.
  const legacyTimestamps = serverConfig?.status?.legacy_timestamps === true;
  useEffect(() => {
    if (!legacyTimestamps) return;
    const id = window.setInterval(refreshServerConfig, 60_000);
    return () => window.clearInterval(id);
  }, [legacyTimestamps, refreshServerConfig]);

  const wsEndpoint = wsUrl('/ws/telegrams');
  const { isConnected } = useWebSocket(wsEndpoint, handleTelegram, handleConnectionState);

  // Mirror the WS state into the cache so offline windows become coverage
  // gaps that are automatically re-fetched on reconnect.
  useEffect(() => {
    setCacheConnected(isConnected);
  }, [isConnected, setCacheConnected]);

  // ── Persist settings ────────────────────────────────────────────────────────
  useEffect(() => {
    setPref('loadLimit', loadLimit.toString());
    setPref('visibleColumns', JSON.stringify(visibleColumns));
    setPref('rateMode', rateMode);
    setPref('restoreOnStartup', String(restoreOnStartup));
  }, [loadLimit, visibleColumns, rateMode, restoreOnStartup]);

  // ── Persist workspace (#211) ────────────────────────────────────────────────
  // What the address bar currently says, in normalised form, and how the next
  // write goes: the first one after load only tidies the URL the app was
  // opened with, so it must not add a history entry.
  const syncedSearchRef = useRef(buildMonitorSearch(initialWorkspace ?? DEFAULT_WORKSPACE));
  const urlWriteModeRef = useRef<'push' | 'replace'>('replace');
  const workspaceView: WorkspaceView = isDatabaseOpen
    ? 'database'
    : activePanel === 'list'
      ? 'none'
      : activePanel;
  useEffect(() => {
    // A shared viz link owns the URL for this session; don't overwrite it or
    // persist its transient state as the workspace.
    if (initialView) return;
    const workspace: WorkspaceState = {
      tab: activeTab,
      view: workspaceView,
      filterOpen: isFilterOpen,
      filters: activeFilters,
      plot: selectedVisualizationTargets,
      lastSeenAddresses,
      lastSeenMode,
    };
    const handle = setTimeout(() => {
      if (isEmbedded()) {
        saveWorkspace(workspace);
        return;
      }
      // Each settled change becomes one browser-history entry, so Back and
      // Forward step through filters, panels and tabs. The debounce
      // folds a multi-part change (e.g. "visualize this GA": targets + panel)
      // into a single step.
      const search = buildMonitorSearch(workspace);
      const first = urlWriteModeRef.current === 'replace';
      urlWriteModeRef.current = 'push';
      if (search === syncedSearchRef.current) return;
      // Showing or hiding the filter pane is layout, not a place to go back to.
      const layoutOnly = sameWorkspaceApartFromLayout(search, syncedSearchRef.current);
      syncedSearchRef.current = search;
      applyWorkspaceUrl(workspace, first || layoutOnly ? 'replace' : 'push');
    }, 500);
    return () => clearTimeout(handle);
  }, [initialView, activeTab, workspaceView, isFilterOpen, activeFilters, selectedVisualizationTargets, lastSeenAddresses, lastSeenMode]);

  // ── Browser Back / Forward ───────────────────────────────────────────
  // The address bar is the source of truth for the entry navigated to: parse
  // it and put the app into that workspace. Recording it as already synced
  // keeps the effect above from pushing it again, which would cut off the
  // forward history.
  useEffect(() => {
    if (initialView || isEmbedded()) return;
    const onPopState = () => {
      const ws = workspaceFromSearch(window.location.search);
      syncedSearchRef.current = buildMonitorSearch(ws);
      setActiveTab(ws.tab);
      setIsDatabaseOpen(ws.view === 'database');
      setActivePanel(ws.view === 'none' || ws.view === 'database' ? 'list' : ws.view);
      if (ws.view !== 'building') setStatusDevice(null);
      setIsFilterOpen(ws.filterOpen);
      setActiveFilters(ws.filters);
      setSelectedVisualizationTargets(ws.plot);
      setLastSeenAddresses(ws.lastSeenAddresses);
      setLastSeenMode(ws.lastSeenMode);
      // An overlay left open would hide the workspace just navigated to.
      setIsSettingsOpen(false);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialView]);

  // ── Persist UI Session State (#341) ──────────────────────────────────────────
  useEffect(() => {
    const handle = setTimeout(() => {
      saveUiState({
        quickFilter: {
          open: quickFilterOpen,
          enabled: quickFilterEnabled,
          patterns: quickPatterns,
        },
        listFollow,
        listAnchorKey,
        infoBarOpen,
        zoomRange,
        statsSearch,
        buildingSearch,
        lastSeenLimit,
        lastSeenLive,
        lastSeenSearch,
        filtersEnabled,
      });
    }, 500);
    return () => clearTimeout(handle);
  }, [
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    listFollow,
    listAnchorKey,
    infoBarOpen,
    zoomRange,
    statsSearch,
    buildingSearch,
    lastSeenLimit,
    lastSeenLive,
    lastSeenSearch,
    filtersEnabled,
  ]);

  // ── Rate Calculation Loop ───────────────────────────────────────────────────
  useEffect(() => {
    const interval = setInterval(() => {
      const now = Date.now();
      let windowMs = 5000;
      if (rateMode === 'm') windowMs = 60_000;
      if (rateMode === 'h') windowMs = 3_600_000;
      const cutoff = now - windowMs;
      const count = arrivalTimesRef.current.filter(t => t > cutoff).length;
      if (rateMode === 's') setBusRate(count / (windowMs / 1000));
      else setBusRate(count);
    }, 1000);
    return () => clearInterval(interval);
  }, [rateMode]);

  // ── Pause / Resume ──────────────────────────────────────────────────────────
  // Playing → Pause latches as manual. While paused, the Pause icon toggles
  // auto ↔ manual (stays frozen). Manual→Auto keeps the backlog in the pause
  // buffer; the table fills the fill-spacer with its oldest row and feeds the
  // rest in as the user scrolls toward the live edge. Empty buffer ("No data
  // available") locks Paused manually. Resume via the newer pill while
  // auto-paused, Ctrl-click on that pill while manually paused, or an auto
  // edge-flush / follow-while-auto. A plain pill click keeps manual pause and
  // publishes the backlog so the view can land on the newest telegram.
  const bufferEmpty = liveTelegrams.length === 0;
  const togglePause = () => {
    if (bufferEmpty) return;
    const next = pauseModeForToggle(pauseMode);
    if (pauseMode === 'manual' && next === 'auto') {
      setListFollow(false);
      setPauseMode('auto');
      return;
    }
    setPauseMode(next);
    // Sync cache in the same turn so the pill does not see isPaused flip
    // before publish/pausedCount update.
    setCachePaused(cachePausedForMode(next));
    // Auto-pause implies not live-following; otherwise pauseModeForListFollow
    // would immediately promote auto → playing while follow is still on.
    if (next === 'auto') setListFollow(false);
  };

  // Status icon: Play=running, Pause=frozen; color separates auto vs manual.
  const pauseTitle =
    pauseMode === 'playing' ? 'Playing'
    : pauseMode === 'auto' ? 'Paused automatically'
    : 'Paused manually';
  const pauseColor =
    pauseMode === 'playing' ? 'var(--success)'
    : pauseMode === 'auto' ? 'var(--text-dim)'
    : 'var(--accent-primary)';

  const flushPauseBuffer = useCallback(() => {
    if (pauseMode !== 'auto') return;
    setPauseMode('playing');
    setCachePaused(false);
  }, [pauseMode, setCachePaused]);

  // Metered flush: reveal the oldest `n` backlog rows while staying auto-paused,
  // so the table can scroll them in line by line. Once that backlog is gone the
  // mode returns to playing (same as a full flush). A plain newer-pill click
  // while manually paused reveals the whole backlog and stays paused.
  const revealPauseBuffer = useCallback((n: number) => {
    if (pauseMode === 'playing') return;
    const remaining = revealPaused(n);
    if (pauseMode === 'auto' && remaining <= 0) {
      setPauseMode('playing');
      setCachePaused(false);
    }
  }, [pauseMode, revealPaused, setCachePaused]);

  // Newer-pill resume. The table only calls this for auto-pause and for a
  // Ctrl-click during manual pause; a plain click stays latched.
  const jumpToLiveResume = useCallback(() => {
    setPauseMode('playing');
    setCachePaused(false);
    setListFollow(true);
  }, [setCachePaused]);

  // Couple list live-follow to pause mode in the same turn as follow changes
  // (table scroll unfollow, chart jump, etc.) — avoid syncing via an effect.
  const handleListFollowChange = useCallback((follow: boolean) => {
    setListFollow(follow);
    setPauseMode(prev => pauseModeForListFollow(prev, follow));
  }, []);

  useEffect(() => {
    setCachePaused(isPaused);
  }, [isPaused, setCachePaused]);

  const toggleColumn = (col: string) =>
    setVisibleColumns(prev => ({ ...prev, [col]: !prev[col] }));

  // ── Telegram list marks (#310) ──────────────────────────────────────────────
  // Lifted above the conditionally-rendered panels so marked rows survive
  // main-panel navigation. Keyed by the table's anchorKey identity.
  const [markedTelegramKeys, setMarkedTelegramKeys] = useState<string[]>([]);
  const [lastMarkedTelegramKey, setLastMarkedTelegramKey] = useState<string | null>(null);
  // Write-to-bus "go to": center this telegram in the list. The table marks it
  // only when the current filters still show that exact telegram.
  const listGotoSeq = useRef(0);
  const [listGoto, setListGoto] = useState<ListGotoRequest | null>(null);

  // ── Per-message Time-Delta-Context flags (#319) ─────────────────────────────
  // Same lifting rationale as marks; each flagged telegram always anchors a
  // context window around itself regardless of the active filters.
  const [flaggedTelegramKeys, setFlaggedTelegramKeys] = useState<string[]>([]);
  // Global "all" state: every filter match anchors a window. Off, only the
  // flagged telegrams do.
  const [contextForAllMatches, setContextForAllMatches] = useState(true);

  // ── Sorting (#311: multi-level, ctrl/cmd-click adds a level) ─────────────────
  const [sortConfig, setSortConfig] = useState<SortConfig>(readSortConfigPref);
  const handleSort = (key: SortKey, opts?: { additive?: boolean }) => {
    setSortConfig(prev => {
      const next = toggleSortLevel(prev, key, !!opts?.additive);
      writeSortConfigPref(next);
      return next;
    });
  };

  const handleQuickFilter = (key: 'sources' | 'targets' | 'types' | 'dpts', value: string | number) => {
    handleFiltersChange(prev => {
      const current = prev[key] as (string | number)[];
      const isPresent = current.includes(value as never);
      return {
        ...prev,
        [key]: isPresent ? current.filter(v => v !== value) : [...current, value]
      };
    });
    setIsFilterOpen(true);
  };

  const handleQuickVisualize = (targetAddress: string) => {
    setSelectedVisualizationTargets(prev =>
      prev.includes(targetAddress) ? prev : [...prev, targetAddress]
    );
    setActivePanel('visualizer');
    setIsDatabaseOpen(false);
  };

  // Add a function's/device's/comm-object's group addresses to the visualization
  // selection (union, like handleFilterGAs) and open the visualizer (#307).
  const handleVisualizeGAs = useCallback((addresses: string[]) => {
    setSelectedVisualizationTargets(prev => [...new Set([...prev, ...addresses])]);
    setActivePanel('visualizer');
    setIsDatabaseOpen(false);
  }, []);

  // Click a time/dot on a visualization chart: close the panel, land on the
  // telegram nearest that timestamp with live-follow paused, and auto-flag it
  // as a Time-Delta-Context anchor so its context window opens around it (#308).
  const handleChartTimeClick = useCallback((ms: number) => {
    if (liveTelegrams.length === 0) return;
    let nearest = liveTelegrams[0];
    let bestDiff = Infinity;
    for (const t of liveTelegrams) {
      const diff = Math.abs(new Date(t.timestamp).getTime() - ms);
      if (diff < bestDiff) { bestDiff = diff; nearest = t; }
    }
    const key = anchorKey(nearest);
    setFlaggedTelegramKeys(prev => prev.includes(key) ? prev : [...prev, key]);
    handleListFollowChange(false);
    setListAnchorKey(key);
    setActivePanel('list');
  }, [liveTelegrams, handleListFollowChange]);

  // Last value in a write row: open the telegram list and center that telegram.
  // Marking happens in the table, and only if the telegram is not filtered out.
  const handleGotoTelegram = useCallback((telegram: Telegram) => {
    handleListFollowChange(false);
    // Drop a restored anchor so mounting the list does not pin a different row
    // after this jump. The table captures a new anchor once it has centered.
    setListAnchorKey(null);
    setIsDatabaseOpen(false);
    setActivePanel('list');
    listGotoSeq.current += 1;
    setListGoto({ id: listGotoSeq.current, telegram });
  }, [handleListFollowChange]);

  const handleAltSend = useCallback(() => {
    setIsSendOpen(o => {
      if (o) setCtrlSendRequest(null);
      return !o;
    });
  }, []);

  const handleCtrlSend = useCallback((info: {
    address: string;
    name?: string | null;
    dptMain?: number | null;
    dptSub?: number | null;
  }) => {
    setIsSendOpen(true);
    ctrlSendNonceRef.current += 1;
    setCtrlSendRequest({ ...info, nonce: ctrlSendNonceRef.current });
  }, []);

  const handleCtrlSendHandled = useCallback(() => {
    setCtrlSendRequest(null);
  }, []);

  const handlePanelAddressesChange = useCallback((addresses: string[]) => {
    setSendPanelAddresses(prev => {
      if (prev.size === addresses.length && addresses.every(a => prev.has(a))) return prev;
      return new Set(addresses);
    });
  }, []);

  const handleLinkedRowStatusesChange = useCallback((statuses: Record<string, LinkedRowStatus>) => {
    setLinkedRowStatuses(statuses);
  }, []);

  const handleGaJobStatusesChange = useCallback((byAddress: Record<string, LinkedRowStatus>) => {
    setGaJobStatuses(byAddress);
  }, []);

  // Delay/every commit only drops the link. The panel row is created when Write/Read starts the job.
  const handleScheduleCommit = useCallback((draft: SendCorrespondenceKey & { name?: string | null }) => {
    const key = correspondenceKeyFromDraft(draft);
    if (!key.delay && !key.every) setPopoverLinkedRowId(null);
  }, []);

  const handleWriteWithSchedule = useCallback((
    draft: SendCorrespondenceKey & { name?: string | null },
    payload: BusPayload,
    opts?: { response?: boolean },
  ) => {
    const key = correspondenceKeyFromDraft(draft);
    sendPanelCmdNonceRef.current += 1;
    const nonce = sendPanelCmdNonceRef.current;
    pendingEnsureRef.current = { nonce, kind: 'write', payload, response: opts?.response };
    setSendPanelCommand({ type: 'ensureRow', nonce, key, name: draft.name });
  }, []);

  const handleReadWithSchedule = useCallback((
    draft: SendCorrespondenceKey & { name?: string | null },
  ) => {
    const key = correspondenceKeyFromDraft(draft);
    sendPanelCmdNonceRef.current += 1;
    const nonce = sendPanelCmdNonceRef.current;
    pendingEnsureRef.current = { nonce, kind: 'read' };
    setSendPanelCommand({ type: 'ensureRow', nonce, key, name: draft.name });
  }, []);

  const handleCancelLinked = useCallback((rowId?: string) => {
    const id = rowId ?? popoverLinkedRowId;
    if (!id) return;
    sendPanelCmdNonceRef.current += 1;
    setSendPanelCommand({
      type: 'cancelRow',
      nonce: sendPanelCmdNonceRef.current,
      rowId: id,
    });
  }, [popoverLinkedRowId]);

  const handleClearLinked = useCallback((rowId?: string) => {
    const id = rowId ?? popoverLinkedRowId;
    if (!id) return;
    sendPanelCmdNonceRef.current += 1;
    setSendPanelCommand({
      type: 'clearRow',
      nonce: sendPanelCmdNonceRef.current,
      rowId: id,
    });
  }, [popoverLinkedRowId]);

  const handleSendPanelCommandHandled = useCallback((result: {
    nonce: number;
    rowId: string | null;
    created: boolean;
    matched: boolean;
  }) => {
    const pending = pendingEnsureRef.current;
    if (pending && pending.nonce === result.nonce) {
      pendingEnsureRef.current = null;
      if (result.rowId) setPopoverLinkedRowId(result.rowId);
      if (pending.kind === 'write' && result.rowId && pending.payload) {
        sendPanelCmdNonceRef.current += 1;
        setSendPanelCommand({
          type: 'writeViaRow',
          nonce: sendPanelCmdNonceRef.current,
          rowId: result.rowId,
          payload: pending.payload,
          response: pending.response,
        });
        return;
      }
      if (pending.kind === 'read' && result.rowId) {
        sendPanelCmdNonceRef.current += 1;
        setSendPanelCommand({
          type: 'readViaRow',
          nonce: sendPanelCmdNonceRef.current,
          rowId: result.rowId,
        });
        return;
      }
    }
    setSendPanelCommand(null);
  }, []);

  const handleQuickLastSeen = useCallback((address: string | string[], mode: 'ga' | 'pa') => {
    setLastSeenAddresses(Array.isArray(address) ? address : [address]);
    setLastSeenMode(mode);
    setActivePanel('lastseen');
    setIsDatabaseOpen(false);
  }, []);

  // Add all of a KO's connected group addresses to the target filter (union).
  // Several devices as sources at once, e.g. all devices of a trade (#420).
  const handleFilterDevices = useCallback((addresses: string[]) => {
    handleFiltersChange(prev => ({
      ...prev,
      sources: [...new Set([...prev.sources, ...addresses])],
    }));
    setIsFilterOpen(true);
  }, [handleFiltersChange]);

  const handleFilterGAs = useCallback((addresses: string[]) => {
    handleFiltersChange(prev => ({
      ...prev,
      targets: [...new Set([...prev.targets, ...addresses])],
    }));
    setIsFilterOpen(true);
  }, [handleFiltersChange]);

  // Click a GA name in a chart legend: add it to the target filter, make sure
  // filtering is on and show the newest telegrams in the list (#521).
  const handleShowGaTelegrams = useCallback((address: string) => {
    handleFilterGAs([address]);
    setFiltersEnabled(true);
    handleListFollowChange(true);
    setActivePanel('list');
  }, [handleFilterGAs, handleListFollowChange]);

  // Time-Delta-Context window, now edited from the telegram list's DELTA TIME
  // quick-filter cell rather than the filter pane (#309, #371).
  // Edits are remembered for the next window (#530).
  const handleDeltaContextChange = useCallback((deltaBeforeMs: number, deltaAfterMs: number) => {
    handleFiltersChange(prev => {
      const next = { ...prev, deltaBeforeMs, deltaAfterMs };
      saveDeltaContextPref(next);
      return next;
    });
  }, [handleFiltersChange]);

  // Toggles the window on/off without losing the entered values (#318).
  const handleDeltaContextEnabledChange = useCallback((deltaContextEnabled: boolean) => {
    handleFiltersChange(prev => {
      const next = { ...prev, deltaContextEnabled };
      saveDeltaContextPref(next);
      return next;
    });
  }, [handleFiltersChange]);

  // ── In-memory filtering (live view) ────────────────────────────────────────
  const visibleOpts = useMemo(() => ({
    filters: appliedFilters,
    filtersEnabled,
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    flaggedKeys: flaggedTelegramKeys,
    contextForAllMatches,
    markReasons: EMPTY_MARK_REASONS,
  }), [
    appliedFilters, filtersEnabled, quickFilterOpen, quickFilterEnabled, quickPatterns,
    flaggedTelegramKeys, contextForAllMatches,
  ]);

  const liveViewRef = useRef<LiveTelegramView | null>(null);
  // The previous view has to be read while rendering: an effect would apply the
  // prepend a frame late. deriveLiveTelegramView is idempotent for the same
  // source, so StrictMode's second render does not edit the list twice.
  // eslint-disable-next-line react-hooks/refs
  const liveView = deriveLiveTelegramView(liveViewRef.current, liveTelegrams, sortConfig, visibleOpts);
  // eslint-disable-next-line react-hooks/refs
  liveViewRef.current = liveView;
  const filteredLiveTelegrams = liveView.items;
  // Keys of rows shown only as unfiltered context around a match/flag (#343).
  const contextTelegramKeys = liveView.contextKeys;
  const filterCounts = liveView.counts;

  const activeFilterCount = countSelections(appliedFilters);

  // The filter pane and its toggle are tied to the Telegram List (#374): only
  // that panel consumes the main filter, so the pane shows only when it is active.
  const showFilterPane = activePanel === 'list' && isFilterOpen;

  // The buffer holds at most `loadLimit` (newest) telegrams; once it is at
  // capacity there is no room to load older history (#313).
  const bufferFull = liveTelegrams.length >= loadLimit;

  // Inline "buffer full" marker shown next to the count in the stats pill (#284).
  const bufferLimitWarning = filteredLiveTelegrams.length >= loadLimit ? (
    <span
      onClick={() => setIsSettingsOpen(true)}
      title={`Buffer full (${loadLimit.toLocaleString()}). Click to adjust in settings.`}
      style={{ display: 'inline-flex', alignItems: 'center', color: 'var(--warning-text)', cursor: 'pointer' }}
    >
      <AlertTriangle size={13} />
    </span>
  ) : null;

  // Replace the app with a login screen when authentication is required. Early
  // so an unauthenticated visitor triggers no data fetching or WebSocket work
  // (those requests would 401 and the socket would be refused anyway).
  if (loginRequired(authStatus)) {
    return <LoginScreen status={authStatus!} onAuthenticated={reloadAuth} />;
  }

  return (
    <DptCatalogProvider value={filterOptions.dpts}>
    <GaReadPhaseProvider rows={ingestedTelegrams}>
    <div className="container dashboard-grid" style={{ padding: '1.5rem', gap: '1.5rem' }}>

      {/* ── Main area (Full Width) ─── */}
      <main style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1, borderRadius: '12px' }} className="glass">

        {legacyTimestamps && <LegacyTimestampBanner />}

        {/* === GLOBAL HEADER === */}
        <div style={{ padding: '1rem 1.25rem', borderBottom: '1px solid var(--border-color)', display: 'flex', alignItems: 'center', flexShrink: 0, background: 'var(--bg-inset)' }}>
          {/* Left: App Section Dropdown */}
          <div style={{ display: 'flex', alignItems: 'center', flexShrink: 0, zIndex: 50 }}>
            <NavDropdown
              activeTab={activeTab}
              isSettingsOpen={isSettingsOpen}
              isDatabaseOpen={isDatabaseOpen}
              onChange={(id) => {
                if (id === 'settings') {
                  setIsSettingsOpen(true);
                  setIsDatabaseOpen(false);
                  if (activeTab !== 'live') setActiveTab('live');
                } else if (id === 'database') {
                  setIsDatabaseOpen(true);
                  setIsSettingsOpen(false);
                  setActivePanel('list');
                } else {
                  setIsSettingsOpen(false);
                  setIsDatabaseOpen(false);
                  setActiveTab(id as 'live' | 'history' | 'import');
                }
              }}
            />
          </div>

          {/* Center: Brand — flexible middle column, clips gracefully instead of overlapping the actions */}
          <div style={{ flex: '1 1 0', minWidth: 0, display: 'flex', justifyContent: 'center', alignItems: 'center', overflow: 'hidden', padding: '0 0.75rem', pointerEvents: 'none' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.65rem', flexShrink: 0 }}>
              <img src={`${import.meta.env.BASE_URL}logo.svg`} alt="Spectrum KNX" style={{ width: 22, height: 22 }} />
              <h1 style={{ fontSize: '1.25rem', fontWeight: 700, margin: 0, letterSpacing: '-0.02em', whiteSpace: 'nowrap' }}>Spectrum KNX</h1>
            </div>
          </div>

          {/* Right: Actions */}
          <div style={{ display: 'flex', gap: '0.75rem', alignItems: 'center', flexShrink: 0 }}>
            {activeTab === 'live' && !isSettingsOpen && (
              <>
                {/* Embedded Stats */}
                <div style={{ display: 'flex', alignItems: 'center', gap: '1rem', marginRight: '1rem', background: 'var(--bg-subtle)', padding: '0.4rem 0.85rem', borderRadius: '8px', border: '1px solid var(--border-color)' }}>
                  <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-dim)' }}>
                    Rate: <span onClick={() => setRateMode(m => m === 's' ? 'm' : m === 'm' ? 'h' : 's')} style={{ color: 'var(--accent-primary)', fontWeight: 600, cursor: 'pointer' }}>{busRate.toFixed(1)}/{rateMode}</span>
                  </span>
                  <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--text-dim)' }}>
                    Buffer:
                    {/* Buffer-related actions live with the count (#284): clear + load history */}
                    <button
                      className="icon-button"
                      onClick={() => {
                        setPauseMode('manual');
                        setCachePaused(true);
                        setListFollow(false);
                        void clearTelegrams();
                      }}
                      title="Clear (also wipes the local telegram cache)"
                      style={{ color: 'var(--text-dim)', padding: '0.15rem' }}
                    >
                      <Trash2 size={15} />
                    </button>
                    <button
                      className="icon-button"
                      onClick={() => setIsHistoryLoaderOpen(true)}
                      disabled={bufferFull}
                      title={
                        bufferFull
                          ? `Buffer full (${loadLimit.toLocaleString()}); clear it or raise the limit to load more history`
                          : isHistoryLoading
                            ? 'History read in progress…'
                            : 'Load history'
                      }
                      style={{
                        color: isHistoryLoading ? 'var(--accent-primary)' : 'var(--text-dim)',
                        padding: '0.15rem',
                        opacity: bufferFull ? 0.4 : 1,
                        cursor: bufferFull ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <Download size={15} />
                    </button>
                    {/* Pausing holds back the buffer for every panel, not just
                        the list, so it sits with the other buffer actions (#374). */}
                    <button
                      className="icon-button"
                      onClick={togglePause}
                      title={pauseTitle}
                      disabled={bufferEmpty}
                      style={{
                        color: pauseColor,
                        padding: '0.15rem',
                        opacity: bufferEmpty ? 0.45 : 1,
                        cursor: bufferEmpty ? 'not-allowed' : 'pointer',
                      }}
                    >
                      {pauseMode === 'playing'
                        ? <Play size={15} fill="currentColor" />
                        : <Pause size={15} fill="currentColor" />}
                    </button>
                    <span style={{ color: 'var(--text-main)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.3rem' }}>
                      {activeFilterCount
                        ? <>{filteredLiveTelegrams.length}{bufferLimitWarning}<span style={{ color: 'var(--text-dim)', fontWeight: 400 }}> / {liveTelegrams.length}</span></>
                        : <>{liveTelegrams.length}{bufferLimitWarning}</>}
                    </span>
                  </span>
                  <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--text-dim)' }}>
                    WS: <span style={{ color: isConnected ? 'var(--success)' : 'var(--error)', fontWeight: 500 }}>{isConnected ? 'Active' : 'Offline'}</span>
                  </span>
                  {/* Background history reads run without blocking the UI (#222) */}
                  {isHistoryLoading && (
                    <span style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.4rem', color: 'var(--accent-primary)' }}>
                      <span className="chip-spinner" /> History: loading…
                    </span>
                  )}
                  {!isHistoryLoading && historyLoadError && (
                    <span
                      title={historyLoadError}
                      style={{ fontSize: '0.75rem', display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--error)' }}
                    >
                      <AlertTriangle size={13} /> History: failed
                    </span>
                  )}
                </div>

                {/* Main-panel switch (#374): the five panels close back to the
                    list; the Building opener also clears any drilled-in device. */}
                <PanelSwitch
                  active={activePanel}
                  onChange={(p) => { if (p !== 'building') setStatusDevice(null); setActivePanel(p); setIsDatabaseOpen(false); }}
                />

                {serverConfig?.status?.write_enabled && (
                  <div style={{
                    display: 'flex', alignItems: 'center',
                    padding: '0.2rem', borderRadius: '8px',
                    background: 'var(--bg-subtle)', border: '1px solid var(--border-color)',
                  }}>
                    <button
                      className="icon-button"
                      onClick={() => {
                        setIsSendOpen(o => {
                          if (o) setCtrlSendRequest(null);
                          return !o;
                        });
                      }}
                      title="Send / read telegrams"
                      aria-pressed={isSendOpen}
                      style={{
                        display: 'flex', alignItems: 'center', justifyContent: 'center',
                        padding: '0.4rem', borderRadius: '6px',
                        background: isSendOpen ? 'rgba(99,102,241,0.15)' : 'transparent',
                        color: isSendOpen ? 'var(--accent-primary)' : 'var(--text-dim)',
                      }}
                    >
                      <Send size={18} />
                    </button>
                  </div>
                )}
              </>
            )}
          </div>
        </div>

        {/* === MAIN CONTENT BODY === */}
        {isSettingsOpen ? (
          <div style={{ flex: 1, overflowY: 'auto', padding: '2rem' }}>
            <div className="glass-card" style={{ padding: '1.5rem', maxWidth: 600, margin: '0 auto' }}>
               <h2 style={{ marginBottom: '1.5rem', fontSize: '1.1rem' }}>Application Settings</h2>

              <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                Appearance
              </h3>
              <div style={{ display: 'flex', gap: '0.5rem', marginBottom: '2rem' }}>
                {([
                  { id: 'system', label: 'System', Icon: Monitor },
                  { id: 'light',  label: 'Light',  Icon: Sun },
                  { id: 'dark',   label: 'Dark',   Icon: Moon },
                ] as const).map(({ id, label, Icon }) => (
                  <button
                    key={id}
                    onClick={() => setTheme(id)}
                    style={{
                      flex: 1,
                      display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '0.4rem',
                      padding: '0.5rem',
                      borderRadius: 6,
                      border: `1px solid ${theme === id ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                      background: theme === id ? 'rgba(99,102,241,0.15)' : 'var(--bg-subtle)',
                      color: theme === id ? 'var(--accent-primary)' : 'var(--text-dim)',
                      cursor: 'pointer',
                      fontSize: '0.8rem',
                      fontWeight: theme === id ? 600 : 400,
                      transition: 'all 0.15s',
                    }}
                  >
                    <Icon size={14} />
                    {label}
                  </button>
                ))}
              </div>

               <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                Table Columns
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', marginBottom: '2rem' }}>
                {Object.keys(visibleColumns).map(col => (
                  <button key={col} className="setting-item" onClick={() => toggleColumn(col)} style={{ padding: '0.5rem', background: 'var(--bg-subtle)', borderRadius: 6 }}>
                    <div className={`checkbox ${visibleColumns[col] ? 'checked' : ''}`} style={{ width: 14, height: 14, border: '1px solid var(--border-color)', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                      {visibleColumns[col] && <div style={{ width: 8, height: 8, background: 'white', borderRadius: 2 }} />}
                    </div>
                    <span style={{ fontSize: '0.85rem' }}>{col === 'dpt' ? 'DPT' : col.replace(/([A-Z])/g, ' $1').replace(/^./, s => s.toUpperCase())}</span>
                  </button>
                ))}
              </div>

              <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em' }}>
                Loading Limit
              </h3>
              <div className="input-group">
                <input
                  type="number"
                  step="1000"
                  className="glass-input"
                  style={{ width: '100%', padding: '0.75rem', fontSize: '0.85rem' }}
                  value={loadLimit}
                  onChange={e => setLoadLimit(Number(e.target.value))}
                />
              </div>

              <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                Startup
              </h3>
              <button
                className="setting-item"
                onClick={() => setRestoreOnStartup(v => !v)}
                title="Restore recent telegrams from the browser cache and fill the gap from the server on load. When off, the view starts empty and shows only live telegrams and manual history loads."
                style={{ padding: '0.5rem', background: 'var(--bg-subtle)', borderRadius: 6, marginBottom: '2rem' }}
              >
                <div className={`checkbox ${restoreOnStartup ? 'checked' : ''}`} style={{ width: 14, height: 14, border: '1px solid var(--border-color)', borderRadius: 3, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                  {restoreOnStartup && <div style={{ width: 8, height: 8, background: 'white', borderRadius: 2 }} />}
                </div>
                <span style={{ fontSize: '0.85rem' }}>Load cached telegrams on startup</span>
              </button>

              <>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                  Project File
                </h3>
                {projectStatus?.upload_writable === false ? (
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-dim)', padding: '0.75rem', border: '1px solid var(--border-color)', borderRadius: '6px' }}>
                    Project file is not writable. Mount the project directory as a writable volume to enable browser upload.
                  </div>
                ) : (
                  <button
                    className="glass-input"
                    onClick={() => setIsUploadWizardOpen(true)}
                    style={{ width: '100%', padding: '0.75rem', textAlign: 'left', cursor: 'pointer', fontSize: '0.85rem' }}
                  >
                    Upload / Replace ETS Project File
                  </button>
                )}
              </>

              {knxkeysStatus?.upload_feature_active && (
                <>
                  <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', marginBottom: '0.75rem', letterSpacing: '0.05em', marginTop: '1.5rem' }}>
                    KNX Security Keys
                  </h3>
                  <button
                    className="glass-input"
                    onClick={() => setIsKeysWizardOpen(true)}
                    style={{ width: '100%', padding: '0.75rem', textAlign: 'left', cursor: 'pointer', fontSize: '0.85rem' }}
                  >
                    Upload / Replace KNX Keys File (.knxkeys)
                  </button>
                </>
              )}

              {/* Server Configuration — always visible */}
              <div style={{ marginTop: '2rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  Server Configuration
                </h3>
                {serverConfig ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem', fontSize: '0.8rem' }}>
                    {/* Connection Status — in companion mode Home Assistant owns the
                        bus; what matters is whether our live feed from HA works (#184) */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ color: 'var(--text-dim)' }}>
                        {serverConfig.mode === 'companion' ? 'Home Assistant Feed:' : 'KNX Connection:'}
                      </span>
                      {/* KNX_CONNECTION_TYPE=NONE: no bus on purpose, not a fault. */}
                      {serverConfig.status?.bus === 'disabled' ? (
                        <span style={{ color: 'var(--text-dim)', fontWeight: 600 }}>○ Disabled</span>
                      ) : (
                        <span style={{
                          color: serverConfig.status?.connected ? 'var(--success)' : 'var(--error)',
                          fontWeight: 600
                        }}>
                          {serverConfig.status?.connected ? '● Connected' : '● Disconnected'}
                        </span>
                      )}
                    </div>

                    {/* Connection Settings */}
                    {Object.entries(serverConfig.connection || {}).map(([key, value]) => (
                      value != null && (
                        <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                          <span style={{ color: 'var(--text-dim)' }}>{getLabel('connection', key)}:</span>
                          <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                            {String(value)}
                          </span>
                        </div>
                      )
                    ))}

                    {/* Files */}
                    <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: 'var(--text-dim)' }}>Project file:</span>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                          {serverConfig.files?.project_file && (
                            <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                              {/* The name the user uploaded, not the fixed path we store it under (#425). */}
                              {serverConfig.files.project_display_name || getFileName(serverConfig.files.project_file)}
                            </span>
                          )}
                          <span style={{ color: serverConfig.files?.project_loaded ? 'var(--success)' : 'var(--text-dim)', fontSize: '0.75rem' }}>
                            {serverConfig.files?.project_loaded ? '● Loaded' : '○ Not loaded'}
                          </span>
                        </div>
                      </div>
                      {/* Import time and what ETS recorded inside the project (#425). */}
                      {[
                        ['Imported:', formatSettingsDate(serverConfig.files?.project_imported_at)],
                        ['ETS project:', serverConfig.files?.project_ets_name],
                        ['ETS modified:', formatSettingsDate(serverConfig.files?.project_ets_last_modified)],
                        ['Created by:', serverConfig.files?.project_created_by],
                      ].map(([label, value]) => value ? (
                        <div key={label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                          <span style={{ color: 'var(--text-dim)' }}>{label}</span>
                          <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                            {value}
                          </span>
                        </div>
                      ) : null)}
                      {serverConfig.files?.knxkeys_found !== undefined && (
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                          <span style={{ color: 'var(--text-dim)' }}>KNX keys file:</span>
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            {serverConfig.files?.knxkeys_file && (
                              <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                {getFileName(serverConfig.files.knxkeys_file)}
                              </span>
                            )}
                            <span style={{ color: serverConfig.files?.knxkeys_found ? 'var(--success)' : 'var(--text-dim)', fontSize: '0.75rem' }}>
                              {serverConfig.files?.knxkeys_found ? '● Found' : '○ Not found'}
                            </span>
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Authentication (#451) */}
                    {authStatus && <AuthSettings status={authStatus} onChanged={reloadAuth} />}

                    {/* Security */}
                    {Object.entries(serverConfig.security || {}).some(([, v]) => v != null) && (
                      <div style={{ marginTop: '0.5rem', paddingTop: '0.5rem', borderTop: '1px solid var(--border-subtle)' }}>
                        {Object.entries(serverConfig.security || {}).map(([key, value]) => (
                          value != null && (
                            <div key={key} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '0.25rem' }}>
                              <span style={{ color: 'var(--text-dim)' }}>{getLabel('security', key)}:</span>
                              <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.15rem 0.4rem', borderRadius: 4, fontSize: '0.75rem' }}>
                                {String(value)}
                              </span>
                            </div>
                          )
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>Loading...</span>
                )}
              </div>

              <div style={{ marginTop: '1.5rem', paddingTop: '1.5rem', borderTop: '1px solid var(--border-color)', display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
                <h3 style={{ fontSize: '0.75rem', color: 'var(--text-dim)', textTransform: 'uppercase', letterSpacing: '0.05em' }}>
                  System Information
                </h3>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Frontend Version:</span>
                  <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.2rem 0.4rem', borderRadius: 4 }}>
                    {typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown'}
                  </span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                  <span style={{ color: 'var(--text-dim)' }}>Backend Version:</span>
                  <span style={{ fontFamily: '"JetBrains Mono", monospace', color: 'var(--text-main)', background: 'var(--bg-tag)', padding: '0.2rem 0.4rem', borderRadius: 4 }}>
                    {backendVersion}
                  </span>
                </div>
                {updateInfo?.enabled && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.85rem' }}>
                    <span style={{ color: 'var(--text-dim)' }}>Updates:</span>
                    {updateInfo.update_available ? (
                      <button
                        onClick={() => setIsUpdateOpen(true)}
                        style={{
                          display: 'flex', alignItems: 'center', gap: '0.35rem', cursor: 'pointer',
                          fontFamily: '"JetBrains Mono", monospace', fontSize: '0.8rem', fontWeight: 600,
                          padding: '0.2rem 0.5rem', borderRadius: 4,
                          border: '1px solid var(--accent-primary)', background: 'rgba(99,102,241,0.12)',
                          color: 'var(--accent-primary)',
                        }}
                      >
                        <Sparkles size={13} /> {updateInfo.latest} available
                      </button>
                    ) : (
                      <span style={{ color: 'var(--text-dim)', fontSize: '0.8rem' }}>
                        {updateInfo.error ? 'Check failed' : 'Up to date'}
                      </span>
                    )}
                  </div>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'live' ? (
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Full width of main, above the filter column so the bar is not
                inset beside the filter pane. */}
            {serverConfig?.status?.write_enabled && (
              <div
                style={{ display: isSendOpen ? undefined : 'none' }}
                aria-hidden={!isSendOpen}
              >
                <WriteToBusPanel
                  targets={filterOptions.targets}
                  dptCatalog={filterOptions.dpts}
                  latestTelegram={latestTelegram}
                  onGotoTelegram={handleGotoTelegram}
                  onPanelAddressesChange={handlePanelAddressesChange}
                  ctrlSendRequest={ctrlSendRequest}
                  onCtrlSendHandled={handleCtrlSendHandled}
                  sendPanelCommand={sendPanelCommand}
                  onSendPanelCommandHandled={handleSendPanelCommandHandled}
                  onLinkedRowStatusesChange={handleLinkedRowStatusesChange}
                  onGaJobStatusesChange={handleGaJobStatusesChange}
                />
              </div>
            )}
            {/* Content row: filter panel + table */}
            <div style={{ flex: 1, overflow: 'hidden', display: 'flex' }}>

              {/* Filter panel (slide-in). Filters apply to the Telegram List only,
                  so the pane is list-only now (#374; contents redesign is #370). */}
              <ResizablePane open={showFilterPane} prefKey="filter-pane-width">
                  <FilterPanel
                    options={filterOptions}
                    activeFilters={activeFilters}
                    onFiltersChange={handleFiltersChange}
                    counts={filterCounts}
                    onQuickLastSeen={handleQuickLastSeen}
                    projectLoaded={projectStatus?.project_loaded}
                    onUploadProject={() => setIsSettingsOpen(true)}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    onGotoTelegram={handleGotoTelegram}
                    filtersEnabled={filtersEnabled}
                    onFiltersEnabledChange={setFiltersEnabled}
                  />
              </ResizablePane>

              {/* Content body */}
              <div style={{ flex: 1, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                {isVisualizerOpen ? (
                  <Visualizer
                    // The main filter applies to the telegram list only; the
                    // Visualization Targets list every GA in the buffer (#361).
                    telegrams={liveTelegrams}
                    selectedTargets={selectedVisualizationTargets}
                    onTargetsChange={setSelectedVisualizationTargets}
                    onClose={() => setActivePanel('list')}
                    zoomRange={zoomRange}
                    onZoomRangeChange={setZoomRange}
                    onTimeClick={handleChartTimeClick}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    onFilterGAs={handleFilterGAs}
                    onShowGaTelegrams={handleShowGaTelegrams}
                    onLastSeen={handleQuickLastSeen}
                    onGotoTelegram={handleGotoTelegram}
                  />
                ) : isLastSeenOpen ? (
                  <LastSeenOverlay
                    filterOptions={filterOptions}
                    initialAddresses={lastSeenAddresses}
                    initialMode={lastSeenMode}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    latestTelegram={latestTelegram}
                    onClose={() => setActivePanel('list')}
                    limit={lastSeenLimit}
                    onLimitChange={setLastSeenLimit}
                    autoRefresh={lastSeenLive}
                    onAutoRefreshChange={setLastSeenLive}
                    search={lastSeenSearch}
                    onSearchChange={setLastSeenSearch}
                    onSelectionChange={(mode, addresses) => {
                      setLastSeenMode(mode);
                      setLastSeenAddresses(addresses);
                    }}
                    onFilterDevice={(pa) => handleQuickFilter('sources', pa)}
                    onFilterGAs={handleFilterGAs}
                    onVisualizeGAs={handleVisualizeGAs}
                    onGotoTelegram={handleGotoTelegram}
                  />
                ) : isStatisticsOpen ? (
                  <StatisticsOverlay
                    filterOptions={filterOptions}
                    onClose={() => setActivePanel('list')}
                    searchQuery={statsSearch}
                    onSearchQueryChange={setStatsSearch}
                  />
                ) : isBuildingOpen && statusDevice ? (
                  <DeviceStatusOverlay
                    device={statusDevice}
                    latestTelegram={latestTelegram}
                    onClose={() => setStatusDevice(null)}
                    onLastSeen={handleQuickLastSeen}
                  />
                ) : isBuildingOpen ? (
                  <BuildingOverlay
                    onClose={() => setActivePanel('list')}
                    onFilterDevice={(pa) => handleQuickFilter('sources', pa)}
                    onFilterDevices={handleFilterDevices}
                    onFilterGAs={handleFilterGAs}
                    onLastSeen={handleQuickLastSeen}
                    onVisualizeGAs={handleVisualizeGAs}
                    onDeviceStatus={setStatusDevice}
                    onGotoTelegram={handleGotoTelegram}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    latestTelegram={latestTelegram}
                    searchQuery={buildingSearch}
                    onSearchQueryChange={setBuildingSearch}
                  />
                ) : isDatabaseOpen ? (
                  <DatabaseOverlay onClose={() => setIsDatabaseOpen(false)} />
                ) : (
                  <>
                    {/* Telegram List panel header (#374): its own filter toggle
                        (top-left) and the live play/pause it governs. */}
                    <div style={{
                      display: 'flex', alignItems: 'center', gap: '0.5rem',
                      padding: '0.4rem 0.75rem', flexShrink: 0,
                      borderBottom: '1px solid var(--border-color)',
                    }}>
                      <button
                        className="icon-button"
                        onClick={() => setIsFilterOpen(o => !o)}
                        title="Toggle filter panel"
                        style={{
                          position: 'relative',
                          color: isFilterOpen || (hasActiveFilters(appliedFilters) && filtersEnabled) ? 'var(--accent-primary)' : 'var(--text-dim)',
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
                    </div>
                    <TelegramTable
                    telegrams={filteredLiveTelegrams}
                    readPhaseTelegrams={ingestedTelegrams}
                    pausedTelegrams={pausedTelegrams}
                    filtersEnabled={filtersEnabled}
                    visibleColumns={visibleColumns}
                    sortConfig={sortConfig}
                    onSort={handleSort}
                    activeFilters={activeFilters}
                    onQuickFilter={handleQuickFilter}
                    onQuickVisualize={handleQuickVisualize}
                    onQuickLastSeen={handleQuickLastSeen}
                    canSend={serverConfig?.status?.write_enabled}
                    onGotoTelegram={handleGotoTelegram}
                    onAltSend={handleAltSend}
                    onCtrlSend={handleCtrlSend}
                    sendPanelAddresses={sendPanelAddresses}
                    activeSendJobAddresses={activeSendJobAddresses}
                    gaJobStatuses={gaJobStatuses}
                    linkedStatus={popoverLinkedRowId ? linkedRowStatuses[popoverLinkedRowId] ?? null : null}
                    onScheduleCommit={handleScheduleCommit}
                    onWriteWithSchedule={handleWriteWithSchedule}
                    onReadWithSchedule={handleReadWithSchedule}
                    onCancelLinked={handleCancelLinked}
                    onClearLinked={handleClearLinked}
                    latestTelegram={latestTelegram}
                    quickFilterOpen={quickFilterOpen}
                    onQuickFilterOpenChange={setQuickFilterOpen}
                    quickFilterEnabled={quickFilterEnabled}
                    onQuickFilterEnabledChange={setQuickFilterEnabled}
                    quickPatterns={quickPatterns}
                    onQuickPatternsChange={setQuickPatterns}
                    onDeltaContextChange={handleDeltaContextChange}
                    onDeltaContextEnabledChange={handleDeltaContextEnabledChange}
                    listFollow={listFollow}
                    onListFollowChange={handleListFollowChange}
                    isPaused={isPaused}
                    isManualPause={pauseMode === 'manual'}
                    pausedCount={pausedCount}
                    onPauseFlush={flushPauseBuffer}
                    onPauseReveal={revealPauseBuffer}
                    onJumpToLive={jumpToLiveResume}
                    listAnchorKey={listAnchorKey}
                    onListAnchorKeyChange={setListAnchorKey}
                    markedKeys={markedTelegramKeys}
                    onMarkedKeysChange={setMarkedTelegramKeys}
                    lastMarkedKey={lastMarkedTelegramKey}
                    onLastMarkedKeyChange={setLastMarkedTelegramKey}
                    flaggedKeys={flaggedTelegramKeys}
                    onFlaggedKeysChange={setFlaggedTelegramKeys}
                    contextForAllMatches={contextForAllMatches}
                    onContextForAllMatchesChange={setContextForAllMatches}
                    contextKeys={contextTelegramKeys}
                    infoBarOpen={infoBarOpen}
                    onInfoBarOpenChange={setInfoBarOpen}
                    gotoRequest={listGoto}
                  />
                  </>
                )}
              </div>
            </div>
          </div>
        ) : activeTab === 'import' ? (
          <ImportExportView />
        ) : (
          <HistorySearch
            visibleColumns={visibleColumns}
            loadLimit={loadLimit}
            filterOptions={filterOptions}
            activeFilters={activeFilters}
            onFiltersChange={handleFiltersChange}
            onOpenSettings={() => setIsSettingsOpen(true)}
            projectLoaded={projectStatus?.project_loaded}
            selectedVisualizationTargets={selectedVisualizationTargets}
            onVisualizationTargetsChange={setSelectedVisualizationTargets}
            initialView={initialView}
            filtersEnabled={filtersEnabled}
            onFiltersEnabledChange={setFiltersEnabled}
          />
        )}
      </main>

      {isHistoryLoaderOpen && (
        <HistoryLoader
          onClose={() => setIsHistoryLoaderOpen(false)}
          onAsyncLoad={(range) => {
            // Fire-and-forget: the modal closes and the header chip shows
            // progress; cached sub-ranges appear instantly (#222).
            const { startMs, endMs } = rangeToMs(range);
            void loadRange(startMs, endMs);
          }}
          limit={loadLimit}
          mode="monitor"
        />
      )}

      {isUploadWizardOpen && (
        <ProjectUploadWizard
          isClosable={!projectStatus?.upload_required}
          onClose={() => setIsUploadWizardOpen(false)}
          onSuccess={() => {
            setIsUploadWizardOpen(false);
            window.location.reload();
          }}
        />
      )}

      {isKeysWizardOpen && (
        <KeysUploadWizard
          onClose={() => setIsKeysWizardOpen(false)}
          onSuccess={() => {
            setIsKeysWizardOpen(false);
            // Refresh server config to show updated status
            fetch(apiUrl('/api/server/config'))
              .then(r => r.json())
              .then(data => setServerConfig(data))
              .catch(() => {});
            fetch(apiUrl('/api/knxkeys/status'))
              .then(r => r.json())
              .then(data => setKnxkeysStatus(data))
              .catch(() => {});
          }}
        />
      )}

      {showUpdate && updateInfo && (
        <UpdateNotification
          info={updateInfo}
          onClose={() => {
            if (updateInfo.latest) setPref(DISMISSED_UPDATE_PREF, updateInfo.latest);
            setUpdateClosed(true);
            setIsUpdateOpen(false);
          }}
        />
      )}

      <style>{`
        .nav-item { display: flex; align-items: center; gap: 0.75rem; padding: 0.75rem 1rem; border-radius: 8px; border: none; background: transparent; color: var(--text-dim); cursor: pointer; font-weight: 500; transition: all 0.2s ease; width: 100%; text-align: left; }
        .nav-item:hover { background: var(--bg-hover); color: var(--text-main); }
        .nav-item.active { background: rgba(99,102,241,0.1); color: var(--accent-primary); }
        .icon-button { background: transparent; border: none; cursor: pointer; color: var(--text-dim); transition: all 0.2s; }
        .chip-spinner { width: 12px; height: 12px; border: 2px solid rgba(99,102,241,0.2); border-top-color: var(--accent-primary); border-radius: 50%; animation: chip-spin 0.8s linear infinite; display: inline-block; }
        @keyframes chip-spin { to { transform: rotate(360deg); } }
        .icon-button:hover { color: var(--text-main); transform: scale(1.1); }
        .setting-item { display: flex; align-items: center; gap: 0.6rem; background: transparent; border: none; color: var(--text-main); cursor: pointer; width: 100%; padding: 0.35rem 0; text-align: left; }
        .checkbox.checked { background: var(--accent-primary); border-color: var(--accent-primary); }
        .sort-header { background: transparent; border: none; color: inherit; text-transform: inherit; letter-spacing: inherit; font-size: inherit; font-weight: inherit; cursor: pointer; display: flex; align-items: center; gap: 0.25rem; padding: 0; }
        .mono-addr { font-family: 'JetBrains Mono', monospace; font-size: 0.8125rem; }
        .highlight { color: var(--text-dim); }
        .highlight-target { color: var(--accent-primary); font-weight: 500; }
        .subtitle-name { font-size: 0.7rem; color: var(--text-dim); margin-top: 0.15rem; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
      `}</style>
    </div>
    </GaReadPhaseProvider>
    </DptCatalogProvider>
  );
}

export default App;
