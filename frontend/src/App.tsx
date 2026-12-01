import { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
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
import { findPreviousVisibleVisualizationTelegrams } from './utils/visualizationNavigation';
import { resolvePlottedTargets } from './utils/plottedTargets';
import { applyGotoMark, type MarkColorIndexMap } from './utils/markColors';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel } from './utils/sortConfig';
import { createEdgeFilterCache, deriveLiveTelegramView, filterWithEdgeCache, type LiveTelegramView } from './utils/liveTelegramView';
import { countArrivalsSince, createArrivalWindow, lastArrival, pushArrival } from './utils/arrivalWindow';
import { filtersVisibleRows } from './utils/selectVisibleTelegrams';
import { markReasonsForList } from './utils/markReasons';
import { focusPowerAfterCount } from './utils/focusPower';
import { applyToggleMany, flashLoss, lossGesture, soloExclusiveTurnOn, type ToggleGesture } from './utils/toggleClick';
import { Play, Pause, Download, Trash2, LineChart, ChevronLeft, ChevronRight, AlertTriangle, Sun, Moon, Monitor, Sparkles, Clock, List, Search, Send } from 'lucide-react';
import { getPref, setPref } from './utils/prefs';
import { getLabel, getFileName } from './utils/labels';
import { useTheme } from './hooks/useTheme';
import { apiUrl, wsUrl } from './utils/basePath';
import type { BuildingData } from './components/BuildingOverlay';
import { HistoryLoader } from './components/HistoryLoader';
import { useTelegramCache } from './hooks/useTelegramCache';
import { useFrameBatcher } from './hooks/useFrameBatcher';
import { useThrottledValue } from './hooks/useThrottledValue';
import { createTelegramFeed, TelegramFeedContext } from './hooks/telegramFeed';
import { LatestTelegram } from './components/LatestTelegram';
import { RateReadout, noteLastArrival, useRateMode } from './components/RateReadout';
import { rateDisplayValue, rateWindowMs } from './utils/rateMode';
import { withoutNavigation } from './components/legendListActions';
import {
  type PauseMode,
  pauseModeForListFollow,
  pauseModeForToggle,
  cachePausedForMode,
} from './utils/bufferPauseMode';
import { rangeToMs } from './utils/historyLoad';
import { HistorySearch } from './components/HistorySearch';
import { Visualizer } from './components/Visualizer';
import { FilterPanel, FilterMasterToggle, FILTER_ENABLE_CONTROL_PX, FILTER_SET_NAME_TEXT_INSET, type FilterPanelHandle } from './components/FilterPanel';
import { FocusPanel } from './components/FocusPanel';
import { ResizablePane, PANE_HEADER_H, filterPaneSeamColor } from './components/ResizablePane';
import { HeaderActionsSlotContext } from './components/HeaderActionsSlot';
import { TABLE_ICON_RAIL_WIDTH } from './components/TelegramTable';
import { ProjectUploadWizard } from './components/ProjectUploadWizard';
import { KeysUploadWizard } from './components/KeysUploadWizard';
import { LastSeenOverlay } from './components/LastSeenOverlay';
import { StatisticsOverlay } from './components/StatisticsOverlay';
import { BuildingOverlay, type DeviceNode } from './components/BuildingOverlay';
import { DatabaseOverlay } from './components/DatabaseOverlay';
import { ClearableFieldFrame, FIELD_CLEAR_PAD_RIGHT } from './components/FieldClearButton';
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
import {
  PRIMARY_MONITOR_ID,
  WorkspaceControl,
  type WorkspaceSelection,
} from './components/WorkspaceControl';
import { initialWorkspaceSelection } from './utils/initialWorkspaceSelection';
import { SendGaCtrlProvider } from './components/SendToGaPopover';
import { GaReadPhaseProvider } from './components/GaReadPhase';
import { UpdateNotification } from './components/UpdateNotification';
import { LegacyTimestampBanner } from './components/LegacyTimestampBanner';
import { LoginScreen } from './components/LoginScreen';
import { AuthSettings } from './components/AuthSettings';
import { useAuthStatus, loginRequired } from './hooks/useAuthStatus';
import { useUpdateCheck } from './hooks/useUpdateCheck';
import { withDeltaContextEnabled, withDeltaContextWindow, withStoredDeltaContext } from './utils/deltaContextPref';
import {
  DEFAULT_FILTERS,
  enabledFilters,
  pruneDisabled,
  countFilterSetsSelections,
  clampQfDeltaToMax,
  countFilterOptions,
  appliedFilterSets,
  addressesFromSpMatchingTelegrams,
  buildTelegramMatchContext,
  matchesAnyFilterSet,
  needsReadOutcomeContext,
  filterSetsFromFilters,
  addFilterSet,
  emptyActiveFilters,
  ensureSoleFilterSetActive,
  removeFilterSet,
  timeDeltaFromFilters,
  withTimeDelta,
  withFilterSetEnabledFromCategories,
  hasActiveFilters,
  masterEnabledFromFilterSetTransition,
  namedFilterWriteAdds,
  TELEGRAM_LIST_FILTER_SET_NAME,
  BUILDING_STRUCTURE_FILTER_SET_NAME,
  LAST_SEEN_FILTER_SET_NAME,
  VISUALIZATION_FILTER_SET_NAME,
  findFilterSetByName,
  writeNamedFilterSetValues,
  type ActiveFilters,
  type AddFilterSetOpts,
  type FilterOptions,
  type FilterSet,
  type TimeDeltaContextMax,
} from './types/filters';

declare const __APP_VERSION__: string;

// Remembers the latest version the user already dismissed, so the popup shows
// once per new release rather than on every load.
const DISMISSED_UPDATE_PREF = 'dismissed_update_version';
const NO_FILTER_TARGETS: readonly string[] = [];

/** A list anchor report is taken over once no newer one followed for this long. */
const LIST_ANCHOR_SETTLE_MS = 300;
/**
 * The per-option telegram counts of the Filter and the Focus pane change with
 * every telegram. They are read, not watched: refreshed this often, a pane
 * (hundreds of option rows) does not render with every frame of a busy bus.
 */
const OPTION_COUNTS_INTERVAL_MS = 250;
/**
 * How often the Filter pane is handed the buffer while it is closed. It stays
 * mounted and would otherwise work through every frame unseen; opening it
 * hands it the current buffer at once.
 */
const CLOSED_FILTER_PANE_INTERVAL_MS = 30_000;

/**
 * "None", as one array: a new `[]` per render would tell a memoized pane that
 * its addresses changed, and it would render with every frame.
 */
const EMPTY_FILTER_OPTIONS: FilterOptions = { sources: [], targets: [], types: [], dpts: [], ga_group_names: {}, pa_line_names: {} };

// List / Visualization / Last Seen stay as ears inside a monitor tab.
// Settings, Building, Statistics and Send are workspace tabs.
type MainPanel = 'list' | 'visualizer' | 'lastseen';

const LIST_PANEL_TABS: { id: MainPanel; label: string; icon: typeof List }[] = [
  { id: 'list', label: 'Telegram List', icon: List },
  { id: 'visualizer', label: 'Visualization', icon: LineChart },
  { id: 'lastseen', label: 'Last Seen Values', icon: Clock },
];

/** Send panel above the monitor header. The row collapses to nothing; the panel portals in. */
const SendDock = ({
  open,
  setSlot,
}: {
  open: boolean;
  setSlot: (el: HTMLDivElement | null) => void;
}) => (
  <div
    data-send-dock=""
    aria-hidden={!open}
    style={{
      display: 'grid',
      gridTemplateRows: open ? '1fr' : '0fr',
      transition: 'grid-template-rows 0.22s ease',
      flexShrink: 0,
      minWidth: 0,
      width: '100%',
    }}
  >
    <div style={{ minHeight: 0, overflow: 'hidden' }}>
      <div ref={setSlot} />
    </div>
  </div>
);

const ListPanelTabs = ({ active, onChange }: { active: MainPanel; onChange: (p: MainPanel) => void }) => (
  <div role="tablist" aria-label="Telegram view" className="tt-panel-tabs" data-tt-panel-tabs="">
    {LIST_PANEL_TABS.map(({ id, label, icon: Icon }, index) => {
      const isActive = id === active;
      return (
        <button
          key={id}
          type="button"
          role="tab"
          aria-selected={isActive}
          aria-label={label}
          title={label}
          className="tt-panel-tab"
          style={{ ['--tt-tab-z' as string]: LIST_PANEL_TABS.length - index }}
          onClick={() => onChange(id)}
        >
          <Icon size={16} strokeWidth={2.25} aria-hidden />
        </button>
      );
    })}
  </div>
);

