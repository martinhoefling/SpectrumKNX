import { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, type Dispatch, type SetStateAction } from 'react';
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
import {
  FIXED_LIST_ID,
  FIXED_VISU_ID,
  addView,
  canDeleteView,
  defaultVisibleColumns,
  deleteView,
  findView,
  renameView,
  reorderExtraView,
  setActiveTarget,
  type ListViewState,
  type MonitorCatalog,
  type MonitorViewType,
  type QuickFilterViewState,
  type ReorderSide,
  type VisuViewState,
} from './utils/monitorViews';
import {
  HISTORY_LIST_ID,
  copyListColumnPrefs,
  listPrefKey,
  readListColumnConfig,
  writeListColumnConfig,
} from './utils/listColumnPrefs';
import type { ListColumnConfig } from './utils/monitorViews';
import {
  initMonitorCatalog,
  patchListView,
  patchVisuView,
  readHistoryVisibleColumns,
  setTargetAddresses,
  targetAddressLists,
} from './utils/monitorCatalogState';
import type { QuickPatterns, QuickFilterColumnEnabled } from './utils/quickFilter';
import { MonitorTargetNameContext } from './components/monitorTargetContext';
import { DeviceStatusOverlay } from './components/DeviceStatusOverlay';
import { TelegramTable, type SortConfig, type SortKey, type ListGotoRequest } from './components/TelegramTable';
import { ViewDeleteButton } from './components/ViewDeleteButton';
import { anchorKey } from './utils/anchorKey';
import {
  addAndActivateView,
  flushLeavingListAnchor,
  gotoListViewId,
  initialListAnchorKey,
  listAnchorOfView,
  switchActiveView,
} from './utils/viewSwitch';
import { PERSIST_DEBOUNCE_MS } from './utils/persistDebounce';
import {
  EMPTY_LIST_SELECTION_MAP,
  LIST_SELECTION_ACCESSORS,
  dropListSelection,
  listSelectionOf,
  patchListSelection,
  type ListSelectionMap,
  type ListSelectionState,
} from './utils/listSelectionState';
import { findPreviousVisibleVisualizationTelegrams } from './utils/visualizationNavigation';
import { resolvePlottedTargets } from './utils/plottedTargets';
import { applyGotoMark, type MarkColorIndexMap } from './utils/markColors';
import { readSortConfigPref, writeSortConfigPref, toggleSortLevel } from './utils/sortConfig';
import { createEdgeFilterCache, deriveLiveTelegramView, filterWithEdgeCache, type LiveTelegramView } from './utils/liveTelegramView';
import { countArrivalsSince, createArrivalWindow, lastArrival, pushArrival } from './utils/arrivalWindow';
import { filtersVisibleRows } from './utils/selectVisibleTelegrams';
import { markReasonsForList } from './utils/markReasons';
import { applyToggleMany, flashLoss, lossGesture, soloExclusiveTurnOn, type ToggleGesture } from './utils/toggleClick';
import { Play, Pause, Download, Trash2, ChevronLeft, ChevronRight, AlertTriangle, Sun, Moon, Monitor, Sparkles, Search, Send } from 'lucide-react';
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
  pauseModeOnListArrival,
  pauseModeForToggle,
  cachePausedForMode,
} from './utils/bufferPauseMode';
import { rangeToMs } from './utils/historyLoad';
import { HistorySearch } from './components/HistorySearch';
import { Visualizer } from './components/Visualizer';
import { FilterPanel, FilterMasterToggle, FILTER_ENABLE_CONTROL_PX, FILTER_SET_NAME_TEXT_INSET, type FilterPanelHandle } from './components/FilterPanel';
import { FocusPanel } from './components/FocusPanel';
import { MonitorEars } from './components/MonitorEars';
import { ResizablePane, PANE_HEADER_H, PANE_SEAM_Z, filterPaneSeamColor } from './components/ResizablePane';
import {
  measureMountedHeaderFloorPx,
} from './utils/monitorCenterMinWidth';
import {
  resizeMonitorRow,
  type MonitorRowLayout,
} from './utils/monitorRowLayout';
import { isPaneDragging, onPaneDragEnd } from './utils/paneDragLock';
import { bufferPillShouldElevate } from './utils/earStripOverflow';
import {
  DEFAULT_PANE_WIDTH_PX,
  MAX_PANE_WIDTH,
  MIN_PANE_WIDTH,
  clampPaneWidth,
} from './utils/paneWidth';
import {
  panesToAutoClose,
  workspaceBrandSlotMinPx,
  workspaceChromeMinWidthPx,
  workspaceContentMinWidthPx,
} from './utils/workspaceChromeMinWidth';
import { HeaderActionsSlotContext } from './components/HeaderActionsSlot';
import { TABLE_ICON_RAIL_WIDTH } from './components/TelegramTable';
import { ProjectUploadWizard } from './components/ProjectUploadWizard';
import { KeysUploadWizard } from './components/KeysUploadWizard';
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

// ── Working-context accessors ──────────────────────────────────────────────
// The catalog owns every per-view value; App reads the shown list / visu and
// writes it back through these (value reader + immutable patcher per field).
interface ViewAccessor<S, T> {
  get: (s: S) => T;
  set: (s: S, v: T) => S;
}
const listField = <T,>(
  get: (l: ListViewState) => T,
  set: (l: ListViewState, v: T) => ListViewState,
): ViewAccessor<ListViewState, T> => ({ get, set });
const quickField = <K extends keyof QuickFilterViewState>(key: K): ViewAccessor<ListViewState, QuickFilterViewState[K]> => ({
  get: l => l.quickFilter[key],
  set: (l, v) => (Object.is(l.quickFilter[key], v) ? l : { ...l, quickFilter: { ...l.quickFilter, [key]: v } }),
});
const boolListField = (prop: 'listFollow' | 'sourceFocusOn' | 'targetFocusOn'): ViewAccessor<ListViewState, boolean> => listField(
  l => l[prop],
  (l, v) => (l[prop] === v ? l : { ...l, [prop]: v }),
);
const arrayListField = (prop: 'focusFilterGas' | 'focusFilterDevices'): ViewAccessor<ListViewState, string[]> => listField(
  l => l[prop],
  (l, v) => (l[prop] === v ? l : { ...l, [prop]: v }),
);
const LIST_ACCESSORS = {
  quickOpen: quickField('open'),
  quickEnabled: quickField('enabled'),
  quickPatterns: quickField('patterns') as unknown as ViewAccessor<ListViewState, QuickPatterns>,
  quickColumnEnabled: quickField('columnEnabled') as unknown as ViewAccessor<ListViewState, QuickFilterColumnEnabled>,
  follow: boolListField('listFollow'),
  focusFilterGas: arrayListField('focusFilterGas'),
  focusFilterDevices: arrayListField('focusFilterDevices'),
  sourceFocusOn: boolListField('sourceFocusOn'),
  targetFocusOn: boolListField('targetFocusOn'),
  sort: {
    get: (l: ListViewState) => l.sort ?? readSortConfigPref(),
    set: (l: ListViewState, sort: SortConfig) => (l.sort === sort ? l : { ...l, sort }),
  } satisfies ViewAccessor<ListViewState, SortConfig>,
};
const visuField = <K extends keyof VisuViewState>(key: K): ViewAccessor<VisuViewState, VisuViewState[K]> => ({
  get: v => v[key],
  set: (v, x) => (Object.is(v[key], x) ? v : { ...v, [key]: x }),
});
const VISU_ACCESSORS = {
  plot: visuField('plot'),
  visualizedDevices: visuField('visualizedDevices'),
  zoom: visuField('zoomRange'),
};