/** Stable empty mark-reason map for selectVisible when marks are not tracked here. */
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
  const [quickColumnEnabled, setQuickColumnEnabled] = useState(initialUiState.quickFilter.columnEnabled);
  const [listFollow, setListFollow] = useState(initialUiState.listFollow);
  // Where the list anchors when it mounts, and what is saved with the session.
  // The list reports its anchor row with every scroll step; nothing on screen
  // depends on it, so the report waits here until the scrolling has stopped
  // instead of rendering the app once per step.
  // `listAnchorOffset` is session-only (not uiState): pixel offset within the
  // viewport is fragile across reload/layout, but must survive panel unmount
  // so the same telegram excerpt comes back.
  const [listAnchorKey, setListAnchorKey] = useState<string | null>(initialUiState.listAnchorKey);
  const [listAnchorOffset, setListAnchorOffset] = useState(0);
  const listAnchorReportRef = useRef<{ key: string | null; offset: number; timer: number }>({
    key: initialUiState.listAnchorKey,
    offset: 0,
    timer: 0,
  });
  const commitListAnchorReport = useCallback(() => {
    const report = listAnchorReportRef.current;
    window.clearTimeout(report.timer);
    report.timer = 0;
    setListAnchorKey(report.key);
    setListAnchorOffset(report.offset);
  }, []);
  const handleListAnchorKeyChange = useCallback((key: string | null, offset?: number) => {
    const report = listAnchorReportRef.current;
    const nextOffset = offset ?? report.offset;
    if (report.key === key && Math.abs(report.offset - nextOffset) < 0.5) return;
    report.key = key;
    report.offset = nextOffset;
    window.clearTimeout(report.timer);
    report.timer = window.setTimeout(commitListAnchorReport, LIST_ANCHOR_SETTLE_MS);
  }, [commitListAnchorReport]);
  /** The app itself moves the anchor (chart click, go-to): at once, over any pending report. */
  const applyListAnchorKey = useCallback((key: string | null) => {
    const report = listAnchorReportRef.current;
    window.clearTimeout(report.timer);
    report.timer = 0;
    report.key = key;
    report.offset = 0;
    setListAnchorKey(key);
    setListAnchorOffset(0);
  }, []);
  useEffect(() => {
    const report = listAnchorReportRef.current;
    return () => {
      window.clearTimeout(report.timer);
      report.timer = 0;
    };
  }, []);
  const [infoBarOpen, setInfoBarOpen] = useState(initialUiState.infoBarOpen);
  const [zoomRange, setZoomRange] = useState<[number, number] | null>(initialUiState.zoomRange);
  const [statsSearch, setStatsSearch] = useState(initialUiState.statsSearch);
  const [buildingSearch, setBuildingSearch] = useState(initialUiState.buildingSearch);
  const [lastSeenLimit, setLastSeenLimit] = useState(initialUiState.lastSeenLimit);
  const [lastSeenLive, setLastSeenLive] = useState(initialUiState.lastSeenLive);
  // Master enable/disable of the filter set (#370): when off the list shows all
  // telegrams while activeFilters is preserved.
  const [filtersEnabled, setFiltersEnabled] = useState(
    initialView?.filtersEnabled ?? initialUiState.filtersEnabled,
  );
  const [activeTab, setActiveTab] = useState<'live' | 'history' | 'import'>(
    // Legacy tab=import / panel=database bookmarks open Settings (app + DB side by side).
    initialView ? 'history' : initialWorkspace?.tab === 'import' ? 'live' : (initialWorkspace?.tab ?? 'live'),
  );
  const [workspaceSel, setWorkspaceSel] = useState<WorkspaceSelection>(() => initialWorkspaceSelection({
    sharedView: initialView != null,
    sendPanelOpen: initialUiState.sendPanelOpen,
    tab: initialWorkspace?.tab,
    view: initialWorkspace?.view,
  }));
  const [isFilterOpen, setIsFilterOpen] = useState(initialWorkspace?.filterOpen ?? true);
  const filterPanelRef = useRef<FilterPanelHandle>(null);
  const [isFocusOpen, setIsFocusOpen] = useState(initialUiState.focusOpen);
  const [focusTab, setFocusTab] = useState<'ga' | 'pa'>(initialUiState.focusTab);
  const [focusGas, setFocusGas] = useState<string[]>(initialUiState.focusGas);
  const [focusDevices, setFocusDevices] = useState<string[]>(initialUiState.focusDevices);
  // Focus-panel filter toggles + column-header Focus-filter power (lifted so
  // Visu↔list remounts keep on / armed). First address turns power on; last
  // turns it off. The table applies the same rule only when these props are absent.
  const [focusFilterGas, setFocusFilterGas] = useState<string[]>(initialUiState.focusFilterGas);
  const [focusFilterDevices, setFocusFilterDevices] = useState<string[]>(initialUiState.focusFilterDevices);
  const [sourceFocusOn, setSourceFocusOn] = useState(initialUiState.sourceFocusOn);
  const [targetFocusOn, setTargetFocusOn] = useState(initialUiState.targetFocusOn);
  // Removing the last Focus filter address turns the column filter off. The
  // first address does not arm it (Alt on the focus-filter toggle does).
  /* eslint-disable react-hooks/set-state-in-effect -- the power follows the list length */
  useEffect(() => {
    if (focusPowerAfterCount(focusFilterDevices.length) === false) setSourceFocusOn(false);
  }, [focusFilterDevices.length]);
  useEffect(() => {
    if (focusPowerAfterCount(focusFilterGas.length) === false) setTargetFocusOn(false);
  }, [focusFilterGas.length]);
  /* eslint-enable react-hooks/set-state-in-effect */
  const [focusGaSearch, setFocusGaSearch] = useState(initialUiState.focusGaSearch);
  const [focusDeviceSearch, setFocusDeviceSearch] = useState(initialUiState.focusDeviceSearch);
  const [focusGaCompact, setFocusGaCompact] = useState(initialUiState.focusGaCompact);
  const [focusDeviceCompact, setFocusDeviceCompact] = useState(initialUiState.focusDeviceCompact);
  const [focusGaVerdichten, setFocusGaVerdichten] = useState(initialUiState.focusGaVerdichten);
  const [focusDeviceVerdichten, setFocusDeviceVerdichten] = useState(initialUiState.focusDeviceVerdichten);
  // The active main panel within Group Monitor (#374). Replaces the former
  // isVisualizerOpen/isLastSeenOpen/isStatisticsOpen/isBuildingOpen booleans with
  // one selector so exactly one panel is active and every close returns to 'list'.
  const [activePanel, setActivePanel] = useState<MainPanel>(
    initialWorkspace?.view === 'visualizer' || initialWorkspace?.view === 'lastseen'
      ? initialWorkspace.view
      : 'list',
  );
  const isVisualizerOpen = activePanel === 'visualizer';
  const isLastSeenOpen = activePanel === 'lastseen';
  const fixedTab = workspaceSel.kind === 'fixed' ? workspaceSel.id : null;
  const isMonitorOpen = workspaceSel.kind === 'monitor';
  const isStatisticsOpen = fixedTab === 'statistics';
  const isBuildingOpen = fixedTab === 'building';
  const isSettingsOpen = fixedTab === 'settings';
  const [lastSeenAddresses, setLastSeenAddresses] = useState<string[]>(initialWorkspace?.lastSeenAddresses ?? []);
  const [lastSeenMode, setLastSeenMode] = useState<'ga' | 'pa'>(initialWorkspace?.lastSeenMode ?? 'ga');
  const [statusDevice, setStatusDevice] = useState<DeviceNode | null>(null);
  // The newest telegram is not App state: a telegram on the bus must not
  // render the application. Panels that follow the bus read it from the feed.
  const [telegramFeed] = useState(createTelegramFeed);
  const goMonitor = useCallback((id?: string) => {
    setWorkspaceSel({ kind: 'monitor', id: id ?? PRIMARY_MONITOR_ID });
  }, []);
  const openWorkspaceSettings = useCallback(() => {
    setWorkspaceSel({ kind: 'fixed', id: 'settings' });
    setActiveTab('live');
  }, []);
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
  const writeEnabled = !!serverConfig?.status?.write_enabled;
  const serverConfigLoaded = serverConfig != null;
  const isSendOpen = fixedTab === 'send' && writeEnabled;
  const [sendDockOpen, setSendDockOpen] = useState(false);
  const [workspaceSendEl, setWorkspaceSendEl] = useState<HTMLDivElement | null>(null);
  const [monitorSendEl, setMonitorSendEl] = useState<HTMLDivElement | null>(null);
  const [hiddenSendEl, setHiddenSendEl] = useState<HTMLDivElement | null>(null);
  const sendPortalEl = isSendOpen
    ? workspaceSendEl
    : ((isMonitorOpen && monitorSendEl) || hiddenSendEl);
  useEffect(() => {
    // write_enabled is unknown until the config arrives. Leaving Send before
    // that would persist the tab as closed.
    if (!serverConfigLoaded) return;
    if (!writeEnabled && fixedTab === 'send') {
      /* eslint-disable react-hooks/set-state-in-effect -- leave Send when the server disables writes */
      goMonitor();
      setCtrlSendRequest(null);
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [serverConfigLoaded, writeEnabled, fixedTab, goMonitor]);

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
  const [rateMode, cycleRateMode] = useRateMode();
  // Restore the browser telegram cache (and fill the gap from the backend) on
  // startup. On by default; when off the view starts empty and shows only live
  // telegrams and manual history loads (#246).
  const [restoreOnStartup, setRestoreOnStartup] = useState(() => getPref('restoreOnStartup') !== 'false');

  const [isHistoryLoaderOpen, setIsHistoryLoaderOpen] = useState(false);
  const [selectedVisualizationTargets, setSelectedVisualizationTargets] = useState<string[]>(() => {
    if (initialView?.plot?.length) return initialView.plot;
    if (initialWorkspace?.plot?.length) return initialWorkspace.plot;
    return initialUiState.focusVisualizedGas;
  });
  /** Devices whose Focus-Sources visualize toggle is on. */
  const [visualizedDevices, setVisualizedDevices] = useState<string[]>(initialUiState.visualizedDevices);
  const [focusLastSeenGas, setFocusLastSeenGas] = useState<string[]>(() => {
    if (initialUiState.focusLastSeenGas.length > 0) return initialUiState.focusLastSeenGas;
    if (initialWorkspace?.lastSeenMode === 'ga') return initialWorkspace.lastSeenAddresses;
    return [];
  });
  const [focusLastSeenDevices, setFocusLastSeenDevices] = useState<string[]>(() => {
    if (initialUiState.focusLastSeenDevices.length > 0) return initialUiState.focusLastSeenDevices;
    if (initialWorkspace?.lastSeenMode === 'pa') return initialWorkspace.lastSeenAddresses;
    return [];
  });

  // ── Live State ──────────────────────────────────────────────────────────────
  // Buffer + IndexedDB cache + coverage bookkeeping (#246): cached telegrams
  // reappear instantly after a reload and only the gaps are fetched (#211).
  const {
    telegrams: liveTelegrams,
    ingested: ingestedTelegrams,
    gaReadResponseIndex,
    addLiveBatch,
    setConnected: setCacheConnected,
    setPaused: setCachePaused,
    pausedCount,
    pausedTelegrams,
    revealPaused,
    flushPauseBacklog,
    loadRange,
    cancelLoad,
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
  const arrivalWindowRef = useRef(createArrivalWindow());
  const visuCacheRef = useRef(createEdgeFilterCache());
  const visuMatchRef = useRef<{ sets: readonly ActiveFilters[]; fn: (t: Telegram) => boolean } | null>(null);

  // ── Filter State ────────────────────────────────────────────────────────────
  const [filterOptions, setFilterOptions] = useState<FilterOptions>(EMPTY_FILTER_OPTIONS);
  const [filterSets, setFilterSets] = useState<FilterSet[]>(() => {
    if (initialView?.filterSets?.length) return initialView.filterSets;
    if (initialWorkspace?.filterSets?.length) return initialWorkspace.filterSets;
    // A fresh window starts with the last entered Quick-Filter Δt window (#530).
    const legacy = initialView?.filters ?? initialWorkspace?.filters ?? withStoredDeltaContext(DEFAULT_FILTERS);
    return filterSetsFromFilters(legacy);
  });
  const [activeFilterSetId, setActiveFilterSetId] = useState(
    () => initialView?.activeFilterSetId
      ?? initialWorkspace?.activeFilterSetId
      ?? (initialView?.filterSets?.[0]?.id)
      ?? (initialWorkspace?.filterSets?.[0]?.id)
      ?? 'fs-default',
  );
  /** Set inside filter-set updaters; applied in an effect so Strict Mode double-invoke cannot select a discarded id. */
  const pendingActiveFilterSetIdRef = useRef<string | null>(null);
  /** SP Time-Delta-Context max — global, shared by every filter set. */
  const [timeDelta, setTimeDelta] = useState<TimeDeltaContextMax>(() => {
    if (initialWorkspace?.timeDelta) return initialWorkspace.timeDelta;
    const legacy = initialView?.filters
      ?? initialWorkspace?.filters
      ?? initialWorkspace?.filterSets?.[0]?.filters
      ?? DEFAULT_FILTERS;
    return timeDeltaFromFilters(legacy);
  });
  const activeFilters = useMemo(() => {
    const base = filterSets.find(s => s.id === activeFilterSetId)?.filters
      ?? filterSets[0]?.filters
      ?? emptyActiveFilters();
    return withTimeDelta(base, timeDelta);
  }, [filterSets, activeFilterSetId, timeDelta]);
  const handleFiltersChange = useCallback((newFilters: ActiveFilters | ((prev: ActiveFilters) => ActiveFilters)) => {
    // Every change passes through here, so a removed entry also loses its
    // switched-off marker (#437) and cannot come back switched off later.
    setFilterSets(prev => {
      const id = activeFilterSetId;
      const active = prev.find(s => s.id === id) ?? prev[0];
      if (!active) return prev;
      const mergedPrev = withTimeDelta(active.filters, timeDelta);
      const raw = typeof newFilters === 'function' ? newFilters(mergedPrev) : newFilters;
      const nextTd = timeDeltaFromFilters(raw);
      setTimeDelta(nextTd);
      // Time-Delta is global: mirror it onto every set; selections stay per-set.
      // Active set: first category on ⇒ set on; last category off ⇒ set off.
      const next = prev.map(set => {
        if (set.id !== id) {
          return { ...set, filters: clampQfDeltaToMax(withTimeDelta(set.filters, nextTd)) };
        }
        const nextFilters = clampQfDeltaToMax(withTimeDelta(pruneDisabled(raw), nextTd));
        return withFilterSetEnabledFromCategories(set, nextFilters, mergedPrev);
      });
      return ensureSoleFilterSetActive(next);
    });
  }, [activeFilterSetId, timeDelta, setTimeDelta, setFilterSets]);

  const handleFilterSetsChange = useCallback((next: FilterSet[]) => {
    const base = next.length > 0 ? next : filterSetsFromFilters(DEFAULT_FILTERS);
    setFilterSets(ensureSoleFilterSetActive(
      base.map(s => ({ ...s, filters: withTimeDelta(s.filters, timeDelta) })),
    ));
    if (!base.some(s => s.id === activeFilterSetId)) {
      setActiveFilterSetId(base[0]!.id);
    }
  }, [timeDelta, activeFilterSetId, setFilterSets, setActiveFilterSetId]);

  const handleAddFilterSet = useCallback((opts?: AddFilterSetOpts) => {
    setFilterSets(prev => {
      const { sets, activeId } = addFilterSet(prev, opts);
      // Do not call setState here — Strict Mode re-runs updaters and would
      // briefly select a discarded id, so leaf UI could still show the old set.
      pendingActiveFilterSetIdRef.current = activeId;
      return ensureSoleFilterSetActive(
        sets.map(s => ({ ...s, filters: withTimeDelta(s.filters, timeDelta) })),
      );
    });
  }, [timeDelta, setFilterSets]);

  const handleRemoveFilterSet = useCallback((id: string) => {
    setFilterSets(prev => {
      const { sets, activeId } = removeFilterSet(prev, id, activeFilterSetId);
      pendingActiveFilterSetIdRef.current = activeId;
      return ensureSoleFilterSetActive(sets);
    });
  }, [activeFilterSetId, setFilterSets]);

  // Apply pending selection after filterSets commit (pairs with add/remove/TT filter updaters).
  useEffect(() => {
    const pending = pendingActiveFilterSetIdRef.current;
    if (!pending) return;
    if (!filterSets.some(s => s.id === pending)) return;
    pendingActiveFilterSetIdRef.current = null;
    if (pending !== activeFilterSetId) setActiveFilterSetId(pending);
    // Expand that set in the pane (Telegram List after a TT row filter click).
    filterPanelRef.current?.revealFilterSet(pending);
  }, [filterSets, activeFilterSetId]);

  // Always keep exactly one selected filter-set tab.
  useEffect(() => {
    if (filterSets.length === 0) return;
    if (filterSets.some(s => s.id === activeFilterSetId)) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the selected set was removed; fall back to the first
    setActiveFilterSetId(filterSets[0]!.id);
  }, [filterSets, activeFilterSetId]);

  // Applied sets for matching (OR): each through enabledFilters, empty dropped.
  const appliedSets = useMemo(() => appliedFilterSets(filterSets), [filterSets]);
  // Visualization / Last Seen follow the side-panel match set (not QF / Δt).
  const spFilterActive = filtersEnabled && appliedSets.length > 0;
  // The list already steps its own match. These walks exist for the charts and
  // Last Seen, so a live list with filters on does not scan the buffer too.
  const sideConsumesSpMatch = isVisualizerOpen || isLastSeenOpen;
  const spMatchedAddresses = useMemo(
    () => (sideConsumesSpMatch && spFilterActive
      ? addressesFromSpMatchingTelegrams(liveTelegrams, appliedSets)
      : null),
    [sideConsumesSpMatch, spFilterActive, liveTelegrams, appliedSets],
  );
  // The cache is a ref so a new batch only tests the new rows. The compiler
  // forbids touching it while rendering; this block is that cache and nothing else.
  /* eslint-disable react-hooks/refs -- stepped visualization filter */
  const visuTelegrams = useMemo(() => {
    if (!isVisualizerOpen || !spFilterActive) {
      visuCacheRef.current = createEdgeFilterCache();
      visuMatchRef.current = null;
      return liveTelegrams;
    }
    const readScoped = needsReadOutcomeContext(appliedSets);
    let held = visuMatchRef.current;
    if (readScoped || !held || held.sets !== appliedSets) {
      const ctx = buildTelegramMatchContext(liveTelegrams, appliedSets);
      const sets = appliedSets;
      held = { sets, fn: (t: Telegram) => matchesAnyFilterSet(t, sets, ctx) };
      visuMatchRef.current = readScoped ? null : held;
    }
    return filterWithEdgeCache(visuCacheRef.current, liveTelegrams, held.fn);
  }, [isVisualizerOpen, spFilterActive, liveTelegrams, appliedSets]);
  /* eslint-enable react-hooks/refs */
  // Explicit GA toggles + GAs of visualized sources; clipped to SP-matched GAs.
  const plottedTargets = useMemo(
    () => resolvePlottedTargets({
      visualizedDevices,
      visualizedGas: selectedVisualizationTargets,
      telegrams: visuTelegrams,
      allowedGas: spMatchedAddresses?.targets,
    }),
    [visualizedDevices, selectedVisualizationTargets, visuTelegrams, spMatchedAddresses],
  );
  const lastSeenFilteredAddresses = useMemo(() => {
    if (!spMatchedAddresses) return lastSeenAddresses;
    const allowed = new Set(
      lastSeenMode === 'ga' ? spMatchedAddresses.targets : spMatchedAddresses.sources,
    );
    return lastSeenAddresses.filter(address => allowed.has(address));
  }, [spMatchedAddresses, lastSeenAddresses, lastSeenMode]);
  // SP Time-Delta checkbox stays interactive with a window set; whether the
  // window actually expands rows still needs an applied SP filter (master on).
  const contextPossibleIfFiltersOn = useMemo(
    () => appliedSets.some(hasActiveFilters),
    [appliedSets],
  );
  // First set on ⇒ master on; last set off ⇒ master off.
  const filterSetsPowerRef = useRef<FilterSet[] | null>(null);
  // Set by a filter-icon write (row, legend, building…) that added a value:
  // the click should filter even while the master is off.
  const masterOnAfterWriteRef = useRef(false);
  useEffect(() => {
    const prev = filterSetsPowerRef.current;
    filterSetsPowerRef.current = filterSets;
    if (prev === null) return;
    if (masterOnAfterWriteRef.current) {
      masterOnAfterWriteRef.current = false;
      setFiltersEnabled(true);
      return;
    }
    const nextMaster = masterEnabledFromFilterSetTransition(prev, filterSets);
    if (nextMaster === null) return;
    setFiltersEnabled(nextMaster);
  }, [filterSets]);
  // Active set applied — QF delta / Focus source/target still read this.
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

  // One building payload for the filter pane and the charts. A replaced project
  // keeps project_loaded true; project_imported_at is the stamp that changes.
  const projectLoadedFlag = projectStatus?.project_loaded === true;
  const projectImportedAt = serverConfig?.files?.project_imported_at as string | number | undefined;
  const [building, setBuilding] = useState<BuildingData | null>(null);
  useEffect(() => {
    if (!projectLoadedFlag) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- drop the building when the project is gone
      setBuilding(null);
      return;
    }
    let cancelled = false;
    fetch(apiUrl('/api/building'))
      .then(r => r.json())
      .then((data: BuildingData) => {
        if (!cancelled) setBuilding(data?.status === 'ok' ? data : null);
      })
      .catch(() => {
        if (!cancelled) setBuilding(null);
      });
    return () => { cancelled = true; };
  }, [projectLoadedFlag, projectImportedAt]);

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
  // Telegrams reach the list once per frame: a busy bus delivers several per
  // frame, and each list update is a render nobody sees until the next paint.
  const { push: queueLive, flush: flushLive } = useFrameBatcher<Telegram>(addLiveBatch);

  const handleTelegram = useCallback((t: Telegram) => {
    // The feed hands every telegram to its subscribers at once, also while
    // paused — the device status view (#153), the send panel and the send
    // popover stay live independently of the table, and none of them makes
    // the rest of the app render.
    telegramFeed.emit(t);
    const now = Date.now();
    const prev = pushArrival(arrivalWindowRef.current, now);
    noteLastArrival(now, prev == null ? null : now - prev);

    // The cache keeps ingesting while paused; only the snapshot is frozen, so
    // nothing is lost and resume simply reveals what arrived in between.
    queueLive(t);
  }, [telegramFeed, queueLive]);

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
    // Telegrams still queued for the next frame arrived before the stream
    // went down. They belong to the live window the disconnect closes; handed
    // over afterwards they would open a new one across the offline gap.
    if (!isConnected) flushLive();
    setCacheConnected(isConnected);
  }, [isConnected, setCacheConnected, flushLive]);

  // ── Persist settings ────────────────────────────────────────────────────────
  useEffect(() => {
    setPref('loadLimit', loadLimit.toString());
    setPref('visibleColumns', JSON.stringify(visibleColumns));
    setPref('restoreOnStartup', String(restoreOnStartup));
  }, [loadLimit, visibleColumns, restoreOnStartup]);

  // ── Persist workspace (#211) ────────────────────────────────────────────────
  // What the address bar currently says, in normalised form, and how the next
  // write goes: the first one after load only tidies the URL the app was
  // opened with, so it must not add a history entry.
  const syncedSearchRef = useRef(buildMonitorSearch(initialWorkspace ?? DEFAULT_WORKSPACE));
  const urlWriteModeRef = useRef<'push' | 'replace'>('replace');
  // Settings folds the old Import tab and Database panel into one screen.
  // Those bookmarks still open it, but the address bar was rewritten without
  // either marker, so a reload (and an HA iframe) fell back to the monitor.
  // `panel=database` is the marker this app already restores as Settings.
  const workspaceView: WorkspaceView = isSettingsOpen
    ? 'database'
    : isBuildingOpen
      ? 'building'
      : isStatisticsOpen
        ? 'statistics'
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
      filterSets,
      activeFilterSetId,
      timeDelta,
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
      // Over the URL budget the bar keeps its entry; only record what was written.
      if (applyWorkspaceUrl(workspace, first || layoutOnly ? 'replace' : 'push')) {
        syncedSearchRef.current = search;
      }
    }, 500);
    return () => clearTimeout(handle);
  }, [initialView, activeTab, workspaceView, isFilterOpen, activeFilters, filterSets, activeFilterSetId, timeDelta, selectedVisualizationTargets, lastSeenAddresses, lastSeenMode]);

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
      if (ws.tab === 'history') setWorkspaceSel({ kind: 'fixed', id: 'history' });
      else if (ws.tab === 'import' || ws.view === 'database') openWorkspaceSettings();
      else if (ws.view === 'building') setWorkspaceSel({ kind: 'fixed', id: 'building' });
      else if (ws.view === 'statistics') setWorkspaceSel({ kind: 'fixed', id: 'statistics' });
      else {
        goMonitor();
        setActivePanel(ws.view === 'visualizer' || ws.view === 'lastseen' ? ws.view : 'list');
      }
      if (ws.view !== 'building') setStatusDevice(null);
      setIsFilterOpen(ws.filterOpen);
      setFilterSets(ws.filterSets);
      setActiveFilterSetId(ws.activeFilterSetId);
      setTimeDelta(ws.timeDelta ?? timeDeltaFromFilters(ws.filters));
      setSelectedVisualizationTargets(ws.plot);
      setLastSeenAddresses(ws.lastSeenAddresses);
      setLastSeenMode(ws.lastSeenMode);
      // The Focus last-seen toggles are the base for the next toggle; keep
      // them in step with the restored panel.
      if (ws.lastSeenMode === 'pa') setFocusLastSeenDevices(ws.lastSeenAddresses);
      else setFocusLastSeenGas(ws.lastSeenAddresses);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialView, goMonitor, openWorkspaceSettings]);

  // ── Persist UI Session State (#341) ──────────────────────────────────────────
  useEffect(() => {
    const handle = setTimeout(() => {
      // A shared view link (view=viz/history) seeds the plot, the master switch
      // and the tab from the link. Like the workspace URL save, keep those out
      // of the user's own stored state so the next plain start is unchanged.
      const shared = initialView != null;
      saveUiState({
        quickFilter: {
          open: quickFilterOpen,
          enabled: quickFilterEnabled,
          patterns: quickPatterns,
          columnEnabled: quickColumnEnabled,
        },
        listFollow,
        listAnchorKey,
        infoBarOpen,
        sendPanelOpen: !shared && serverConfigLoaded ? isSendOpen : initialUiState.sendPanelOpen,
        zoomRange,
        statsSearch,
        buildingSearch,
        lastSeenLimit,
        lastSeenLive,
        filtersEnabled: shared ? initialUiState.filtersEnabled : filtersEnabled,
        focusOpen: isFocusOpen,
        focusTab,
        focusGas,
        focusDevices,
        focusGaSearch,
        focusDeviceSearch,
        focusGaCompact,
        focusDeviceCompact,
        focusGaVerdichten,
        focusDeviceVerdichten,
        focusFilterGas,
        focusFilterDevices,
        sourceFocusOn,
        targetFocusOn,
        focusVisualizedGas: shared ? initialUiState.focusVisualizedGas : selectedVisualizationTargets,
        visualizedDevices,
        focusLastSeenGas,
        focusLastSeenDevices,
      });
    }, 500);
    return () => clearTimeout(handle);
  }, [
    quickFilterOpen,
    quickFilterEnabled,
    quickPatterns,
    quickColumnEnabled,
    listFollow,
    listAnchorKey,
    infoBarOpen,
    isSendOpen,
    serverConfigLoaded,
    zoomRange,
    statsSearch,
    buildingSearch,
    lastSeenLimit,
    lastSeenLive,
    filtersEnabled,
    isFocusOpen,
    focusTab,
    focusGas,
    focusDevices,
    focusGaSearch,
    focusDeviceSearch,
    focusGaCompact,
    focusDeviceCompact,
    focusGaVerdichten,
    focusDeviceVerdichten,
    focusFilterGas,
    focusFilterDevices,
    sourceFocusOn,
    targetFocusOn,
    selectedVisualizationTargets,
    visualizedDevices,
    focusLastSeenGas,
    focusLastSeenDevices,
    initialUiState.sendPanelOpen,
    initialUiState.filtersEnabled,
    initialUiState.focusVisualizedGas,
    initialView,
  ]);

  // ── Rate Calculation Loop ───────────────────────────────────────────────────
  // The Δt facet starts from the newest arrival already in the rate window.
  useEffect(() => {
    const last = lastArrival(arrivalWindowRef.current);
    if (!last) return;
    noteLastArrival(last.at, last.gap);
  }, []);
  useEffect(() => {
    if (rateMode === 'dt') return;
    const interval = setInterval(() => {
      const count = countArrivalsSince(arrivalWindowRef.current, Date.now() - rateWindowMs(rateMode));
      setBusRate(rateDisplayValue(count, rateMode));
    }, 1000);
    return () => clearInterval(interval);
  }, [rateMode]);

  // ── Pause / Resume ──────────────────────────────────────────────────────────
  // Playing → Pause latches as manual. While paused, the Pause icon toggles
  // auto ↔ manual (stays frozen). Manual→Auto keeps the backlog in the pause
  // buffer; the table fills the fill-spacer with its oldest row and feeds the
  // rest in as the user scrolls toward the live edge. Empty buffer ("No data
  // available") locks Paused automatically (same as clear). Resume via the
  // newer pill while auto-paused, Ctrl-click on that pill while manually
  // paused, or an auto edge-flush / follow-while-auto. A plain pill click
  // keeps manual pause and publishes the backlog so the view can land on the
  // newest telegram.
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
    pauseMode === 'playing' ? 'var(--success-signal)'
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

  // Visualization catch-up (FF on the TimeBrush right handle):
  // Manual: publish the whole pause backlog while staying manually paused
  // (Ctrl-click also goes live). Auto: go live.
  const catchUpVisualization = useCallback((opts?: { goLive?: boolean }) => {
    if (pauseMode === 'playing') return;
    if (pauseMode === 'manual') {
      flushPauseBacklog();
      if (opts?.goLive) {
        jumpToLiveResume();
        return;
      }
      setListFollow(false);
      return;
    }
    jumpToLiveResume();
  }, [pauseMode, flushPauseBacklog, jumpToLiveResume]);

  // Couple list live-follow to pause mode in the same turn as follow changes
  // (table scroll unfollow, chart jump, etc.) — avoid syncing via an effect.
  const handleListFollowChange = useCallback((follow: boolean) => {
    setListFollow(follow);
    setPauseMode(prev => pauseModeForListFollow(prev, follow));
  }, []);
  // A click in a visualization chart pauses like scrolling the list away does.
  const pauseFollow = useCallback(() => handleListFollowChange(false), [handleListFollowChange]);

  useEffect(() => {
    setCachePaused(isPaused);
  }, [isPaused, setCachePaused]);

  const toggleColumn = (col: string) =>
    setVisibleColumns(prev => ({ ...prev, [col]: !prev[col] }));

  // ── Telegram list marks + selection (#310) ─────────────────────────────────
  // Lifted above the conditionally-rendered panels so they survive main-panel
  // navigation. Rail marks and mouse selection are independent.
  const [markedTelegramKeys, setMarkedTelegramKeys] = useState<string[]>([]);
  const [mouseSelectedTelegramKeys, setMouseSelectedTelegramKeys] = useState<string[]>([]);
  const [lastSelectedTelegramKey, setLastSelectedTelegramKey] = useState<string | null>(null);
  // Write-to-bus "go to": center this telegram in the list. The table marks it
  // only when the current filters still show that exact telegram.
  const listGotoSeq = useRef(0);
  const [listGoto, setListGoto] = useState<ListGotoRequest | null>(null);
  // The table tracks "already applied" in a local ref that resets on remount.
  // Drop a consumed request when leaving Telegram List so selecting that tab
  // again does not re-run the jump.
  const listViewOpen = isMonitorOpen && activePanel === 'list';
  useEffect(() => {
    if (!listViewOpen) {
      // Commit the pending scroll anchor before the table unmounts loses it,
      // so returning restores the same excerpt (key + viewport offset).
      commitListAnchorReport();
      // eslint-disable-next-line react-hooks/set-state-in-effect -- drop a consumed jump when the list unmounts
      setListGoto(null);
    }
  }, [listViewOpen, commitListAnchorReport]);

  // ── Per-message Time-Delta-Context flags (#319) ─────────────────────────────
  // Same lifting rationale as marks; each flagged telegram always anchors a
  // context window around itself regardless of the active filters.
  // Per-side (− before / + after); both lists are lifted so they survive
  // main-panel navigation.
  const [flaggedBeforeKeys, setFlaggedBeforeKeys] = useState<string[]>([]);
  const [flaggedAfterKeys, setFlaggedAfterKeys] = useState<string[]>([]);
  // Global "all" state: every filter match anchors a window. Off, only the
  // flagged telegrams do.
  const [contextForAllMatches, setContextForAllMatches] = useState(true);
  // Row icon-rail colours (palette index per telegram), lifted like the marks.
  const [markColorIndices, setMarkColorIndices] = useState<MarkColorIndexMap>({});
  // Header focus controls open the Focus pane on the matching tab.
  const handleFocusCategorySelect = useCallback((category: 'ga' | 'pa') => {
    setFocusTab(category);
    setIsFocusOpen(true);
  }, []);

  // ── Sorting (#311: multi-level, ctrl/cmd-click adds a level) ─────────────────
  const [sortConfig, setSortConfig] = useState<SortConfig>(readSortConfigPref);
  // Handlers handed to the telegram list keep their identity: the list is
  // memoized and would otherwise render with every render of the app.
  const handleSort = useCallback((key: SortKey, opts?: { additive?: boolean }) => {
    setSortConfig(prev => {
      const next = toggleSortLevel(prev, key, !!opts?.additive);
      writeSortConfigPref(next);
      return next;
    });
  }, []);

  const writeNamedFilter = useCallback((
    name: string,
    key: 'sources' | 'targets' | 'types' | 'dpts',
    values: readonly (string | number)[],
    mode: 'exclusive' | 'add' | 'toggle' | 'collect',
  ) => {
    setFilterSets(prev => {
      const { sets, activeId } = writeNamedFilterSetValues(prev, name, key, values, mode);
      pendingActiveFilterSetIdRef.current = activeId;
      // Idempotent (StrictMode replays updaters): did this write add a value?
      masterOnAfterWriteRef.current = namedFilterWriteAdds(prev, sets, name, key);
      return ensureSoleFilterSetActive(
        sets.map(s => ({ ...s, filters: clampQfDeltaToMax(withTimeDelta(s.filters, timeDelta)) })),
      );
    });
    setIsFilterOpen(true);
  }, [timeDelta, setFilterSets]);

  // Row filter icons toggle the named "Telegram List" set. Plain is exclusive
  // in that category, Ctrl adds or removes the given values.
  const handleQuickFilter = useCallback((
    key: 'sources' | 'targets' | 'types' | 'dpts',
    value: string | number | readonly (string | number)[],
    gesture?: ToggleGesture,
  ) => {
    const values = Array.isArray(value) ? value : [value];
    if (gesture?.kind === 'navigate') {
      setIsFilterOpen(true);
      return;
    }
    const exclusive = !gesture || (gesture.kind === 'toggle' && gesture.exclusive);
    writeNamedFilter(TELEGRAM_LIST_FILTER_SET_NAME, key, values, exclusive ? 'exclusive' : 'collect');
    if (gesture?.kind === 'toggle' && gesture.navigate) setIsFilterOpen(true);
  }, [writeNamedFilter]);

  /** Selections that light the Telegram List row filter icons. */
  const telegramListFilterIcons = useMemo(() => {
    const set = findFilterSetByName(filterSets, TELEGRAM_LIST_FILTER_SET_NAME);
    return set?.filters ?? emptyActiveFilters();
  }, [filterSets]);

  const applyAddressGesture = (
    prev: string[],
    addresses: readonly string[],
    gesture: ToggleGesture | undefined,
  ): { next: string[]; navigate: boolean } | null => {
    const g = gesture ?? { kind: 'toggle' as const, exclusive: true, navigate: false };
    if (g.kind === 'none') return null;
    if (g.kind === 'navigate') return { next: prev, navigate: true };
    const turnOn = g.exclusive
      ? soloExclusiveTurnOn(prev, addresses)
      : !addresses.every(a => prev.includes(a));
    return { next: applyToggleMany(prev, addresses, turnOn, g.exclusive), navigate: g.navigate };
  };

  const handleQuickVisualize = useCallback((
    address: string | readonly string[],
    mode: 'ga' | 'pa' = 'ga',
    gesture?: ToggleGesture,
  ) => {
    // Computed from the current lists, not inside a state updater: updaters
    // must stay pure (StrictMode replays them).
    const addresses = typeof address === 'string' ? [address] : address;
    const step = applyAddressGesture(mode === 'pa' ? visualizedDevices : selectedVisualizationTargets, addresses, gesture);
    if (!step) return;
    if (mode === 'pa') setVisualizedDevices(step.next);
    else setSelectedVisualizationTargets(step.next);
    if (step.navigate) { goMonitor(); setActivePanel('visualizer'); }
  }, [goMonitor, visualizedDevices, selectedVisualizationTargets]);

  const handleRowFocus = useCallback((
    address: string | readonly string[],
    mode: 'ga' | 'pa',
    gesture?: ToggleGesture,
  ) => {
    const addresses = typeof address === 'string' ? [address] : address;
    const step = applyAddressGesture(mode === 'pa' ? focusDevices : focusGas, addresses, gesture);
    if (!step) return;
    if (mode === 'pa') setFocusDevices(step.next);
    else setFocusGas(step.next);
    if (step.navigate) { setFocusTab(mode); setIsFocusOpen(true); }
  }, [focusDevices, focusGas]);

  const handleRowFocusFilter = useCallback((
    address: string | readonly string[],
    mode: 'ga' | 'pa',
    gesture?: ToggleGesture,
  ) => {
    const addresses = typeof address === 'string' ? [address] : address;
    const prev = mode === 'pa' ? focusFilterDevices : focusFilterGas;
    const step = applyAddressGesture(prev, addresses, gesture);
    if (!step) return;
    if (mode === 'pa') setFocusFilterDevices(step.next);
    else setFocusFilterGas(step.next);
    if (step.navigate) {
      goMonitor();
      setActivePanel('list');
      if ((gesture?.kind === 'navigate' ? prev : step.next).length > 0) {
        if (mode === 'pa') setSourceFocusOn(true);
        else setTargetFocusOn(true);
      }
    }
  }, [goMonitor, focusFilterDevices, focusFilterGas]);

  const openSettings = useCallback(() => openWorkspaceSettings(), [openWorkspaceSettings]);

  // Add a function's/device's/comm-object's group addresses to the visualization
  // selection (union, like handleFilterGAs) and open the visualizer (#307).
  const handleVisualizeGAs = useCallback((addresses: string[]) => {
    setSelectedVisualizationTargets(prev => [...new Set([...prev, ...addresses])]);
    goMonitor();
    setActivePanel('visualizer');
  }, [goMonitor]);

  // Rail-mark an unmarked row and paint the goto colour. An existing mark keeps
  // its colour. The previous jump row loses its rail mark. The table calls this
  // for a time jump; a telegram jump calls it before the list request, so the
  // table does not write the mark again.
  const markGoto = useCallback((key: string) => {
    const painted = applyGotoMark(markedTelegramKeys, markColorIndices, key);
    if (!painted) return;
    setMarkedTelegramKeys(painted.keys);
    setMarkColorIndices(painted.colors);
  }, [markedTelegramKeys, markColorIndices]);

  // Last value / chart click / Last Seen / …: open the telegram list and center
  // that telegram. An unmarked row is rail-marked and painted with the goto
  // colour so a filtered row is force-included before the table scrolls to it.
  // An already marked row keeps its colour.
  const handleGotoTelegram = useCallback((telegram: Telegram) => {
    const key = anchorKey(telegram);
    handleListFollowChange(false);
    // Drop a restored anchor so mounting the list does not pin a different row
    // after this jump. The table captures a new anchor once it has centered.
    applyListAnchorKey(null);
    markGoto(key);
    goMonitor();
    setActivePanel('list');
    listGotoSeq.current += 1;
    setListGoto({ id: listGotoSeq.current, telegram });
  }, [handleListFollowChange, applyListAnchorKey, markGoto, goMonitor]);

  // Click a time/dot on a visualization chart: same goto as every other jump
  // (#308). Each visible series contributes its last telegram at or before the
  // click; the list goes to the latest of those.
  const handleChartTimeClick = useCallback((ms: number, chartTargets?: string[]) => {
    const scope = chartTargets?.length ? chartTargets : plottedTargets;
    const previous = findPreviousVisibleVisualizationTelegrams(visuTelegrams, scope, ms);
    if (previous.length === 0) return;
    const time = (t: Telegram) => new Date(t.timestamp).getTime();
    const latest = previous.reduce((best, item) => (time(item.telegram) > time(best.telegram) ? item : best));
    handleGotoTelegram(latest.telegram);
  }, [visuTelegrams, plottedTargets, handleGotoTelegram]);

  const handleAltSend = useCallback(() => {
    setWorkspaceSel(sel => {
      if (sel.kind === 'fixed' && sel.id === 'send') {
        setCtrlSendRequest(null);
        return { kind: 'monitor', id: PRIMARY_MONITOR_ID };
      }
      return { kind: 'fixed', id: 'send' };
    });
  }, []);

  const handleCtrlSend = useCallback((info: {
    address: string;
    name?: string | null;
    dptMain?: number | null;
    dptSub?: number | null;
  }) => {
    setWorkspaceSel({ kind: 'fixed', id: 'send' });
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

  const handleQuickLastSeen = useCallback((
    address: string | readonly string[],
    mode: 'ga' | 'pa',
    gesture?: ToggleGesture,
  ) => {
    const addresses = typeof address === 'string' ? [address] : [...address];
    const step = applyAddressGesture(mode === 'ga' ? focusLastSeenGas : focusLastSeenDevices, addresses, gesture);
    if (!step) return;
    if (mode === 'ga') setFocusLastSeenGas(step.next);
    else setFocusLastSeenDevices(step.next);
    setLastSeenMode(mode);
    setLastSeenAddresses(step.next);
    if (step.navigate) { goMonitor(); setActivePanel('lastseen'); }
  }, [goMonitor, focusLastSeenGas, focusLastSeenDevices]);

  // Legend filter icon: same gestures as the telegram-list filter, on the
  // Visualization set's targets.
  const handleLegendFilter = useCallback((
    addresses: readonly string[],
    gesture?: ToggleGesture,
  ) => {
    if (gesture?.kind === 'navigate') {
      setIsFilterOpen(true);
      return;
    }
    if (gesture != null && gesture.kind !== 'toggle') return;
    const exclusive = !gesture || gesture.exclusive;
    writeNamedFilter(VISUALIZATION_FILTER_SET_NAME, 'targets', addresses, exclusive ? 'exclusive' : 'collect');
    if (gesture?.kind === 'toggle' && gesture.navigate) setIsFilterOpen(true);
  }, [writeNamedFilter]);

  const legendActions = useMemo(() => ({
    canSend: !!serverConfig?.status?.write_enabled,
    filterTargets: findFilterSetByName(filterSets, VISUALIZATION_FILTER_SET_NAME)?.filters.targets ?? NO_FILTER_TARGETS,
    focusGas,
    focusFilterGas,
    visualizedGas: selectedVisualizationTargets,
    lastSeenGas: lastSeenAddresses,
    lastSeenGa: lastSeenMode === 'ga',
    onFilter: handleLegendFilter,
    onFocus: (addresses: readonly string[], gesture: ToggleGesture) => handleRowFocus(addresses, 'ga', gesture),
    onFocusFilter: (addresses: readonly string[], gesture: ToggleGesture) => handleRowFocusFilter(addresses, 'ga', gesture),
    onVisualize: (addresses: readonly string[], gesture: ToggleGesture) => handleQuickVisualize(addresses, 'ga', gesture),
    onLastSeen: (addresses: readonly string[], gesture: ToggleGesture) => handleQuickLastSeen(addresses, 'ga', gesture),
  }), [
    serverConfig?.status?.write_enabled,
    filterSets,
    focusGas,
    focusFilterGas,
    selectedVisualizationTargets,
    lastSeenAddresses,
    lastSeenMode,
    handleLegendFilter,
    handleRowFocus,
    handleRowFocusFilter,
    handleQuickVisualize,
    handleQuickLastSeen,
  ]);

  // History Search keeps its own tab: its legend toggles never navigate to the
  // live Monitor.
  const historyLegendActions = useMemo(() => withoutNavigation(legendActions), [legendActions]);

  // Time-Delta-Context window, now edited from the telegram list's DELTA TIME
  // quick-filter cell rather than the filter pane (#309, #371).
  // Quick-Filter edits its own window; the sidepanel window caps it only while in play.
  // Edits are remembered for the next window (#530).
  const handleDeltaContextChange = useCallback((qfDeltaBeforeMs: number, qfDeltaAfterMs: number) => {
    handleFiltersChange(prev => withDeltaContextWindow(prev, qfDeltaBeforeMs, qfDeltaAfterMs));
  }, [handleFiltersChange]);

  // Toggles the QF applied window on/off without losing the entered values (#318).
  // Independent of the sidepanel Time-Delta category Power.
  const handleDeltaContextEnabledChange = useCallback((qfDeltaContextEnabled: boolean) => {
    handleFiltersChange(prev => withDeltaContextEnabled(prev, qfDeltaContextEnabled));
  }, [handleFiltersChange]);

  // ── In-memory filtering (live view) ────────────────────────────────────────
  // Rail marks and mouse selection stay in the list (`forceIncludeKeys` via
  // markReasons), even when main/quick filters would otherwise hide them.
  // Selection is an implicit mark for visibility; it does not write rail marks.
  const markReasons = useMemo(
    () => markReasonsForList(markedTelegramKeys, mouseSelectedTelegramKeys),
    [markedTelegramKeys, mouseSelectedTelegramKeys],
  );
  const visibleOpts = useMemo(() => ({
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
    focusSources: sourceFocusOn && focusFilterDevices.length ? focusFilterDevices : undefined,
    focusTargets: targetFocusOn && focusFilterGas.length ? focusFilterGas : undefined,
  }), [
    appliedSets, appliedFilters, filtersEnabled, quickFilterOpen, quickFilterEnabled, quickPatterns, quickColumnEnabled,
    flaggedBeforeKeys, flaggedAfterKeys, contextForAllMatches, markReasons,
    sourceFocusOn, targetFocusOn, focusFilterDevices, focusFilterGas,
  ]);

  // List, Visualization and Last Seen share the header band (Filter, status
  // pill, Focus) and the side panes. Statistics and Building do not.
  const showFilterPane = isMonitorOpen && isFilterOpen;
  const showFocusPane = isMonitorOpen && isFocusOpen;
  // The option counts are read by the Filter and the Focus pane only. With both
  // closed the buffer is not tallied at all.
  const needOptionCounts = activeTab === 'live' && (showFilterPane || showFocusPane);

  const liveViewRef = useRef<LiveTelegramView | null>(null);
  // The previous view has to be read while rendering: an effect would apply the
  // prepend a frame late. deriveLiveTelegramView is idempotent for the same
  // source, so StrictMode's second render does not edit the list twice.
  // eslint-disable-next-line react-hooks/refs
  const liveView = deriveLiveTelegramView(liveViewRef.current, liveTelegrams, sortConfig, visibleOpts, needOptionCounts);
  // eslint-disable-next-line react-hooks/refs
  liveViewRef.current = liveView;
  const filteredLiveTelegrams = liveView.items;
  // Keys of rows shown only as unfiltered context around a match/flag (#343).
  const contextTelegramKeys = liveView.contextKeys;
  // Focus lists SP+QF matches only — not Δt-context, force-included marks, or
  // the Focus address filter itself (so other addresses stay countable).
  const focusTelegrams = liveView.filterMatches;
  // Filter pane: unfiltered buffer tallies (incl. pause backlog). Focus badges
  // count the SP+QF-matched `focusTelegrams` inside FocusPanel.
  // Throttle the buffer first so countFilterOptions does not run on every
  // frame-batch; the counts follow the same (throttled) telegram list.
  const filterPaneTelegrams = useThrottledValue(
    ingestedTelegrams,
    needOptionCounts ? OPTION_COUNTS_INTERVAL_MS : CLOSED_FILTER_PANE_INTERVAL_MS,
    `${showFilterPane}|${needOptionCounts}`,
  );
  const optionCounts = useMemo(
    () => (needOptionCounts ? countFilterOptions(filterPaneTelegrams) : liveView.counts),
    [needOptionCounts, filterPaneTelegrams, liveView.counts],
  );
  const filterPaneBuffer = useMemo(
    () => ({ counts: optionCounts, telegrams: filterPaneTelegrams }),
    [optionCounts, filterPaneTelegrams],
  );
  // Side panel filter or Quick Filter in effect: the buffer count shows how
  // many telegrams the list holds out of the buffer.
  const listIsFiltered = useMemo(() => filtersVisibleRows(visibleOpts), [visibleOpts]);

  const totalFilterCount = countFilterSetsSelections(filterSets);
  // Keeps the list's header bar for seam alignment; with the filter pane
  // closed it reserves the icon rail + Filter chrome width under the absolute
  // overlay. One element per layout, so the memoized list is not handed a new
  // one with every render.
  const hasFilterSelections = totalFilterCount > 0;
  // Filter status seam: orange only while the SP actually filters (applied
  // sets), gray while master is on but idle, subtle when master is off.
  // Raw leaf counts can be non-zero with category/set Power off — those must
  // not turn the seam orange. Top is measured from TelegramTable.
  const seamColor = filterPaneSeamColor(filtersEnabled, appliedSets.length > 0);
  const [listFilterSeamTop, setListFilterSeamTop] = useState(PANE_HEADER_H);
  const filterPaneSeamTop = activePanel === 'list' ? listFilterSeamTop : PANE_HEADER_H;
  const selectMainPanel = useCallback((p: MainPanel) => {
    setStatusDevice(null);
    goMonitor();
    setActivePanel(p);
  }, [goMonitor]);

  // Same metrics as the absolute Filter overlay so Power never jumps when
  // the pane opens or closes (chevron column 18px, gap 0.5rem).
  // Pane open: tab ears sit on the left of the table header.
  // Pane closed: the hidden chevron + Power keep them to the right of the toggle.
  const listHeaderLeading = useMemo(() => (
    <>
      {!isFilterOpen && (
        <div
          aria-hidden
          style={{
            visibility: 'hidden', pointerEvents: 'none',
            display: 'flex', alignItems: 'center', gap: '0.5rem',
          }}
        >
          <span style={{ width: 18, height: 18, flexShrink: 0 }} />
          <span style={{
            height: 24,
            minWidth: hasFilterSelections ? 40 : 28,
            flexShrink: 0,
          }} />
        </div>
      )}
      {writeEnabled && (
        <button
          type="button"
          className="tt-send-dock"
          aria-expanded={sendDockOpen}
          aria-label="Send / read telegrams"
          title={sendDockOpen
            ? 'Close the send panel'
            : 'Open the send panel above'}
          onClick={() => setSendDockOpen(open => !open)}
        >
          <Send size={16} strokeWidth={2.25} aria-hidden />
        </button>
      )}
      <ListPanelTabs active={activePanel} onChange={selectMainPanel} />
    </>
  ), [isFilterOpen, hasFilterSelections, activePanel, selectMainPanel, writeEnabled, sendDockOpen]);

  // Button slot for the active view's actions, then the Focus chrome.
  // Pane closed: the hidden search mark + chevron keeps the buttons to its left.
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const listHeaderTrailing = useMemo(() => (
    <>
      <div ref={setHeaderActionsEl} data-tt-header-actions="" className="tt-header-actions" />
      {!isFocusOpen && (
        <div
          aria-hidden
          style={{
            visibility: 'hidden', pointerEvents: 'none',
            display: 'flex', alignItems: 'center', gap: '0.5rem',
          }}
        >
          <span style={{ width: FILTER_ENABLE_CONTROL_PX, height: FILTER_ENABLE_CONTROL_PX, flexShrink: 0 }} />
          <span style={{ width: TABLE_ICON_RAIL_WIDTH, height: 18, flexShrink: 0 }} />
        </div>
      )}
    </>
  ), [isFocusOpen]);

  // Stable callbacks for the memoized Focus pane.
  const handleLastSeenGasChange = useCallback((addresses: string[]) => {
    setFocusLastSeenGas(addresses);
    setLastSeenMode(prev => (prev === 'ga' ? prev : 'ga'));
    setLastSeenAddresses(prev => (
      prev.length === addresses.length && prev.every((a, i) => a === addresses[i])
        ? prev
        : addresses
    ));
  }, []);
  const handleLastSeenDevicesChange = useCallback((addresses: string[]) => {
    setFocusLastSeenDevices(addresses);
    setLastSeenMode(prev => (prev === 'pa' ? prev : 'pa'));
    setLastSeenAddresses(prev => (
      prev.length === addresses.length && prev.every((a, i) => a === addresses[i])
        ? prev
        : addresses
    ));
  }, []);
  const handleLeafFocusChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setFocusGas(addresses);
    else setFocusDevices(addresses);
  }, []);
  const handleLeafFocusFilterChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setFocusFilterGas(addresses);
    else setFocusFilterDevices(addresses);
  }, []);
  const handleLeafVisualizedChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setSelectedVisualizationTargets(addresses);
    else setVisualizedDevices(addresses);
  }, []);
  const handleLeafLastSeenChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setFocusLastSeenGas(addresses);
    else setFocusLastSeenDevices(addresses);
    setLastSeenMode(prev => (prev === mode ? prev : mode));
    setLastSeenAddresses(prev => (
      prev.length === addresses.length && prev.every((a, i) => a === addresses[i])
        ? prev
        : addresses
    ));
  }, []);
  const navigateFocus = useCallback((mode: 'ga' | 'pa') => {
    setFocusTab(mode);
    setIsFocusOpen(true);
  }, []);
  const navigateLastSeen = useCallback((mode: 'ga' | 'pa') => {
    setLastSeenMode(mode);
    goMonitor();
    setActivePanel('lastseen');
  }, [goMonitor]);
  const navigateToList = useCallback(() => {
    goMonitor();
    setActivePanel('list');
  }, [goMonitor]);
  const navigateFocusFilter = useCallback((mode: 'ga' | 'pa', armed: boolean) => {
    navigateToList();
    if (!armed) return;
    if (mode === 'pa') setSourceFocusOn(true);
    else setTargetFocusOn(true);
  }, [navigateToList]);
  const navigateToVisualizer = useCallback(() => {
    goMonitor();
    setActivePanel('visualizer');
  }, [goMonitor]);
  const navigateToLastSeen = useCallback(() => {
    goMonitor();
    setActivePanel('lastseen');
  }, [goMonitor]);
  const openFocusPane = useCallback(() => setIsFocusOpen(true), []);

  // The buffer holds at most `loadLimit` (newest) telegrams; once it is at
  // capacity there is no room to load older history (#313).
  const bufferFull = liveTelegrams.length >= loadLimit;

  // Buffer controls + fill sit in the list header band with Filter (not the
  // global chrome). WebSocket status is the LED on the Settings tab.
  const bufferStatusPill = (
    <div
      data-buffer-status-pill=""
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.35rem',
        background: 'var(--bg-subtle)',
        padding: '4px 0.45rem',
        borderRadius: '6px',
        border: '1px solid var(--border-color)',
        fontSize: '0.875rem',
        fontWeight: 600,
        lineHeight: 1,
        color: 'var(--text-dim)',
        maxWidth: '100%',
        flexWrap: 'wrap',
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.15rem' }}>
        {/* Buffer-related actions live with the count (#284): clear + load history */}
        <button
          className="icon-button"
          onClick={e => {
            const gesture = lossGesture(e, 'delete-only');
            if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
            if (gesture !== 'delete') return;
            setPauseMode('auto');
            setCachePaused(true);
            setListFollow(false);
            void clearTelegrams();
          }}
          title="Alt clears the list and the local telegram cache"
          style={{ color: 'var(--text-dim)', padding: 0, display: 'inline-flex' }}
        >
          <Trash2 size={15} />
        </button>
        <button
          className="icon-button"
          onClick={() => {
            if (isHistoryLoading) {
              cancelLoad();
              return;
            }
            if (bufferFull) {
              openWorkspaceSettings();
              return;
            }
            setIsHistoryLoaderOpen(true);
          }}
          title={
            isHistoryLoading
              ? 'Stop history load'
              : bufferFull
                ? `Buffer full (${loadLimit.toLocaleString()}). Click to adjust in settings.`
                : 'Load history'
          }
          style={{
            color: isHistoryLoading
              ? 'var(--accent-primary)'
              : bufferFull
                ? 'var(--warning-text)'
                : 'var(--text-dim)',
            padding: 0,
            display: 'inline-flex',
          }}
        >
          {isHistoryLoading
            ? <span className="chip-spinner" style={{ width: 14, height: 14 }} />
            : bufferFull
              ? <AlertTriangle size={15} />
              : <Download size={15} />}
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
            padding: 0,
            display: 'inline-flex',
            opacity: bufferEmpty ? 0.45 : 1,
            cursor: bufferEmpty ? 'not-allowed' : 'pointer',
          }}
        >
          {pauseMode === 'playing'
            ? <Play size={15} fill="currentColor" />
            : <Pause size={15} fill="currentColor" />}
        </button>
        <span style={{ color: 'var(--text-main)', fontWeight: 500, display: 'inline-flex', alignItems: 'center', gap: '0.15rem', fontVariantNumeric: 'tabular-nums' }}>
          {listIsFiltered
            ? <>
                <span data-buffer-shown-count="">{filteredLiveTelegrams.length}</span>
                <span style={{ color: 'var(--text-dim)', fontWeight: 400 }}>
                  / {liveTelegrams.length}
                </span>
              </>
            : liveTelegrams.length}
        </span>
      </span>
      {!isHistoryLoading && historyLoadError && (
        <span
          title={historyLoadError}
          style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', color: 'var(--error)' }}
        >
          <AlertTriangle size={13} /> History: failed
        </span>
      )}
      <RateReadout
        value={busRate}
        mode={rateMode}
        onCycle={cycleRateMode}
        sinceLast={rateMode === 'dt'}
        title={rateMode === 'dt' ? 'Δt to the previous telegram. After 5 s, whole seconds since the last one' : undefined}
        style={{
          color: 'var(--accent-primary)',
          fontWeight: 400,
          fontSize: '0.75rem',
        }}
      />
    </div>
  );

  // Replace the app with a login screen when authentication is required. Early
  // so an unauthenticated visitor triggers no data fetching or WebSocket work
  // (those requests would 401 and the socket would be refused anyway).
  if (loginRequired(authStatus)) {
    return <LoginScreen status={authStatus!} onAuthenticated={reloadAuth} />;
  }

  return (
    <TelegramFeedContext.Provider value={telegramFeed}>
    <DptCatalogProvider value={filterOptions.dpts}>
    <GaReadPhaseProvider index={gaReadResponseIndex}>
    <div className="container dashboard-grid" style={{ padding: 0, gap: '1.5rem', minWidth: 0 }}>

      {/* ── Main area (Full Width) ─── */}
      <main style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1, borderRadius: '12px' }} className="glass">

        {legacyTimestamps && <LegacyTimestampBanner />}

        <WorkspaceControl
          active={workspaceSel}
          showSend={writeEnabled}
          wsConnected={isConnected}
          onSelect={(sel) => {
            setWorkspaceSel(sel);
            if (!(sel.kind === 'fixed' && sel.id === 'building')) setStatusDevice(null);
            if (!(sel.kind === 'fixed' && sel.id === 'send')) setCtrlSendRequest(null);
            if (sel.kind === 'fixed' && sel.id === 'history') {
              setActiveTab('history');
            } else {
              setActiveTab('live');
            }
          }}
        >
        {writeEnabled && (
          <div
            ref={setWorkspaceSendEl}
            style={{
              display: isSendOpen ? 'flex' : 'none',
              flex: isSendOpen ? 1 : undefined,
              minHeight: 0,
              flexDirection: 'column',
            }}
            aria-hidden={!isSendOpen}
          />
        )}
        {writeEnabled && <div ref={setHiddenSendEl} hidden />}
        {writeEnabled && sendPortalEl && createPortal(
          <WriteToBusPanel
            embedded={isSendOpen}
            maxRows={isSendOpen ? undefined : 8}
            targets={filterOptions.targets}
            dptCatalog={filterOptions.dpts}
            onGotoTelegram={handleGotoTelegram}
            onPanelAddressesChange={handlePanelAddressesChange}
            ctrlSendRequest={ctrlSendRequest}
            onCtrlSendHandled={handleCtrlSendHandled}
            sendPanelCommand={sendPanelCommand}
            onSendPanelCommandHandled={handleSendPanelCommandHandled}
            onLinkedRowStatusesChange={handleLinkedRowStatusesChange}
            onGaJobStatusesChange={handleGaJobStatusesChange}
          />,
          sendPortalEl,
        )}
        {!isSendOpen && fixedTab === 'history' ? (
          <HistorySearch
            visibleColumns={visibleColumns}
            onToggleColumn={toggleColumn}
            loadLimit={loadLimit}
            filterOptions={filterOptions}
            activeFilters={activeFilters}
            onFiltersChange={handleFiltersChange}
            filterSets={filterSets}
            activeFilterSetId={activeFilterSetId}
            onActiveFilterSetIdChange={setActiveFilterSetId}
            onFilterSetsChange={handleFilterSetsChange}
            onAddFilterSet={handleAddFilterSet}
            onRemoveFilterSet={handleRemoveFilterSet}
            onOpenSettings={openWorkspaceSettings}
            projectLoaded={projectStatus?.project_loaded}
            building={building}
            legendActions={historyLegendActions}
            selectedVisualizationTargets={selectedVisualizationTargets}
            onVisualizationTargetsChange={setSelectedVisualizationTargets}
            initialView={initialView}
            filtersEnabled={filtersEnabled}
            onFiltersEnabledChange={setFiltersEnabled}
          />
        ) : !isSendOpen && isSettingsOpen ? (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto', padding: '1.5rem' }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'flex-start',
                gap: '1.5rem',
                width: '100%',
                minWidth: 640,
                boxSizing: 'border-box',
              }}
            >
            <div style={{ flex: '1 1 0', minWidth: 280, display: 'flex', flexDirection: 'column', gap: '1.5rem' }}>
            <div className="glass-card" style={{ padding: '1.5rem', boxSizing: 'border-box' }}>
               <h2 style={{ marginBottom: '1.5rem', fontSize: '1.1rem' }}>App Settings</h2>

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
                Loading Limit
              </h3>
              <div className="input-group">
                <ClearableFieldFrame
                  value={loadLimit === 0 ? '' : String(loadLimit)}
                  onClear={() => setLoadLimit(0)}
                >
                  <input
                    type="number"
                    step="1000"
                    className="glass-input"
                    style={{ width: '100%', padding: '0.75rem', paddingRight: FIELD_CLEAR_PAD_RIGHT, fontSize: '0.85rem', boxSizing: 'border-box' }}
                    value={loadLimit || ''}
                    onChange={e => setLoadLimit(e.target.value === '' ? 0 : Number(e.target.value))}
                  />
                </ClearableFieldFrame>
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

            <div className="glass-card" style={{ padding: '1.5rem', boxSizing: 'border-box' }}>
              <h2 style={{ marginBottom: '1.5rem', fontSize: '1.1rem' }}>Server Configuration</h2>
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
            </div>
            <div className="glass-card" style={{ flex: '1 1 0', minWidth: 320, padding: '1.5rem', boxSizing: 'border-box' }}>
              <DatabaseOverlay />
            </div>
            </div>
          </div>
        ) : !isSendOpen && isBuildingOpen && statusDevice ? (
          <LatestTelegram>{latestTelegram => (
            <DeviceStatusOverlay
              device={statusDevice}
              latestTelegram={latestTelegram}
              onClose={() => setStatusDevice(null)}
              onLastSeen={handleQuickLastSeen}
            />
          )}</LatestTelegram>
        ) : !isSendOpen && isBuildingOpen ? (
          <LatestTelegram>{latestTelegram => (
            <BuildingOverlay
              onFilterDevice={(pa, exclusive = true) => writeNamedFilter(
                BUILDING_STRUCTURE_FILTER_SET_NAME, 'sources', [pa], exclusive ? 'exclusive' : 'collect',
              )}
              onFilterDevices={(pas, exclusive = true) => writeNamedFilter(
                BUILDING_STRUCTURE_FILTER_SET_NAME, 'sources', pas, exclusive ? 'exclusive' : 'collect',
              )}
              onFilterGAs={(addresses, exclusive = true) => writeNamedFilter(
                BUILDING_STRUCTURE_FILTER_SET_NAME, 'targets', addresses, exclusive ? 'exclusive' : 'collect',
              )}
              onLastSeen={handleQuickLastSeen}
              onVisualizeGAs={handleVisualizeGAs}
              onDeviceStatus={setStatusDevice}
              onGotoTelegram={handleGotoTelegram}
              writeEnabled={writeEnabled}
              sendPanelAddresses={sendPanelAddresses}
              activeSendJobAddresses={activeSendJobAddresses}
              latestTelegram={latestTelegram}
              searchQuery={buildingSearch}
              onSearchQueryChange={setBuildingSearch}
            />
          )}</LatestTelegram>
        ) : !isSendOpen && isStatisticsOpen ? (
          <StatisticsOverlay
            filterOptions={filterOptions}
            searchQuery={statsSearch}
            onSearchQueryChange={setStatsSearch}
          />
        ) : !isSendOpen ? (
          <SendGaCtrlProvider onCtrlSend={handleCtrlSend}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            {/* Send dock, then filter + table + focus. Popover drag bound. */}
            <div
              data-tt-workspace=""
              data-send-dock-open={sendDockOpen && writeEnabled ? 'true' : 'false'}
              style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}
            >
              {/* Full width of the monitor header band (filter + list + focus). */}
              <SendDock open={sendDockOpen && writeEnabled} setSlot={setMonitorSendEl} />
              <div data-tt-monitor-row="" style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', position: 'relative' }}>

              {/* Chevron / master Power / "Filter": fixed metrics open and closed so
                  Power and title never shift. Matches FilterPanel header (0.75rem / 18px);
                  "Filter" uses FILTER_SET_NAME_TEXT_INSET so glyphs line up with set names. */}
              {isMonitorOpen && (
                <div style={{
                  position: 'absolute', top: 0, left: 0, height: PANE_HEADER_H, zIndex: 2,
                  padding: '0 0.75rem',
                  boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  pointerEvents: 'none',
                }}>
                  <div style={{
                    width: 18,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'auto',
                  }}>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setIsFilterOpen(open => !open)}
                      title="Toggle filter panel"
                      aria-label="Toggle filter panel"
                      style={{ color: 'var(--accent-primary)' }}
                    >
                      <ChevronRight
                        size={18}
                        style={{ transform: isFilterOpen ? 'scaleX(-1)' : undefined }}
                      />
                    </button>
                  </div>
                  <FilterMasterToggle
                    filtersEnabled={filtersEnabled}
                    onClick={e => filterPanelRef.current?.toggleMaster(e)}
                    title={
                      filtersEnabled
                        ? 'Disable all filters (keeps filter sets)'
                        : 'Enable all filters'
                    }
                    ariaLabel={filtersEnabled ? 'Disable all filters (keeps them)' : 'Enable all filters'}
                    style={{ pointerEvents: 'auto' }}
                  />
                  {isFilterOpen && (
                    <span className="tt-header-text" style={{ paddingLeft: FILTER_SET_NAME_TEXT_INSET }}>
                      Filter
                    </span>
                  )}
                </div>
              )}

              {/* Buffer status pill: same header band as Filter, centered across
                  the full content row (filter + table), not only the table strip. */}
              {isMonitorOpen && (
                <div
                  data-tt-header-buffer=""
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    right: 0,
                    height: PANE_HEADER_H,
                    zIndex: 1,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    pointerEvents: 'none',
                  }}
                >
                  <div style={{ pointerEvents: 'auto', maxWidth: '100%' }}>
                    {bufferStatusPill}
                  </div>
                </div>
              )}

              {/* The chevron stays fixed at the right while the pane opens or closes.
                  Closed: same right inset as Write to bus (0.85rem), chevron on the icon rail,
                  and an inert gray search mark (same slot as the filter Power button) to its
                  left. Open: FocusPanel header padding (0.75rem); the pane's own header shows
                  "Focus" ahead of the Sources/Targets tabs. */}
              {isMonitorOpen && (
                <div style={{
                  position: 'absolute', top: 0, right: 0, height: PANE_HEADER_H, zIndex: 2,
                  padding: isFocusOpen ? '0 0.75rem' : '0 0.85rem 0 0',
                  boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  pointerEvents: 'none',
                }}>
                  {!isFocusOpen && (
                    <span
                      aria-hidden
                      style={{
                        width: FILTER_ENABLE_CONTROL_PX,
                        height: FILTER_ENABLE_CONTROL_PX,
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        boxSizing: 'border-box',
                        borderRadius: '999px',
                        border: '1px solid var(--border-hover)',
                        color: 'var(--text-dim)',
                        pointerEvents: 'none',
                      }}
                    >
                      <Search size={13} strokeWidth={2.5} />
                    </span>
                  )}
                  <div style={{
                    width: isFocusOpen ? undefined : TABLE_ICON_RAIL_WIDTH,
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: isFocusOpen ? undefined : 'center',
                    pointerEvents: 'auto',
                  }}>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setIsFocusOpen(open => !open)}
                      title="Toggle focus panel"
                      aria-label="Toggle focus panel"
                      style={{
                        color: (focusGas.length > 0 || focusDevices.length > 0)
                          ? 'var(--accent-primary)'
                          : 'var(--text-dim)',
                      }}
                    >
                      <ChevronLeft
                        size={18}
                        style={{ transform: isFocusOpen ? 'scaleX(-1)' : undefined }}
                      />
                    </button>
                  </div>
                </div>
              )}

              {/* Filter panel (slide-in). The list consumes the filter; the pane
                  stays open on Visualization and Last Seen so the header matches. */}
              <ResizablePane
                open={showFilterPane}
                prefKey="filter-pane-width"
                seamTop={filterPaneSeamTop}
                seamColor={seamColor}
              >
                  <FilterPanel
                    ref={filterPanelRef}
                    active={showFilterPane}
                    options={filterOptions}
                    activeFilters={activeFilters}
                    onFiltersChange={handleFiltersChange}
                    filterSets={filterSets}
                    activeFilterSetId={activeFilterSetId}
                    onActiveFilterSetIdChange={setActiveFilterSetId}
                    onFilterSetsChange={handleFilterSetsChange}
                    onAddFilterSet={handleAddFilterSet}
                    onRemoveFilterSet={handleRemoveFilterSet}
                    counts={filterPaneBuffer.counts}
                    telegrams={filterPaneBuffer.telegrams}
                    focusGas={focusGas}
                    focusDevices={focusDevices}
                    onFocusChange={handleLeafFocusChange}
                    focusFilterGas={focusFilterGas}
                    focusFilterDevices={focusFilterDevices}
                    onFocusFilterChange={handleLeafFocusFilterChange}
                    onFocusFilterNavigate={navigateFocusFilter}
                    visualizedGas={selectedVisualizationTargets}
                    visualizedDevices={visualizedDevices}
                    onVisualizedChange={handleLeafVisualizedChange}
                    lastSeenGas={focusLastSeenGas}
                    lastSeenDevices={focusLastSeenDevices}
                    onLastSeenChange={handleLeafLastSeenChange}
                    onNavigateFocus={navigateFocus}
                    onNavigateVisualizer={navigateToVisualizer}
                    onNavigateLastSeen={navigateLastSeen}
                    projectLoaded={projectStatus?.project_loaded}
                    building={building}
                    onUploadProject={openSettings}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    sendPanelAddresses={sendPanelAddresses}
                    activeSendJobAddresses={activeSendJobAddresses}
                    onGotoTelegram={handleGotoTelegram}
                    filtersEnabled={filtersEnabled}
                    contextPossible={contextPossibleIfFiltersOn}
                    onFiltersEnabledChange={setFiltersEnabled}
                    omitHeaderTitle
                  />
              </ResizablePane>

              {/* Content body */}
              <HeaderActionsSlotContext.Provider value={headerActionsEl}>
              <div style={{ flex: 1, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                {isVisualizerOpen || isLastSeenOpen ? (
                  <div style={{
                    flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column',
                    paddingLeft: isFilterOpen ? 0 : '0.85rem',
                    paddingRight: isFocusOpen ? 0 : '0.85rem',
                    boxSizing: 'border-box',
                  }}>
                    <div style={{
                      flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column',
                      position: 'relative',
                    }}>
                    {!isFilterOpen && (
                      <div
                        aria-hidden
                        data-pane-seam=""
                        data-filter-status-seam=""
                        style={{
                          position: 'absolute',
                          left: 0,
                          top: filterPaneSeamTop,
                          bottom: 0,
                          width: 1,
                          background: seamColor,
                          transition: 'top 0.15s, background-color 0.15s',
                          pointerEvents: 'none',
                          zIndex: 1,
                        }}
                      />
                    )}
                    <div
                      data-tt-header=""
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: '0.5rem',
                        height: PANE_HEADER_H,
                        padding: 0,
                        flexShrink: 0,
                        minWidth: 0,
                        width: '100%',
                        boxSizing: 'border-box',
                        borderBottom: '1px solid var(--border-color)',
                      }}
                    >
                      <div
                        data-tt-header-leading=""
                        style={{
                          flex: '1 1 0',
                          minWidth: 'min-content',
                          alignSelf: 'stretch',
                          display: 'flex',
                          alignItems: 'flex-end',
                          justifyContent: 'flex-start',
                          gap: '0.5rem',
                          boxSizing: 'border-box',
                        }}
                      >
                        {listHeaderLeading}
                      </div>
                      <div
                        data-tt-header-trailing=""
                        style={{
                          flex: '1 1 0',
                          minWidth: 'min-content',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'flex-end',
                          gap: '0.5rem',
                          boxSizing: 'border-box',
                        }}
                      >
                        {listHeaderTrailing}
                      </div>
                    </div>
                    <div style={{ flex: 1, minHeight: 0, minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
                {isVisualizerOpen ? (
                  <Visualizer
                    // SP match set only: chart series are GAs that pass the
                    // side-panel filter (visualize toggles ∩ SP targets).
                    telegrams={visuTelegrams}
                    selectedTargets={plottedTargets}
                    zoomRange={zoomRange}
                    onZoomRangeChange={setZoomRange}
                    onTimeClick={handleChartTimeClick}
                    onGotoTelegram={handleGotoTelegram}
                    following={pauseMode === 'playing'}
                    onPauseFollow={pauseFollow}
                    legendActions={legendActions}
                    markedKeys={markedTelegramKeys}
                    markColorIndices={markColorIndices}
                    selectedKeys={mouseSelectedTelegramKeys}
                    lastSelectedKey={lastSelectedTelegramKey}
                    contextKeys={contextTelegramKeys}
                    isManualPause={pauseMode === 'manual'}
                    onCatchUp={catchUpVisualization}
                    pausedTelegrams={pausedTelegrams}
                    filterOptions={filterOptions}
                    building={building}
                  />
                ) : (
                  <LatestTelegram>{latestTelegram => (
                  <LastSeenOverlay
                    filterOptions={filterOptions}
                    initialAddresses={lastSeenFilteredAddresses}
                    initialMode={lastSeenMode}
                    writeEnabled={serverConfig?.status?.write_enabled}
                    sendPanelAddresses={sendPanelAddresses}
                    activeSendJobAddresses={activeSendJobAddresses}
                    latestTelegram={latestTelegram}
                    limit={lastSeenLimit}
                    onLimitChange={setLastSeenLimit}
                    autoRefresh={lastSeenLive}
                    onAutoRefreshChange={setLastSeenLive}
                    onSelectionChange={(mode, addresses) => handleLeafLastSeenChange(addresses, mode)}
                    onFilterDevice={(pa, exclusive = true) => writeNamedFilter(
                      LAST_SEEN_FILTER_SET_NAME, 'sources', [pa], exclusive ? 'exclusive' : 'collect',
                    )}
                    onFilterGAs={(addresses, exclusive = true) => writeNamedFilter(
                      LAST_SEEN_FILTER_SET_NAME, 'targets', addresses, exclusive ? 'exclusive' : 'collect',
                    )}
                    onVisualizeGAs={handleVisualizeGAs}
                    onGotoTelegram={handleGotoTelegram}
                  />
                  )}</LatestTelegram>
                )}
                    </div>
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      flex: 1,
                      minHeight: 0,
                      display: 'flex',
                      flexDirection: 'column',
                      /* Match Write to bus left/right pad when side panes are collapsed. */
                      paddingLeft: isFilterOpen ? 0 : '0.85rem',
                      paddingRight: isFocusOpen ? 0 : '0.85rem',
                      boxSizing: 'border-box',
                    }}
                  >
                    <div style={{
                      flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
                      position: 'relative',
                    }}>
                    {!isFilterOpen && (
                      <div
                        aria-hidden
                        data-pane-seam=""
                        data-filter-status-seam=""
                        style={{
                          position: 'absolute',
                          left: 0,
                          top: filterPaneSeamTop,
                          bottom: 0,
                          width: 1,
                          background: seamColor,
                          transition: 'top 0.15s, background-color 0.15s',
                          pointerEvents: 'none',
                          zIndex: 1,
                        }}
                      />
                    )}
                    {!isFocusOpen && (
                      <div
                        aria-hidden
                        data-pane-seam=""
                        style={{
                          position: 'absolute',
                          right: 0,
                          top: PANE_HEADER_H,
                          bottom: 0,
                          width: 1,
                          background: 'var(--border-color)',
                          pointerEvents: 'none',
                          zIndex: 1,
                        }}
                      />
                    )}
                    <TelegramTable
                    headerLeading={listHeaderLeading}
                    headerTrailing={listHeaderTrailing}
                    telegrams={filteredLiveTelegrams}
                    readPhaseTelegrams={ingestedTelegrams}
                    pausedTelegrams={pausedTelegrams}
                    filtersEnabled={filtersEnabled}
                    visibleColumns={visibleColumns}
                    onToggleColumn={toggleColumn}
                    sortConfig={sortConfig}
                    onSort={handleSort}
                    activeFilters={activeFilters}
                    filterIconFilters={telegramListFilterIcons}
                    onQuickFilter={handleQuickFilter}
                    onQuickVisualize={handleQuickVisualize}
                    onQuickLastSeen={handleQuickLastSeen}
                    onRowFocus={handleRowFocus}
                    onRowFocusFilter={handleRowFocusFilter}
                    focusedSources={focusDevices}
                    focusedTargets={focusGas}
                    visualizedSources={visualizedDevices}
                    visualizedTargets={selectedVisualizationTargets}
                    lastSeenAddresses={lastSeenAddresses}
                    lastSeenMode={lastSeenMode}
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
                    listFollow={listFollow}
                    onListFollowChange={handleListFollowChange}
                    isPaused={isPaused}
                    isManualPause={pauseMode === 'manual'}
                    pausedCount={pausedCount}
                    onPauseFlush={flushPauseBuffer}
                    onPauseReveal={revealPauseBuffer}
                    onJumpToLive={jumpToLiveResume}
                    listAnchorKey={listAnchorKey}
                    listAnchorOffset={listAnchorOffset}
                    onListAnchorKeyChange={handleListAnchorKeyChange}
                    markedKeys={markedTelegramKeys}
                    onMarkedKeysChange={setMarkedTelegramKeys}
                    mouseSelectedKeys={mouseSelectedTelegramKeys}
                    onMouseSelectedKeysChange={setMouseSelectedTelegramKeys}
                    lastSelectedKey={lastSelectedTelegramKey}
                    onLastSelectedKeyChange={setLastSelectedTelegramKey}
                    flaggedBeforeKeys={flaggedBeforeKeys}
                    onFlaggedBeforeKeysChange={setFlaggedBeforeKeys}
                    flaggedAfterKeys={flaggedAfterKeys}
                    onFlaggedAfterKeysChange={setFlaggedAfterKeys}
                    contextForAllMatches={contextForAllMatches}
                    onContextForAllMatchesChange={setContextForAllMatches}
                    markColorIndices={markColorIndices}
                    onMarkColorIndicesChange={setMarkColorIndices}
                    projectTargets={filterOptions.targets}
                    projectSources={filterOptions.sources}
                    projectLoaded={projectStatus?.project_loaded === true}
                    onFocusCategorySelect={handleFocusCategorySelect}
                    focusSourceAddresses={focusFilterDevices}
                    focusTargetAddresses={focusFilterGas}
                    onFocusSourceAddressesChange={setFocusFilterDevices}
                    onFocusTargetAddressesChange={setFocusFilterGas}
                    sourceFocusOn={sourceFocusOn}
                    onSourceFocusOnChange={setSourceFocusOn}
                    targetFocusOn={targetFocusOn}
                    onTargetFocusOnChange={setTargetFocusOn}
                    contextKeys={contextTelegramKeys}
                    displayKey={visibleOpts}
                    infoBarOpen={infoBarOpen}
                    onInfoBarOpenChange={setInfoBarOpen}
                    gotoRequest={listGoto}
                    onGotoMark={markGoto}
                    onFilterStatusSeamTopChange={setListFilterSeamTop}
                  />
                    </div>
                  </div>
                )}
              </div>
              </HeaderActionsSlotContext.Provider>

              <ResizablePane open={showFocusPane} prefKey="focus-pane-width" edge="start">
                <FocusPanel
                  active={showFocusPane}
                  omitHeaderChevron
                  focusTab={focusTab}
                  onFocusTabChange={setFocusTab}
                  targets={filterOptions.targets}
                  sources={filterOptions.sources}
                  telegrams={focusTelegrams}
                  projectLoaded={projectLoadedFlag}
                  focusGas={focusGas}
                  onFocusGasChange={setFocusGas}
                  focusDevices={focusDevices}
                  onFocusDevicesChange={setFocusDevices}
                  focusFilterGas={focusFilterGas}
                  onFocusFilterGasChange={setFocusFilterGas}
                  focusFilterDevices={focusFilterDevices}
                  onFocusFilterDevicesChange={setFocusFilterDevices}
                  sourceFocusOn={sourceFocusOn}
                  targetFocusOn={targetFocusOn}
                  focusGaSearch={focusGaSearch}
                  onFocusGaSearchChange={setFocusGaSearch}
                  focusDeviceSearch={focusDeviceSearch}
                  onFocusDeviceSearchChange={setFocusDeviceSearch}
                  focusGaVerdichten={focusGaVerdichten}
                  onFocusGaVerdichtenChange={setFocusGaVerdichten}
                  focusDeviceVerdichten={focusDeviceVerdichten}
                  onFocusDeviceVerdichtenChange={setFocusDeviceVerdichten}
                  focusGaCompact={focusGaCompact}
                  onFocusGaCompactChange={setFocusGaCompact}
                  focusDeviceCompact={focusDeviceCompact}
                  onFocusDeviceCompactChange={setFocusDeviceCompact}
                  counts={optionCounts}
                  writeEnabled={serverConfig?.status?.write_enabled}
                  sendPanelAddresses={sendPanelAddresses}
                  activeSendJobAddresses={activeSendJobAddresses}
                  lastSeenGas={focusLastSeenGas}
                  lastSeenDevices={focusLastSeenDevices}
                  onLastSeenGasChange={handleLastSeenGasChange}
                  onLastSeenDevicesChange={handleLastSeenDevicesChange}
                  visualizedGas={selectedVisualizationTargets}
                  onVisualizedGasChange={setSelectedVisualizationTargets}
                  visualizedDevices={visualizedDevices}
                  onVisualizedDevicesChange={setVisualizedDevices}
                  onNavigateList={navigateToList}
                  onFocusFilterNavigate={(armed) => {
                    navigateToList();
                    if (!armed) return;
                    if (focusTab === 'pa') setSourceFocusOn(true);
                    else setTargetFocusOn(true);
                  }}
                  onNavigateVisualizer={navigateToVisualizer}
                  onNavigateLastSeen={navigateToLastSeen}
                  onNavigateFocus={openFocusPane}
                />
              </ResizablePane>
              </div>
            </div>
          </div>
          </SendGaCtrlProvider>
        ) : null}
        </WorkspaceControl>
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
        /* Flipped ear, same size as the panel tabs. Hangs from the top of the
           header, set apart from them, so the opening reads as upward. */
        .tt-send-dock {
          align-self: flex-start;
          position: relative;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          height: 28px;
          margin: 0 0.35rem 0 0;
          padding: 0 0.85rem;
          border: 1px solid var(--border-color);
          border-top: none;
          border-radius: 0 0 7px 7px;
          background:
            linear-gradient(
              color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%),
              color-mix(in srgb, var(--bg-dark) 88%, var(--text-main) 12%)
            ),
            var(--bg-dark);
          color: var(--text-dim);
          cursor: pointer;
          flex-shrink: 0;
          z-index: 2;
        }
        .tt-send-dock:hover { color: var(--text-main); }
        /* Closed ear: workspace tabs cover the first pixel. The next pixel
           is the header surface, so the top edge matches the dark background. */
        .tt-send-dock:not([aria-expanded="true"])::before {
          content: '';
          position: absolute;
          left: -1px;
          right: -1px;
          top: 0;
          height: 2px;
          pointer-events: none;
          background:
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
        }
        .tt-send-dock[aria-expanded="true"] {
          color: var(--accent-primary);
          /* Same fill as .wtb-panel-host. The ear paints over the row's top
             line, so that edge does not cut across the tab. */
          background:
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          border-top-color: transparent;
        }
        [data-tt-workspace][data-send-dock-open="true"] [data-tt-monitor-row] {
          box-shadow: inset 0 1px 0 var(--border-color);
        }
        .tt-panel-tabs {
          display: flex;
          align-items: flex-end;
          flex-shrink: 0;
          height: 100%;
        }
        .tt-panel-tab {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          height: 28px;
          margin: 0 0 -1px;
          padding: 0 0.85rem;
          border: 1px solid var(--border-color);
          border-bottom-color: transparent;
          border-radius: 7px 7px 0 0;
          background:
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          color: var(--text-dim);
          cursor: pointer;
          z-index: var(--tt-tab-z, 0);
        }
        .tt-panel-tab + .tt-panel-tab { margin-left: -0.35rem; }
        .tt-panel-tab:hover { color: var(--text-main); }
        .tt-panel-tab[aria-selected="true"] {
          z-index: 3;
          color: var(--accent-primary);
          /* Opaque equivalent of the column header / QI bar surface: --bg-tag
             on the glass panel. --bg-panel is listed twice because those bars
             have their own backdrop-filter inside the .glass main, which
             paints the panel tint a second time under them. */
          --tt-tab-surface:
            linear-gradient(var(--bg-tag), var(--bg-tag)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          background: var(--tt-tab-surface);
        }
        .tt-panel-tab[aria-selected="true"]::after {
          content: '';
          position: absolute;
          left: 1px;
          right: 1px;
          bottom: -2px;
          height: 3px;
          background: var(--tt-tab-surface);
        }
        .tt-header-text,
        .tt-header-action {
          font-size: 0.875rem;
          font-weight: 700;
          line-height: 1;
        }
        /* Outer header-group frame: charts use flex gap, not their own bottom margin. */
        .viz-outer-group-body [data-viz-chart] > * {
          margin-bottom: 0 !important;
        }
        .tt-header-actions {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          flex-shrink: 0;
        }
        .tt-header-action {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          height: 24px;
          padding: 0 0.65rem;
          border: 1px solid var(--border-color);
          border-radius: 7px;
          background: transparent;
          color: var(--text-dim);
          white-space: nowrap;
          cursor: pointer;
        }
        .tt-header-action:hover { color: var(--text-main); }
        .tt-header-action[aria-pressed="true"] {
          background: rgba(99,102,241,0.15);
          color: var(--accent-primary);
          border-color: var(--accent-primary);
        }
        /* Quieter viz toggles: smaller type, lighter pressed wash. */
        .tt-header-action.tt-header-action-quiet {
          height: 22px;
          padding: 0 0.45rem;
          font-size: 0.75rem;
          font-weight: 500;
          border-radius: 5px;
        }
        .tt-header-action.tt-header-action-quiet[aria-pressed="true"] {
          background: rgba(99,102,241,0.1);
          color: var(--text-main);
          border-color: var(--border-color);
        }
        .tt-header-action-group {
          display: inline-flex;
          align-items: stretch;
          border: 1px solid var(--border-color);
          border-radius: 5px;
          overflow: hidden;
        }
        .tt-header-action-group .tt-header-action {
          border: none;
          border-radius: 0;
          height: 22px;
        }
        .tt-header-action-group .tt-header-action + .tt-header-action {
          border-left: 1px solid var(--border-color);
        }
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
    </TelegramFeedContext.Provider>
  );
}

export default App;