function useViewSetter<S, T>(
  patch: (id: string, fn: (s: S) => S) => void,
  id: string,
  acc: ViewAccessor<S, T>,
): Dispatch<SetStateAction<T>> {
  return useCallback((value: SetStateAction<T>) => {
    patch(id, s => {
      const prev = acc.get(s);
      const next = typeof value === 'function' ? (value as (p: T) => T)(prev) : value;
      return Object.is(prev, next) ? s : acc.set(s, next);
    });
  }, [patch, id, acc]);
}
const useListSetter = <T,>(
  patch: (id: string, fn: (l: ListViewState) => ListViewState) => void,
  id: string,
  acc: ViewAccessor<ListViewState, T>,
) => useViewSetter(patch, id, acc);
const useVisuSetter = <T,>(
  patch: (id: string, fn: (v: VisuViewState) => VisuViewState) => void,
  id: string,
  acc: ViewAccessor<VisuViewState, T>,
) => useViewSetter(patch, id, acc);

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
  // Multi-view monitor catalog: the fixed list / visualization, the protected
  // "Last Seen Values" list and any added ears. It owns the per-list working
  // state (quick filter, Focus-Filter, follow, columns) and per-visu state
  // (plot, zoom); the list / visu being shown is the "context" those App-level
  // values below read and write (the fixed list when a visualization is shown).
  const [catalog, setCatalog] = useState<MonitorCatalog>(() => initMonitorCatalog({
    catalog: initialUiState.monitorCatalog,
    workspace: initialWorkspace,
    sharedPlot: initialView?.plot ?? null,
    shared: initialView != null,
    embedded: isEmbedded(),
  }));
  const catalogRef = useRef(catalog);
  useEffect(() => { catalogRef.current = catalog; });
  const activeView = findView(catalog, catalog.activeViewId) ?? findView(catalog, FIXED_LIST_ID)!;
  const isVisualizerOpen = activeView.type === 'visualizer';
  const listCtxId = activeView.type === 'list' ? activeView.id : FIXED_LIST_ID;
  const listCtx = findView(catalog, listCtxId)!.list!;
  const visuCtxId = isVisualizerOpen ? activeView.id : FIXED_VISU_ID;
  const visuCtx = findView(catalog, visuCtxId)!.visu!;
  const fixedVisu = findView(catalog, FIXED_VISU_ID)!.visu!;
  const targetView = findView(catalog, catalog.activeTargetId);
  const targetName = targetView?.name ?? 'Target';
  const targetLists = targetAddressLists(catalog);
  const patchList = useCallback(
    (id: string, fn: (l: ListViewState) => ListViewState) => setCatalog(c => patchListView(c, id, fn)),
    [],
  );
  const patchVisu = useCallback(
    (id: string, fn: (v: VisuViewState) => VisuViewState) => setCatalog(c => patchVisuView(c, id, fn)),
    [],
  );
  const quickFilterOpen = listCtx.quickFilter.open;
  const quickFilterEnabled = listCtx.quickFilter.enabled;
  const quickPatterns = listCtx.quickFilter.patterns as QuickPatterns;
  const quickColumnEnabled = listCtx.quickFilter.columnEnabled as QuickFilterColumnEnabled;
  const listFollow = listCtx.listFollow;
  const setQuickFilterOpen = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickOpen);
  const setQuickFilterEnabled = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickEnabled);
  const setQuickPatterns = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickPatterns);
  const setQuickColumnEnabled = useListSetter(patchList, listCtxId, LIST_ACCESSORS.quickColumnEnabled);
  const setListFollow = useListSetter(patchList, listCtxId, LIST_ACCESSORS.follow);
  // Where the list anchors when it mounts, and what is saved with the session.
  // The list reports its anchor row with every scroll step; nothing on screen
  // depends on it, so the report waits here until the scrolling has stopped
  // instead of rendering the app once per step.
  // `listAnchorOffset` is session-only (not uiState): pixel offset within the
  // viewport is fragile across reload/layout, but must survive panel unmount
  // so the same telegram excerpt comes back.
  // Seeded from the list that is shown (the catalog's anchor for the active
  // list), not from the fixed-list mirror in the top-level UI state fields.
  const [initialListAnchor] = useState(() => initialListAnchorKey(catalog));
  const [listAnchorKey, setListAnchorKey] = useState<string | null>(initialListAnchor);
  const [listAnchorOffset, setListAnchorOffset] = useState(0);
  const listAnchorReportRef = useRef<{ key: string | null; offset: number; timer: number }>({
    key: initialListAnchor,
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
  const zoomRange = visuCtx.zoomRange;
  const setZoomRange = useVisuSetter(patchVisu, visuCtxId, VISU_ACCESSORS.zoom);
  const [statsSearch, setStatsSearch] = useState(initialUiState.statsSearch);
  const [buildingSearch, setBuildingSearch] = useState(initialUiState.buildingSearch);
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
  const focusFilterGas = listCtx.focusFilterGas;
  const focusFilterDevices = listCtx.focusFilterDevices;
  const sourceFocusOn = listCtx.sourceFocusOn;
  const targetFocusOn = listCtx.targetFocusOn;
  // Removing the last Focus filter address turns that column's power off
  // (`patchListView` normalizes it); the first address does not arm it.
  const setFocusFilterGas = useListSetter(patchList, listCtxId, LIST_ACCESSORS.focusFilterGas);
  const setFocusFilterDevices = useListSetter(patchList, listCtxId, LIST_ACCESSORS.focusFilterDevices);
  const setSourceFocusOn = useListSetter(patchList, listCtxId, LIST_ACCESSORS.sourceFocusOn);
  const setTargetFocusOn = useListSetter(patchList, listCtxId, LIST_ACCESSORS.targetFocusOn);
  // The Focus pane's Focus-Filter toggles always belong to the fixed list, even
  // while an additional list is shown (M3). Additional lists get Focus-Filter
  // changes from their own row controls or from the active-target routing.
  const fixedList = findView(catalog, FIXED_LIST_ID)!.list!;
  const setFixedFocusFilterGas = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.focusFilterGas);
  const setFixedFocusFilterDevices = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.focusFilterDevices);
  const setFixedSourceFocusOn = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.sourceFocusOn);
  const setFixedTargetFocusOn = useListSetter(patchList, FIXED_LIST_ID, LIST_ACCESSORS.targetFocusOn);
  const [focusGaSearch, setFocusGaSearch] = useState(initialUiState.focusGaSearch);
  const [focusDeviceSearch, setFocusDeviceSearch] = useState(initialUiState.focusDeviceSearch);
  const [focusGaCompact, setFocusGaCompact] = useState(initialUiState.focusGaCompact);
  const [focusDeviceCompact, setFocusDeviceCompact] = useState(initialUiState.focusDeviceCompact);
  const [focusGaVerdichten, setFocusGaVerdichten] = useState(initialUiState.focusGaVerdichten);
  const [focusDeviceVerdichten, setFocusDeviceVerdichten] = useState(initialUiState.focusDeviceVerdichten);
  const fixedTab = workspaceSel.kind === 'fixed' ? workspaceSel.id : null;
  const isMonitorOpen = workspaceSel.kind === 'monitor';
  const isStatisticsOpen = fixedTab === 'statistics';
  const isBuildingOpen = fixedTab === 'building';
  const isSettingsOpen = fixedTab === 'settings';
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
  // Changing createPortal's container remounts children (React docs) and would
  // wipe in-memory send rows. Keep one stable mount node and reparent it.
  const sendPortalMountRef = useRef<HTMLDivElement | null>(null);
  if (sendPortalMountRef.current == null) {
    const mount = document.createElement('div');
    mount.dataset.sendPortalMount = '';
    mount.style.display = 'flex';
    mount.style.flexDirection = 'column';
    mount.style.flex = '1';
    mount.style.minHeight = '0';
    mount.style.minWidth = '0';
    mount.style.width = '100%';
    mount.style.height = '100%';
    sendPortalMountRef.current = mount;
  }
  const sendHostEl = isSendOpen
    ? workspaceSendEl
    : ((isMonitorOpen && monitorSendEl) || hiddenSendEl);
  useLayoutEffect(() => {
    const mount = sendPortalMountRef.current;
    if (!mount || !sendHostEl) return;
    if (mount.parentElement !== sendHostEl) sendHostEl.appendChild(mount);
  }, [sendHostEl]);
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
  // Column visibility is per list (`list.<id>.visibleColumns`); History has its own.
  const visibleColumns = listCtx.columnConfig.visible;
  const [historyVisibleColumns, setHistoryVisibleColumns] = useState<Record<string, boolean>>(readHistoryVisibleColumns);
  const [rateMode, cycleRateMode] = useRateMode();
  // Restore the browser telegram cache (and fill the gap from the backend) on
  // startup. On by default; when off the view starts empty and shows only live
  // telegrams and manual history loads (#246).
  const [restoreOnStartup, setRestoreOnStartup] = useState(() => getPref('restoreOnStartup') !== 'false');

  const [isHistoryLoaderOpen, setIsHistoryLoaderOpen] = useState(false);
  // The Visualize toggles (rows, Focus, Filter, History legend) are bound to the
  // fixed Visualization; other visualization ears keep their own plot.
  const selectedVisualizationTargets = fixedVisu.plot;
  const setSelectedVisualizationTargets = useVisuSetter(patchVisu, FIXED_VISU_ID, VISU_ACCESSORS.plot);
  /** Devices whose Focus-Sources visualize toggle is on. */
  const visualizedDevices = fixedVisu.visualizedDevices;
  const setVisualizedDevices = useVisuSetter(patchVisu, FIXED_VISU_ID, VISU_ACCESSORS.visualizedDevices);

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
  // Visualization follows the side-panel match set (not QF / Δt).
  const spFilterActive = filtersEnabled && appliedSets.length > 0;
  // The list already steps its own match. These walks exist for the charts and
  // visualization, so a live list with filters on does not scan the buffer too.
  const sideConsumesSpMatch = isVisualizerOpen;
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
  // Explicit GA toggles + GAs of visualized sources of the shown visualization
  // (its own plot); clipped to SP-matched GAs.
  const plottedTargets = useMemo(
    () => resolvePlottedTargets({
      visualizedDevices: visuCtx.visualizedDevices,
      visualizedGas: visuCtx.plot,
      telegrams: visuTelegrams,
      allowedGas: spMatchedAddresses?.targets,
    }),
    [visuCtx.visualizedDevices, visuCtx.plot, visuTelegrams, spMatchedAddresses],
  );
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
    setPref('restoreOnStartup', String(restoreOnStartup));
  }, [loadLimit, restoreOnStartup]);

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
        : activeView.id === FIXED_VISU_ID
          ? 'visualizer'
          : 'none';
  useEffect(() => {
    // A shared viz link owns the URL for this session; don't overwrite it or
    // persist its transient state as the workspace.
    if (initialView) return;
    const workspace: WorkspaceState = {
      tab: activeTab,
      view: workspaceView,
      activeViewId: activeView.id,
      filterOpen: isFilterOpen,
      filters: activeFilters,
      filterSets,
      activeFilterSetId,
      timeDelta,
      plot: selectedVisualizationTargets,
      // Legacy `ls` / `lsm`: migrated into the protected list's Focus-Filter
      // on load, no longer part of the workspace.
      lastSeenAddresses: [],
      lastSeenMode: 'ga',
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
    }, PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [initialView, activeTab, workspaceView, activeView.id, isFilterOpen, activeFilters, filterSets, activeFilterSetId, timeDelta, selectedVisualizationTargets]);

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
        // A view id that is not in this browser's catalog falls back to the list.
        const current = catalogRef.current;
        const id = findView(current, ws.activeViewId) ? ws.activeViewId : FIXED_LIST_ID;
        if (id !== current.activeViewId) {
          // Same anchor hand-over as the ears: the list left keeps its excerpt,
          // the list shown restores its own.
          commitListAnchorReport();
          const anchor = listAnchorReportRef.current.key;
          setCatalog(c => switchActiveView(c, id, anchor));
          if (findView(current, id)?.type === 'list') applyListAnchorKey(listAnchorOfView(current, id));
        }
      }
      if (ws.view !== 'building') setStatusDevice(null);
      setIsFilterOpen(ws.filterOpen);
      setFilterSets(ws.filterSets);
      setActiveFilterSetId(ws.activeFilterSetId);
      setTimeDelta(ws.timeDelta ?? timeDeltaFromFilters(ws.filters));
      setSelectedVisualizationTargets(ws.plot);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [initialView, goMonitor, openWorkspaceSettings, setSelectedVisualizationTargets, commitListAnchorReport, applyListAnchorKey]);

  // ── Persist UI Session State (#341) ──────────────────────────────────────────
  useEffect(() => {
    const handle = setTimeout(() => {
      // A shared view link (view=viz/history) seeds the plot, the master switch
      // and the tab from the link. Like the workspace URL save, keep those out
      // of the user's own stored state so the next plain start is unchanged.
      const shared = initialView != null;
      // The shown list's scroll anchor lives in App state; fold it into the
      // catalog so each list restores its own excerpt. With a visualization
      // shown the anchor is some earlier list's and is not written anywhere.
      let monitorCatalog = flushLeavingListAnchor(catalog, listAnchorKey);
      if (shared) {
        const keep = findView(initialUiState.monitorCatalog, FIXED_VISU_ID)?.visu?.plot ?? [];
        monitorCatalog = patchVisuView(monitorCatalog, FIXED_VISU_ID, v => ({ ...v, plot: keep }));
      }
      // The top-level fields mirror the fixed list / visualization (the
      // catalog is authoritative; they keep older payload readers working).
      const mirrorList = findView(monitorCatalog, FIXED_LIST_ID)?.list ?? listCtx;
      const mirrorVisu = findView(monitorCatalog, FIXED_VISU_ID)?.visu ?? fixedVisu;
      saveUiState({
        quickFilter: {
          open: mirrorList.quickFilter.open,
          enabled: mirrorList.quickFilter.enabled,
          patterns: mirrorList.quickFilter.patterns as QuickPatterns,
          columnEnabled: mirrorList.quickFilter.columnEnabled as QuickFilterColumnEnabled,
        },
        listFollow: mirrorList.listFollow,
        listAnchorKey: mirrorList.listAnchorKey,
        infoBarOpen,
        sendPanelOpen: !shared && serverConfigLoaded ? isSendOpen : initialUiState.sendPanelOpen,
        zoomRange: mirrorVisu.zoomRange,
        statsSearch,
        buildingSearch,
        lastSeenLimit: initialUiState.lastSeenLimit,
        lastSeenLive: initialUiState.lastSeenLive,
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
        focusFilterGas: mirrorList.focusFilterGas,
        focusFilterDevices: mirrorList.focusFilterDevices,
        sourceFocusOn: mirrorList.sourceFocusOn,
        targetFocusOn: mirrorList.targetFocusOn,
        focusVisualizedGas: mirrorVisu.plot,
        visualizedDevices: mirrorVisu.visualizedDevices,
        // Migrated into the protected list's Focus-Filter (catalog).
        focusLastSeenGas: [],
        focusLastSeenDevices: [],
        monitorCatalog,
      });
    }, PERSIST_DEBOUNCE_MS);
    return () => clearTimeout(handle);
  }, [
    catalog,
    listCtx,
    fixedVisu,
    listAnchorKey,
    infoBarOpen,
    isSendOpen,
    serverConfigLoaded,
    statsSearch,
    buildingSearch,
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
    initialUiState.sendPanelOpen,
    initialUiState.filtersEnabled,
    initialUiState.monitorCatalog,
    initialUiState.lastSeenLimit,
    initialUiState.lastSeenLive,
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
  }, [setCachePaused, setListFollow]);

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
  }, [pauseMode, flushPauseBacklog, jumpToLiveResume, setListFollow]);

  // Couple list live-follow to pause mode in the same turn as follow changes
  // (table scroll unfollow, chart jump, etc.) — avoid syncing via an effect.
  const handleListFollowChange = useCallback((follow: boolean) => {
    setListFollow(follow);
    setPauseMode(prev => pauseModeForListFollow(prev, follow));
  }, [setListFollow]);
  // A click in a visualization chart pauses like scrolling the list away does.
  const pauseFollow = useCallback(() => handleListFollowChange(false), [handleListFollowChange]);

  useEffect(() => {
    setCachePaused(isPaused);
  }, [isPaused, setCachePaused]);

  const toggleColumn = useCallback((col: string) => {
    patchList(listCtxId, l => {
      const visible = { ...l.columnConfig.visible, [col]: !l.columnConfig.visible[col] };
      const columnConfig = { ...l.columnConfig, visible };
      writeListColumnConfig(listCtxId, columnConfig);
      return { ...l, columnConfig };
    });
  }, [listCtxId, patchList]);
  const toggleHistoryColumn = useCallback((col: string) => {
    setHistoryVisibleColumns(prev => {
      const visible = { ...prev, [col]: !prev[col] };
      const cfg = readListColumnConfig(HISTORY_LIST_ID, []);
      writeListColumnConfig(HISTORY_LIST_ID, { ...cfg, visible });
      return visible;
    });
  }, []);
  /** Mirror TT layout prefs into the catalog SoT (A1). */
  const handleColumnLayoutChange = useCallback((patch: Partial<ListColumnConfig>) => {
    patchList(listCtxId, l => {
      const columnConfig = { ...l.columnConfig, ...patch };
      writeListColumnConfig(listCtxId, columnConfig);
      return { ...l, columnConfig };
    });
  }, [listCtxId, patchList]);

  // ── Per-list selection (M5) ─────────────────────────────────────────────────
  // Mouse selection and Δt flags of each list view, by list id. The shown
  // list's entry is what the table and the visible-rows derivation read.
  const [listSelectionMap, setListSelection] = useState<ListSelectionMap>(EMPTY_LIST_SELECTION_MAP);
  const listSelection: ListSelectionState = listSelectionOf(listSelectionMap, listCtxId);
  const patchSelection = useCallback(
    (id: string, fn: (s: ListSelectionState) => ListSelectionState) => setListSelection(m => patchListSelection(m, id, fn)),
    [],
  );

  // ── Monitor ears: select / add / rename / delete / target ───────────────────
  // Shows another ear. The shown list's scroll anchor is folded into the
  // catalog first so each list restores its own excerpt.
  const selectView = useCallback((id: string) => {
    const current = catalogRef.current;
    const wanted = findView(current, id);
    if (!wanted || id === current.activeViewId) return;
    commitListAnchorReport();
    const anchor = listAnchorReportRef.current.key;
    // Only the list being left takes the anchor (never the fixed list when a
    // visualization is left); the list shown restores its own saved one.
    setCatalog(c => switchActiveView(c, id, anchor));
    if (wanted.type === 'list') {
      applyListAnchorKey(listAnchorOfView(current, id));
      // Pause is global: landing on a list that follows live data resumes.
      setPauseMode(prev => pauseModeOnListArrival(prev, wanted.list?.listFollow ?? true));
    }
  }, [commitListAnchorReport, applyListAnchorKey]);
  /** Opens the monitor on the given ear. */
  const openView = useCallback((id: string) => {
    goMonitor();
    selectView(id);
  }, [goMonitor, selectView]);
  const [pendingEarRenameId, setPendingEarRenameId] = useState<string | null>(null);
  const clearPendingEarRename = useCallback(() => setPendingEarRenameId(null), []);
  const handleAddView = useCallback((type: MonitorViewType) => {
    const current = catalogRef.current;
    const next = addView(current, type);
    const added = next.views[next.views.length - 1]!;
    // A new list starts with the fixed list's column layout.
    if (added.type === 'list') {
      copyListColumnPrefs(FIXED_LIST_ID, added.id);
      setPref(listPrefKey(added.id, 'visibleColumns'), JSON.stringify(added.list?.columnConfig.visible ?? defaultVisibleColumns()));
    }
    goMonitor();
    setStatusDevice(null);
    commitListAnchorReport();
    const anchor = listAnchorReportRef.current.key;
    setCatalog(c => addAndActivateView(c, added, anchor));
    if (added.type === 'list') {
      applyListAnchorKey(null);
      setPauseMode(prev => pauseModeOnListArrival(prev, added.list?.listFollow ?? true));
    }
    setPendingEarRenameId(added.id);
  }, [goMonitor, commitListAnchorReport, applyListAnchorKey]);
  const handleRenameView = useCallback((id: string, name: string) => {
    setCatalog(c => renameView(c, id, name) ?? c);
  }, []);
  const handleReorderView = useCallback((draggedId: string, anchorId: string, side: ReorderSide) => {
    setCatalog(c => reorderExtraView(c, draggedId, anchorId, side) ?? c);
  }, []);
  const handleSetTarget = useCallback((id: string) => {
    setCatalog(c => (c.activeTargetId === id ? c : setActiveTarget(c, id) ?? c));
  }, []);
  const handleDeleteView = useCallback((id: string) => {
    const current = catalogRef.current;
    const view = findView(current, id);
    const can = canDeleteView(current, id);
    if (!view || !can.ok) return;
    const wasShown = current.activeViewId === id;
    if (wasShown) {
      commitListAnchorReport();
    }
    const next = deleteView(current, id);
    if (!next) return;
    setCatalog(next);
    setListSelection(m => dropListSelection(m, id));
    if (wasShown) {
      const shown = findView(next, next.activeViewId);
      if (shown?.type === 'list') {
        applyListAnchorKey(shown.list?.listAnchorKey ?? null);
        setPauseMode(prev => pauseModeOnListArrival(prev, shown.list?.listFollow ?? true));
      }
    }
  }, [commitListAnchorReport, applyListAnchorKey]);

  /** Trash only when the active additional view is deletable. Destructive —
   *  Alt deletes (same loss gesture as buffer/marks clear). */
  const viewDeleteControl = useMemo(() => {
    if (activeView.fixed) return null;
    const can = canDeleteView(catalog, activeView.id);
    if (!can.ok) return null;
    return (
      <ViewDeleteButton
        type="button"
        className="tt-view-delete"
        aria-label={`Delete ${activeView.name}`}
        title={`Alt deletes ${activeView.name}`}
        onClick={e => {
          const gesture = lossGesture(e, 'delete-only');
          if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
          if (gesture !== 'delete') return;
          handleDeleteView(activeView.id);
        }}
      >
        <Trash2 size={14} strokeWidth={2.25} aria-hidden />
      </ViewDeleteButton>
    );
  }, [activeView.fixed, activeView.id, activeView.name, catalog, handleDeleteView]);

  // ── Telegram list marks + selection (#310) ─────────────────────────────────
  // Lifted above the conditionally-rendered panels so they survive main-panel
  // navigation. Rail marks and mouse selection are independent.
  // Marks and their colours stay global (a marked telegram is force-included
  // in every list); mouse selection and the Δt flags below are per list view.
  const [markedTelegramKeys, setMarkedTelegramKeys] = useState<string[]>([]);
  const mouseSelectedTelegramKeys = listSelection.mouseSelectedKeys;
  const lastSelectedTelegramKey = listSelection.lastSelectedKey;
  const setMouseSelectedTelegramKeys = useViewSetter(patchSelection, listCtxId, LIST_SELECTION_ACCESSORS.mouseSelectedKeys);
  const setLastSelectedTelegramKey = useViewSetter(patchSelection, listCtxId, LIST_SELECTION_ACCESSORS.lastSelectedKey);
  // Write-to-bus "go to": center this telegram in the list. The table marks it
  // only when the current filters still show that exact telegram.
  const listGotoSeq = useRef(0);
  const [listGoto, setListGoto] = useState<ListGotoRequest | null>(null);
  // The table tracks "already applied" in a local ref that resets on remount.
  // Drop a consumed request when leaving Telegram List so selecting that tab
  // again does not re-run the jump.
  const listViewOpen = isMonitorOpen && activeView.type === 'list';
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
  const flaggedBeforeKeys = listSelection.flaggedBeforeKeys;
  const flaggedAfterKeys = listSelection.flaggedAfterKeys;
  const setFlaggedBeforeKeys = useViewSetter(patchSelection, listCtxId, LIST_SELECTION_ACCESSORS.flaggedBeforeKeys);
  const setFlaggedAfterKeys = useViewSetter(patchSelection, listCtxId, LIST_SELECTION_ACCESSORS.flaggedAfterKeys);
  // "All" state of the list: every filter match anchors a window. Off, only
  // the flagged telegrams do.
  const contextForAllMatches = listSelection.contextForAllMatches;
  const setContextForAllMatches = useViewSetter(patchSelection, listCtxId, LIST_SELECTION_ACCESSORS.contextForAllMatches);
  // Row icon-rail colours (palette index per telegram), lifted like the marks.
  const [markColorIndices, setMarkColorIndices] = useState<MarkColorIndexMap>({});
  // Header focus controls open the Focus pane on the matching tab.
  const handleFocusCategorySelect = useCallback((category: 'ga' | 'pa') => {
    setFocusTab(category);
    setIsFocusOpen(true);
  }, []);

  // ── Sorting (#311: multi-level, ctrl/cmd-click adds a level) — per list view
  const sortConfig = listCtx.sort ?? readSortConfigPref();
  const setSortConfig = useListSetter(patchList, listCtxId, LIST_ACCESSORS.sort);
  // Handlers handed to the telegram list keep their identity: the list is
  // memoized and would otherwise render with every render of the app.
  const handleSort = useCallback((key: SortKey, opts?: { additive?: boolean }) => {
    setSortConfig(prev => {
      const next = toggleSortLevel(prev, key, !!opts?.additive);
      // Keep the legacy global pref in step with the fixed list so History
      // (which still reads that pref) and older builds stay coherent.
      if (listCtxId === FIXED_LIST_ID) writeSortConfigPref(next);
      return next;
    });
  }, [setSortConfig, listCtxId]);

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
    if (step.navigate) openView(FIXED_VISU_ID);
  }, [openView, visualizedDevices, selectedVisualizationTargets, setVisualizedDevices, setSelectedVisualizationTargets]);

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
    // GA focus → Targets tab; PA focus → Sources. Alt still opens the pane.
    setFocusTab(mode);
    if (step.navigate) setIsFocusOpen(true);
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
      openView(listCtxId);
      if ((gesture?.kind === 'navigate' ? prev : step.next).length > 0) {
        if (mode === 'pa') setSourceFocusOn(true);
        else setTargetFocusOn(true);
      }
    }
  }, [openView, listCtxId, focusFilterDevices, focusFilterGas, setFocusFilterDevices, setFocusFilterGas, setSourceFocusOn, setTargetFocusOn]);

  const openSettings = useCallback(() => openWorkspaceSettings(), [openWorkspaceSettings]);

  // Add a function's/device's/comm-object's group addresses to the visualization
  // selection (union, like handleFilterGAs) and open the visualizer (#307).
  const handleVisualizeGAs = useCallback((addresses: string[]) => {
    setSelectedVisualizationTargets(prev => [...new Set([...prev, ...addresses])]);
    openView(FIXED_VISU_ID);
  }, [openView, setSelectedVisualizationTargets]);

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
  // The list that receives the jump is the active target when that is a list,
  // otherwise the fixed list (M8) — not whichever list happens to be shown.
  const handleGotoTelegram = useCallback((telegram: Telegram) => {
    const key = anchorKey(telegram);
    const gotoListId = gotoListViewId(catalogRef.current);
    markGoto(key);
    openView(gotoListId);
    // Jumping away from the live edge unfollows the receiving list; the pause
    // coupling is the same as for a scroll-away (after openView so the
    // arrival sync does not undo it).
    patchList(gotoListId, l => (l.listFollow ? { ...l, listFollow: false } : l));
    setPauseMode(prev => pauseModeForListFollow(prev, false));
    // Drop a restored anchor so mounting the list does not pin a different row
    // after this jump. The table captures a new anchor once it has centered.
    applyListAnchorKey(null);
    listGotoSeq.current += 1;
    setListGoto({ id: listGotoSeq.current, telegram });
  }, [patchList, applyListAnchorKey, markGoto, openView]);

  // Click a time/dot on a visualization chart: same goto as every other jump
  // (#308). Each visible series contributes its last telegram at or before the
  // click; the list goes to the latest of those.
  const handleChartTimeClick = useCallback((ms: number, chartTargets?: string[]) => {
    const scope = chartTargets?.length ? chartTargets : plottedTargets;
    // Hidden series are the shown visualization's own (M6).
    const previous = findPreviousVisibleVisualizationTelegrams(visuTelegrams, scope, ms, visuCtxId);
    if (previous.length === 0) return;
    const time = (t: Telegram) => new Date(t.timestamp).getTime();
    const latest = previous.reduce((best, item) => (time(item.telegram) > time(best.telegram) ? item : best));
    handleGotoTelegram(latest.telegram);
  }, [visuTelegrams, plottedTargets, handleGotoTelegram, visuCtxId]);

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

  // "Send to target": toggles the address on the active target ear — a list's
  // Focus-Filter (GA → target column, device → source column) or a
  // visualization's plot — and, for Alt / Ctrl-Alt, opens that ear.
  const handleQuickTarget = useCallback((
    address: string | readonly string[],
    mode: 'ga' | 'pa',
    gesture?: ToggleGesture,
  ) => {
    const addresses = typeof address === 'string' ? [address] : [...address];
    if (gesture?.kind === 'none') return;
    const navigate = gesture?.kind === 'navigate' || (gesture?.kind === 'toggle' && gesture.navigate);
    if (gesture?.kind !== 'navigate') {
      // Computed inside the updater from the catalog being replaced (pure).
      setCatalog(c => {
        const lists = targetAddressLists(c);
        const step = applyAddressGesture(mode === 'ga' ? lists.gas : lists.devices, addresses, gesture);
        return step ? setTargetAddresses(c, mode, step.next) : c;
      });
    }
    if (navigate) openView(catalogRef.current.activeTargetId);
  }, [openView]);

  // Legend visualize toggle inside an additional visualization: its own plot.
  const handleVisuLegendVisualize = useCallback((
    viewId: string,
    addresses: readonly string[],
    gesture: ToggleGesture,
  ) => {
    if (gesture.kind === 'none') return;
    if (gesture.kind !== 'navigate') {
      setCatalog(c => {
        const visu = findView(c, viewId)?.visu;
        if (!visu) return c;
        const step = applyAddressGesture(visu.plot, addresses, gesture);
        return step ? patchVisuView(c, viewId, v => ({ ...v, plot: step.next })) : c;
      });
    }
    if (gesture.kind === 'navigate' || gesture.navigate) openView(viewId);
  }, [openView]);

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

  // Legend actions of the shown visualization (its own plot). The History
  // legend below stays bound to the fixed Visualization.
  /* eslint-disable react-hooks/refs -- these handlers read the catalog ref only when invoked */
  const legendActions = useMemo(() => ({
    canSend: !!serverConfig?.status?.write_enabled,
    filterTargets: findFilterSetByName(filterSets, VISUALIZATION_FILTER_SET_NAME)?.filters.targets ?? NO_FILTER_TARGETS,
    focusGas,
    focusFilterGas,
    visualizedGas: visuCtx.plot,
    targetGas: targetLists.gas,
    targetGa: true,
    onFilter: handleLegendFilter,
    onFocus: (addresses: readonly string[], gesture: ToggleGesture) => handleRowFocus(addresses, 'ga', gesture),
    onFocusFilter: (addresses: readonly string[], gesture: ToggleGesture) => handleRowFocusFilter(addresses, 'ga', gesture),
    onVisualize: (addresses: readonly string[], gesture: ToggleGesture) => (
      visuCtxId === FIXED_VISU_ID
        ? handleQuickVisualize(addresses, 'ga', gesture)
        : handleVisuLegendVisualize(visuCtxId, addresses, gesture)
    ),
    onTarget: (addresses: readonly string[], gesture: ToggleGesture) => handleQuickTarget(addresses, 'ga', gesture),
  }), [
    serverConfig?.status?.write_enabled,
    filterSets,
    focusGas,
    focusFilterGas,
    visuCtx.plot,
    visuCtxId,
    targetLists.gas,
    handleLegendFilter,
    handleRowFocus,
    handleRowFocusFilter,
    handleQuickVisualize,
    handleVisuLegendVisualize,
    handleQuickTarget,
  ]);

  // History Search keeps its own tab: its legend toggles never navigate to the
  // live Monitor.
  const historyLegendActions = useMemo(() => withoutNavigation({
    ...legendActions,
    visualizedGas: selectedVisualizationTargets,
    onVisualize: (addresses: readonly string[], gesture: ToggleGesture) => handleQuickVisualize(addresses, 'ga', gesture),
  }), [legendActions, selectedVisualizationTargets, handleQuickVisualize]);
  /* eslint-enable react-hooks/refs */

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
  const filterPaneSeamTop = activeView.type === 'list' ? listFilterSeamTop : PANE_HEADER_H;
  const selectEar = useCallback((id: string) => {
    setStatusDevice(null);
    openView(id);
  }, [openView]);
  // Pill stays on the brand's horizontal center in the header. It parks under
  // the brand when that box would meet additional tabs or the right-hand buttons.
  const [elevateBufferPill, setElevateBufferPill] = useState(false);
  const bufferPillRef = useRef<HTMLDivElement | null>(null);
  const bufferPillWrapRef = useRef<HTMLDivElement | null>(null);
  /** First rect for FLIP when the pill wanders header ↔ under brand. */
  const bufferPillFlipFromRef = useRef<DOMRect | null>(null);
  const onPillInHeader = useCallback((inHeader: boolean) => {
    const nextElevate = !inHeader;
    setElevateBufferPill(prev => {
      if (prev === nextElevate) return prev;
      const el = bufferPillWrapRef.current ?? bufferPillRef.current;
      if (el) bufferPillFlipFromRef.current = el.getBoundingClientRect();
      return nextElevate;
    });
  }, []);

  // Same metrics as the absolute Filter overlay so Power never jumps when
  // the pane opens or closes (chevron column 18px, gap 0.5rem).
  // Pane open: tab ears sit on the left of the table header.
  // Pane closed: the hidden chevron + Power keep them to the right of the toggle.
  const listHeaderLeading = useMemo(() => (
    <div
      data-tt-header-leading-content=""
      style={{
        display: 'flex',
        alignItems: 'flex-end',
        justifyContent: 'flex-start',
        gap: '0.5rem',
        width: '100%',
        minWidth: 0,
        maxWidth: '100%',
        // No overflow:hidden — it clips the active ear's seam bridge (::after)
        // that paints over the header border into the panel.
        boxSizing: 'border-box',
      }}
    >
      {!isFilterOpen && (
        <div
          aria-hidden
          data-tt-header-filter-spacer=""
          style={{
            visibility: 'hidden', pointerEvents: 'none',
            display: 'flex', alignItems: 'center', gap: '0.5rem',
            flexShrink: 0,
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
      <MonitorEars
        catalog={catalog}
        onSelect={selectEar}
        onAdd={handleAddView}
        onRename={handleRenameView}
        onSetTarget={handleSetTarget}
        onDelete={handleDeleteView}
        onReorder={handleReorderView}
        pendingRenameId={pendingEarRenameId}
        onPendingRenameConsumed={clearPendingEarRename}
      />
    </div>
  ), [isFilterOpen, hasFilterSelections, catalog, selectEar, handleAddView, handleRenameView, handleSetTarget, handleDeleteView, handleReorderView, writeEnabled, sendDockOpen, pendingEarRenameId, clearPendingEarRename]);

  // Button slot for the active view's actions, then the Focus chrome.
  // Pane closed: Search mark + chevron live in this flex row (never absolute
  // over Export). Pane open: only the actions slot remains; the chevron moves
  // to the absolute Focus header chrome over the side pane.
  const [headerActionsEl, setHeaderActionsEl] = useState<HTMLDivElement | null>(null);
  const focusToggleActive = focusGas.length > 0 || focusDevices.length > 0;
  const listHeaderTrailing = useMemo(() => (
    <div
      data-tt-header-trailing-content=""
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: '0.5rem',
        width: 'max-content',
        // Never compress below Export + Focus icons — ears overflow instead.
        flexShrink: 0,
        boxSizing: 'border-box',
      }}
    >
      <div ref={setHeaderActionsEl} data-tt-header-actions="" className="tt-header-actions" />
      {!isFocusOpen && (
        <div
          data-tt-header-focus-chrome=""
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '0.5rem',
            flexShrink: 0,
          }}
        >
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
          <div style={{
            width: TABLE_ICON_RAIL_WIDTH,
            flexShrink: 0,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}>
            <button
              type="button"
              className="icon-button"
              onClick={() => setIsFocusOpen(open => !open)}
              title="Toggle focus panel"
              aria-label="Toggle focus panel"
              style={{
                color: focusToggleActive
                  ? 'var(--accent-primary)'
                  : 'var(--text-dim)',
              }}
            >
              <ChevronLeft size={18} />
            </button>
          </div>
        </div>
      )}
    </div>
  ), [isFocusOpen, focusToggleActive]);

  // Stable callbacks for the memoized Focus pane.
  const handleTargetGasChange = useCallback((addresses: string[]) => {
    setCatalog(c => setTargetAddresses(c, 'ga', addresses));
  }, []);
  const handleTargetDevicesChange = useCallback((addresses: string[]) => {
    setCatalog(c => setTargetAddresses(c, 'pa', addresses));
  }, []);
  const handleLeafFocusChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setFocusGas(addresses);
    else setFocusDevices(addresses);
  }, []);
  const handleLeafFocusFilterChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setFocusFilterGas(addresses);
    else setFocusFilterDevices(addresses);
  }, [setFocusFilterGas, setFocusFilterDevices]);
  const handleLeafVisualizedChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    if (mode === 'ga') setSelectedVisualizationTargets(addresses);
    else setVisualizedDevices(addresses);
  }, [setSelectedVisualizationTargets, setVisualizedDevices]);
  const handleLeafTargetChange = useCallback((addresses: string[], mode: 'ga' | 'pa') => {
    setCatalog(c => setTargetAddresses(c, mode, addresses));
  }, []);
  const navigateFocus = useCallback((mode: 'ga' | 'pa') => {
    setFocusTab(mode);
    setIsFocusOpen(true);
  }, []);
  /** Opens the active target ear (the list / visualization the target toggles feed). */
  const navigateToTarget = useCallback(() => {
    openView(catalogRef.current.activeTargetId);
  }, [openView]);
  const navigateToList = useCallback(() => {
    openView(listCtxId);
  }, [openView, listCtxId]);
  const navigateFocusFilter = useCallback((mode: 'ga' | 'pa', armed: boolean) => {
    navigateToList();
    if (!armed) return;
    if (mode === 'pa') setSourceFocusOn(true);
    else setTargetFocusOn(true);
  }, [navigateToList, setSourceFocusOn, setTargetFocusOn]);
  const navigateToVisualizer = useCallback(() => {
    openView(FIXED_VISU_ID);
  }, [openView]);
  // Focus pane: its Focus-Filter lives on the fixed list, so Alt opens that list.
  const navigateFocusPaneFilter = useCallback((mode: 'ga' | 'pa', armed: boolean) => {
    openView(FIXED_LIST_ID);
    if (!armed) return;
    if (mode === 'pa') setFixedSourceFocusOn(true);
    else setFixedTargetFocusOn(true);
  }, [openView, setFixedSourceFocusOn, setFixedTargetFocusOn]);
  const navigateFocusPaneToList = useCallback(() => openView(FIXED_LIST_ID), [openView]);
  // Focus-pane Clear, plot / visualized-devices part: the shown visualization
  // (fixed one while a list is shown), not always the fixed one (M2). The
  // pane's Visualize toggles themselves stay on the fixed visualization.
  const handleClearVisualized = useCallback((mode: 'ga' | 'pa') => {
    patchVisu(visuCtxId, v => (mode === 'ga'
      ? (v.plot.length === 0 ? v : { ...v, plot: [] })
      : (v.visualizedDevices.length === 0 ? v : { ...v, visualizedDevices: [] })));
  }, [patchVisu, visuCtxId]);
  const openFocusPane = useCallback(() => setIsFocusOpen(true), []);

  // The buffer holds at most `loadLimit` (newest) telegrams; once it is at
  // capacity there is no room to load older history (#313).
  const bufferFull = liveTelegrams.length >= loadLimit;

  // Buffer controls + fill sit in the list header band with Filter (not the
  // global chrome). WebSocket status is the LED on the Settings tab.
  // The pill stays aligned under the Spectrum KNX brand. It moves up under
  // the title when right-hand header buttons would cover it, or additional
  // tabs would meet it on the left.
  const [focusPaneMinWidth, setFocusPaneMinWidth] = useState(0);
  const focusPaneMinByTabRef = useRef({ ga: 0, pa: 0 });
  const handleFocusContentMinWidth = useCallback((px: number) => {
    const tab = focusTab === 'pa' ? 'pa' : 'ga';
    focusPaneMinByTabRef.current[tab] = px;
    const next = Math.max(focusPaneMinByTabRef.current.ga, focusPaneMinByTabRef.current.pa);
    setFocusPaneMinWidth(prev => (prev === next ? prev : next));
  }, [focusTab]);
  const [filterPaneMinWidth, setFilterPaneMinWidth] = useState(0);
  const handleFilterContentMinWidth = useCallback((px: number) => {
    // Always track the content floor (checkbox + address + icons + badge).
    setFilterPaneMinWidth(prev => (prev === px ? prev : Math.max(prev, px)));
  }, []);
  const [bufferPillTop, setBufferPillTop] = useState(0);
  const [bufferPillLeft, setBufferPillLeft] = useState(0);
  const [bufferPillReady, setBufferPillReady] = useState(false);
  const [monitorCenterMinWidth, setMonitorCenterMinWidth] = useState(0);
  const monitorCenterMinWidthRef = useRef(0);
  monitorCenterMinWidthRef.current = monitorCenterMinWidth;
  const [tableSheetMinWidth, setTableSheetMinWidth] = useState(0);
  const [monitorRowLayout, setMonitorRowLayout] = useState<MonitorRowLayout | null>(null);
  const monitorRowLayoutRef = useRef<MonitorRowLayout | null>(null);
  monitorRowLayoutRef.current = monitorRowLayout;
  const readPanePreferred = useCallback((prefKey: string, floor: number) => {
    const n = Number(getPref(prefKey));
    if (Number.isFinite(n) && n >= floor) return Math.min(n, MAX_PANE_WIDTH);
    return Math.max(floor, DEFAULT_PANE_WIDTH_PX);
  }, []);
  const filterPrefWidthRef = useRef(DEFAULT_PANE_WIDTH_PX);
  const focusPrefWidthRef = useRef(DEFAULT_PANE_WIDTH_PX);
  const [wsChromeOverlayEl, setWsChromeOverlayEl] = useState<HTMLDivElement | null>(null);
  const [wsBrandPillHostEl, setWsBrandPillHostEl] = useState<HTMLDivElement | null>(null);
  const monitorRowRef = useRef<HTMLDivElement | null>(null);
  const bufferPillWidthRef = useRef(180);
  const elevateBufferPillRef = useRef(false);
  elevateBufferPillRef.current = elevateBufferPill;

  const bufferStatusPill = (
    <div
      ref={bufferPillRef}
      data-buffer-status-pill=""
      data-elevated={elevateBufferPill ? 'true' : undefined}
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
        flexWrap: 'nowrap',
        whiteSpace: 'nowrap',
      }}
    >
      <span style={{ display: 'flex', alignItems: 'center', gap: '0.15rem', flexShrink: 0 }}>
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
          flexShrink: 0,
        }}
      />
    </div>
  );

  // Status pill: horizontally locked to the brand center (no gap-width math).
  // Stays in the monitor header until that box would be covered by the
  // right-hand buttons or would meet additional tabs. Then it parks under
  // the brand. Chevron is independent: extras pack to the buttons, not around
  // the pill.
  useLayoutEffect(() => {
    if (!isMonitorOpen || !wsChromeOverlayEl) {
      setElevateBufferPill(false);
      setBufferPillReady(false);
      return;
    }
    const recompute = () => {
      const pill = bufferPillRef.current;
      const row = monitorRowRef.current;
      const overlay = wsChromeOverlayEl;
      if (!pill || !row || !overlay) return;
      const liveW = Math.max(pill.scrollWidth, pill.offsetWidth, 1);
      // While parked under the brand the pill can be squeezed — keep the
      // header-sized width so it does not bounce back into a slot it won't fit.
      const pillW = elevateBufferPillRef.current
        ? Math.max(bufferPillWidthRef.current, liveW)
        : liveW;
      bufferPillWidthRef.current = pillW;
      const overlayBox = overlay.getBoundingClientRect();
      const rowBox = row.getBoundingClientRect();
      const brand = document.querySelector('[data-ws-brand]');
      const brandBox = brand instanceof HTMLElement
        ? brand.getBoundingClientRect()
        : null;
      const brandCenterX = brandBox
        ? brandBox.left + brandBox.width / 2
        : (rowBox.left + rowBox.right) / 2;
      const trailing = row.querySelector('[data-tt-header-trailing]');
      const trailingLeft = trailing instanceof HTMLElement
        ? trailing.getBoundingClientRect().left
        : null;
      // Additional tabs, plus the +/chevron glued to their right. Fixed ears
      // alone do not push the pill out.
      let extrasRight: number | null = null;
      const extraEars = row.querySelectorAll('[data-tt-ear="extra"], [data-tt-ear="core"]');
      if (extraEars.length > 0) {
        const consider = (el: Element) => {
          if (!(el instanceof HTMLElement)) return;
          const right = el.getBoundingClientRect().right;
          extrasRight = extrasRight == null ? right : Math.max(extrasRight, right);
        };
        extraEars.forEach(consider);
        const add = row.querySelector('[data-tt-ear="add"]');
        if (add) consider(add);
      }
      const elevate = bufferPillShouldElevate({
        pillLeft: brandCenterX - pillW / 2,
        pillRight: brandCenterX + pillW / 2,
        trailingLeft,
        extrasRight,
        gapPx: 8,
        hysteresisPx: elevateBufferPillRef.current ? 16 : 0,
      });
      onPillInHeader(!elevate);
      // Elevated host centers via CSS on the brand; only home needs coords.
      if (elevate) {
        setBufferPillReady(true);
        return;
      }
      const pillH = Math.max(pill.offsetHeight, 1);
      const homeTop = rowBox.top - overlayBox.top + (PANE_HEADER_H - pillH) / 2;
      const nextTop = Math.round(homeTop);
      const nextLeft = Math.round(brandCenterX - overlayBox.left);
      setBufferPillTop(prev => (prev === nextTop ? prev : nextTop));
      setBufferPillLeft(prev => (prev === nextLeft ? prev : nextLeft));
      setBufferPillReady(true);
    };
    recompute();
    const row = monitorRowRef.current;
    const ro = new ResizeObserver(recompute);
    const watchRow = () => {
      if (!row) return;
      row.querySelectorAll(
        '[data-tt-panel-tabs], [data-tt-header-leading], [data-tt-header-trailing], [data-tt-header-trailing-content], [data-tt-header-filter-chrome], [data-tt-header-focus-chrome], [data-tt-ear="extra"], [data-tt-ear="core"], [data-tt-ear="add"], .tt-send-dock',
      ).forEach(el => ro.observe(el));
    };
    ro.observe(wsChromeOverlayEl);
    if (row) ro.observe(row);
    watchRow();
    const tabs = row?.querySelector('[data-tt-panel-tabs]');
    const mo = new MutationObserver(() => {
      watchRow();
      recompute();
    });
    if (tabs) mo.observe(tabs, { childList: true, subtree: true, characterData: true });
    const brand = document.querySelector('[data-ws-brand]');
    if (brand) ro.observe(brand);
    const brandSlot = document.querySelector('[data-ws-brand-slot]');
    if (brandSlot) ro.observe(brandSlot);
    ro.observe(bufferPillRef.current!);
    window.addEventListener('resize', recompute);
    return () => {
      ro.disconnect();
      mo.disconnect();
      window.removeEventListener('resize', recompute);
    };
    // Layout-structure deps only: live traffic (counts, rate, pause) changes the
    // pill's text width, which the ResizeObserver on the pill already catches
    // without tearing down observers (~1 Hz churn under bus traffic).
  }, [
    isMonitorOpen,
    wsChromeOverlayEl,
    wsBrandPillHostEl,
    elevateBufferPill,
    onPillInHeader,
    isFilterOpen,
    isFocusOpen,
    catalog.views.length,
    catalog.activeViewId,
    writeEnabled,
    sendDockOpen,
  ]);

  // FLIP wander: header home ↔ under brand (host switch would otherwise jump).
  useLayoutEffect(() => {
    const from = bufferPillFlipFromRef.current;
    const el = bufferPillWrapRef.current;
    bufferPillFlipFromRef.current = null;
    if (!from || !el) return;
    if (typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const to = el.getBoundingClientRect();
    const dx = from.left - to.left;
    const dy = from.top - to.top;
    if (Math.abs(dx) < 1 && Math.abs(dy) < 1) return;

    const resting = elevateBufferPill ? 'none' : 'translateX(-50%)';
    const inverted = elevateBufferPill
      ? `translate(${dx}px, ${dy}px)`
      : `translate(calc(-50% + ${dx}px), ${dy}px)`;
    el.style.transition = 'none';
    el.style.transform = inverted;
    void el.offsetWidth;
    const clear = () => {
      // Restore the resting transform. Clearing it would drop React's
      // translateX(-50%) until the next render, so the pill sits half a
      // width off the brand after the wander.
      el.style.transition = '';
      el.style.transform = resting;
      el.removeEventListener('transitionend', onEnd);
    };
    const onEnd = (e: TransitionEvent) => {
      if (e.target !== el || e.propertyName !== 'transform') return;
      clear();
    };
    el.addEventListener('transitionend', onEnd);
    requestAnimationFrame(() => {
      el.style.transition = 'transform 0.32s cubic-bezier(0.4, 0, 0.2, 1)';
      el.style.transform = resting;
    });
    const fallback = window.setTimeout(clear, 400);
    return () => {
      window.clearTimeout(fallback);
      el.removeEventListener('transitionend', onEnd);
    };
  }, [elevateBufferPill, wsBrandPillHostEl, wsChromeOverlayEl]);

  // Window floor: main tabs + brand, or the monitor header when that is wider.
  // Header floor is measured from the elements through the chevron and from
  // the first button on the right (visu/list actions through the focus
  // chrome). The status pill does not expand it. When the viewport is too
  // narrow for open panes, auto-close Filter first, then Focus.
  useLayoutEffect(() => {
    const apply = () => {
      if (isPaneDragging()) return;
      const tabs = document.querySelector('.ws-tabs-main');
      const brand = document.querySelector('[data-ws-brand]');
      const wsRoot = document.querySelector('[data-workspace-control]');
      const tabsPx = tabs instanceof HTMLElement
        ? Math.max(tabs.scrollWidth, tabs.offsetWidth)
        : 0;
      const brandPx = brand instanceof HTMLElement
        ? Math.max(brand.scrollWidth, brand.offsetWidth)
        : 0;
      const brandSlotMin = workspaceBrandSlotMinPx({ brandPx });
      const chromeMin = workspaceChromeMinWidthPx({ tabsPx, brandPx });
      let headerFloor = 0;
      if (isMonitorOpen) {
        const header = document.querySelector('[data-tt-header]');
        if (header instanceof HTMLElement) {
          headerFloor = measureMountedHeaderFloorPx(header);
        }
      }
      const contentMin = workspaceContentMinWidthPx({
        chromeMinPx: chromeMin,
        headerFloorPx: headerFloor,
      });
      const filterFloor = Math.max(MIN_PANE_WIDTH, filterPaneMinWidth);
      const focusFloor = Math.max(MIN_PANE_WIDTH, focusPaneMinWidth);

      // Soft floor = content + open pane mins. If the viewport is below that,
      // close Filter first, then Focus. Hard CSS min stays at contentMin so
      // the window can shrink and trigger those closes, but not so far that
      // the chevron meets the right-hand buttons.
      if (isMonitorOpen) {
        const { closeFilter, closeFocus } = panesToAutoClose({
          windowPx: window.innerWidth,
          chromeMinPx: contentMin,
          filterOpen: isFilterOpen,
          focusOpen: isFocusOpen,
          filterMinPx: filterFloor,
          focusMinPx: focusFloor,
        });
        if (closeFilter) setIsFilterOpen(false);
        if (closeFocus) setIsFocusOpen(false);
      }

      if (wsRoot instanceof HTMLElement) {
        wsRoot.style.setProperty('--ws-chrome-brand-slot-min', `${brandSlotMin}px`);
        wsRoot.style.minWidth = `${contentMin}px`;
      }
      document.documentElement.style.minWidth = `${contentMin}px`;
      document.body.style.minWidth = `${contentMin}px`;
    };
    apply();
    const ro = new ResizeObserver(apply);
    const tabs = document.querySelector('.ws-tabs-main');
    const brand = document.querySelector('[data-ws-brand]');
    if (tabs) ro.observe(tabs);
    if (brand) ro.observe(brand);
    const header = document.querySelector('[data-tt-header]');
    if (header instanceof HTMLElement) {
      ro.observe(header);
      header.querySelectorAll(
        '[data-tt-header-leading-content], [data-tt-header-trailing-content], [data-tt-header-actions], [data-tt-ear="add"], [data-tt-panel-tabs]',
      ).forEach(el => ro.observe(el));
    }
    window.addEventListener('resize', apply);
    const unsubDrag = onPaneDragEnd(() => apply());
    return () => {
      ro.disconnect();
      window.removeEventListener('resize', apply);
      unsubDrag();
      document.documentElement.style.minWidth = '';
      document.body.style.minWidth = '';
      const wsRoot = document.querySelector('[data-workspace-control]');
      if (wsRoot instanceof HTMLElement) {
        wsRoot.style.removeProperty('--ws-chrome-brand-slot-min');
        wsRoot.style.minWidth = '';
      }
    };
  }, [
    isMonitorOpen,
    isFilterOpen,
    isFocusOpen,
    filterPaneMinWidth,
    focusPaneMinWidth,
    writeEnabled,
  ]);

  // Monitor row: center stays size-stable on shrink (sides shrink equally to
  // their mins); on grow the center takes space up to the column ideal, then
  // sides grow equally. Paused during side-pane drag to avoid flicker.
  const centerIdealRef = useRef(0);
  useLayoutEffect(() => {
    if (!isMonitorOpen) {
      setMonitorCenterMinWidth(0);
      setMonitorRowLayout(null);
      monitorRowLayoutRef.current = null;
      centerIdealRef.current = 0;
      return;
    }
    const filterFloor = Math.max(MIN_PANE_WIDTH, filterPaneMinWidth);
    const focusFloor = Math.max(MIN_PANE_WIDTH, focusPaneMinWidth);
    filterPrefWidthRef.current = readPanePreferred('filter-pane-width', filterFloor);
    focusPrefWidthRef.current = readPanePreferred('focus-pane-width', focusFloor);

    let raf = 0;
    const recomputeNow = () => {
      if (isPaneDragging()) return;
      const row = monitorRowRef.current;
      if (!row) return;
      const header = row.querySelector('[data-tt-header]');
      // Floor is the mounted chevron strip plus the cluster from the first
      // right-hand button. The open gap between them can still shrink.
      const centerEl = row.querySelector('[data-tt-monitor-center]');
      let paddingInline = 0;
      if (centerEl instanceof HTMLElement) {
        const cs = getComputedStyle(centerEl);
        paddingInline = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      }
      const headerFloor = header instanceof HTMLElement
        ? measureMountedHeaderFloorPx(header)
        : 0;
      const centerMin = Math.ceil(headerFloor + paddingInline);
      setMonitorCenterMinWidth(prev => (prev === centerMin ? prev : centerMin));

      const rowW = row.getBoundingClientRect().width;
      if (rowW < 1) return;

      const centerIdeal = Math.max(
        centerMin,
        isVisualizerOpen ? centerMin : tableSheetMinWidth,
      );
      const prevIdeal = centerIdealRef.current;
      const prev = monitorRowLayoutRef.current;
      const seed: MonitorRowLayout = {
        center: prev?.center ?? centerIdeal,
        filter: showFilterPane
          ? (prev?.filter ?? filterPrefWidthRef.current)
          : null,
        focus: showFocusPane
          ? (prev?.focus ?? focusPrefWidthRef.current)
          : null,
      };
      if (showFilterPane && prev?.filter == null) seed.filter = filterPrefWidthRef.current;
      if (showFocusPane && prev?.focus == null) seed.focus = focusPrefWidthRef.current;

      const next = resizeMonitorRow({
        rowWidth: rowW,
        prev: seed,
        centerMin,
        centerIdeal,
        prevCenterIdeal: prevIdeal,
        filterMin: filterFloor,
        focusMin: focusFloor,
        maxSide: MAX_PANE_WIDTH,
      });
      centerIdealRef.current = centerIdeal;
      monitorRowLayoutRef.current = next;
      setMonitorRowLayout(prevLayout => (
        prevLayout
        && prevLayout.center === next.center
        && prevLayout.filter === next.filter
        && prevLayout.focus === next.focus
          ? prevLayout
          : next
      ));
    };
    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        recomputeNow();
      });
    };
    recomputeNow();
    const row = monitorRowRef.current;
    if (!row) return;
    // Observe the row + header chrome only — never the center column (its
    // width changes during side-pane drag and would feedback-loop).
    const ro = new ResizeObserver(schedule);
    ro.observe(row);
    row.querySelectorAll(
      '[data-tt-header-leading-content], [data-tt-header-trailing-content], [data-tt-panel-tabs]',
    ).forEach(el => ro.observe(el));
    window.addEventListener('resize', schedule);
    // After drag: only bump sides up to content mins — do not steal toward ideal.
    const unsubDrag = onPaneDragEnd(() => {
      const layout = monitorRowLayoutRef.current;
      if (!layout) {
        schedule();
        return;
      }
      let filter = layout.filter;
      let focus = layout.focus;
      let changed = false;
      if (filter != null && filter < filterFloor) {
        filter = filterFloor;
        changed = true;
      }
      if (focus != null && focus < focusFloor) {
        focus = focusFloor;
        changed = true;
      }
      if (!changed) return;
      const rowEl = monitorRowRef.current;
      const rowW = rowEl?.getBoundingClientRect().width ?? 0;
      const center = Math.max(
        monitorCenterMinWidthRef.current,
        rowW - (filter ?? 0) - (focus ?? 0),
      );
      const next = { center, filter, focus };
      monitorRowLayoutRef.current = next;
      setMonitorRowLayout(next);
    });
    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener('resize', schedule);
      unsubDrag();
    };
  }, [
    isMonitorOpen,
    showFilterPane,
    showFocusPane,
    filterPaneMinWidth,
    focusPaneMinWidth,
    tableSheetMinWidth,
    catalog.views,
    catalog.activeTargetId,
    writeEnabled,
    sendDockOpen,
    isVisualizerOpen,
    readPanePreferred,
  ]);

  const applySideWidth = useCallback((side: 'filter' | 'focus', px: number) => {
    const row = monitorRowRef.current;
    const prev = monitorRowLayoutRef.current;
    if (!row || !prev) return;
    const rowW = row.getBoundingClientRect().width;
    const filterFloor = Math.max(MIN_PANE_WIDTH, filterPaneMinWidth);
    const focusFloor = Math.max(MIN_PANE_WIDTH, focusPaneMinWidth);
    const other = side === 'filter' ? (prev.focus ?? 0) : (prev.filter ?? 0);
    const floor = side === 'filter' ? filterFloor : focusFloor;
    let nextSide = clampPaneWidth(px, window.innerWidth, floor);
    let center = rowW - nextSide - other;
    if (center < monitorCenterMinWidth) {
      nextSide = Math.max(floor, rowW - other - monitorCenterMinWidth);
      center = rowW - nextSide - other;
    }
    const next: MonitorRowLayout = {
      center: Math.max(monitorCenterMinWidth, center),
      filter: side === 'filter' ? nextSide : prev.filter,
      focus: side === 'focus' ? nextSide : prev.focus,
    };
    monitorRowLayoutRef.current = next;
    setMonitorRowLayout(next);
  }, [filterPaneMinWidth, focusPaneMinWidth, monitorCenterMinWidth]);

  const commitSideWidth = useCallback((side: 'filter' | 'focus', px: number) => {
    const key = side === 'filter' ? 'filter-pane-width' : 'focus-pane-width';
    if (side === 'filter') filterPrefWidthRef.current = px;
    else focusPrefWidthRef.current = px;
    setPref(key, String(px));
  }, []);

  // Replace the app with a login screen when authentication is required. Early
  // so an unauthenticated visitor triggers no data fetching or WebSocket work
  // (those requests would 401 and the socket would be refused anyway).
  if (loginRequired(authStatus)) {
    return <LoginScreen status={authStatus!} onAuthenticated={reloadAuth} />;
  }

  return (
    <TelegramFeedContext.Provider value={telegramFeed}>
    <MonitorTargetNameContext.Provider value={targetName}>
    <DptCatalogProvider value={filterOptions.dpts}>
    <GaReadPhaseProvider index={gaReadResponseIndex}>
    <div className="container dashboard-grid" style={{ padding: 0, gap: 0, minWidth: 0 }}>

      {/* ── Main area (Full Width) ─── */}
      <main style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden', flex: 1, borderRadius: 0 }} className="glass">

        {legacyTimestamps && <LegacyTimestampBanner />}

        <WorkspaceControl
          active={workspaceSel}
          showSend={writeEnabled}
          wsConnected={isConnected}
          chromeOverlayRef={setWsChromeOverlayEl}
          brandPillHostRef={setWsBrandPillHostEl}
          pillElevated={elevateBufferPill}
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
        {isMonitorOpen && (() => {
          const pillHost = elevateBufferPill && wsBrandPillHostEl
            ? wsBrandPillHostEl
            : wsChromeOverlayEl;
          if (!pillHost) return null;
          return createPortal(
            <div
              ref={bufferPillWrapRef}
              data-tt-header-buffer=""
              data-elevated={elevateBufferPill ? 'true' : undefined}
              style={elevateBufferPill
                ? {
                    position: 'relative',
                    pointerEvents: 'auto',
                  }
                : {
                    position: 'absolute',
                    left: bufferPillLeft,
                    top: bufferPillTop,
                    transform: 'translateX(-50%)',
                    transition: bufferPillReady
                      ? 'top 0.32s cubic-bezier(0.4, 0, 0.2, 1), left 0.32s cubic-bezier(0.4, 0, 0.2, 1)'
                      : 'none',
                    opacity: bufferPillReady ? 1 : 0,
                    pointerEvents: 'auto',
                    maxWidth: 'min(100vw - 12rem, 28rem)',
                    zIndex: 1,
                  }}
            >
              {bufferStatusPill}
            </div>,
            pillHost,
          );
        })()}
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
        {writeEnabled && createPortal(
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
          sendPortalMountRef.current,
        )}
        {!isSendOpen && fixedTab === 'history' ? (
          <HistorySearch
            visibleColumns={historyVisibleColumns}
            onToggleColumn={toggleHistoryColumn}
            columnPrefNamespace={HISTORY_LIST_ID}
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
              onLastSeen={handleQuickTarget}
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
              onLastSeen={handleQuickTarget}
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
              <div
                ref={monitorRowRef}
                data-tt-monitor-row=""
                style={{ flex: 1, minHeight: 0, overflow: 'hidden', display: 'flex', position: 'relative' }}
              >

              {/* Chevron / master Power / "Filter": fixed metrics open and closed so
                  Power and title never shift. Matches FilterPanel header (0.75rem / 18px);
                  "Filter" uses FILTER_SET_NAME_TEXT_INSET so glyphs line up with set names. */}
              {isMonitorOpen && (
                <div
                  data-tt-header-filter-chrome=""
                  style={{
                  position: 'absolute', top: 0, left: 0, height: PANE_HEADER_H, zIndex: 2,
                  padding: 0,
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

              {/* Buffer status pill lives in the workspace chrome overlay so it
                  can animate under Spectrum KNX without covering ears/buttons. */}

              {/* Focus pane open: chevron sits in the Focus header (absolute on the
                  row). Closed: Search + chevron are in the center trailing flex
                  (listHeaderTrailing) so they cannot paint over Export. */}
              {isMonitorOpen && isFocusOpen && (
                <div
                  data-tt-header-focus-chrome=""
                  style={{
                  position: 'absolute', top: 0, right: 0, height: PANE_HEADER_H, zIndex: 2,
                  padding: 0,
                  boxSizing: 'border-box',
                  display: 'flex', alignItems: 'center', gap: '0.5rem',
                  pointerEvents: 'none',
                }}>
                  <div style={{
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    pointerEvents: 'auto',
                  }}>
                    <button
                      type="button"
                      className="icon-button"
                      onClick={() => setIsFocusOpen(open => !open)}
                      title="Toggle focus panel"
                      aria-label="Toggle focus panel"
                      style={{
                        color: focusToggleActive
                          ? 'var(--accent-primary)'
                          : 'var(--text-dim)',
                      }}
                    >
                      <ChevronLeft
                        size={18}
                        style={{ transform: 'scaleX(-1)' }}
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
                minWidthPx={filterPaneMinWidth > 0 ? filterPaneMinWidth : undefined}
                widthPx={showFilterPane ? (monitorRowLayout?.filter ?? undefined) : undefined}
                onWidthChange={px => applySideWidth('filter', px)}
                onWidthCommit={px => commitSideWidth('filter', px)}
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
                    lastSeenGas={targetLists.gas}
                    lastSeenDevices={targetLists.devices}
                    onLastSeenChange={handleLeafTargetChange}
                    onNavigateFocus={navigateFocus}
                    onNavigateVisualizer={navigateToVisualizer}
                    onNavigateLastSeen={navigateToTarget}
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
                    onContentMinWidthChange={handleFilterContentMinWidth}
                  />
              </ResizablePane>

              {/* Content body */}
              <HeaderActionsSlotContext.Provider value={headerActionsEl}>
              <div
                data-tt-monitor-center=""
                style={{
                  // With side panes open the row layout owns all three widths
                  // (flex-grow would steal space meant for equal side growth).
                  flex: monitorRowLayout && (showFilterPane || showFocusPane) ? '0 0 auto' : 1,
                  width: monitorRowLayout && (showFilterPane || showFocusPane)
                    ? monitorRowLayout.center
                    : undefined,
                  // Never force the center wider than the row — a CSS minWidth
                  // above the parent makes trailing (Export) slide under the
                  // Focus chrome. Layout math still uses monitorCenterMinWidth.
                  minWidth: 0,
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  /* Flush to the pane edges — no left/right inset. */
                  paddingLeft: 0,
                  paddingRight: 0,
                  boxSizing: 'border-box',
                }}
              >
                {isVisualizerOpen ? (
                  <div style={{
                    flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column',
                  }}>
                    <div style={{
                      flex: 1, minHeight: 0, minWidth: 0, display: 'flex', flexDirection: 'column',
                      position: 'relative',
                    }}>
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
                          transition: 'height 0.15s',
                          pointerEvents: 'none',
                          zIndex: PANE_SEAM_Z,
                        }}
                      />
                    )}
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
                          zIndex: PANE_SEAM_Z,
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
                        borderBottom: '1px solid var(--tt-header-rule, var(--border-color))',
                      }}
                    >
                      <div
                        data-tt-header-leading=""
                        style={{
                          flex: '1 1 0',
                          minWidth: 0,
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
                          // Hug trailing chrome; leftover width goes to ears.
                          flex: '0 0 auto',
                          flexShrink: 0,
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
                  <Visualizer
                    key={visuCtxId}
                    viewId={visuCtxId}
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
                    viewDeleteControl={viewDeleteControl}
                  />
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
                    }}
                  >
                    <div style={{
                      flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
                      position: 'relative',
                    }}>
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
                          transition: 'height 0.15s',
                          pointerEvents: 'none',
                          zIndex: PANE_SEAM_Z,
                        }}
                      />
                    )}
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
                          zIndex: PANE_SEAM_Z,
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
                          zIndex: PANE_SEAM_Z,
                        }}
                      />
                    )}
                    <TelegramTable
                    key={listCtxId}
                    columnPrefNamespace={listCtxId}
                    onColumnLayoutChange={handleColumnLayoutChange}
                    headerLeading={listHeaderLeading}
                    headerTrailing={listHeaderTrailing}
                    viewDeleteControl={viewDeleteControl}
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
                    onQuickTarget={handleQuickTarget}
                    onRowFocus={handleRowFocus}
                    onRowFocusFilter={handleRowFocusFilter}
                    focusedSources={focusDevices}
                    focusedTargets={focusGas}
                    visualizedSources={visualizedDevices}
                    visualizedTargets={selectedVisualizationTargets}
                    targetSources={targetLists.devices}
                    targetTargets={targetLists.gas}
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
                    onSheetMinWidthChange={setTableSheetMinWidth}
                  />
                    </div>
                  </div>
                )}
              </div>
              </HeaderActionsSlotContext.Provider>

              <ResizablePane
                open={showFocusPane}
                prefKey="focus-pane-width"
                edge="start"
                minWidthPx={focusPaneMinWidth > 0 ? focusPaneMinWidth : undefined}
                widthPx={showFocusPane ? (monitorRowLayout?.focus ?? undefined) : undefined}
                onWidthChange={px => applySideWidth('focus', px)}
                onWidthCommit={px => commitSideWidth('focus', px)}
              >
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
                  focusFilterGas={fixedList.focusFilterGas}
                  onFocusFilterGasChange={setFixedFocusFilterGas}
                  focusFilterDevices={fixedList.focusFilterDevices}
                  onFocusFilterDevicesChange={setFixedFocusFilterDevices}
                  sourceFocusOn={fixedList.sourceFocusOn}
                  targetFocusOn={fixedList.targetFocusOn}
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
                  lastSeenGas={targetLists.gas}
                  lastSeenDevices={targetLists.devices}
                  onLastSeenGasChange={handleTargetGasChange}
                  onLastSeenDevicesChange={handleTargetDevicesChange}
                  visualizedGas={selectedVisualizationTargets}
                  onVisualizedGasChange={setSelectedVisualizationTargets}
                  visualizedDevices={visualizedDevices}
                  onVisualizedDevicesChange={setVisualizedDevices}
                  onClearVisualized={handleClearVisualized}
                  onNavigateList={navigateFocusPaneToList}
                  onFocusFilterNavigate={(armed) => navigateFocusPaneFilter(focusTab, armed)}
                  onNavigateVisualizer={navigateToVisualizer}
                  onNavigateLastSeen={navigateToTarget}
                  onNavigateFocus={openFocusPane}
                  onContentMinWidthChange={handleFocusContentMinWidth}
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
          /* Same opaque stack as the active panel tab (.tt-panel-tab[aria-selected]). */
          --tt-tab-surface:
            linear-gradient(var(--bg-tag), var(--bg-tag)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          background: var(--tt-tab-surface);
          color: var(--text-dim);
          cursor: pointer;
          flex-shrink: 0;
          z-index: 2;
        }
        .tt-send-dock:hover { color: var(--text-main); }
        /* Closed ear: workspace tabs cover the first pixel. The next pixel
           is the header surface — independent of the ear's body fill. */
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
          /* Body stays on the active-tab surface; open state only changes
             color / top seam (ear paints over the row's top line). */
          border-top-color: transparent;
        }
        [data-tt-workspace][data-send-dock-open="true"] [data-tt-monitor-row] {
          box-shadow: inset 0 1px 0 var(--border-color);
        }
        /* Header rule sits behind the ears; active ear covers it so tab→panel
           reads as one surface (no visible bottom edge on the selected ear). */
        [data-tt-header]:has([data-tt-panel-tabs]) {
          --tt-header-rule: transparent;
          position: relative;
        }
        [data-tt-header]:has([data-tt-panel-tabs])::after {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          bottom: 0;
          height: 1px;
          background: var(--border-color);
          pointer-events: none;
          z-index: 0;
        }
        .tt-panel-tabs {
          position: relative;
          z-index: 1;
          display: flex;
          align-items: flex-end;
          /* basis 0: take only remaining leading space so pack sees a real
             clientWidth; auto-basis grew with every ear and never overflowed. */
          flex: 1 1 0%;
          min-width: 0;
          max-width: 100%;
          height: 100%;
        }
        /* Inactive ears: opaque stand-in for the tt-header / status-pill band
           (glass panel once). Active ear matches content chrome (column header,
           QI, visu TimeBrush): --bg-tag on glass. Exactly one ear is active. */
        .tt-panel-tab {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          box-sizing: border-box;
          /* Never flex-shrink: compressed ears lie to pack (allFit stays true). */
          flex: 0 0 auto;
          /* Grow upward inside the unchanged tt-header band (flex-end). */
          height: 30px;
          margin: 0;
          padding: 0 0.85rem;
          border: 1px solid var(--border-color);
          border-bottom-width: 0;
          border-radius: 7px 7px 0 0;
          background:
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          color: var(--text-dim);
          cursor: pointer;
          z-index: var(--tt-tab-z, 0);
        }
        .tt-panel-tab + .tt-panel-tab { margin-left: -0.35rem; }
        .tt-panel-tab:not([aria-selected="true"]):hover { color: var(--text-main); }
        .tt-panel-tab[aria-selected="true"] {
          /* Above every ear's --tt-tab-z and the header rule; taller, grows upward. */
          z-index: 20;
          height: 33px;
          padding-left: 0.95rem;
          padding-right: 0.95rem;
          color: var(--accent-primary);
          border-bottom-width: 0;
          /* Opaque stand-in for --bg-tag + backdrop-filter on the glass panel.
             --bg-panel is doubled: col header / QI / visu sheet blur the panel
             tint a second time under --bg-tag. */
          --tt-tab-surface:
            linear-gradient(var(--bg-tag), var(--bg-tag)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            linear-gradient(var(--bg-panel), var(--bg-panel)),
            var(--bg-dark);
          background: var(--tt-tab-surface);
        }
        /* Opaque bridge over the behind-ears rule into the panel. Do not use
           semi-transparent --bg-tag here — it reads as a grey hairline. */
        .tt-panel-tab[aria-selected="true"]::after {
          content: '';
          position: absolute;
          left: 0;
          right: 0;
          bottom: -1px;
          height: 2px;
          background: var(--tt-tab-surface);
          pointer-events: none;
        }
        .tt-panel-tab-extra[aria-selected="true"] {
          /* Same band as idle extras — the shared 33px active ear collides with the workspace tabs. */
          height: 28px;
          padding-left: 0.55rem;
          padding-right: 0.55rem;
          /* Extra ears: selection chrome only — label stays accent solely for the active target. */
          color: var(--text-main);
        }
        /* Non-target extras: name a bit below center, left-aligned.
           2px shorter than icon ears — same clearance under the workspace tabs. */
        .tt-panel-tab-extra {
          height: 28px;
          align-items: center;
          justify-content: flex-start;
          gap: 0;
          padding: 0 0.45rem 1px;
        }
        /* FLIP slide (+ ↔ chevron): keep the moving target above siblings. */
        .tt-panel-tab-extra[data-tt-ear-flipping] {
          z-index: 30;
          pointer-events: none;
          will-change: transform;
        }
        /* Additional ears: drag to reorder (first extra stays undeletable). */
        .tt-panel-tab-movable { cursor: grab; }
        .tt-panel-tab-extra.drag-source { opacity: 0.4; }
        .tt-panel-tab-extra.drop-before {
          box-shadow: inset 3px 0 0 var(--accent-primary);
        }
        .tt-panel-tab-extra.drop-after {
          box-shadow: inset -3px 0 0 var(--accent-primary);
        }
        .tt-panel-tab-extra:not(:has(.tt-panel-tab-target.active)):not(:hover):not(:focus-within) .tt-panel-tab-name,
        .tt-panel-tab-extra:not(:has(.tt-panel-tab-target.active)):not(:hover):not(:focus-within) .tt-panel-tab-input {
          transform: translateY(4px);
        }
        /* Targeted extras unchanged: name on the bottom edge, crosshair above.
           Non-target hover/focus-within (rename): same bottom+icon stack. */
        .tt-panel-tab-extra:has(.tt-panel-tab-target.active),
        .tt-panel-tab-extra:not(:has(.tt-panel-tab-target.active)):hover,
        .tt-panel-tab-extra:not(:has(.tt-panel-tab-target.active)):focus-within {
          align-items: flex-end;
        }
        .tt-panel-tab-name {
          max-width: 8rem;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
          font-size: 0.68rem;
          font-weight: 400;
          letter-spacing: -0.01em;
          line-height: 1;
          text-align: left;
        }
        .tt-panel-tab-extra:has(.tt-panel-tab-target.active) .tt-panel-tab-name,
        .tt-panel-tab-extra:has(.tt-panel-tab-target.active) .tt-panel-tab-input {
          color: var(--accent-primary);
        }
        .tt-panel-tab-input {
          min-width: 4ch;
          max-width: 18rem;
          height: 16px;
          box-sizing: border-box;
          padding: 0 0.25rem;
          margin-bottom: 0;
          font: inherit;
          font-size: 0.68rem;
          color: var(--text-main);
          background: var(--bg-dark);
          border: 1px solid var(--accent-primary);
          border-radius: 4px;
          field-sizing: content;
        }
        /* Float above the label: top edge, horizontally centered in the ear. */
        .tt-panel-tab-target {
          position: absolute;
          top: 0;
          left: 50%;
          transform: translateX(-50%);
          z-index: 1;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 15px;
          height: 15px;
          padding: 0;
          border: none;
          border-radius: 3px;
          background: transparent;
          color: var(--text-dim);
          cursor: pointer;
          opacity: 0;
          pointer-events: none;
        }
        /* Inactive target: dim gray only while the ear is hovered/focused.
           Active target stays permanently visible and more prominent. */
        .tt-panel-tab-extra:hover .tt-panel-tab-target:not(.active),
        .tt-panel-tab-extra:focus-within .tt-panel-tab-target:not(.active) {
          opacity: 0.4;
          pointer-events: auto;
        }
        .tt-panel-tab-target:not(.active):hover {
          opacity: 0.65;
          color: var(--text-dim);
          background: var(--bg-tag);
        }
        .tt-panel-tab-target.active {
          opacity: 1;
          pointer-events: auto;
          width: 17px;
          height: 17px;
          color: var(--accent-primary);
        }
        .tt-panel-tab-target.active svg {
          width: 13px;
          height: 13px;
          stroke-width: 2.75;
        }
        .tt-panel-tab-target.active:hover {
          color: var(--accent-primary);
          background: var(--bg-tag);
        }
        .tt-panel-tab-add {
          height: 24px;
          padding: 0 0.4rem;
          align-self: flex-end;
        }
        /* Plus ↔ chevron morph (mode flip + menu-open tip). */
        .tt-panel-add-icon {
          position: relative;
          display: inline-grid;
          place-items: center;
          width: 13px;
          height: 13px;
        }
        .tt-panel-add-icon > svg {
          grid-area: 1 / 1;
          transition: opacity 0.2s ease, transform 0.22s ease;
        }
        .tt-panel-add-icon-plus {
          opacity: 1;
          transform: rotate(0deg) scale(1);
        }
        .tt-panel-add-icon-chevron {
          opacity: 0;
          transform: rotate(-90deg) scale(0.65);
        }
        .tt-panel-tab-add[data-tt-add-mode="chevron"] .tt-panel-add-icon-plus {
          opacity: 0;
          transform: rotate(90deg) scale(0.65);
        }
        .tt-panel-tab-add[data-tt-add-mode="chevron"] .tt-panel-add-icon-chevron {
          opacity: 1;
          transform: rotate(0deg) scale(1);
        }
        .tt-panel-tab-add[data-tt-add-mode="chevron"][data-tt-add-open] .tt-panel-add-icon-chevron {
          transform: rotate(180deg) scale(1);
        }
        @media (prefers-reduced-motion: reduce) {
          .tt-panel-add-icon > svg { transition: none; }
        }
        .tt-panel-add-wrap {
          position: relative;
          display: flex;
          align-items: flex-end;
          flex: 0 0 auto;
          height: 100%;
          z-index: var(--tt-tab-z, 0);
        }
        .tt-panel-add-wrap .tt-panel-tab { margin-left: -0.35rem; }
        /* Match SuggestionList / Werthilfe portaled menus. */
        .tt-panel-add-menu {
          position: fixed;
          box-sizing: border-box;
          display: flex;
          flex-direction: column;
          gap: 0;
          padding: 0.25rem;
          border: 1px solid var(--border-color);
          border-radius: 8px;
          background: var(--bg-panel);
          backdrop-filter: var(--glass-blur);
          box-shadow: var(--shadow-lg);
        }
        .tt-panel-add-row {
          display: flex;
          align-items: center;
          gap: 0.15rem;
          width: 100%;
          min-width: 0;
        }
        .tt-panel-add-row .tt-panel-add-option {
          flex: 1 1 auto;
          min-width: 0;
        }
        .tt-panel-add-option {
          display: flex;
          align-items: center;
          gap: 0.35rem;
          width: 100%;
          padding: 0.35rem 0.5rem;
          border: none;
          border-radius: 6px;
          background: transparent;
          color: var(--text-main);
          font-size: 0.78rem;
          font-weight: 400;
          line-height: 1.2;
          text-align: left;
          cursor: pointer;
          outline: none;
        }
        .tt-panel-add-option > span {
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
        .tt-panel-add-option:hover,
        .tt-panel-add-option:focus-visible {
          background: rgba(99, 102, 241, 0.18);
          outline: 1px solid var(--accent-primary);
        }
        .tt-panel-add-option svg,
        .tt-panel-add-delete svg {
          flex-shrink: 0;
          color: var(--text-dim);
          background: transparent !important;
          fill: none;
        }
        .tt-panel-add-option:hover svg,
        .tt-panel-add-option:focus-visible svg { color: var(--accent-primary); }
        .tt-panel-add-delete {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          flex: 0 0 auto;
          width: 28px;
          height: 28px;
          margin-right: 0.2rem;
          padding: 0;
          border: none;
          border-radius: 4px;
          background: transparent;
          color: var(--text-dim);
          cursor: pointer;
        }
        .tt-panel-add-delete:hover,
        .tt-panel-add-delete:focus-visible {
          color: var(--text-main);
          background: transparent;
        }
        .tt-panel-add-sep {
          height: 1px;
          margin: 0.25rem 0.4rem;
          background: var(--border-color);
        }
        .tt-view-delete {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          width: 28px;
          height: 28px;
          padding: 0;
          border: none;
          border-radius: 4px;
          background: transparent;
          color: var(--text-dim);
          cursor: pointer;
          flex-shrink: 0;
        }
        .tt-view-delete:hover { color: var(--text-main); background: var(--bg-panel); }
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
          flex-wrap: nowrap;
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
          flex-shrink: 0;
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
    </MonitorTargetNameContext.Provider>
    </TelegramFeedContext.Provider>
  );
}

export default App;
