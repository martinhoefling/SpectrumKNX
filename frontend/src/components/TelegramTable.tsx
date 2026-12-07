import React, {
  useMemo, useRef, useEffect, useLayoutEffect, useReducer, useState, useCallback, useSyncExternalStore,
  startTransition,
  type ReactNode,
} from 'react';
import { flushSync, createPortal } from 'react-dom';
import { elementScroll, useVirtualizer, type Virtualizer } from '@tanstack/react-virtual';
import type { Telegram } from '../hooks/useWebSocket';
import { COLLAPSE_MS, useCollapse } from '../hooks/useCollapse';
import { useThrottledValue } from '../hooks/useThrottledValue';
import { ChevronUp, ChevronDown, Filter, LineChart, List, X, Clock, Crosshair, Minus, Plus, Search, Settings } from 'lucide-react';
import { targetToggleTitle, useMonitorTargetName } from './monitorTargetContext';
import { CategoryPowerToggle, categoryPowerStyle } from './FilterPanel';
import { ThemedDatetimePicker } from './ThemedDatetimePicker';
import { RecentTextField } from './RecentTextField';
import { deltaFlagsActive, dptKey, effectiveDeltaContext, enabledFilters, hasActiveFilters, matchesTelegram, spCapsQfDelta, type ActiveFilters, type FilterOption } from '../types/filters';
import { SendToGaHost, SendToGaPopover, type ListScrollSnapshot } from './SendToGaPopover';
import { type LinkedRowStatus } from './WriteToBusPanel';
import type { SendCorrespondenceKey } from '../utils/sendCorrespondence';
import type { BusPayload, ValueDisplayMode } from '../utils/dptValues';
import { DATE_TIME_FACETS, type DateTimeFacet } from '../utils/timeFormat';
import { GotoTimeControl } from './GotoTimeControl';
import { layoutEdgePills, type EdgePillLayout } from '../utils/edgePills';
import { indexAgainstTimeSort } from '../utils/gotoTime';
import { telegramTimeMs } from '../utils/telegramTime';
import { bindListSelectionKeys, nextListSelection, selectionTargets } from '../utils/listSelectionKeys';
import { focusPowerAfterCount } from '../utils/focusPower';
import { DurationField } from './DurationField';
import { DateTimeFacetPair } from './DateTimeFacetPair';
import { BusValueFacetPair, DEFAULT_VALUE_FACETS } from './BusValueFacetPair';
import { effectiveTelegramDpt, projectDptByAddress } from '../utils/effectiveTelegramDpt';
import { enrichTelegramValueDisplay } from '../utils/telegramValueDisplay';
import { dptDescriptionLabel } from '../utils/dpt';
import {
  CONTEXT_MARK_COLOR,
  applyGotoMark,
  cycleMarkColorIndex,
  getLastPaletteColorIndex,
  isValidMarkColorIndex,
  markColorFromIndex,
  rememberPaletteColorIndex,
  setMarkColorIndex,
  type MarkColorIndexMap,
  type MarkColorValue,
} from '../utils/markColors';
import {
  ROW_OUTLINE_FLASH_CLASS,
  ROW_OUTLINE_FLASH_CSS,
  ROW_OUTLINE_FLASH_MS,
} from '../utils/rowOutlineFlash';
import {
  contextRailSigns,
  nextTriState,
  sideFlagsTristate,
  triStateAriaChecked,
  withSideKeys,
  type ContextRailParent,
  type TriState,
} from '../utils/contextSideFlags';
import { qfRecentKey } from '../utils/recentList';
import { getPref, setPref } from '../utils/prefs';
import type { SortKey, SortLevel, SortConfig } from '../utils/sortConfig';
import {
  activeQuickFilter,
  quickFilterNeedsReadOutcomes,
  DEFAULT_QUICK_FILTER_COLUMN_ENABLED,
  type QuickCellValue,
  type QuickFilterColumnEnabled,
  type QuickPatterns,
} from '../utils/quickFilter';
import { useTargetColors } from '../utils/targetColors';
import { anchorKey } from '../utils/anchorKey';
import { applyToggleMany, flashLoss, lossGesture, soloExclusiveTurnOn, toggleGesture, type ToggleGesture } from '../utils/toggleClick';
import {
  bucketOverview,
  overviewSample,
  paintOverviewColumns,
  type OverviewTheme,
} from '../utils/bufferOverview';
import {
  assignMatchStripeParity,
  buildStripeKeys,
  patchMatchStripeParity,
  patchStripeKeys,
} from '../utils/matchStripeParity';
import { downloadTelegramsCsv } from '../utils/telegramCsv';
import { useHeaderActionsSlot } from './HeaderActionsSlot';
import { ExportIcon } from './ExportIcon';
import { adjacentMark } from '../utils/adjacentMark';
import { edgeMembers, readListEdge, type ListEdge } from '../utils/listEdge';
import { createEdgeFilterCache, filterWithEdgeCache } from '../utils/liveTelegramView';
import { dropOrphanStructuralContextRows } from '../utils/selectVisibleTelegrams';
import { coveredByAnchors, createPausedVisState, syncPausedVisibility } from '../utils/pausedVisibility';
import { buildTelegramRows, patchTelegramRows, type TelegramRowOf } from '../utils/telegramRowDeltas';
import { buildRowKeys, patchRowKeys, type RowKeys } from '../utils/rowKeys';
import { peakAndTroughRate } from '../utils/peakRate';
import { formatDeltaFacet, rateDisplayValue, rateWindowMs, toDeltaFacetLabel } from '../utils/rateMode';
import { RateReadout, useRateMode } from './RateReadout';
import { columnFirstLine, type ColumnFirstLineContext } from '../utils/columnFirstLine';
import { moveColumn, readColumnOrderPref, writeColumnOrderPref } from '../utils/columnOrder';
import { listPrefKey } from '../utils/listColumnPrefs';
import { applyFitKeepTotalWidth, fitTelegramColumnWidthPx } from '../utils/fitTelegramColumnWidth';
import { applyWheelScrollY, wheelDeltaToPx } from '../utils/wheelScroll';
import {
  addrActionIconCount,
  addrActionsFitInColumn,
} from '../utils/addrActionStrip';
import {
  freezeHorizontalBarLayoutPx,
  freezeHorizontalSnapOffsetsPx,
  freezeStickyLeftPx,
  magnetSnapScrollLeft,
  resolveLastColumnTrack,
  parseFixColumnPref,
  resolveFreezeBoundaryColId,
  SHEET_FIT_SLACK_PX,
} from '../utils/freezeBoundary';
import { TT, ttTypeClass, ttDirectionClass, ttDptDotClass } from '../utils/telegramCellStyles';
import { PANE_HEADER_H, QUICK_FILTER_BAR_H, QUICK_FILTER_FIELD_H, TABLE_BAR_H, filterStatusRuleFadeStyle } from './ResizablePane';
import {
  classifyReadsInBuffer,
  isGroupRead,
  matchingResponse,
  readFollowKey,
  readHasLaterResponse,
  readOutcomeLabelSuffix,
  type ReadOutcome,
} from '../utils/groupValueEvents';
import { useGaReadResponseIndex } from './GaReadPhase';
import { EventTypeLabel } from './EventTypeLabel';
import { TelegramWhenJump } from './TelegramWhenJump';
import { ColumnSettingsDialog } from './ColumnSettingsDialog';
import { COLUMN_SETTINGS_DIALOG_W } from './columnSettings';

export type { SortKey, SortLevel, SortConfig };

/** Stable empty lists for throttled QI metrics while the bar is closed. */
const EMPTY_QI_ROWS: TelegramRowOf<Telegram>[] = [];
const EMPTY_QI_TELEGRAMS: Telegram[] = [];
/** QI figures while live-following: a few times a second, not every telegram. */
const QI_METRICS_INTERVAL_MS = 250;

interface TelegramTableProps {
  telegrams: Telegram[];
  /**
   * Telegrams that decide whether a visible Read is answered.
   * The live list passes the full buffer, including the pause backlog.
   * Omitted → the rows passed as `telegrams`.
   */
  readPhaseTelegrams?: Telegram[];
  visibleColumns: { [key: string]: boolean };
  /** Toggle one column from the column-header settings dialog. */
  onToggleColumn?: (col: string) => void;
  sortConfig: SortConfig;
  /** `additive` (ctrl/cmd-click) adds/toggles a sort level instead of replacing the whole config (#311). */
  onSort: (key: SortKey, opts?: { additive?: boolean }) => void;
  activeFilters: ActiveFilters;
  /**
   * Values that light the row filter icons. Defaults to `activeFilters`.
   * The live list passes the "Telegram List" filter-set selections.
   */
  filterIconFilters?: Pick<ActiveFilters, 'sources' | 'targets' | 'types' | 'dpts'>;
  onQuickFilter: (
    key: 'sources' | 'targets' | 'types' | 'dpts',
    value: string | number | readonly (string | number)[],
    gesture?: ToggleGesture,
  ) => void;
  /** Visualize a GA (`ga`) or device (`pa`). */
  onQuickVisualize: (address: string | readonly string[], mode?: 'ga' | 'pa', gesture?: ToggleGesture) => void;
  onQuickTarget?: (address: string | readonly string[], mode: 'ga' | 'pa', gesture?: ToggleGesture) => void;
  /** Toggle Focus selection for a device (`pa`) or GA (`ga`). */
  onRowFocus?: (address: string | readonly string[], mode: 'ga' | 'pa', gesture?: ToggleGesture) => void;
  /** Toggle Focus-panel filter for a device (`pa`) or GA (`ga`). */
  onRowFocusFilter?: (address: string | readonly string[], mode: 'ga' | 'pa', gesture?: ToggleGesture) => void;
  /** Enables the per-row "Send to this GA" quick popover; true only when the bus is writable (#214). */
  canSend?: boolean;
  /** Jump from the send popover's last-value timestamp to the telegram list. */
  onGotoTelegram?: (telegram: Telegram) => void;
  /** Live bus feed for the send popover's wait-for-read-response. */
  latestTelegram?: Telegram | null;
  /** Alt-click on a row send icon → toggle the send panel. */
  onAltSend?: () => void;
  /** Ctrl/Cmd-click on a row send icon → clear or insert that GA in the send panel. */
  onCtrlSend?: (info: {
    address: string;
    name?: string | null;
    dptMain?: number | null;
    dptSub?: number | null;
  }) => void;
  /** GAs present in the send panel (send-icon opaque/blue; panel open/closed irrelevant). */
  sendPanelAddresses?: ReadonlySet<string>;
  /** GAs with a live scheduled send-job (send-icon opaque, green). */
  activeSendJobAddresses?: ReadonlySet<string>;
  /** Live job status by GA — popover shows panel-like status when a job is active. */
  gaJobStatuses?: Record<string, LinkedRowStatus>;
  /** Linked send-panel row status while a popover job is active. */
  linkedStatus?: LinkedRowStatus | null;
  onScheduleCommit?: (draft: SendCorrespondenceKey & { name?: string | null }) => void;
  onWriteWithSchedule?: (
    draft: SendCorrespondenceKey & { name?: string | null },
    payload: BusPayload,
    opts?: { response?: boolean },
  ) => void;
  onReadWithSchedule?: (draft: SendCorrespondenceKey & { name?: string | null }) => void;
  onCancelLinked?: (rowId?: string) => void;
  onClearLinked?: (rowId?: string) => void;

  // Lifted Quick-Filter state (#280, #309, #341)
  quickFilterOpen?: boolean;
  onQuickFilterOpenChange?: (open: boolean) => void;
  quickFilterEnabled?: boolean;
  onQuickFilterEnabledChange?: (enabled: boolean) => void;
  quickPatterns?: QuickPatterns;
  onQuickPatternsChange?: (patterns: QuickPatterns) => void;
  /** Edits the Quick-Filter Time-Delta-Context window (#309, #371), clamped
   * to the sidepanel max (`deltaBeforeMs` / `deltaAfterMs`). */
  onDeltaContextChange?: (qfDeltaBeforeMs: number, qfDeltaAfterMs: number) => void;
  /** Toggles the window on/off without losing the entered values (#318). */
  onDeltaContextEnabledChange?: (enabled: boolean) => void;

  // Lifted Follow / Anchor state (#203, #341)
  listFollow?: boolean;
  onListFollowChange?: (follow: boolean) => void;
  listAnchorKey?: string | null;
  /** Viewport offset (px from scrollport top) of `listAnchorKey` when last reported. */
  listAnchorOffset?: number;
  /** Second arg is the row's viewport offset; omitted when the caller only clears the key. */
  onListAnchorKeyChange?: (key: string | null, offset?: number) => void;
  /** Buffer snapshot is frozen; the pause backlog feeds the jump-to-live pill. */
  isPaused?: boolean;
  /** User latched Pause (manual); blocks auto live-follow from newest visibility. */
  isManualPause?: boolean;
  /** Master filter toggle. Backlog rows are matched against `activeFilters` only while this is on. */
  filtersEnabled?: boolean;
  /** Telegrams ingested since the buffer snapshot was frozen. */
  pausedCount?: number;
  /**
   * Pause backlog (newest first). Stable array, mutated in place; pair with
   * `pausedCount` so the pill can classify each arrival without copying it.
   */
  pausedTelegrams?: Telegram[];
  /** Reach the frozen live edge while auto-paused: flush without forcing follow. */
  onPauseFlush?: () => void;
  /**
   * Metered flush while auto-paused: reveal the oldest `n` backlog telegrams
   * (snapshot stays frozen otherwise). The table feeds the backlog in a few
   * rows per fill-axis gesture so it scrolls in line by line; the parent
   * resumes playing once the backlog is empty. A plain newer-pill click while
   * manually paused asks for the whole backlog and stays paused. Without it,
   * the whole backlog is flushed via `onPauseFlush`.
   */
  onPauseReveal?: (n: number) => void;
  /**
   * Newer-pill resume. Called for auto-pause and for a Ctrl-click during
   * manual pause. A plain click while manually paused does not call this.
   */
  onJumpToLive?: () => void;

  // Lifted icon-rail marks (#310): independent of mouse selection.
  markedKeys?: string[];
  onMarkedKeysChange?: (keys: string[]) => void;
  // Lifted mouse selection (cell clicks): wash / latest / range / scroll pin.
  mouseSelectedKeys?: string[];
  onMouseSelectedKeysChange?: (keys: string[]) => void;
  lastSelectedKey?: string | null;
  onLastSelectedKeyChange?: (key: string | null) => void;

  // Lifted Quick Info Bar open state (#311, #341)
  infoBarOpen?: boolean;
  onInfoBarOpenChange?: (open: boolean) => void;

  // Lifted per-message Time-Delta-Context flags (#319), one list per side:
  // keys of telegrams individually flagged to always anchor a context window
  // around themselves. + is the after side, − the before side.
  flaggedBeforeKeys?: string[];
  onFlaggedBeforeKeysChange?: (keys: string[]) => void;
  flaggedAfterKeys?: string[];
  onFlaggedAfterKeysChange?: (keys: string[]) => void;

  /** Row colours (anchorKey → palette index), set from the row icon rail. */
  markColorIndices?: MarkColorIndexMap;
  onMarkColorIndicesChange?: (next: MarkColorIndexMap) => void;

  /** Project group addresses: DPT fallback for telegrams without a DPT of their own. */
  projectTargets?: readonly FilterOption[];
  /** Project physical addresses (devices) for QI source totals when an ETS project is loaded. */
  projectSources?: readonly FilterOption[];
  /** Whether an ETS project is loaded — gates the project half of QI source/target totals. */
  projectLoaded?: boolean;

  /** Switch the Focus panel to Devices (`pa`) or Group Addresses (`ga`). */
  onFocusCategorySelect?: (category: 'ga' | 'pa') => void;
  /**
   * Devices whose Focus-panel filter toggle is on. While the SOURCE header
   * toggle is set, the list keeps only these sources.
   */
  focusSourceAddresses?: readonly string[];
  /**
   * Group addresses whose Focus-panel filter toggle is on. While the TARGET
   * header toggle is set, the list keeps only these targets.
   */
  focusTargetAddresses?: readonly string[];
  /** Replace the Focus-panel filter toggles for devices (SOURCE header). */
  onFocusSourceAddressesChange?: (addresses: string[]) => void;
  /** Replace the Focus-panel filter toggles for group addresses (TARGET header). */
  onFocusTargetAddressesChange?: (addresses: string[]) => void;
  /**
   * SOURCE / TARGET column-header Focus-filter power. Lifted so Visu↔list
   * remounts keep on / armed; omit for uncontrolled (tests).
   */
  sourceFocusOn?: boolean;
  onSourceFocusOnChange?: (on: boolean) => void;
  targetFocusOn?: boolean;
  onTargetFocusOnChange?: (on: boolean) => void;
  /** Devices currently focused (Focus checkbox). Lights the row Focus button. */
  focusedSources?: readonly string[];
  /** GAs currently focused. Lights the row Focus button. */
  focusedTargets?: readonly string[];
  /** Devices with visualize on. Lights the row Visu button. */
  visualizedSources?: readonly string[];
  /** GAs with visualize on. */
  visualizedTargets?: readonly string[];
  /** Addresses toggled on for the active target (mode selects PA vs GA). */
  targetSources?: readonly string[];
  /** GAs toggled on for the active target (lights the TARGET-column toggle). */
  targetTargets?: readonly string[];
  /** Global "all" state of the Time-Delta-Context (#319): every row that is
   * not itself context anchors a window, whether flagged or not. */
  contextForAllMatches?: boolean;
  onContextForAllMatchesChange?: (all: boolean) => void;

  /** Keys (via the same anchor identity) of rows present only as unfiltered
   * Time-Delta-Context around a match/flag, not because they matched the
   * active filters themselves — marked with a distinct background (#343). */
  contextKeys?: ReadonlySet<string>;

  /**
   * Identity of everything that decides which telegrams are listed (filters,
   * Quick Filter, context, marks). A new identity together with a changed list
   * is a change of the selection, not live traffic: the view is then held on
   * the pin row.
   */
  displayKey?: unknown;

  /** Center this telegram in the visible list. `id` changes on every request
   * so repeating the same telegram jumps again. The row is marked only when
   * that exact telegram is still in the filtered list. */
  gotoRequest?: ListGotoRequest | null;
  /**
   * Parent-owned jump mark. A time jump calls this instead of writing marks
   * here. A telegram `gotoRequest` is already marked by the parent, so the
   * table only scrolls.
   */
  onGotoMark?: (key: string) => void;

  quickColumnEnabled?: QuickFilterColumnEnabled;
  onQuickColumnEnabledChange?: (v: QuickFilterColumnEnabled) => void;

  /**
   * Toolbar above the column headers (not the column-header row).
   * `headerLeading` stays on the left, `headerCenter` is centered,
   * `headerTrailing` on the right (actions + closed Focus chrome).
   */
  headerLeading?: ReactNode;
  headerCenter?: ReactNode;
  headerTrailing?: ReactNode;
  /**
   * Additional-view trash: absolute top-right of the list chrome just below
   * the ear header (stable across QI open/close). Does not reserve layout.
   */
  viewDeleteControl?: ReactNode;

  /**
   * Bottom of the orange/gray status rule in px from the top of the telegram
   * chrome — for the filter pane status seam. Meets the QF bar when that rule
   * is on; otherwise the column header when a Focus filter is filtering; else
   * the shared pane header.
   */
  onFilterStatusSeamTopChange?: (topPx: number) => void;
  /**
   * Namespace for the persisted column layout (widths, order, line order,
   * repeat-blank): keys become `list.<namespace>.*`. Absent → the legacy
   * global keys. Read once on mount, so remount (React `key`) per list.
   */
  columnPrefNamespace?: string;
  /**
   * When the table writes order / widths / fix / line-order / repeat-blank,
   * also report the patch so the host can keep catalog SoT in sync (A1).
   * Prefs are still written here; the host mirrors into `columnConfig`.
   */
  onColumnLayoutChange?: (patch: {
    order?: string[];
    widths?: Record<string, number>;
    lineOrder?: unknown;
    repeatBlank?: string[];
    fixColumn?: string | null;
    columnSeparators?: boolean;
    contentPadding?: boolean;
  }) => void;
  /**
   * Ideal center width so every column fits at its current width (rail +
   * columns). Overlay scrollbars do not add gutter. Used by the monitor row
   * layout — column widths themselves are never changed on window resize.
   */
  onSheetMinWidthChange?: (px: number) => void;
}

export interface ListGotoRequest {
  id: number;
  /** The telegram to center and mark. */
  telegram?: Telegram;
  /** Without a telegram: jump to the row against the time sort (#282, #566). */
  timeMs?: number;
}

type ColId = 'time' | 'delta' | 'source' | 'target' | 'type' | 'dpt' | 'value';

/** A row on screen: its key and where its top edge sits in the viewport. */
interface ViewSnapRow {
  key: string;
  offset: number;
  size: number;
  source: string;
  target: string;
}

/** A row a reshape may hold in place, in pin order. */
interface PinCandidate {
  key: string;
  offset: number;
}

const EMPTY_CELL: QuickCellValue = { top: '', bottom: '' };

interface ColumnDef {
  id: ColId;
  label: string;
  sortKey?: SortKey;
  defaultWidth: number;
  minWidth: number;
  /** key in visibleColumns that toggles this column (undefined = always visible) */
  visibleKey?: string;
}

// Ordered column definitions — drives both header and body so they cannot drift.
const COLUMNS: ColumnDef[] = [
  { id: 'time', label: 'Time', sortKey: 'timestamp', defaultWidth: 120, minWidth: 90 },
  { id: 'delta', label: 'Δt', defaultWidth: 100, minWidth: 60, visibleKey: 'delta' },
  { id: 'source', label: 'Source', sortKey: 'source_address', defaultWidth: 190, minWidth: 90 },
  { id: 'target', label: 'Target', sortKey: 'target_address', defaultWidth: 230, minWidth: 90 },
  { id: 'type', label: 'Type', sortKey: 'simplified_type', defaultWidth: 110, minWidth: 80, visibleKey: 'type' },
  { id: 'dpt', label: 'DPT', sortKey: 'dpt_name', defaultWidth: 150, minWidth: 80, visibleKey: 'dpt' },
  { id: 'value', label: 'Value', sortKey: 'value_numeric', defaultWidth: 220, minWidth: 120 },
];

const COL_SORT_KEY: Record<string, string | undefined> = Object.fromEntries(
  COLUMNS.map(c => [c.id, c.sortKey]),
);
const FREEZEABLE_COL_IDS = COLUMNS.map(c => c.id);
const FREEZE_COL_Z = 2;
const FREEZE_RAIL_Z = 3;
/** Pull scrollLeft to a column edge when within this many px of a snap point. */
const H_SNAP_MAGNET_PX = 56;
/** Opaque page chrome under sticky freeze cells (theme panel/tag colours are translucent). */
const FREEZE_OPAQUE_BASE = 'var(--bg-dark)';

/**
 * Sticky freeze cells must fully obscure scrolled neighbours. Theme tokens like
 * `--bg-panel` / `--bg-tag` are translucent — layer any wash over opaque `--bg-dark`.
 */
function opaqueFreezeBackground(wash?: string | null): string {
  if (!wash || wash === 'transparent') return FREEZE_OPAQUE_BASE;
  return `linear-gradient(${wash}, ${wash}), ${FREEZE_OPAQUE_BASE}`;
}

const COLUMN_WIDTHS_PREF = 'columnWidths';
const FIX_COLUMN_PREF = 'telegramTable.fixColumn';
const COLUMN_SEPARATORS_PREF = 'telegramTable.columnSeparators';
const CONTENT_PADDING_PREF = 'telegramTable.contentPadding';

function readBoolPref(key: string, fallback: boolean): boolean {
  try {
    const raw = getPref(key);
    if (!raw) return fallback;
    const v = JSON.parse(raw);
    return typeof v === 'boolean' ? v : fallback;
  } catch {
    return fallback;
  }
}

/** Columns whose two body lines share one order with the QF top/bottom pair. */
type LineOrderCol = 'type' | 'source' | 'target' | 'dpt' | 'delta';
type LineOrder = 'natural' | 'swapped';
const LINE_ORDER_COLS: readonly LineOrderCol[] = ['type', 'source', 'target', 'dpt', 'delta'];
const LINE_ORDER_PREF = 'telegramTable.columnLineOrder';
const REPEAT_BLANK_PREF = 'telegramTable.repeatBlank';
const REPEAT_BLANK_IDS: readonly ColId[] = ['time', 'delta', 'source', 'target', 'type', 'dpt', 'value'];
const DEFAULT_LINE_ORDERS: Record<LineOrderCol, LineOrder> = {
  type: 'natural', source: 'natural', target: 'natural', dpt: 'natural', delta: 'natural',
};
function readLineOrders(key: string): Record<LineOrderCol, LineOrder> {
  try {
    const raw = getPref(key);
    if (!raw) return { ...DEFAULT_LINE_ORDERS };
    const parsed = JSON.parse(raw) as Partial<Record<LineOrderCol, LineOrder>>;
    const next = { ...DEFAULT_LINE_ORDERS };
    for (const id of LINE_ORDER_COLS) {
      if (parsed[id] === 'swapped' || parsed[id] === 'natural') next[id] = parsed[id];
    }
    return next;
  } catch {
    return { ...DEFAULT_LINE_ORDERS };
  }
}
function readRepeatBlank(key: string): Set<ColId> {
  try {
    const raw = getPref(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is ColId => REPEAT_BLANK_IDS.includes(id as ColId)));
  } catch {
    return new Set();
  }
}
function isLineOrderCol(id: ColId): id is LineOrderCol {
  return (LINE_ORDER_COLS as readonly string[]).includes(id);
}


/** Left icon rail shared by list chrome / column header / QF / QI bars. */
export const TABLE_ICON_RAIL_WIDTH = '1.25rem';
const RAIL_WIDTH = TABLE_ICON_RAIL_WIDTH;

const qfInputClass = (value: string) =>
  `quick-filter-bar-input${value === '' ? ' idle' : ''}`;

// Keys that scroll a list. Modifiers must not count: ctrl-click on a toolbar
// button is not the user scrolling (#435).
const SCROLL_KEYS = new Set(['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown', ' ']);

const getDPTLabel = (dpt_main: number | null) => {
  if (dpt_main === 1) return 'DPT 1.x – Binary / Switch';
  if (dpt_main === 5) return 'DPT 5.x – 8-bit unsigned';
  if (dpt_main === 9) return 'DPT 9.x – 2-byte float';
  if (dpt_main != null) return `DPT ${dpt_main}.x`;
  return 'Unknown DPT';
};

type TelegramRow = TelegramRowOf<Telegram>;

/**
 * Fixed list-row height for the virtualizer: two-line `cellBox`
 * (pad + L1 + gap + L2) + 1px border. Every row is the same height, so there
 * is no per-row ResizeObserver — measuring on every scroll mount was a major
 * source of list jank at full buffer. Canonical rem is 16px.
 */
export const ROW_HEIGHT_PX = Math.round((0.25 * 2 + 1.4 + 1.05 + 0.05) * 16) + 1;
/** Order argument for a click that does not take a Shift range. */
const EMPTY_ROW_KEYS: readonly string[] = [];
/** Fill-axis overscroll rubber; rubber-bands back to the edge telegram. */
const FILL_RUBBER_PX = Math.round(ROW_HEIGHT_PX / 2);
/** Stable empty backlog so a missing prop does not change identity every render. */
const EMPTY_PAUSED: Telegram[] = [];
const EDGE_SCROLL_EPS = 20;
/**
 * Most filter-visible pause-backlog rows merged per step. Must stay below the
 * virtualizer's overscan: the rows on screen are then still rendered after the
 * insert has shifted the rendered window by that many rows.
 */
const REVEAL_MAX = 8;
/**
 * Backlog feed-ahead, in viewport heights of merged rows lying ahead of the
 * viewport on the way to the live edge: a feed run starts below LOW and tops
 * up to HIGH, so the rows are already there when the scroll reaches them.
 */
const FEED_LOW_VIEWPORTS = 1;
const FEED_HIGH_VIEWPORTS = 1.5;
/** Clamped gesture travel is paid out per frame: this share of the rest, at least MIN px. */
const OWED_STEP_SHARE = 0.3;
const OWED_MIN_STEP_PX = 2;
/** Most clamped travel held at once (a key held down at the stop), in viewport heights. */
const OWED_MAX_VIEWPORTS = 2;
/** Clamped travel that could not be paid out after this long is dropped. */
const OWED_TIMEOUT_MS = 1500;
/** How long the browser's own scroll animation is assumed to be still running. */
const NATIVE_SCROLL_MS = 350;
/** A key press counts as having scrolled the list if it moves within this time. */
const KEY_SCROLL_CONFIRM_MS = 300;
/** A requested backlog batch that has not landed after this long is given up. */
const REVEAL_TIMEOUT_MS = 300;
/** Share of the viewport a page key (PageUp/PageDown/Space) scrolls in Chromium. */
const PAGE_STEP_SHARE = 0.875;
/** Px a line key (arrow up/down) scrolls. */
const KEY_LINE_PX = 40;
/** Visual scrollbar track width (overlay thumb; does not reserve layout). */
const LIST_SB_WIDTH_PX = 8;
/** Buffer overview under the thumb — a touch wider so the three stripes read. */
const LIST_OVERVIEW_WIDTH_PX = 16;
/** Thumb is never shorter than this, so a long buffer stays easy to grab. */
export const LIST_SB_THUMB_MIN_PX = 32;

/** Thumb height: the viewport's share of the bar, but never shorter than `LIST_SB_THUMB_MIN_PX`. */
function overlayThumbBox(clientHeight: number, scrollHeight: number): { thumbHeight: number } {
  const proportional = scrollHeight > 0 ? (clientHeight / scrollHeight) * clientHeight : clientHeight;
  const thumbHeight = Math.min(clientHeight, Math.max(LIST_SB_THUMB_MIN_PX, proportional));
  return { thumbHeight };
}

/**
 * Top of the thumb so its centre sits on the same fraction of the bar as the
 * viewport's centre sits in the buffer. The overview stripes use that scale,
 * so a mark under the thumb's centre is the telegram in the middle of the view.
 * The thumb may overhang the bar; the track clips it.
 */
function overlayThumbTop(clientHeight: number, scrollHeight: number, scrollTop: number, thumbHeight: number): number {
  if (scrollHeight <= 0) return 0;
  const center = ((scrollTop + clientHeight / 2) / scrollHeight) * clientHeight;
  return center - thumbHeight / 2;
}
/** CSS default for one DOM_DELTA_LINE when an overlay must scroll the port itself. */
const WHEEL_LINE_PX = 16;

function wheelAxisPx(delta: number, mode: number, pagePx: number): number {
  if (mode === WheelEvent.DOM_DELTA_LINE) return delta * WHEEL_LINE_PX;
  if (mode === WheelEvent.DOM_DELTA_PAGE) return delta * pagePx;
  return delta;
}
/** Gap between the live edge and the floating newer pill / pause label. */
const EDGE_PILL_INSET = '1rem';

function timeMs(timestamp: string): number {
  return new Date(timestamp).getTime();
}

function overviewThemeOf(el: Element): OverviewTheme {
  const cs = getComputedStyle(el);
  const pick = (name: string, fallback: string) => cs.getPropertyValue(name).trim() || fallback;
  return {
    accent: pick('--accent-primary', '#6366f1'),
    warning: pick('--warning', '#f59e0b'),
    // Colourless marks: light grey (`--text-dim`), not the bright main text.
    dim: pick('--text-dim', '#94a3b8'),
  };
}

/**
 * The newer-pill count, held outside the table's render. It depends on the
 * final scroll position of a commit, which is only known once the table has
 * rendered and compensated for inserted rows. A store lets just the pill
 * re-render for it, and the pill keeps showing the previous count — the right
 * one, since merging moves rows from the backlog into the list without
 * changing how many are newer — instead of a stale sum in between.
 */
interface CountStore {
  get: () => number;
  set: (next: number) => void;
  subscribe: (listener: () => void) => () => void;
}

function createCountStore(): CountStore {
  let value = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => value,
    set: next => {
      if (next === value) return;
      value = next;
      for (const listener of listeners) listener();
    },
    subscribe: listener => {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

interface NewerPillProps {
  store: CountStore;
  liveEdge: 'top' | 'bottom';
  isManualPause: boolean;
  onJump: (e: React.MouseEvent) => void;
  attachWheel: (node: HTMLElement | null) => (() => void) | undefined;
  /** Measured row. `null` until the host has laid the pills out. */
  layout: EdgePillLayout | null;
}

/** Jump-to-live pill: how many telegrams are newer than what is on screen. */
function NewerPill({ store, liveEdge, isManualPause, onJump, attachWheel, layout }: NewerPillProps) {
  const count = useSyncExternalStore(store.subscribe, store.get);
  if (count <= 0) return null;
  const newerLeft = layout?.newerLeft;
  const shifted = newerLeft != null;
  return (
    <button
      onClick={onJump}
      className="jump-to-live-pill"
      data-jump-to-live-pill=""
      ref={attachWheel}
      data-edge={liveEdge}
      style={{
        position: 'absolute',
        zIndex: 20,
        left: shifted ? newerLeft : '50%',
        transform: shifted ? undefined : 'translateX(-50%)',
        [liveEdge]: layout ? layout.newerEdge : '1rem',
      }}
      title={isManualPause
        ? 'Jump to the newest telegram. Ctrl-click resumes.'
        : 'Jump back to the live edge'}
    >
      {liveEdge === 'top' ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
      {count.toLocaleString()} {count === 1 ? 'newer telegram' : 'newer telegrams'}
    </button>
  );
}

interface RowExtent {
  start: number;
  end: number;
}

/**
 * Merged rows completely scrolled out toward the fill axis (partial overlap
 * does not count). `rows` is the virtualizer's layout of all rows, in px from
 * the top of the row block; `viewTop` is the viewport's top in the same
 * coordinates. Binary search, so independent of what is rendered right now.
 */
function countMergedScrolledOut(
  liveEdge: 'top' | 'bottom',
  viewTop: number,
  clientHeight: number,
  rows: readonly RowExtent[],
): number {
  const count = rows.length;
  if (count === 0 || clientHeight <= 0) return 0;
  // Rows not laid out yet (all size 0) share one offset; nothing can be said.
  if (rows[count - 1].end <= rows[0].start) return 0;
  let lo = 0;
  let hi = count;
  if (liveEdge === 'top') {
    // First row that reaches into the viewport: everything before it is out.
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (rows[mid].end <= viewTop) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }
  const viewBottom = viewTop + clientHeight;
  // First row starting at or below the viewport's bottom: it and the rest are out.
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid].start < viewBottom) lo = mid + 1;
    else hi = mid;
  }
  return count - lo;
}

/** Vertical cell pad; horizontal comes from `--tt-cell-pad-x` (content-padding pref). */
const CELL_PAD_Y = '0.25rem';
/** Minimal horizontal inset when content padding is on (rem at root font-size). */
const CONTENT_PAD_X_REM = 0.28;
const TT_LINE1 = '1.4rem';
const TT_LINE2 = '1.05rem';
const cellBox: React.CSSProperties = {
  padding: `${CELL_PAD_Y} var(--tt-cell-pad-x, 0px)`,
  boxSizing: 'border-box',
  position: 'relative',
  minWidth: 0,
  overflow: 'hidden',
  display: 'grid',
  gridTemplateRows: `${TT_LINE1} ${TT_LINE2}`,
  alignItems: 'center',
  justifyItems: 'stretch',
  textAlign: 'left',
  rowGap: '0.05rem',
  lineHeight: 1.2,
};

function headerSideTitle(side: 'before' | 'after', state: TriState): string {
  const name = side === 'before' ? 'before (−)' : 'after (+)';
  const both = 'Ctrl/Cmd-click applies the same change to both sides.';
  if (state === 'all') {
    return `Time-Delta-Context ${name}: on for every visible row. Click turns it off. ${both}`;
  }
  if (state === 'some') {
    return `Time-Delta-Context ${name}: mixed — some visible rows are on. Click turns every visible row on. Ctrl/Cmd-click turns both sides off.`;
  }
  return `Time-Delta-Context ${name}: off. Click turns every visible row on. ${both}`;
}

function headerSideLabel(side: 'before' | 'after', state: TriState): string {
  const word = state === 'all' ? 'all' : state === 'some' ? 'some' : 'none';
  return `Time-Delta-Context ${side}: ${word}`;
}

/** One header tristate for a single context side (− before, or + after). */
function ContextSideHeaderToggle({
  side,
  state,
  onClick,
}: {
  side: 'before' | 'after';
  state: TriState;
  onClick: (e: React.MouseEvent) => void;
}) {
  // Power-button look: filled accent + white ± when all-on; outline otherwise.
  const filled = state === 'all';
  const accent = state !== 'none';
  const Icon = side === 'after' ? Plus : Minus;
  return (
    <span
      role="checkbox"
      aria-checked={triStateAriaChecked(state)}
      aria-label={headerSideLabel(side, state)}
      data-context-header-side={side}
      title={headerSideTitle(side, state)}
      onClick={e => {
        e.stopPropagation();
        onClick(e);
      }}
      style={{
        display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
        width: 16, height: 16, flexShrink: 0, boxSizing: 'border-box',
        borderRadius: '50%',
        borderStyle: 'solid',
        borderWidth: 1.5,
        borderColor: accent ? 'var(--accent-primary)' : 'var(--text-dim)',
        background: filled ? 'var(--accent-primary)' : 'transparent',
        userSelect: 'none', cursor: 'pointer',
        color: filled ? 'white' : accent ? 'var(--accent-primary)' : 'var(--text-dim)',
      }}
    >
      <Icon size={10} strokeWidth={2.5} aria-hidden />
    </span>
  );
}

/**
 * Quick-filter Δt window (one side) as a DurationField in ms. Typing edits a
 * draft; blur / Enter commits it (the parent clamps to the side-panel max), and
 * the hover clear commits 0 at once.
 */
function QfDeltaMsField({
  valueMs, placeholder, ariaLabel, title, dim, onCommit,
}: {
  valueMs: number;
  placeholder: string;
  ariaLabel: string;
  title?: string;
  dim: boolean;
  onCommit: (ms: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = draft ?? (valueMs > 0 ? String(valueMs) : '');
  const commit = (text: string) => {
    setDraft(null);
    const n = text.trim() === '' ? 0 : Number(text);
    if (!Number.isFinite(n) || n < 0) return;
    const ms = Math.floor(n);
    if (ms !== valueMs) onCommit(ms);
  };
  return (
    <div style={{ opacity: dim ? 0.5 : 1, minWidth: 0, height: QUICK_FILTER_FIELD_H }}>
      <DurationField
        col="qf-delta"
        unit="ms"
        placeholder={placeholder}
        ariaLabel={ariaLabel}
        title={title ?? ''}
        value={shown}
        onChange={setDraft}
        onBlur={sanitized => commit(sanitized)}
      />
    </div>
  );
}

function rowToggle(
  e: React.MouseEvent,
  actions: RowActions,
  rowKey: string,
  field: RowField,
  clicked: string | number,
): { gesture: ToggleGesture; values: (string | number)[] } | null {
  e.stopPropagation();
  const gesture = toggleGesture(e);
  if (gesture.kind === 'none') return null;
  if (gesture.kind === 'navigate') return { gesture, values: [clicked] };
  const keys = selectionTargets(actions.selectedKeys(), rowKey);
  const raw = keys
    .map(k => actions.rowValue(k, field))
    .filter((v): v is string | number => v != null && v !== '');
  return { gesture, values: raw.length > 0 ? [...new Set(raw)] : [clicked] };
}

function sameMembers(a: readonly (string | number)[], b: readonly (string | number)[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

/** Icon paint for the Telegram List set. Matches exclusive / collect in `writeNamedFilterSetValues`. */
function nextFilterCategory(
  current: readonly (string | number)[],
  values: readonly (string | number)[],
  exclusive: boolean,
): (string | number)[] {
  if (exclusive) {
    const same = values.length === current.length && values.every(v => current.includes(v));
    return same ? [] : [...values];
  }
  const allOn = values.length > 0 && values.every(v => current.includes(v));
  return allOn
    ? current.filter(v => !values.includes(v))
    : [...new Set([...current, ...values])];
}

/** Membership after a toggle. Navigate leaves the list alone. */
function nextAddressList(
  prev: readonly string[],
  addresses: readonly string[],
  gesture: ToggleGesture,
): readonly string[] | null {
  if (gesture.kind !== 'toggle') return null;
  const turnOn = gesture.exclusive
    ? soloExclusiveTurnOn(prev, addresses)
    : !addresses.every(a => prev.includes(a));
  return applyToggleMany(prev, addresses, turnOn, gesture.exclusive);
}

// ── Row cells ────────────────────────────────────────────────────────────────
// The cells of one row, rendered only when something that row shows changed.
// The table itself renders on every scroll step and every list update; with
// the cells inline, each of those rebuilt every row on screen — a dozen icons,
// buttons and a send trigger per row — although only the new row was new.

/** What a row can ask the table to do. One object for the table's lifetime. */
type RowField = 'source' | 'target' | 'type' | 'dpt';

interface RowActions {
  /** Toggle one Δt side; Ctrl/Cmd toggles both sides for the selection. */
  contextSideClick: (e: React.MouseEvent, key: string, side: 'before' | 'after') => void;
  selectedKeys: () => readonly string[];
  rowValue: (key: string, field: RowField) => string | number | null;
  quickFilter: (
    key: 'sources' | 'targets' | 'types' | 'dpts',
    value: readonly (string | number)[],
    gesture: ToggleGesture,
  ) => void;
  quickTarget: (address: readonly string[], mode: 'ga' | 'pa', gesture: ToggleGesture) => void;
  quickVisualize: (address: readonly string[], mode: 'ga' | 'pa', gesture: ToggleGesture) => void;
  rowFocus: (address: readonly string[], mode: 'ga' | 'pa', gesture: ToggleGesture) => void;
  rowFocusFilter: (address: readonly string[], mode: 'ga' | 'pa', gesture: ToggleGesture) => void;
  jumpToResponse: (read: TelegramRow) => void;
  gotoTelegram: (telegram: Telegram) => void;
  altSend: () => void;
  ctrlSend: NonNullable<TelegramTableProps['onCtrlSend']>;
  scheduleCommit: NonNullable<TelegramTableProps['onScheduleCommit']>;
  writeWithSchedule: NonNullable<TelegramTableProps['onWriteWithSchedule']>;
  readWithSchedule: NonNullable<TelegramTableProps['onReadWithSchedule']>;
  cancelLinked: NonNullable<TelegramTableProps['onCancelLinked']>;
  clearLinked: NonNullable<TelegramTableProps['onClearLinked']>;
}

interface RowCellsProps {
  t: TelegramRow;
  /** The row's anchor identity (`anchorKey(t)`). */
  rowKey: string;
  visibleCols: ColumnDef[];
  gridTemplate: string;
  visibleColumns: { [key: string]: boolean };
  /** Present only as Time-Delta-Context around a match. */
  isContextRow: boolean;
  /** − (before) / + (after) context is on for this row. */
  flaggedBefore: boolean;
  flaggedAfter: boolean;
  /** An effective Δt context window is in play (its Power is on). */
  deltaContextEnabled: boolean;
  /** Effective window per side (ms); 0 = that side has no control. */
  deltaBeforeMs: number;
  deltaAfterMs: number;
  /** Asc when time-sorted ascending, desc when descending, null otherwise. */
  timeSortAsc: boolean | null;
  projectByGa: Map<string, { main: number; sub?: number | null; label?: string | null }>;
  sourceFiltered: boolean;
  targetFiltered: boolean;
  typeFiltered: boolean;
  dptFiltered: boolean;
  sourceFocused: boolean;
  targetFocused: boolean;
  sourceFocusFiltered: boolean;
  targetFocusFiltered: boolean;
  sourceVisualized: boolean;
  targetVisualized: boolean;
  sourceTargeted: boolean;
  targetTargeted: boolean;
  answered: boolean;
  /** Classified Read outcome for TT type suffix (- / +1 / +x). */
  readOutcome: ReadOutcome | null;
  hasQuickTarget: boolean;
  hasRowFocus: boolean;
  hasRowFocusFilter: boolean;
  canSend: boolean;
  panelMatched: boolean;
  jobActive: boolean;
  latestTelegram: Telegram | null | undefined;
  /** Per-column body/QF line order (`swapped` flips L1↔L2 and QF top↔bottom). */
  lineOrders: Record<LineOrderCol, LineOrder>;
  onToggleLineOrder: (id: LineOrderCol) => void;
  /** Column-wide TIME facets (time / date): one assignment for every row. */
  timeFacets: readonly DateTimeFacet[];
  onTimeFacetsChange: (next: DateTimeFacet[]) => void;
  /** Column-wide VALUE facets (decoded / hex / …): one assignment, re-fitted per row. */
  valueFacets: readonly ValueDisplayMode[];
  onValueFacetsChange: (next: ValueDisplayMode[]) => void;
  actions: RowActions;
  /**
   * Device colour wash for the source cell. Mixed with the zebra base (not
   * transparent) so it covers any row-colour wash underneath instead of blending.
   * Absent → the cell shows the row wash.
   */
  sourceCellWash?: string;
  /**
   * Group-address colour wash for the target cell. Same covering rule as
   * `sourceCellWash`. Absent → the cell shows the row wash.
   */
  targetCellWash?: string;
  /**
   * Columns whose cell is a repeat of the previous row's first line.
   * Comma-separated column ids; empty when this row shows every column.
   */
  blanked: string;
  /** Sticky left offsets (px) for frozen prefix columns; omit scrolling cols. */
  freezeLeftByColId: Record<string, number>;
  /**
   * Track widths (px) for Source/Target — used to hide the right action strip
   * when the column cannot fit every toggle beside the address.
   */
  colWidthPxById: Partial<Record<ColId, number>>;
  /** Horizontal cell inset (both sides) when content padding is on. */
  contentPadXPx?: number;
}

// Static glyphs: one element each for every row and render.
const ICON_FILTER = <Filter className="filter-icon" size={12} />;
const ICON_CANCEL = <X className="cancel-icon" size={12} />;
const ICON_TARGET = <Crosshair size={12} />;
const ICON_VISUALIZE = <LineChart size={12} />;
const ICON_FOCUS = <Search size={12} />;
const ICON_FOCUS_FILTER = <List size={12} />;

/** Second-line text: one line, ellipsis, no stacked margin (the grid gap spaces it). */
const LINE2_TEXT: React.CSSProperties = {
  marginTop: 0,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

const ROW_GRID_BASE: React.CSSProperties = {
  flex: 1,
  minWidth: 0,
  display: 'grid',
  alignItems: 'start',
  alignSelf: 'stretch',
};
const CELL_LINE: React.CSSProperties = { display: 'flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 };
const CELL_LINE_CLIP: React.CSSProperties = { ...CELL_LINE, overflow: 'hidden' };
/** Type / DPT: tight gap; full width so the filter can pin to the right edge. */
const CELL_LINE_FILTER: React.CSSProperties = {
  ...CELL_LINE_CLIP,
  gap: '0.12rem',
  width: '100%',
  boxSizing: 'border-box',
};
/** Source/Target address row: fill the cell so action icons can pin to the right edge. */
const CELL_LINE_ADDR: React.CSSProperties = {
  ...CELL_LINE,
  width: '100%',
  boxSizing: 'border-box',
  overflow: 'hidden',
};
/** Address text grows/shrinks; icons stay at the trailing edge. */
const ADDR_TEXT_LINE: React.CSSProperties = {
  display: 'block',
  flex: '1 1 0%',
  minWidth: 0,
  width: 'auto',
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  textAlign: 'left',
};
/** Target address beside the send icon — hug the text, do not push send away. */
const ADDR_TEXT_WITH_SEND: React.CSSProperties = {
  display: 'block',
  flex: '0 1 auto',
  minWidth: 0,
  width: 'max-content',
  maxWidth: '100%',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  textAlign: 'left',
};
/** Compact PA/GA icon strip — pinned to the right column edge. */
const ROW_ADDR_ACTIONS: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  gap: '0.12rem',
  flexShrink: 0,
  marginLeft: 'auto',
};
const DELTA_VALUE: React.CSSProperties = {
  overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0,
};
const VALUE_STYLE: React.CSSProperties = {
  fontWeight: 700,
  color: 'var(--accent-primary)',
  fontSize: '0.9375rem',
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};
const NBSP = '\u00a0';
/** Same left rail as header / QF / QI so columns line up. */
const ROW_RAIL_STYLE: React.CSSProperties = { width: RAIL_WIDTH, flexShrink: 0 };

/** Which Δt line carries the + (after) side: asc lists put it on top. */
function plusOnTopFor(
  direction: 'asc' | 'desc' | null,
  topSign: string | undefined,
): boolean {
  if (direction === 'asc') return true;
  if (direction === 'desc') return false;
  return topSign === '+';
}

const RowCells = React.memo(function RowCells({
  t, rowKey, visibleCols, gridTemplate, visibleColumns,
  isContextRow, flaggedBefore: beforeOn, flaggedAfter: afterOn, deltaContextEnabled,
  deltaBeforeMs, deltaAfterMs, timeSortAsc, projectByGa,
  sourceFiltered, targetFiltered, typeFiltered, dptFiltered,
  sourceFocused, targetFocused, sourceFocusFiltered, targetFocusFiltered,
  sourceVisualized, targetVisualized, sourceTargeted, targetTargeted,
  answered, readOutcome, hasQuickTarget, hasRowFocus, hasRowFocusFilter,
  canSend, panelMatched, jobActive,
  latestTelegram, lineOrders, onToggleLineOrder,
  timeFacets, onTimeFacetsChange, valueFacets, onValueFacetsChange, actions,
  sourceCellWash, targetCellWash, blanked, freezeLeftByColId, colWidthPxById,
  contentPadXPx = 0,
}: RowCellsProps) {
  const targetName = useMonitorTargetName();
  const addrIconCount = addrActionIconCount({
    hasRowFocus,
    hasRowFocusFilter,
    hasQuickTarget,
  });
  const showSourceAddrActions = addrActionsFitInColumn({
    colWidthPx: colWidthPxById.source ?? 0,
    iconCount: addrIconCount,
    padX: contentPadXPx,
  });
  const showTargetAddrActions = addrActionsFitInColumn({
    colWidthPx: colWidthPxById.target ?? 0,
    iconCount: addrIconCount,
    withSend: canSend,
    padX: contentPadXPx,
  });
  const beforeWindow = deltaBeforeMs > 0;
  const afterWindow = deltaAfterMs > 0;
  const showContextControls = deltaContextEnabled && (beforeWindow || afterWindow);
  const timeSortDirection: 'asc' | 'desc' | null = timeSortAsc == null ? null : (timeSortAsc ? 'asc' : 'desc');
  const swapped = (id: LineOrderCol) => lineOrders[id] === 'swapped';
  const orderPair = (id: LineOrderCol, a: React.ReactNode, b: React.ReactNode) => (
    swapped(id) ? <>{b}{a}</> : <>{a}{b}</>
  );
  // The line carrying the action icons keeps the taller track after a swap
  // (Δt lines are both icon lines and keep the plain tracks).
  const lineBox = (id: LineOrderCol, extra?: React.CSSProperties): React.CSSProperties => ({
    ...cellBox,
    ...(id !== 'delta' && swapped(id) ? { gridTemplateRows: `${TT_LINE2} ${TT_LINE1}` } : null),
    ...extra,
  });
  // Only the line *text* toggles order; padding / icon gutter still selects the row.
  const LINE_SWAP_TITLE = 'Swap the two lines (also swaps the Quick-Filter inputs)';
  const lineTextProps = (id: LineOrderCol, style?: React.CSSProperties) => ({
    title: LINE_SWAP_TITLE,
    // Same hover wash as TIME/VALUE facets — text-sized, not the whole cell line.
    'data-tt-cell-line': '',
    style: {
      cursor: 'pointer' as const,
      display: 'inline-block' as const,
      width: 'max-content',
      maxWidth: '100%',
      boxSizing: 'border-box' as const,
      verticalAlign: 'top' as const,
      // Caller overrides last (e.g. address row: flex + ellipsis, icons at edge).
      ...style,
    },
    onClick: (e: React.MouseEvent) => {
      e.stopPropagation();
      onToggleLineOrder(id);
    },
  });
  const gridStyle = useMemo<React.CSSProperties>(
    () => ({ ...ROW_GRID_BASE, gridTemplateColumns: gridTemplate }),
    [gridTemplate],
  );
  const blankedCols = useMemo(
    () => new Set(blanked ? blanked.split(',') : []),
    [blanked],
  );

  // Per-cell body content (keyed switch keeps body aligned with header order).
  // A Read is green when the GA index has a Response after that Read (all sorts).
  // Jump resolves the earliest later Response by scanning the buffer on click.
  const renderCell = (id: ColId): React.ReactNode => {
    if (blankedCols.has(id)) {
      return <div className={TT.cell} style={cellBox} data-repeat-blank="" aria-hidden />;
    }
    switch (id) {
      case 'time':
        return (
          <DateTimeFacetPair
            value={t.timestamp}
            withCentiseconds
            allowFocus={false}
            className={TT.cell}
            style={cellBox}
            assignment={timeFacets}
            onAssignmentChange={onTimeFacetsChange}
          />
        );

      case 'delta': {
        // + / − slots host the per-side context controls (after / before) while
        // a window is set; otherwise (and on context rows) plain glyphs.
        const topSign = (t.deltaStr ?? '')[0];
        const plusOnTop = plusOnTopFor(timeSortDirection, topSign);
        const lineParts = (text: string) => ({
          sign: text ? text[0] : '',
          value: text.length > 2 ? text.slice(2) : '',
        });
        const top = lineParts(t.deltaStr ?? '');
        const bottom = lineParts(t.deltaNextStr ?? '');
        const plainGlyph = (isPlusSlot: boolean, sign: string, hasValue: boolean) => {
          const glyph = hasValue ? (isPlusSlot ? '+' : (sign === '-' ? '-' : '')) : '';
          return <span style={{ justifySelf: 'center' }}>{glyph}</span>;
        };
        const contextBtn = (side: 'before' | 'after', on: boolean, edgeHoverOnly = false) => {
          const ring = on ? 'var(--accent-primary)' : 'var(--text-dim)';
          const sideName = side === 'before' ? 'Before' : 'After';
          const Icon = side === 'after' ? Plus : Minus;
          return (
            <button
              type="button"
              data-context-flag=""
              data-context-side={side}
              data-context-side-on={on ? 'true' : undefined}
              // Same grid child as mid-row ± — only opacity differs on empty edges.
              className={edgeHoverOnly ? 'tt-context-edge-slot' : undefined}
              style={{
                background: 'transparent',
                borderStyle: 'solid',
                borderWidth: 1.5,
                borderColor: ring,
                borderRadius: '50%',
                width: 16,
                height: 16,
                cursor: 'pointer',
                padding: 0,
                boxSizing: 'border-box',
                display: 'flex', alignItems: 'center', justifyContent: 'center',
                color: ring,
                justifySelf: 'center',
              }}
              title={`${on
                ? `${sideName} context is shown around this message — click to switch it off (applies to the whole selection when this row is selected).`
                : `Show ${sideName.toLowerCase()} context around this message (applies to the whole selection when this row is selected).`
              } Does not change selection. Ctrl-click toggles both sides.`}
              onClick={e => actions.contextSideClick(e, rowKey, side)}
            >
              <Icon size={11} strokeWidth={1.5} />
            </button>
          );
        };
        const leading = (isPlusSlot: boolean, sign: string, hasValue: boolean) => {
          if (!showContextControls || isContextRow) return plainGlyph(isPlusSlot, sign, hasValue);
          const side: 'before' | 'after' = isPlusSlot ? 'after' : 'before';
          if (!(side === 'before' ? beforeWindow : afterWindow)) return plainGlyph(isPlusSlot, sign, hasValue);
          const on = side === 'before' ? beforeOn : afterOn;
          // Empty Δt edge: same button, hidden until row hover (unless side is on).
          return contextBtn(side, on, !hasValue && !on);
        };
        const first = (
          <>
            {leading(plusOnTop, top.sign, top.value !== '')}
            <span style={{ minWidth: 0, overflow: 'hidden' }}>
              <span className={TT.delta} {...lineTextProps('delta', DELTA_VALUE)}>{top.value}</span>
            </span>
          </>
        );
        const second = (
          <>
            {leading(!plusOnTop, bottom.sign, bottom.value !== '')}
            <span style={{ minWidth: 0, overflow: 'hidden' }}>
              <span {...lineTextProps('delta', DELTA_VALUE)}>{bottom.value}</span>
            </span>
          </>
        );
        return (
          <div
            className={`mono-addr ${TT.cell}`}
            data-tt-delta-cell=""
            style={lineBox('delta', {
              // 16px matches context ± buttons; plain glyphs centre in the same track.
              gridTemplateColumns: '16px 1fr',
              columnGap: '0.35rem',
              fontSize: '0.75rem',
              color: 'var(--text-dim)',
              fontVariantNumeric: 'tabular-nums',
            })}
          >
            {orderPair('delta', first, second)}
          </div>
        );
      }

      case 'source': {
        const addr = (
          <div style={CELL_LINE_ADDR}>
            <div
              className={`${TT.addr} ${TT.addrSource} mono-addr highlight`}
              {...lineTextProps('source', ADDR_TEXT_LINE)}
            >
              {t.source_address}
            </div>
            {showSourceAddrActions && (
            <span className="tt-addr-actions" style={ROW_ADDR_ACTIONS}>
              <button
                type="button"
                className={`quick-filter-btn ${sourceFiltered ? 'active' : ''}`}
                onClick={e => {
                  const step = rowToggle(e, actions, rowKey, 'source', t.source_address);
                  if (step) actions.quickFilter('sources', step.values, step.gesture);
                }}
                title="Toggle source filter (Telegram List)"
              >
                {ICON_FILTER}
                {ICON_CANCEL}
              </button>
              {hasRowFocus && (
                <button
                  type="button"
                  className={`quick-focus-btn ${sourceFocused ? 'active' : ''}`}
                  aria-pressed={sourceFocused}
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'source', t.source_address);
                    if (step) actions.rowFocus(step.values as string[], 'pa', step.gesture);
                  }}
                  title="Focus this device"
                >
                  {ICON_FOCUS}
                </button>
              )}
              {hasRowFocusFilter && (
                <button
                  type="button"
                  className={`quick-filter-btn focus-filter-btn ${sourceFocusFiltered ? 'active' : ''}`}
                  aria-pressed={sourceFocusFiltered}
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'source', t.source_address);
                    if (step) actions.rowFocusFilter(step.values as string[], 'pa', step.gesture);
                  }}
                  title="Focus filter this device"
                >
                  {ICON_FOCUS_FILTER}
                </button>
              )}
              <button
                type="button"
                className={`quick-visualize-btn ${sourceVisualized ? 'active' : ''}`}
                aria-pressed={sourceVisualized}
                onClick={e => {
                  const step = rowToggle(e, actions, rowKey, 'source', t.source_address);
                  if (step) actions.quickVisualize(step.values as string[], 'pa', step.gesture);
                }}
                title="Visualize this device"
              >
                {ICON_VISUALIZE}
              </button>
              {hasQuickTarget && (
                <button
                  type="button"
                  className={`quick-target-btn ${sourceTargeted ? 'active' : ''}`}
                  aria-pressed={sourceTargeted}
                  aria-label="Toggle target"
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'source', t.source_address);
                    if (step) actions.quickTarget(step.values as string[], 'pa', step.gesture);
                  }}
                  title={targetToggleTitle(targetName)}
                >
                  {ICON_TARGET}
                </button>
              )}
            </span>
            )}
          </div>
        );
        const name = (
          <div className={`${TT.subtitle} subtitle-name`} style={LINE2_TEXT}>
            <span
              {...lineTextProps('source')}
              title={
                visibleColumns.sourceName
                  ? (t.source_name ? `${t.source_name} — ${LINE_SWAP_TITLE}` : LINE_SWAP_TITLE)
                  : LINE_SWAP_TITLE
              }
            >
              {visibleColumns.sourceName ? (t.source_name || NBSP) : NBSP}
            </span>
          </div>
        );
        return (
          <div
            data-source-cell=""
            style={lineBox('source', sourceCellWash ? { background: sourceCellWash } : undefined)}
            className={`${TT.cell} filterable-cell`}
          >
            {orderPair('source', addr, name)}
          </div>
        );
      }

      case 'target': {
        const addr = (
          <div style={CELL_LINE_ADDR}>
            {/* Address + send stay left; other quick actions pin to the right edge. */}
            <div style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.12rem',
              minWidth: 0,
              flex: '1 1 0%',
            }}>
              <div
                className={`${TT.addr} ${TT.addrTarget} mono-addr highlight-target`}
                {...lineTextProps('target', showTargetAddrActions ? ADDR_TEXT_WITH_SEND : ADDR_TEXT_LINE)}
              >
                {t.target_address}
              </div>
              {canSend && (
                <span style={{ flexShrink: 0, display: 'inline-flex' }}>
                  <SendToGaPopover
                    address={t.target_address}
                    name={t.target_name}
                    dptMain={t.dpt_main}
                    dptSub={t.dpt_sub}
                    triggerId={rowKey}
                    suppressTriggerFocus
                    onGotoTelegram={actions.gotoTelegram}
                    latestTelegram={latestTelegram}
                    onAltSend={actions.altSend}
                    onCtrlSend={actions.ctrlSend}
                    panelMatched={panelMatched}
                    jobActive={jobActive}
                    onScheduleCommit={actions.scheduleCommit}
                    onWriteWithSchedule={actions.writeWithSchedule}
                    onReadWithSchedule={actions.readWithSchedule}
                    onCancelLinked={actions.cancelLinked}
                    onClearLinked={actions.clearLinked}
                  />
                </span>
              )}
            </div>
            {showTargetAddrActions && (
            <span className="tt-addr-actions" style={ROW_ADDR_ACTIONS}>
              <button
                type="button"
                className={`quick-filter-btn ${targetFiltered ? 'active' : ''}`}
                onClick={e => {
                  const step = rowToggle(e, actions, rowKey, 'target', t.target_address);
                  if (step) actions.quickFilter('targets', step.values, step.gesture);
                }}
                title={targetToggleTitle(targetName)}
              >
                {ICON_FILTER}
                {ICON_CANCEL}
              </button>
              {hasRowFocus && (
                <button
                  type="button"
                  className={`quick-focus-btn ${targetFocused ? 'active' : ''}`}
                  aria-pressed={targetFocused}
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'target', t.target_address);
                    if (step) actions.rowFocus(step.values as string[], 'ga', step.gesture);
                  }}
                  title="Focus this GA"
                >
                  {ICON_FOCUS}
                </button>
              )}
              {hasRowFocusFilter && (
                <button
                  type="button"
                  className={`quick-filter-btn focus-filter-btn ${targetFocusFiltered ? 'active' : ''}`}
                  aria-pressed={targetFocusFiltered}
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'target', t.target_address);
                    if (step) actions.rowFocusFilter(step.values as string[], 'ga', step.gesture);
                  }}
                  title="Focus filter this GA"
                >
                  {ICON_FOCUS_FILTER}
                </button>
              )}
              <button
                type="button"
                className={`quick-visualize-btn ${targetVisualized ? 'active' : ''}`}
                aria-pressed={targetVisualized}
                onClick={e => {
                  const step = rowToggle(e, actions, rowKey, 'target', t.target_address);
                  if (step) actions.quickVisualize(step.values as string[], 'ga', step.gesture);
                }}
                title="Visualize this GA"
              >
                {ICON_VISUALIZE}
              </button>
              {hasQuickTarget && (
                <button
                  type="button"
                  className={`quick-target-btn ${targetTargeted ? 'active' : ''}`}
                  aria-pressed={targetTargeted}
                  aria-label="Toggle target"
                  onClick={e => {
                    const step = rowToggle(e, actions, rowKey, 'target', t.target_address);
                    if (step) actions.quickTarget(step.values as string[], 'ga', step.gesture);
                  }}
                  title={targetToggleTitle(targetName)}
                >
                  {ICON_TARGET}
                </button>
              )}
            </span>
            )}
          </div>
        );
        const name = (
          <div className={`${TT.subtitle} ${TT.subtitleTargetName} subtitle-name`} style={LINE2_TEXT}>
            <span
              {...lineTextProps('target')}
              title={
                visibleColumns.targetName
                  ? (t.target_name ? `${t.target_name} — ${LINE_SWAP_TITLE}` : LINE_SWAP_TITLE)
                  : LINE_SWAP_TITLE
              }
            >
              {visibleColumns.targetName ? (t.target_name || NBSP) : NBSP}
            </span>
          </div>
        );
        return (
          <div
            data-target-cell=""
            style={lineBox('target', targetCellWash ? { background: targetCellWash } : undefined)}
            className={`${TT.cell} filterable-cell`}
          >
            {orderPair('target', addr, name)}
          </div>
        );
      }

      case 'type': {
        const typeLine = (
          <div style={CELL_LINE_FILTER}>
            <span style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '0.12rem',
              minWidth: 0,
              flex: '1 1 0%',
            }}>
              <span {...lineTextProps('type', {
                flex: '0 1 auto',
                minWidth: 0,
                width: 'max-content',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              })}>
                <EventTypeLabel
                  kind={t.simplified_type || t.telegram_type || ''}
                  answered={answered}
                  outcome={readOutcome}
                  className={ttTypeClass(t.simplified_type, answered)}
                />
              </span>
              {answered && (
                <TelegramWhenJump
                  onJump={() => actions.jumpToResponse(t)}
                  jumpLabel="Go to response"
                />
              )}
            </span>
            <button
              type="button"
              className={`quick-filter-btn ${typeFiltered ? 'active' : ''}`}
              style={{ flexShrink: 0, marginLeft: 'auto' }}
              onClick={e => {
                const step = rowToggle(e, actions, rowKey, 'type', t.simplified_type || t.telegram_type);
                if (step) actions.quickFilter('types', step.values, step.gesture);
              }}
              title="Toggle type filter (Telegram List)"
            >
              {ICON_FILTER}
              {ICON_CANCEL}
            </button>
          </div>
        );
        const dirLine = (
          <div className={ttDirectionClass(t.direction)} style={LINE2_TEXT}>
            <span {...lineTextProps('type')}>
              {t.direction === 'Outgoing' ? 'Outgoing' : 'Incoming'}
            </span>
          </div>
        );
        return (
          <div
            style={lineBox('type')}
            className={`${TT.cell} filterable-cell`}
          >
            {orderPair('type', typeLine, dirLine)}
          </div>
        );
      }

      case 'dpt': {
        const eff = effectiveTelegramDpt(t, projectByGa);
        const dptDesc = eff
          ? (dptDescriptionLabel(eff.name || null, eff.unit || null) ?? '')
          : '';
        const keyLine = (
          <div style={CELL_LINE_FILTER}>
            {eff != null && (
              <div title={getDPTLabel(eff.main)} className={ttDptDotClass(eff.main)} style={{ flexShrink: 0 }} />
            )}
            <span
              className={TT.dptKey}
              {...lineTextProps('dpt', {
                flex: '1 1 0%',
                minWidth: 0,
                width: 'auto',
                maxWidth: '100%',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              })}
              title={eff?.key ? `${eff.key} — ${LINE_SWAP_TITLE}` : LINE_SWAP_TITLE}
            >
              {eff?.key || NBSP}
            </span>
            {eff != null && (
              <button
                type="button"
                className={`quick-filter-btn ${dptFiltered ? 'active' : ''}`}
                style={{ flexShrink: 0, marginLeft: 'auto' }}
                onClick={e => {
                  const step = rowToggle(e, actions, rowKey, 'dpt', dptKey(eff.main, eff.sub));
                  if (step) actions.quickFilter('dpts', step.values, step.gesture);
                }}
                title="Toggle DPT filter (Telegram List)"
              >
                {ICON_FILTER}
                {ICON_CANCEL}
              </button>
            )}
          </div>
        );
        const descLine = (
          <div className={TT.dptSubtitle} style={LINE2_TEXT}>
            <span
              {...lineTextProps('dpt')}
              title={dptDesc ? `${dptDesc} — ${LINE_SWAP_TITLE}` : LINE_SWAP_TITLE}
            >
              {dptDesc || NBSP}
            </span>
          </div>
        );
        return (
          <div
            style={lineBox('dpt')}
            className={`${TT.cell} filterable-cell`}
          >
            {orderPair('dpt', keyLine, descLine)}
          </div>
        );
      }

      case 'value': {
        const eff = effectiveTelegramDpt(t, projectByGa);
        const enriched = enrichTelegramValueDisplay(
          {
            value_formatted: t.value_formatted,
            value_numeric: t.value_numeric,
            value_json: t.value_json ?? null,
            raw_hex: t.raw_hex,
            unit: t.unit,
            raw_data: t.raw_data,
          },
          eff?.key ?? null,
        );
        return (
          <BusValueFacetPair
            value={enriched.value}
            dpt={enriched.dptKey}
            allowDecoded={enriched.allowDecoded}
            allowFocus={false}
            wrapClassName={`${TT.cell} filterable-cell`}
            wrapStyle={cellBox}
            style={VALUE_STYLE}
            columnAssignment={valueFacets}
            onColumnAssignmentChange={onValueFacetsChange}
          />
        );
      }
    }
  };

  return (
    <div data-tt-col-grid="" style={gridStyle}>
      {visibleCols.map(c => {
        const left = freezeLeftByColId[c.id];
        const cell = renderCell(c.id);
        if (left == null) return <React.Fragment key={c.id}>{cell}</React.Fragment>;
        return (
          <div
            key={c.id}
            data-tt-freeze-sticky=""
            style={{
              position: 'sticky',
              left,
              zIndex: FREEZE_COL_Z,
              minWidth: 0,
              alignSelf: 'stretch',
              background: 'var(--tt-freeze-bg, var(--bg-dark))',
            }}
          >
            {cell}
          </div>
        );
      })}
    </div>
  );
});

// ── Quick filter bar (#271, #309) ────────────────────────────────────────────
// Two rows per applicable column: a top pattern row (address/DPT-key patterns
// with wildcards and ranges, or a from/range bound) and a bottom text row
// (regex/literal, or a to/range bound). TYPE uses free text on both rows
// (type + direction), like source name; DELTA doesn't participate here at all —
// it edits the Time-Delta-Context window instead (#371).


const TelegramTableImpl: React.FC<TelegramTableProps> = ({
  telegrams, readPhaseTelegrams, visibleColumns, onToggleColumn, sortConfig, onSort, activeFilters, filterIconFilters, onQuickFilter, onQuickVisualize, onQuickTarget, canSend, onGotoTelegram,
  latestTelegram, onAltSend, onCtrlSend, sendPanelAddresses,
  activeSendJobAddresses,
  gaJobStatuses,
  linkedStatus = null, onScheduleCommit, onWriteWithSchedule, onReadWithSchedule, onCancelLinked, onClearLinked,
  quickFilterOpen, onQuickFilterOpenChange, quickFilterEnabled, onQuickFilterEnabledChange, quickPatterns, onQuickPatternsChange,
  onDeltaContextChange, onDeltaContextEnabledChange,
  listFollow, onListFollowChange, listAnchorKey, listAnchorOffset = 0, onListAnchorKeyChange,
  isPaused = false, isManualPause = false, filtersEnabled = true, pausedCount = 0,
  pausedTelegrams = EMPTY_PAUSED,
  onPauseFlush, onPauseReveal, onJumpToLive,
  markedKeys, onMarkedKeysChange,
  mouseSelectedKeys, onMouseSelectedKeysChange, lastSelectedKey, onLastSelectedKeyChange,
  infoBarOpen, onInfoBarOpenChange,
  flaggedBeforeKeys, onFlaggedBeforeKeysChange,
  flaggedAfterKeys, onFlaggedAfterKeysChange,
  markColorIndices: markColorIndicesProp, onMarkColorIndicesChange,
  projectTargets,
  projectSources,
  projectLoaded = false,
  onFocusCategorySelect,
  focusSourceAddresses, focusTargetAddresses,
  onFocusSourceAddressesChange, onFocusTargetAddressesChange,
  sourceFocusOn: sourceFocusOnProp, onSourceFocusOnChange,
  targetFocusOn: targetFocusOnProp, onTargetFocusOnChange,
  focusedSources, focusedTargets,
  visualizedSources, visualizedTargets,
  targetSources, targetTargets,
  onRowFocus, onRowFocusFilter,
  contextForAllMatches, onContextForAllMatchesChange,
  contextKeys,
  displayKey,
  gotoRequest,
  onGotoMark,
  quickColumnEnabled: quickColumnEnabledProp, onQuickColumnEnabledChange,
  headerLeading,
  headerCenter,
  headerTrailing,
  viewDeleteControl,
  onFilterStatusSeamTopChange,
  columnPrefNamespace,
  onColumnLayoutChange,
  onSheetMinWidthChange,
}) => {
  // Column layout prefs live under `list.<namespace>.*` when a namespace is
  // given (multi-view tabs); without one they use the legacy global keys.
  // Read once per mount — the host remounts the table (key) per list.
  const widthsPrefKey = columnPrefNamespace ? listPrefKey(columnPrefNamespace, 'columnWidths') : COLUMN_WIDTHS_PREF;
  const orderPrefKey = columnPrefNamespace ? listPrefKey(columnPrefNamespace, 'columnOrder') : undefined;
  const lineOrderPrefKey = columnPrefNamespace ? listPrefKey(columnPrefNamespace, 'columnLineOrder') : LINE_ORDER_PREF;
  const repeatBlankPrefKey = columnPrefNamespace ? listPrefKey(columnPrefNamespace, 'repeatBlank') : REPEAT_BLANK_PREF;
  const fixColumnPrefKey = columnPrefNamespace ? listPrefKey(columnPrefNamespace, 'fixColumn') : FIX_COLUMN_PREF;
  const columnSeparatorsPrefKey = columnPrefNamespace
    ? listPrefKey(columnPrefNamespace, 'columnSeparators')
    : COLUMN_SEPARATORS_PREF;
  const contentPaddingPrefKey = columnPrefNamespace
    ? listPrefKey(columnPrefNamespace, 'contentPadding')
    : CONTENT_PADDING_PREF;
  const tableRootRef = useRef<HTMLDivElement>(null);
  const focusFrameRef = useRef<HTMLDivElement>(null);
  const columnSettingsBtnRef = useRef<HTMLButtonElement>(null);
  const [columnSettingsOpen, setColumnSettingsOpen] = useState(false);
  const [columnSettingsPos, setColumnSettingsPos] = useState({ left: 12, top: 72 });
  const parentRef = useRef<HTMLDivElement>(null);
  const overviewRef = useRef<HTMLCanvasElement>(null);
  const colHRef = useRef<HTMLDivElement>(null);
  const infoHRef = useRef<HTMLDivElement>(null);
  const qfHRef = useRef<HTMLDivElement>(null);
  const chromeRef = useRef<HTMLDivElement>(null);
  const qfBarRef = useRef<HTMLDivElement>(null);
  /** Painted floating H-thumb track (over rows, only past the freeze edge). */
  const hSbTrackRef = useRef<HTMLDivElement | null>(null);
  const hSbThumbRef = useRef<HTMLDivElement | null>(null);
  const hSbDragRef = useRef<{
    pointerId: number;
    startX: number;
    startScrollLeft: number;
    trackWidth: number;
    thumbWidth: number;
  } | null>(null);
  /** Suppress freeze-edge magnet while the floating H-thumb is driven. */
  const hBarDraggingRef = useRef(false);
  const syncHScrollRef = useRef<(left: number, source: EventTarget | null) => void>(() => {});
  const syncHOverlayScrollbarRef = useRef<() => void>(() => {});
  const applyHMagnetSnapRef = useRef<() => void>(() => {});
  const freezeEdgePxRef = useRef(0);

  // ── Column widths (persisted, shared across live & history views) ──
  const [columnWidths, setColumnWidths] = useState<Record<string, number>>(() => {
    const defaults: Record<string, number> = {};
    for (const c of COLUMNS) defaults[c.id] = c.defaultWidth;
    try {
      const saved = getPref(widthsPrefKey);
      if (saved) return { ...defaults, ...JSON.parse(saved) };
    } catch {
      // Ignore malformed stored value
    }
    return defaults;
  });

  // ── Column order (persisted, shared across live & history views) ──
  // Drag a column header onto another to move it before or after that column.
  const [columnOrder, setColumnOrder] = useState<string[]>(() => readColumnOrderPref(COLUMNS.map(c => c.id), orderPrefKey));
  const [lineOrders, setLineOrders] = useState<Record<LineOrderCol, LineOrder>>(() => readLineOrders(lineOrderPrefKey));
  // Alt-click a column header: hide consecutive cells whose first line repeats.
  const [repeatBlank, setRepeatBlank] = useState<ReadonlySet<ColId>>(() => readRepeatBlank(repeatBlankPrefKey));
  const [fixColumn, setFixColumn] = useState<string | null>(() => {
    try {
      const raw = getPref(fixColumnPrefKey);
      if (!raw) return null;
      return parseFixColumnPref(JSON.parse(raw));
    } catch {
      return null;
    }
  });
  const persistFixColumn = useCallback((next: string | null) => {
    setFixColumn(next);
    setPref(fixColumnPrefKey, JSON.stringify(next));
    onColumnLayoutChange?.({ fixColumn: next });
  }, [fixColumnPrefKey, onColumnLayoutChange]);
  const [columnSeparators, setColumnSeparators] = useState(() => readBoolPref(columnSeparatorsPrefKey, true));
  const [contentPadding, setContentPadding] = useState(() => readBoolPref(contentPaddingPrefKey, true));
  const persistColumnSeparators = useCallback((next: boolean) => {
    setColumnSeparators(next);
    setPref(columnSeparatorsPrefKey, JSON.stringify(next));
    onColumnLayoutChange?.({ columnSeparators: next });
  }, [columnSeparatorsPrefKey, onColumnLayoutChange]);
  const persistContentPadding = useCallback((next: boolean) => {
    setContentPadding(next);
    setPref(contentPaddingPrefKey, JSON.stringify(next));
    onColumnLayoutChange?.({ contentPadding: next });
  }, [contentPaddingPrefKey, onColumnLayoutChange]);
  const toggleLineOrder = useCallback((id: LineOrderCol) => {
    setLineOrders(prev => {
      const next = { ...prev, [id]: prev[id] === 'swapped' ? 'natural' : 'swapped' };
      setPref(lineOrderPrefKey, JSON.stringify(next));
      onColumnLayoutChange?.({ lineOrder: next });
      return next;
    });
  }, [lineOrderPrefKey, onColumnLayoutChange]);
  // TIME / VALUE facets are display-only (no quick-filter coupling) but shared
  // by the whole column: one assignment, every row follows it.
  const [timeFacets, setTimeFacets] = useState<DateTimeFacet[]>(() => [...DATE_TIME_FACETS]);
  const [valueFacets, setValueFacets] = useState<ValueDisplayMode[]>(() => [...DEFAULT_VALUE_FACETS]);
  const [draggingColumn, setDraggingColumn] = useState<ColId | null>(null);
  const [dropTarget, setDropTarget] = useState<{ id: ColId; side: 'before' | 'after' } | null>(null);
  // Which column's right-edge divider is closest to the pointer in the header.
  // The grip itself is only a few pixels wide; the line shows for the whole header.
  const [nearResizeCol, setNearResizeCol] = useState<ColId | null>(null);
  // Where the press that may become a drag started: a drag must not begin from
  // a text field or the resize handle inside a header cell.
  const dragOriginRef = useRef<EventTarget | null>(null);

  const endColumnDrag = useCallback(() => {
    setDraggingColumn(null);
    setDropTarget(null);
  }, []);

  const dropColumn = useCallback((target: ColId, side: 'before' | 'after') => {
    if (draggingColumn && draggingColumn !== target) {
      setColumnOrder(prev => {
        const next = moveColumn(prev, draggingColumn, target, side);
        writeColumnOrderPref(next, orderPrefKey);
        onColumnLayoutChange?.({ order: next });
        return next;
      });
    }
    endColumnDrag();
  }, [draggingColumn, endColumnDrag, orderPrefKey, onColumnLayoutChange]);

  const widthFor = useCallback(
    (id: ColId) => columnWidths[id] ?? COLUMNS.find(c => c.id === id)!.defaultWidth,
    [columnWidths],
  );

  const persistWidths = useCallback((widths: Record<string, number>) => {
    setPref(widthsPrefKey, JSON.stringify(widths));
    onColumnLayoutChange?.({ widths });
  }, [widthsPrefKey, onColumnLayoutChange]);

  const handleResizeStart = useCallback((e: React.MouseEvent, col: ColumnDef) => {
    e.preventDefault();
    e.stopPropagation();
    const startX = e.clientX;
    const startWidth = widthFor(col.id);
    const onMove = (ev: MouseEvent) => {
      const next = Math.max(col.minWidth, Math.round(startWidth + (ev.clientX - startX)));
      setColumnWidths(prev => ({ ...prev, [col.id]: next }));
    };
    const onUp = () => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      setColumnWidths(prev => { persistWidths(prev); return prev; });
    };
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
  }, [widthFor, persistWidths]);

  // Hovering anywhere in the column header reveals the divider nearest the pointer.
  const showNearestResize = useCallback((e: React.MouseEvent<HTMLElement>) => {
    if (draggingColumn) {
      setNearResizeCol(prev => (prev === null ? prev : null));
      return;
    }
    const handles = e.currentTarget.querySelectorAll<HTMLElement>('.col-resize-handle');
    let bestId: ColId | null = null;
    let bestDist = Infinity;
    for (const handle of handles) {
      const rect = handle.getBoundingClientRect();
      const dist = Math.abs(e.clientX - (rect.left + rect.width / 2));
      if (dist < bestDist) {
        bestDist = dist;
        bestId = (handle.dataset.resizeCol as ColId | undefined) ?? null;
      }
    }
    setNearResizeCol(prev => (prev === bestId ? prev : bestId));
  }, [draggingColumn]);

  const hideNearestResize = useCallback(() => {
    setNearResizeCol(prev => (prev === null ? prev : null));
  }, []);

  // ── Quick filter bar (#271): per-column regex/literal filter on top of the
  // complex filter. Expanding enables it, collapsing disables it; the toggle
  // in the bar switches it without losing the patterns.
  const headerActionsEl = useHeaderActionsSlot();
  const [internalQuickOpen, setInternalQuickOpen] = useState(false);
  const [internalQuickEnabled, setInternalQuickEnabled] = useState(false);
  const [internalQuickPatterns, setInternalQuickPatterns] = useState<QuickPatterns>({});

  const quickOpen = quickFilterOpen ?? internalQuickOpen;
  const setQuickOpen = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(quickOpen) : val;
    setInternalQuickOpen(next);
    onQuickFilterOpenChange?.(next);
  }, [quickOpen, onQuickFilterOpenChange]);

  const quickEnabled = quickFilterEnabled ?? internalQuickEnabled;
  const setQuickEnabled = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(quickEnabled) : val;
    setInternalQuickEnabled(next);
    onQuickFilterEnabledChange?.(next);
  }, [quickEnabled, onQuickFilterEnabledChange]);

  const currentPatterns = quickPatterns ?? internalQuickPatterns;
  const setQuickPatterns = useCallback((val: QuickPatterns | ((prev: QuickPatterns) => QuickPatterns)) => {
    const next = typeof val === 'function' ? val(currentPatterns) : val;
    setInternalQuickPatterns(next);
    onQuickPatternsChange?.(next);
  }, [currentPatterns, onQuickPatternsChange]);

  /**
   * Leave live-follow before a filter/context change reshapes the list, and
   * ask the next reshape to hold the pin row. Optional `key` pins that row
   * (e.g. the ± that was clicked); otherwise the pin order applies.
   * Wired once `captureAnchor` exists below.
   * `displayPinPendingRef` asks the next row-list effect to pin even when the
   * live-edge key is unchanged (context ± adds/removes mid-list rows).
   */
  const requestDisplayPinRef = useRef<(key?: string | null) => void>(() => {});
  const displayPinPendingRef = useRef(false);
  /** Bumps on each ± / filter pin request so a stale no-op disarm cannot clear a newer arm. */
  const displayPinGenRef = useRef(0);
  /** Row the pending pin was asked for by a click on it (per-row ±). */
  const explicitPinKeyRef = useRef<string | null>(null);
  /** Row last flashed for a filter/context pin. Stays a pin candidate until the user scrolls. */
  const stickyPinKeyRef = useRef<string | null>(null);
  /** `displayKey` as of the last commit. */
  const displayKeyRef = useRef(displayKey);
  /** Rows on screen as of the last settled scroll position: what a reshape has to hold. */
  const viewSnapRef = useRef<ViewSnapRow[]>([]);
  /** Pin candidates of a reshape, waiting for the live scroll geometry. */
  const displaySettleRef = useRef<PinCandidate[] | null>(null);
  const displaySettleTriesRef = useRef(0);
  /** scrollTop that holds the pin row once a leftover pack pad is gone. */
  const packSettleScrollRef = useRef<number | null>(null);
  /** Pin row placed before it was drawn: its on-screen offset is taken once it is. */
  const anchorRedrawRef = useRef<string | null>(null);

  const [internalQuickColumnEnabled, setInternalQuickColumnEnabled] = useState<QuickFilterColumnEnabled>(
    () => ({ ...DEFAULT_QUICK_FILTER_COLUMN_ENABLED }),
  );
  const quickColumnEnabled = quickColumnEnabledProp ?? internalQuickColumnEnabled;
  const quickColumnEnabledRef = useRef(quickColumnEnabled);
  quickColumnEnabledRef.current = quickColumnEnabled;
  // Focus power is computed later (header state). Clicks read the latest value.
  const focusIsFilteringRef = useRef(false);
  const setQuickColumnEnabled = useCallback((val: QuickFilterColumnEnabled | ((prev: QuickFilterColumnEnabled) => QuickFilterColumnEnabled)) => {
    const prev = quickColumnEnabledRef.current;
    const next = typeof val === 'function' ? val(prev) : val;
    if (next === prev) return;
    quickColumnEnabledRef.current = next;
    setInternalQuickColumnEnabled(next);
    onQuickColumnEnabledChange?.(next);
  }, [onQuickColumnEnabledChange]);

  const qfBeforeMs = activeFilters.qfDeltaBeforeMs;
  const qfAfterMs = activeFilters.qfDeltaAfterMs;

  const columnHasQuickContent = useCallback((id: ColId) => {
    if (id === 'delta') return qfBeforeMs > 0 || qfAfterMs > 0;
    const cell = currentPatterns[id];
    return !!(cell?.top || cell?.bottom);
  }, [qfBeforeMs, qfAfterMs, currentPatterns]);

  const enableQuickColumnOnInput = useCallback((id: ColId) => {
    setQuickColumnEnabled(prev => (prev[id] === false ? { ...prev, [id]: true } : prev));
    setQuickEnabled(true);
  }, [setQuickColumnEnabled, setQuickEnabled]);

  const disableQuickColumnWhenEmpty = useCallback((id: ColId) => {
    setQuickColumnEnabled(prev => (prev[id] === false ? prev : { ...prev, [id]: false }));
  }, [setQuickColumnEnabled]);

  // Jump / Type-QF Read outcomes share the full buffer (incl. pause backlog).
  const jumpRows = readPhaseTelegrams ?? telegrams;
  const readOutcomes = useMemo(() => classifyReadsInBuffer(jumpRows), [jumpRows]);
  const qfReadOpts = useMemo(
    () => (quickFilterNeedsReadOutcomes(currentPatterns, quickColumnEnabled)
      ? { readOutcomes }
      : undefined),
    [currentPatterns, quickColumnEnabled, readOutcomes],
  );
  const qfIsFiltering = useMemo(
    () => activeQuickFilter(quickOpen, quickEnabled, currentPatterns, quickColumnEnabled, qfReadOpts) !== null,
    [quickOpen, quickEnabled, currentPatterns, quickColumnEnabled, qfReadOpts],
  );
  // Whether the Quick Filter would filter if its master were on. Master-off
  // switches every column off; turning it on restores columns that have patterns.
  const qfWouldFilter = useMemo(() => {
    const columns = quickEnabled
      ? quickColumnEnabled
      : Object.fromEntries(
          Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED).map(id => [id, columnHasQuickContent(id as ColId)]),
        );
    return activeQuickFilter(true, true, currentPatterns, columns) !== null;
  }, [quickEnabled, quickColumnEnabled, currentPatterns, columnHasQuickContent]);

  // The side-panel window caps the QF window only while it is in play itself
  // (SP filters + its Time-Delta Power on); otherwise the QF window is free.
  const qfDeltaCappedBySp = spCapsQfDelta(activeFilters);
  const qfDeltaCapTitle = (maxMs: number) => (qfDeltaCappedBySp
    ? `Capped at ${maxMs} ms by the side-panel Time-Delta-Context window`
    : undefined);
  const setDeltaContextCell = useCallback((beforeMs: number, afterMs: number) => {
    const prevEmpty = qfBeforeMs <= 0 && qfAfterMs <= 0;
    const cappedBefore = qfDeltaCappedBySp
      ? Math.min(beforeMs, activeFilters.deltaBeforeMs)
      : Math.max(0, beforeMs);
    const cappedAfter = qfDeltaCappedBySp
      ? Math.min(afterMs, activeFilters.deltaAfterMs)
      : Math.max(0, afterMs);
    const nextEmpty = cappedBefore <= 0 && cappedAfter <= 0;
    onDeltaContextChange?.(cappedBefore, cappedAfter);
    if (prevEmpty && !nextEmpty) {
      enableQuickColumnOnInput('delta');
      // Arm while QF filters, or while Focus filters and the QF bar is the window.
      if ((qfIsFiltering || focusIsFilteringRef.current) && !activeFilters.qfDeltaContextEnabled) {
        onDeltaContextEnabledChange?.(true);
      }
    } else if (!prevEmpty && nextEmpty) {
      disableQuickColumnWhenEmpty('delta');
    }
    requestDisplayPinRef.current();
  }, [
    qfBeforeMs, qfAfterMs, activeFilters.deltaBeforeMs, activeFilters.deltaAfterMs,
    activeFilters.qfDeltaContextEnabled, qfIsFiltering, qfDeltaCappedBySp,
    onDeltaContextChange, onDeltaContextEnabledChange,
    enableQuickColumnOnInput, disableQuickColumnWhenEmpty,
  ]);

  const clearQuickColumnInputs = useCallback((id: ColId) => {
    if (id === 'delta') {
      onDeltaContextChange?.(0, 0);
      disableQuickColumnWhenEmpty('delta');
      return;
    }
    setQuickPatterns(prev => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    disableQuickColumnWhenEmpty(id);
  }, [onDeltaContextChange, setQuickPatterns, disableQuickColumnWhenEmpty]);

  const clearAllQuickInputs = useCallback(() => {
    setQuickPatterns({});
    onDeltaContextChange?.(0, 0);
    setQuickColumnEnabled(prev => {
      const next = { ...prev };
      for (const id of Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED)) next[id] = false;
      return next;
    });
  }, [onDeltaContextChange, setQuickPatterns, setQuickColumnEnabled]);

  const hasQuickContent = useMemo(
    () => Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED).some(id => columnHasQuickContent(id as ColId)),
    [columnHasQuickContent],
  );

  const isQuickColumnEnabled = useCallback(
    (id: ColId) => quickColumnEnabled[id] !== false && columnHasQuickContent(id),
    [quickColumnEnabled, columnHasQuickContent],
  );

  /** Like SP setAllCategoriesEnabled(false): keep patterns, power all columns off. */
  const disableAllQuickColumns = useCallback(() => {
    setQuickColumnEnabled(prev => {
      const next = { ...prev };
      for (const id of Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED)) next[id] = false;
      return next;
    });
  }, [setQuickColumnEnabled]);

  /** Like SP master on: re-enable every column that still has content. */
  const enableQuickColumnsWithContent = useCallback(() => {
    setQuickColumnEnabled(prev => {
      const next = { ...prev };
      for (const id of Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED)) {
        next[id] = columnHasQuickContent(id as ColId);
      }
      return next;
    });
  }, [setQuickColumnEnabled, columnHasQuickContent]);

  const toggleQuickColumnEnabled = useCallback((id: ColId) => {
    setQuickColumnEnabled(prev => {
      const storedOn = prev[id] !== false;
      const hasContent = columnHasQuickContent(id);
      if (storedOn && hasContent) {
        const next = { ...prev, [id]: false };
        // Last column off ⇒ master off (SP category-power sync).
        const anyOn = Object.keys(DEFAULT_QUICK_FILTER_COLUMN_ENABLED).some(cid => {
          if (cid === id) return false;
          return next[cid] !== false && columnHasQuickContent(cid as ColId);
        });
        if (!anyOn) setQuickEnabled(false);
        return next;
      }
      if (!hasContent) return storedOn ? { ...prev, [id]: false } : prev;
      setQuickEnabled(true);
      return { ...prev, [id]: true };
    });
  }, [setQuickColumnEnabled, columnHasQuickContent, setQuickEnabled]);

  const handleQuickColumnToggleClick = useCallback((e: React.MouseEvent, id: ColId) => {
    if (e.ctrlKey || e.metaKey) {
      clearQuickColumnInputs(id);
      requestDisplayPinRef.current();
      return;
    }
    // QF context-power: on while a QF window is set and either the QF would
    // filter or Focus is filtering. Turning it on enables a switched-off
    // Quick Filter only when a QF pattern is what makes context possible.
    // While the open bar filters nothing and Focus does not either, the same
    // power only stores on/off.
    if (id === 'delta') {
      const windowSet = columnHasQuickContent('delta');
      const shownOn = activeFilters.qfDeltaContextEnabled;
      const focusArms = focusIsFilteringRef.current;
      if (quickOpen && !qfIsFiltering && !focusArms) {
        onDeltaContextEnabledChange?.(!shownOn);
        requestDisplayPinRef.current();
        return;
      }
      if (shownOn) {
        onDeltaContextEnabledChange?.(false);
      } else {
        if (!windowSet || (!qfWouldFilter && !focusArms)) return;
        onDeltaContextEnabledChange?.(true);
        if (!quickEnabled && qfWouldFilter && !focusArms) {
          enableQuickColumnsWithContent();
          setQuickEnabled(true);
        }
      }
      requestDisplayPinRef.current();
      return;
    }
    if (!isQuickColumnEnabled(id) && !columnHasQuickContent(id)) return;
    toggleQuickColumnEnabled(id);
    requestDisplayPinRef.current();
  }, [
    clearQuickColumnInputs, toggleQuickColumnEnabled, onDeltaContextEnabledChange,
    activeFilters.qfDeltaContextEnabled, qfIsFiltering, qfWouldFilter, quickOpen, quickEnabled, columnHasQuickContent, isQuickColumnEnabled,
    enableQuickColumnsWithContent, setQuickEnabled,
  ]);

  const handleQuickEnabledToggleClick = useCallback((e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) {
      clearAllQuickInputs();
      setQuickEnabled(false);
      requestDisplayPinRef.current();
      return;
    }
    if (quickEnabled) {
      // Master off ⇒ every column Power off (patterns kept).
      disableAllQuickColumns();
      setQuickEnabled(false);
    } else {
      // Master always toggles on (even with empty cells); arm columns that have patterns.
      enableQuickColumnsWithContent();
      setQuickEnabled(true);
    }
    requestDisplayPinRef.current();
  }, [
    clearAllQuickInputs, setQuickEnabled, quickEnabled,
    disableAllQuickColumns, enableQuickColumnsWithContent,
  ]);

  /** Updates one row (top/bottom) of a quick-filter cell, preserving the other row. */
  const setQuickCell = useCallback((id: ColId, row: 'top' | 'bottom', text: string) => {
    const prevCell = currentPatterns[id] ?? EMPTY_CELL;
    const nextCell = { ...prevCell, [row]: text };
    setQuickPatterns(prev => ({ ...prev, [id]: nextCell }));
    const bothEmpty = nextCell.top === '' && nextCell.bottom === '';
    if (bothEmpty) disableQuickColumnWhenEmpty(id);
    else if (prevCell[row] === '' && text !== '') enableQuickColumnOnInput(id);
  }, [setQuickPatterns, currentPatterns, enableQuickColumnOnInput, disableQuickColumnWhenEmpty]);

  const toggleQuickOpen = () => {
    const nextOpen = !quickOpen;
    setQuickOpen(nextOpen);
    if (nextOpen) {
      enableQuickColumnsWithContent();
      setQuickEnabled(true);
    } else {
      setQuickEnabled(false);
    }
    requestDisplayPinRef.current();
  };



  // ── Quick info bar (#311): collapsible summary row above the header. ──────
  const [internalInfoBarOpen, setInternalInfoBarOpen] = useState(false);
  const infoOpen = infoBarOpen ?? internalInfoBarOpen;
  const toggleInfoOpen = useCallback(() => {
    const next = !infoOpen;
    setInternalInfoBarOpen(next);
    onInfoBarOpenChange?.(next);
  }, [infoOpen, onInfoBarOpenChange]);
  const showInfoBarToggle = !infoOpen;
  // Both bars fold open and shut. The info bar sits above the column header
  // and unfolds upward from it, the quick filter bar downward below it.
  const infoFold = useCollapse(infoOpen, 'end');
  const quickFold = useCollapse(quickOpen);

  // SOURCE / TARGET header Focus-filter toggles. Set, they keep only the
  // addresses whose filter toggle is on in that Focus tab. App owns the
  // first-address / last-address power when it passes the switch. Otherwise
  // this list applies that same rule.
  const sourceFilterCount = focusSourceAddresses?.length ?? 0;
  const targetFilterCount = focusTargetAddresses?.length ?? 0;
  const [internalSourceFocusOn, setInternalSourceFocusOn] = useState(sourceFilterCount > 0);
  const [internalTargetFocusOn, setInternalTargetFocusOn] = useState(targetFilterCount > 0);
  const sourceFocusOn = sourceFocusOnProp ?? internalSourceFocusOn;
  const targetFocusOn = targetFocusOnProp ?? internalTargetFocusOn;
  const setSourceFocusOn = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(sourceFocusOn) : val;
    setInternalSourceFocusOn(next);
    onSourceFocusOnChange?.(next);
  }, [sourceFocusOn, onSourceFocusOnChange]);
  const setTargetFocusOn = useCallback((val: boolean | ((prev: boolean) => boolean)) => {
    const next = typeof val === 'function' ? val(targetFocusOn) : val;
    setInternalTargetFocusOn(next);
    onTargetFocusOnChange?.(next);
  }, [targetFocusOn, onTargetFocusOnChange]);
  useEffect(() => {
    if (sourceFocusOnProp !== undefined) return;
    const power = focusPowerAfterCount(sourceFilterCount);
    if (power == null) return;
    setSourceFocusOn(power);
  }, [sourceFilterCount, setSourceFocusOn, sourceFocusOnProp]);
  useEffect(() => {
    if (targetFocusOnProp !== undefined) return;
    const power = focusPowerAfterCount(targetFilterCount);
    if (power == null) return;
    setTargetFocusOn(power);
  }, [targetFilterCount, setTargetFocusOn, targetFocusOnProp]);
  // QF open + power on owns the orange/gray rule. When QF is off (closed or
  // power off) but a Focus filter is actively filtering, the column header
  // carries that rule instead — and becomes the SP status-seam upper bound.
  const qfOwnsStatusRule = quickOpen && quickEnabled;
  const focusIsFiltering =
    (sourceFocusOn && sourceFilterCount > 0) ||
    (targetFocusOn && targetFilterCount > 0);
  focusIsFilteringRef.current = focusIsFiltering;
  const colHeaderOwnsStatusRule = !qfOwnsStatusRule && focusIsFiltering;
  const [statusRuleFadeTop, setStatusRuleFadeTop] = useState<number | null>(null);
  // Top stroke is white while QF is closed or its power is off. An open,
  // powered QF keeps the gray or orange status rule as that edge.
  // The left stroke is drawn only while the SP filter is off; the right
  // stroke stays whenever the list is focused.
  const focusFrameSeamTop = qfOwnsStatusRule;
  const focusFrameSeamLeft = filtersEnabled;
  // Pin the focus frame to the telegram port. A faint QF rule is covered by
  // the white top stroke; a gray/orange seam keeps that edge.
  useLayoutEffect(() => {
    const root = tableRootRef.current;
    const port = parentRef.current;
    const frame = focusFrameRef.current;
    if (!root || !port || !frame) return;
    const place = () => {
      const pr = port.getBoundingClientRect();
      const rr = root.getBoundingClientRect();
      const lift = frame.dataset.seamTop === undefined ? 1 : 0;
      frame.style.top = `${pr.top - rr.top - lift}px`;
      frame.style.left = `${pr.left - rr.left}px`;
      frame.style.width = `${pr.width}px`;
      frame.style.height = `${pr.height + lift}px`;
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(root);
    ro.observe(port);
    return () => ro.disconnect();
  }, [focusFrameSeamTop]);

  // Filter status seam: meet the orange/gray rule (QF bar, else Focus under
  // the column header). Otherwise the shared pane header. Also tracks the
  // absolute fade overlay top on the table root (unclipped by QF overflow-x).
  //
  // Reported tops are pane-relative (from the shared Filter/Focus/list header).
  // When App hosts MonitorPaneHeader outside TT, chrome starts below that row
  // — add PANE_HEADER_H so SP vertical seams meet the QF/Focus horizontal rule.
  // HistorySearch embeds the header inside chrome, so the offset stays 0.
  const seamPaneHeaderOffset =
    headerLeading != null || headerCenter != null || headerTrailing != null
      ? 0
      : PANE_HEADER_H;
  useLayoutEffect(() => {
    let raf = 0;
    let collapseTimer = 0;
    let lastSeamTop: number | null = null;
    let lastFadeTop: number | null = null;
    let lastChromeH = -1;

    const publishSeamTop = (top: number) => {
      if (lastSeamTop === top) return;
      lastSeamTop = top;
      onFilterStatusSeamTopChange?.(top);
    };
    const publishFadeTop = (top: number | null) => {
      if (lastFadeTop === top) return;
      lastFadeTop = top;
      setStatusRuleFadeTop(top);
    };

    const reportNow = () => {
      const chrome = chromeRef.current;
      const root = tableRootRef.current;
      if (!chrome) {
        publishSeamTop(PANE_HEADER_H);
        publishFadeTop(null);
        return;
      }
      // QI/QF height animation would otherwise re-render App every frame.
      if (chrome.querySelector('[data-collapse-phase]')) {
        window.clearTimeout(collapseTimer);
        collapseTimer = window.setTimeout(() => {
          collapseTimer = 0;
          reportNow();
        }, COLLAPSE_MS + 16);
        return;
      }
      const chromeTop = chrome.getBoundingClientRect().top;
      const rootTop = root?.getBoundingClientRect().top ?? chromeTop;
      const publish = (chromeRelTop: number, ruleEl: HTMLElement | null) => {
        const paneRel = chromeRelTop + seamPaneHeaderOffset;
        const top = paneRel > 0 ? paneRel : PANE_HEADER_H;
        publishSeamTop(top);
        if (ruleEl) {
          publishFadeTop(Math.round(ruleEl.getBoundingClientRect().bottom - rootTop));
        } else {
          publishFadeTop(null);
        }
      };
      if (qfOwnsStatusRule) {
        const bar = qfBarRef.current;
        // Open + power off still shows a dark rule, not the orange/gray status line.
        if (!bar || bar.getBoundingClientRect().height < 1) {
          publishSeamTop(PANE_HEADER_H);
          publishFadeTop(null);
          return;
        }
        publish(Math.round(bar.getBoundingClientRect().bottom - chromeTop), bar);
        return;
      }
      if (colHeaderOwnsStatusRule) {
        const col = colHRef.current;
        if (!col || col.getBoundingClientRect().height < 1) {
          publishSeamTop(PANE_HEADER_H);
          publishFadeTop(null);
          return;
        }
        publish(Math.round(col.getBoundingClientRect().bottom - chromeTop), col);
        return;
      }
      publishSeamTop(PANE_HEADER_H);
      publishFadeTop(null);
    };

    const schedule = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        reportNow();
      });
    };

    reportNow();
    const chrome = chromeRef.current;
    const bar = qfBarRef.current;
    const col = colHRef.current;
    if (!chrome) return;
    const ro = new ResizeObserver(entries => {
      // Chrome width changes (column drag / sheet minWidth) must not churn
      // seam reporting — only height moves the meet-point.
      let run = false;
      for (const entry of entries) {
        if (entry.target !== chrome) {
          run = true;
          break;
        }
        const h = entry.contentRect.height;
        if (h !== lastChromeH) {
          lastChromeH = h;
          run = true;
          break;
        }
      }
      if (run) schedule();
    });
    ro.observe(chrome);
    if (bar) ro.observe(bar);
    if (col) ro.observe(col);
    return () => {
      ro.disconnect();
      if (raf) cancelAnimationFrame(raf);
      window.clearTimeout(collapseTimer);
    };
  }, [
    onFilterStatusSeamTopChange, qfOwnsStatusRule, colHeaderOwnsStatusRule,
    quickFold.mounted, infoOpen, seamPaneHeaderOffset,
  ]);
  const infoShown = infoFold.mounted;

  // ── Icon-rail marks vs mouse selection ───────────────────────────────────
  // Marks (rail) and selection (cell clicks) are independent. Colour assign /
  // clear still couples to marks only. Lifted when App provides the props.
  const [internalMarkedKeys, setInternalMarkedKeys] = useState<string[]>([]);
  const [internalMouseKeys, setInternalMouseKeys] = useState<string[]>([]);
  const [internalLastSelectedKey, setInternalLastSelectedKey] = useState<string | null>(null);
  // Optimistic paint while lifted App state catches up — keeps the wash
  // immediate even when the parent re-derives the live view.
  const [paintMouseKeys, setPaintMouseKeys] = useState<string[] | null>(null);
  const [paintLastSelected, setPaintLastSelected] = useState<string | null | undefined>(undefined);
  const pendingMouseKeysRef = useRef<string[] | null>(null);
  const pendingLastSelectedRef = useRef<string | null | undefined>(undefined);

  const markedKeysList = markedKeys ?? internalMarkedKeys;
  const setMarkedKeysList = useCallback((val: string[]) => {
    setInternalMarkedKeys(val);
    onMarkedKeysChange?.(val);
  }, [onMarkedKeysChange]);

  const mouseKeysList = paintMouseKeys ?? mouseSelectedKeys ?? internalMouseKeys;
  const setMouseKeysList = useCallback((val: string[]) => {
    setInternalMouseKeys(val);
    if (!onMouseSelectedKeysChange) return;
    pendingMouseKeysRef.current = val;
    setPaintMouseKeys(val);
    startTransition(() => onMouseSelectedKeysChange(val));
  }, [onMouseSelectedKeysChange]);

  const lastSelected = paintLastSelected !== undefined
    ? paintLastSelected
    : (lastSelectedKey !== undefined ? lastSelectedKey : internalLastSelectedKey);
  const setLastSelected = useCallback((val: string | null) => {
    setInternalLastSelectedKey(val);
    if (!onLastSelectedKeyChange) return;
    pendingLastSelectedRef.current = val;
    setPaintLastSelected(val);
    startTransition(() => onLastSelectedKeyChange(val));
  }, [onLastSelectedKeyChange]);

  // Drop the paint overlay once lifted props match the pending click.
  useEffect(() => {
    if (mouseSelectedKeys === undefined || pendingMouseKeysRef.current === null) return;
    const pending = pendingMouseKeysRef.current;
    if (
      pending.length === mouseSelectedKeys.length
      && pending.every((k, i) => k === mouseSelectedKeys[i])
    ) {
      pendingMouseKeysRef.current = null;
      setPaintMouseKeys(null);
    }
  }, [mouseSelectedKeys]);

  useEffect(() => {
    if (lastSelectedKey === undefined || pendingLastSelectedRef.current === undefined) return;
    if (pendingLastSelectedRef.current === lastSelectedKey) {
      pendingLastSelectedRef.current = undefined;
      setPaintLastSelected(undefined);
    }
  }, [lastSelectedKey]);

  const markedSet = useMemo(() => new Set(markedKeysList), [markedKeysList]);
  const mouseKeySet = useMemo(() => new Set(mouseKeysList), [mouseKeysList]);
  // Marks pill (#310): rail marks ∪ mouse selection (implicit marks), deduped.
  const pillKeySet = useMemo(() => {
    if (mouseKeySet.size === 0) return markedSet;
    if (markedSet.size === 0) return mouseKeySet;
    const out = new Set(markedSet);
    for (const k of mouseKeySet) out.add(k);
    return out;
  }, [markedSet, mouseKeySet]);
  const pillCount = pillKeySet.size;
  /** If `key` is selected, act on the whole selection; otherwise just `key`. */
  const targetsForSelectionAction = useCallback((key: string) => (
    selectionTargets(mouseKeysList, key)
  ), [mouseKeysList]);
  // Row the prev/next-mark jumps continue from (#442); null after a user scroll.
  const markCursorRef = useRef<string | null>(null);
  // Scroll anchor (#435): last selected row while it stays in the selection.
  const selectedKeyRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    selectedKeyRef.current = lastSelected && mouseKeySet.has(lastSelected) ? lastSelected : null;
  }, [lastSelected, mouseKeySet]);

  const clearMarks = useCallback(() => {
    setMarkedKeysList([]);
    setMouseKeysList([]);
    setLastSelected(null);
  }, [setMarkedKeysList, setMouseKeysList, setLastSelected]);

  // ── Per-message Time-Delta-Context flags (#319), per side ───────────────
  const [internalBeforeKeys, setInternalBeforeKeys] = useState<string[]>([]);
  const [internalAfterKeys, setInternalAfterKeys] = useState<string[]>([]);
  const beforeList = flaggedBeforeKeys ?? internalBeforeKeys;
  const afterList = flaggedAfterKeys ?? internalAfterKeys;
  const setBeforeList = useCallback((val: string[]) => {
    setInternalBeforeKeys(val);
    onFlaggedBeforeKeysChange?.(val);
  }, [onFlaggedBeforeKeysChange]);
  const setAfterList = useCallback((val: string[]) => {
    setInternalAfterKeys(val);
    onFlaggedAfterKeysChange?.(val);
  }, [onFlaggedAfterKeysChange]);
  const beforeSet = useMemo(() => new Set(beforeList), [beforeList]);
  const afterSet = useMemo(() => new Set(afterList), [afterList]);
  /** Union — a row anchors if either side is on (legacy single-flag callers). */
  const flaggedSet = useMemo(() => new Set([...beforeList, ...afterList]), [beforeList, afterList]);

  // A colour chosen for a group address washes every telegram to that GA.
  // Device colour → source cell only. GA colour → target cell only. An explicit
  // row colour from the icon rail still washes the whole cells strip.
  const targetColors = useTargetColors();
  const activeTargetColors = useMemo(() => {
    const active: Record<string, string> = {};
    for (const [address, color] of Object.entries(targetColors)) {
      if (color && address.includes('/')) active[address] = color;
    }
    return active;
  }, [targetColors]);
  const activeSourceColors = useMemo(() => {
    const active: Record<string, string> = {};
    for (const [address, color] of Object.entries(targetColors)) {
      if (color && !address.includes('/')) active[address] = color;
    }
    return active;
  }, [targetColors]);
  const [internalContextForAll, setInternalContextForAll] = useState(true);
  const contextForAll = contextForAllMatches ?? internalContextForAll;
  const setContextForAll = useCallback((val: boolean) => {
    setInternalContextForAll(val);
    onContextForAllMatchesChange?.(val);
  }, [onContextForAllMatchesChange]);


  // Context rows and flagged anchors are already the result of the
  // Time-Delta-Context expansion, which the parent runs on quick-filter
  // matches too. Filtering them here again would drop the context (#520).
  // No effective Quick Filter (bar closed, disabled, or without a pattern): the
  // published rows pass through untouched (no copy), which also keeps their
  // list-edge tag so a live prepend only rebuilds the new rows below.
  const pillQuick = useMemo(
    () => activeQuickFilter(quickOpen, quickEnabled, currentPatterns, quickColumnEnabled, qfReadOpts),
    [quickOpen, quickEnabled, currentPatterns, quickColumnEnabled, qfReadOpts],
  );
  // Orange hard edge on QF or col-header; soft fade is a table-root overlay.
  const statusRuleIsOrange =
    (qfOwnsStatusRule && (!!pillQuick || focusIsFiltering)) || colHeaderOwnsStatusRule;
  const quickMatch = useMemo(() => {
    if (!pillQuick) return null;
    // Same Power as the applied Δt window (QF, or SP fallback when QF Power is off).
    const flagsActive = deltaFlagsActive(activeFilters, { quickFilterActive: true });
    // Keep context / flagged / rail-marked / mouse-selected rows that the
    // parent force-included — re-applying the pattern alone would drop them.
    const pinKeys = markedSet.size > 0 || mouseKeySet.size > 0
      || contextKeys?.size || (flagsActive && flaggedSet.size > 0);
    if (!pinKeys) return pillQuick;
    return (t: Telegram) => {
      if (pillQuick(t)) return true;
      const key = anchorKey(t);
      return !!contextKeys?.has(key)
        || (flagsActive && flaggedSet.has(key))
        || markedSet.has(key)
        || mouseKeySet.has(key);
    };
  }, [pillQuick, contextKeys, flaggedSet, activeFilters, markedSet, mouseKeySet]);
  // With a Quick Filter, a live prepend / tail drop of the previous list only
  // tests the new rows and re-tags the result, so the rows below are patched
  // instead of rebuilt. Anything else rescans the whole list.
  const [quickCache] = useState(createEdgeFilterCache);
  // Address match only. Pause anchors use this; context and marks are not anchors.
  const focusAnchor = useMemo(() => {
    const src = sourceFocusOn && focusSourceAddresses?.length ? new Set(focusSourceAddresses) : null;
    const tgt = targetFocusOn && focusTargetAddresses?.length ? new Set(focusTargetAddresses) : null;
    if (!src && !tgt) return null;
    return (t: Telegram) => (!src || src.has(t.source_address)) && (!tgt || tgt.has(t.target_address));
  }, [sourceFocusOn, targetFocusOn, focusSourceAddresses, focusTargetAddresses]);
  // Context rows the parent pulled in stay visible under Focus filters.
  const focusMatch = useMemo(() => {
    if (!focusAnchor) return null;
    return (t: Telegram) => {
      const key = anchorKey(t);
      if (contextKeys?.size && contextKeys.has(key)) return true;
      if (markedSet.has(key) || mouseKeySet.has(key)) return true;
      return focusAnchor(t);
    };
  }, [focusAnchor, contextKeys, markedSet, mouseKeySet]);
  const listMatch = useMemo(() => {
    if (!quickMatch) return focusMatch;
    if (!focusMatch) return quickMatch;
    return (t: Telegram) => quickMatch(t) && focusMatch(t);
  }, [quickMatch, focusMatch]);
  const contextPinKeys = useMemo(() => {
    if (!markedSet.size && !mouseKeySet.size) return undefined;
    const next = new Set<string>();
    markedSet.forEach(k => next.add(k));
    mouseKeySet.forEach(k => next.add(k));
    return next;
  }, [markedSet, mouseKeySet]);
  const quickFiltered = useMemo(() => {
    const filtered = listMatch ? filterWithEdgeCache(quickCache, telegrams, listMatch) : telegrams;
    return dropOrphanStructuralContextRows(filtered, contextKeys, contextPinKeys);
  }, [telegrams, listMatch, quickCache, contextKeys, contextPinKeys]);

  const gaReadIndex = useGaReadResponseIndex();

  // Pill count: main filter + QF + delta window. Full scan only when those
  // inputs change; each paused arrival classifies just the new row.
  const qfOwnsDelta = qfIsFiltering;
  // An open Quick Filter never uses the side-panel window. Context is the
  // Quick-Filter window while QF or Focus is filtering, or nothing.
  const deltaOpts = {
    quickFilterActive: qfOwnsDelta,
    quickFilterOpen: quickOpen,
    filtersEnabled,
    quickFilterOpenPowerOff: quickOpen && !quickEnabled,
    contextPowerHidesSp: true,
    focusFilterActive: focusIsFiltering,
  };
  const { before: deltaBeforeMs, after: deltaAfterMs } = effectiveDeltaContext(activeFilters, deltaOpts);
  // QF context-power while QF filters, otherwise the side-panel window.
  // Neither applies unless the side panel or the Quick Filter is filtering.
  const deltaFlagsOn = deltaFlagsActive(activeFilters, deltaOpts);
  const pillFilters = useMemo(() => enabledFilters(activeFilters), [activeFilters]);
  const noMainFilter = !filtersEnabled || (
    pillFilters.sources.length === 0 &&
    pillFilters.targets.length === 0 &&
    pillFilters.types.length === 0 &&
    pillFilters.directions.length === 0 &&
    pillFilters.dpts.length === 0
  );
  // Collapsed Quick Filter: the delta Power button stays and shows or hides
  // the side-panel context. It needs a window, and either a side-panel
  // selection or a Focus filter.
  const spWindowSet = activeFilters.deltaBeforeMs > 0 || activeFilters.deltaAfterMs > 0;
  const spContextPossible = spWindowSet && (
    (filtersEnabled && hasActiveFilters(pillFilters)) || focusIsFiltering
  );
  const pauseVisEpoch = useMemo(() => ({
    noMainFilter, pillFilters, pillQuick, flaggedSet, contextForAll,
    deltaBeforeMs, deltaAfterMs, deltaOn: deltaFlagsOn,
    focusSources: sourceFocusOn ? focusSourceAddresses : undefined,
    focusTargets: targetFocusOn ? focusTargetAddresses : undefined,
  }), [
    noMainFilter, pillFilters, pillQuick, flaggedSet, contextForAll,
    deltaBeforeMs, deltaAfterMs, deltaFlagsOn,
    sourceFocusOn, targetFocusOn, focusSourceAddresses, focusTargetAddresses,
  ]);
  const pauseVisRef = useRef(createPausedVisState());
  const windowOn = deltaBeforeMs > 0 || deltaAfterMs > 0;
  // The side-panel window is the fallback. Its context wash stays quieter than
  // context that comes from the Quick-Filter window.
  const spContextWindow = windowOn && !(qfIsFiltering && activeFilters.qfDeltaContextEnabled);
  const primaryMatch = (t: Telegram) =>
    (noMainFilter || matchesTelegram(t, pillFilters))
    && (!pillQuick || pillQuick(t))
    && (!focusAnchor || focusAnchor(t));
  const isPausedAnchor = (t: Telegram) =>
    windowOn && (flaggedSet.has(anchorKey(t)) || (contextForAll && primaryMatch(t)));
  const keepPaused = (t: Telegram, anchors: readonly number[]) => {
    const key = anchorKey(t);
    if (primaryMatch(t)) return true;
    if (deltaFlagsOn && flaggedSet.has(key)) return true;
    if (windowOn && coveredByAnchors(anchors, timeMs(t.timestamp), deltaBeforeMs, deltaAfterMs)) {
      return true;
    }
    return false;
  };
  const visiblePausedCount = syncPausedVisibility(pauseVisRef.current, {
    epoch: pauseVisEpoch,
    backlog: pausedTelegrams,
    pausedCount,
    beforeMs: deltaBeforeMs,
    afterMs: deltaAfterMs,
    isAnchor: isPausedAnchor,
    keep: keepPaused,
    collectAnchors: (backlog) => {
      if (!windowOn) return [];
      const out: number[] = [];
      for (const t of telegrams) if (isPausedAnchor(t)) out.push(timeMs(t.timestamp));
      for (const t of backlog) if (isPausedAnchor(t)) out.push(timeMs(t.timestamp));
      return out;
    },
  });
  const visiblePausedCountRef = useRef(0);
  visiblePausedCountRef.current = visiblePausedCount;

  const timeSortDirection: 'asc' | 'desc' | null =
    sortConfig[0]?.key === 'timestamp' ? sortConfig[0].direction : null;

  // Time deltas between consecutive rows, by visual (sorted) order — always
  // computed regardless of sort column, respecting whatever hierarchy is
  // active (#311). A prepend / tail drop of the previous list only rebuilds
  // the new and boundary rows.
  // The virtualizer keys travel with the rows: patched for the same edit, so a
  // new telegram does not rebuild the key of every row in the buffer.
  const [rowCache] = useState(() => ({
    source: null as readonly Telegram[] | null,
    rows: [] as TelegramRow[],
    keys: null as RowKeys | null,
    /** Edge from the previous `rows` to the current ones after a successful patch. */
    rowsEdge: null as ListEdge<TelegramRow> | null,
  }));
  const naturalTelegramRows = useMemo<TelegramRow[]>(() => {
    if (rowCache.source === quickFiltered) return rowCache.rows;
    const edge = readListEdge(quickFiltered);
    if (edge && rowCache.source && edge.prev === rowCache.source && timeSortDirection) {
      const prevRows = rowCache.rows;
      const patched = patchTelegramRows(quickFiltered, prevRows, edge, timeSortDirection);
      if (patched) {
        rowCache.keys = rowCache.keys ? patchRowKeys(patched, rowCache.keys, edge) : null;
        rowCache.source = quickFiltered;
        rowCache.rowsEdge = {
          prev: prevRows,
          prevFrom: edge.prevFrom,
          dest: edge.dest,
          keep: edge.keep,
        };
        rowCache.rows = patched;
        return patched;
      }
    }
    const rows = buildTelegramRows(quickFiltered, timeSortDirection);
    rowCache.source = quickFiltered;
    rowCache.rows = rows;
    rowCache.keys = null;
    rowCache.rowsEdge = null;
    return rows;
  }, [quickFiltered, timeSortDirection, rowCache]);

  // ── Delta-sort exclusive mode (#311) ────────────────────────────────────────
  // Sorting by the Δt column is a self-referential operation (deltas are
  // derived from row order), so it freezes a snapshot instead of participating
  // in the normal sortConfig: buffer/live-follow pause, deltas stop
  // recalculating, and only the frozen set's order changes on repeat clicks.
  // Any other column header exits the mode and restores the prior live state.
  const [deltaSortActive, setDeltaSortActive] = useState(false);
  const [deltaSortDirection, setDeltaSortDirection] = useState<'asc' | 'desc'>('desc');
  const [deltaFrozenRows, setDeltaFrozenRows] = useState<TelegramRow[] | null>(null);
  const preDeltaSortFollowRef = useRef<boolean | null>(null);

  const sortByDelta = useCallback((rows: TelegramRow[], direction: 'asc' | 'desc') =>
    [...rows].sort((a, b) => {
      if (a.deltaMs == null && b.deltaMs == null) return 0;
      if (a.deltaMs == null) return 1;
      if (b.deltaMs == null) return -1;
      return direction === 'desc' ? b.deltaMs - a.deltaMs : a.deltaMs - b.deltaMs;
    }), []);

  const handleDeltaHeaderClick = useCallback(() => {
    if (!deltaSortActive) {
      setDeltaFrozenRows(sortByDelta(naturalTelegramRows, 'desc'));
      setDeltaSortDirection('desc');
      setDeltaSortActive(true);
      if (onListFollowChange) {
        preDeltaSortFollowRef.current = listFollow ?? true;
        onListFollowChange(false);
      }
    } else {
      const nextDir = deltaSortDirection === 'desc' ? 'asc' : 'desc';
      setDeltaSortDirection(nextDir);
      setDeltaFrozenRows(prev => (prev ? sortByDelta(prev, nextDir) : prev));
    }
  }, [deltaSortActive, deltaSortDirection, naturalTelegramRows, sortByDelta, listFollow, onListFollowChange]);

  const exitDeltaSort = useCallback(() => {
    if (!deltaSortActive) return;
    setDeltaSortActive(false);
    setDeltaFrozenRows(null);
    if (onListFollowChange && preDeltaSortFollowRef.current !== null) {
      onListFollowChange(preDeltaSortFollowRef.current);
    }
    preDeltaSortFollowRef.current = null;
  }, [deltaSortActive, onListFollowChange]);

  // A real column header click always exits delta-sort before applying its own sort.
  const handleColumnSort = useCallback((key: SortKey, opts?: { additive?: boolean }) => {
    exitDeltaSort();
    onSort(key, opts);
  }, [exitDeltaSort, onSort]);

  const columnSortsAscending = useCallback((col: ColumnDef) => {
    if (col.id === 'delta') return deltaSortActive && deltaSortDirection === 'asc';
    if (!col.sortKey) return false;
    return sortConfig.find(l => l.key === col.sortKey)?.direction === 'asc';
  }, [deltaSortActive, deltaSortDirection, sortConfig]);

  const toggleRepeatBlank = useCallback((id: ColId) => {
    setRepeatBlank(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      const list = [...next];
      setPref(repeatBlankPrefKey, JSON.stringify(list));
      onColumnLayoutChange?.({ repeatBlank: list });
      return next;
    });
  }, [repeatBlankPrefKey, onColumnLayoutChange]);

  // Alt-click only toggles the display mode — sorting stays on a plain click.
  const applyAltColumnHeader = useCallback((col: ColumnDef) => {
    toggleRepeatBlank(col.id);
  }, [toggleRepeatBlank]);

  const altHeaderHint = (col: ColumnDef) => (
    repeatBlank.has(col.id)
      ? 'Alt-click: always show this column'
      : 'Alt-click: hide consecutive cells whose first line repeats'
  );

  const telegramRows = deltaSortActive && deltaFrozenRows ? deltaFrozenRows : naturalTelegramRows;

  // ── Per-side Time-Delta-Context flags (#318, #319) ──────────────────────────
  // − (before) and + (after) are flagged on their own. A side is on for a row
  // when flagged, or — in the global "all" state — for every row that is not
  // itself only there as context. Plain `deltaFlagsOn` / window gating happens
  // in `deltaBeforeMs` / `deltaAfterMs` (0 = that side has no window → no control).
  const projectByGa = useMemo(
    () => projectDptByAddress(projectTargets ?? []),
    [projectTargets],
  );
  const firstLineCtx = useMemo<ColumnFirstLineContext>(() => ({
    lineOrders,
    timeFacets,
    valueFacets,
    showSourceName: !!visibleColumns.sourceName,
    showTargetName: !!visibleColumns.targetName,
    projectByGa,
  }), [lineOrders, timeFacets, valueFacets, visibleColumns.sourceName, visibleColumns.targetName, projectByGa]);
  const timeSortAsc = useMemo(() => {
    const lvl = sortConfig.find(l => l.key === 'timestamp');
    if (!lvl) return null;
    return lvl.direction === 'asc';
  }, [sortConfig]);
  const sideAnchors = useCallback(
    (side: 'before' | 'after', key: string) => (
      (side === 'before' ? beforeSet : afterSet).has(key) || (contextForAll && !contextKeys?.has(key))
    ),
    [beforeSet, afterSet, contextForAll, contextKeys],
  );
  // The rows on screen right now that anchor a window (context-only rows have
  // no control and do not count).
  const anchorRowKeys = useMemo(
    () => telegramRows.map(t => anchorKey(t)).filter(k => !contextKeys?.has(k)),
    [telegramRows, contextKeys],
  );
  /**
   * Leaving "all" keeps every current anchor as an explicit flag on both sides.
   * Only the rows on screen: flagging a telegram that no filter shows would pull
   * it into the list as a context anchor.
   */
  const explicitSideLists = useCallback(() => {
    if (!contextForAll) return { before: beforeList, after: afterList };
    return {
      before: withSideKeys(beforeList, anchorRowKeys, true),
      after: withSideKeys(afterList, anchorRowKeys, true),
    };
  }, [contextForAll, beforeList, afterList, anchorRowKeys]);

  // Header tristate per side, from the anchor rows on screen.
  const beforeFlagState: TriState = useMemo(
    () => sideFlagsTristate(anchorRowKeys.map(k => sideAnchors('before', k))),
    [anchorRowKeys, sideAnchors],
  );
  const afterFlagState: TriState = useMemo(
    () => sideFlagsTristate(anchorRowKeys.map(k => sideAnchors('after', k))),
    [anchorRowKeys, sideAnchors],
  );

  const handleHeaderSideClick = useCallback((side: 'before' | 'after', e: React.MouseEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    if (ctrl) e.preventDefault();
    const state = side === 'before' ? beforeFlagState : afterFlagState;
    const next = nextTriState(state, { ctrl });
    const lists = explicitSideLists();
    // Leaving "all": materialize the untouched side as explicit flags, then set
    // the clicked side to all or clear it entirely (none). Ctrl/Cmd applies that
    // same next state to both sides, like a row ± click.
    const leavingAll = contextForAll && next !== 'all';
    if (leavingAll) setContextForAll(false);
    const apply = (list: readonly string[]) => (
      next === 'all' ? withSideKeys(list, anchorRowKeys, true) : []
    );
    const write = (which: 'before' | 'after', list: readonly string[]) => {
      if (which === 'before') {
        if (list !== beforeList) setBeforeList(list as string[]);
      } else if (list !== afterList) {
        setAfterList(list as string[]);
      }
    };
    const open = (which: 'before' | 'after') => (which === 'before' ? deltaBeforeMs : deltaAfterMs) > 0;
    if ((side === 'before' || ctrl) && open('before')) write('before', apply(lists.before));
    else if (!ctrl && (leavingAll || lists.before !== beforeList)) write('before', lists.before);
    if ((side === 'after' || ctrl) && open('after')) write('after', apply(lists.after));
    else if (!ctrl && (leavingAll || lists.after !== afterList)) write('after', lists.after);
    requestDisplayPinRef.current();
  }, [
    beforeFlagState, afterFlagState, explicitSideLists, contextForAll, setContextForAll,
    anchorRowKeys, setBeforeList, setAfterList, beforeList, afterList,
    deltaBeforeMs, deltaAfterMs,
  ]);

  // − toggles before, + toggles after; Ctrl/Cmd also applies the next state to
  // the other side. A control inside the selection applies to every selected row.
  // The click must not change mouse selection; the clicked row is pinned so
  // appearing/disappearing context rows do not move it in the viewport.
  const handleContextSideClick = useCallback((
    e: React.MouseEvent,
    key: string,
    side: 'before' | 'after',
  ) => {
    e.stopPropagation();
    if (e.ctrlKey || e.metaKey) e.preventDefault();
    requestDisplayPinRef.current(key);
    const alsoOther = e.ctrlKey || e.metaKey;
    const targets = targetsForSelectionAction(key);
    const nextOn = !sideAnchors(side, key);
    const lists = explicitSideLists();
    if (contextForAll) setContextForAll(false);
    let before = lists.before;
    let after = lists.after;
    if ((side === 'before' || alsoOther) && deltaBeforeMs > 0) before = withSideKeys(before, targets, nextOn);
    if ((side === 'after' || alsoOther) && deltaAfterMs > 0) after = withSideKeys(after, targets, nextOn);
    if (before !== beforeList) setBeforeList(before);
    if (after !== afterList) setAfterList(after);
  }, [
    targetsForSelectionAction, sideAnchors, explicitSideLists, contextForAll, setContextForAll,
    deltaBeforeMs, deltaAfterMs, beforeList, afterList, setBeforeList, setAfterList,
  ]);

  // Row colours (icon rail). Controlled when App lifts them, else local.
  // Colour assign/clear couples to the rail mark; when the clicked row is
  // selected, the colour (and mark) apply to the whole selection — like the
  // rail-mark click. Empty swatches reuse the app-wide last palette colour.
  const [internalMarkColors, setInternalMarkColors] = useState<MarkColorIndexMap>({});
  const markColors = markColorIndicesProp ?? internalMarkColors;
  const markColorsRef = useRef(markColors);
  markColorsRef.current = markColors;
  const handleRailColorClick = useCallback((e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    const prev = markColorsRef.current;
    const targets = targetsForSelectionAction(key);
    let next: MarkColorIndexMap = prev;

    if (e.ctrlKey || e.metaKey) {
      // Bulk clear follows the mouse selection (if this row is selected).
      for (const k of targets) next = setMarkColorIndex(next, k, null);
      if (next !== prev) {
        markColorsRef.current = next;
        setInternalMarkColors(next);
        onMarkColorIndicesChange?.(next);
      }
      const drop = new Set(targets.filter(k => prev[k] != null));
      if (drop.size > 0) {
        setMarkedKeysList(markedKeysList.filter(k => !drop.has(k)));
      }
      return;
    }

    // Resolve the colour from the clicked row, then paint every target.
    let assigned: MarkColorValue;
    if (!(key in prev) && contextKeys?.has(key)) {
      // Empty context row → warning colour only; never becomes "last chosen".
      assigned = CONTEXT_MARK_COLOR;
    } else {
      // Empty / context colour → last palette (or first free); else next entry.
      next = cycleMarkColorIndex(prev, key, Object.keys(prev), getLastPaletteColorIndex());
      assigned = next[key] as MarkColorValue;
      if (isValidMarkColorIndex(assigned)) rememberPaletteColorIndex(assigned);
      // Start fresh so we can stamp `assigned` onto the whole selection.
      next = prev;
    }
    for (const k of targets) next = setMarkColorIndex(next, k, assigned);
    if (next !== prev) {
      markColorsRef.current = next;
      setInternalMarkColors(next);
      onMarkColorIndicesChange?.(next);
    }
    // Colour → rail-mark coupling (selection stays the mouse selection).
    setMarkedKeysList([...new Set([...markedKeysList, ...targets])]);
    markCursorRef.current = key;
  }, [
    targetsForSelectionAction, onMarkColorIndicesChange, contextKeys,
    markedKeysList, setMarkedKeysList,
  ]);

  // Rail ∧/∨ on context rows: selected anchors whose − / + window reaches them.
  const railParents = useMemo<ContextRailParent[]>(() => {
    if (mouseKeySet.size === 0 || !contextKeys?.size) return [];
    const out: ContextRailParent[] = [];
    for (const r of telegramRows) {
      const k = anchorKey(r);
      if (!mouseKeySet.has(k) || contextKeys.has(k)) continue;
      const ts = Date.parse(r.timestamp);
      if (Number.isNaN(ts)) continue;
      out.push({ ts, before: sideAnchors('before', k), after: sideAnchors('after', k) });
    }
    return out;
  }, [mouseKeySet, contextKeys, telegramRows, sideAnchors]);

  // ── Quick info bar metrics (#311) ───────────────────────────────────────────
  // Time / Δt / rates summarize the visible (SP+QF) rows only. While the bar is
  // open and the list is live-following, rows are throttled so the O(n) scan and
  // rate windows do not run on every telegram. Jump targets are stored as
  // anchor keys and resolved against the live list on click.
  const qiDeltaVisible = !!visibleColumns.delta;
  const [rateMode, cycleRateMode] = useRateMode();
  const qiMetricsRows = useThrottledValue(
    infoShown ? telegramRows : EMPTY_QI_ROWS,
    infoShown && (listFollow ?? true) ? QI_METRICS_INTERVAL_MS : 0,
    infoOpen,
  );
  const qiBufferRows = useThrottledValue(
    infoShown ? jumpRows : EMPTY_QI_TELEGRAMS,
    infoShown && (listFollow ?? true) ? QI_METRICS_INTERVAL_MS : 0,
    infoOpen,
  );

  type InfoRate = { count: number; key: string };
  const infoMetrics = useMemo(() => {
    if (!infoShown) return null;
    type InfoMetrics = {
      count: number;
      oldest: Telegram | null;
      newest: Telegram | null;
      oldestKey: string | null;
      newestKey: string | null;
      minDeltaStr: string | null;
      maxDeltaStr: string | null;
      minDeltaMs: number | null;
      maxDeltaMs: number | null;
      minDeltaKey: string | null;
      maxDeltaKey: string | null;
      peakMinute: InfoRate | null;
      troughMinute: InfoRate | null;
      sourceCount: number;
      targetCount: number;
      dptCount: number;
      typeCounts: [string, number][];
      contextCount: number;
    };
    const empty: InfoMetrics = {
      count: 0,
      oldest: null,
      newest: null,
      oldestKey: null,
      newestKey: null,
      minDeltaStr: null,
      maxDeltaStr: null,
      minDeltaMs: null,
      maxDeltaMs: null,
      minDeltaKey: null,
      maxDeltaKey: null,
      peakMinute: null,
      troughMinute: null,
      sourceCount: 0,
      targetCount: 0,
      dptCount: 0,
      typeCounts: [],
      contextCount: 0,
    };
    const rows = qiMetricsRows;
    if (rows.length === 0) return empty;

    let minDeltaIdx = -1, maxDeltaIdx = -1;
    let minDelta = Infinity, maxDelta = -Infinity;
    let oldestIdx = -1, newestIdx = -1;
    let oldestMs = Infinity, newestMs = -Infinity;
    const sources = new Set<string>();
    const targets = new Set<string>();
    const dpts = new Set<string>();
    const typeCounts = new Map<string, number>();
    let contextCount = 0;
    // Times only when the Δt column (rates) is visible — otherwise skip the array.
    const times = qiDeltaVisible && rows.length > 1 ? new Array<number>(rows.length) : null;
    for (let i = 0; i < rows.length; i++) {
      const t = rows[i];
      const ms = telegramTimeMs(t);
      if (times) times[i] = ms;
      if (!Number.isNaN(ms)) {
        if (ms < oldestMs) { oldestMs = ms; oldestIdx = i; }
        if (ms > newestMs) { newestMs = ms; newestIdx = i; }
      }
      if (t.deltaMs != null) {
        if (t.deltaMs < minDelta) { minDelta = t.deltaMs; minDeltaIdx = i; }
        if (t.deltaMs > maxDelta) { maxDelta = t.deltaMs; maxDeltaIdx = i; }
      }
      sources.add(t.source_address);
      targets.add(t.target_address);
      dpts.add(t.dpt_name ?? (t.dpt_main != null ? `DPT ${t.dpt_main}` : 'unknown'));
      const type = t.simplified_type || t.telegram_type;
      typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1);
      if (contextKeys?.has(anchorKey(t))) contextCount++;
    }

    let peakMinute: InfoRate | null = null;
    let troughMinute: InfoRate | null = null;
    if (times && rateMode !== 'dt') {
      const both = peakAndTroughRate(times, rateWindowMs(rateMode));
      if (both) {
        peakMinute = { count: both.peak.count, key: anchorKey(rows[both.peak.startIdx]) };
        troughMinute = { count: both.trough.count, key: anchorKey(rows[both.trough.startIdx]) };
      }
    }

    return {
      count: rows.length,
      oldest: oldestIdx >= 0 ? rows[oldestIdx] : null,
      newest: newestIdx >= 0 ? rows[newestIdx] : null,
      oldestKey: oldestIdx >= 0 ? anchorKey(rows[oldestIdx]) : null,
      newestKey: newestIdx >= 0 ? anchorKey(rows[newestIdx]) : null,
      minDeltaStr: minDeltaIdx >= 0 ? rows[minDeltaIdx].deltaStr : null,
      maxDeltaStr: maxDeltaIdx >= 0 ? rows[maxDeltaIdx].deltaStr : null,
      minDeltaMs: minDeltaIdx >= 0 ? minDelta : null,
      maxDeltaMs: maxDeltaIdx >= 0 ? maxDelta : null,
      minDeltaKey: minDeltaIdx >= 0 ? anchorKey(rows[minDeltaIdx]) : null,
      maxDeltaKey: maxDeltaIdx >= 0 ? anchorKey(rows[maxDeltaIdx]) : null,
      peakMinute,
      troughMinute,
      sourceCount: sources.size,
      targetCount: targets.size,
      dptCount: dpts.size,
      typeCounts: [...typeCounts.entries()].sort((a, b) => b[1] - a[1]),
      contextCount,
    };
  }, [infoShown, qiMetricsRows, contextKeys, qiDeltaVisible, rateMode]);

  // Unique source/GA counts in the full buffer (pause backlog included). Used
  // only for the top line of the source/target QI columns. Live prepends add
  // addresses; a drop that removes known addresses rebuilds the sets.
  const bufferAddrCacheRef = useRef<{
    source: readonly Telegram[] | null;
    sources: Map<string, number>;
    targets: Map<string, number>;
  }>({ source: null, sources: new Map(), targets: new Map() });
  const bufferInfo = useMemo(() => {
    if (!infoShown || qiBufferRows.length === 0) return null;
    const cache = bufferAddrCacheRef.current;
    const bump = (map: Map<string, number>, key: string, d: number) => {
      const next = (map.get(key) ?? 0) + d;
      if (next <= 0) map.delete(key);
      else map.set(key, next);
    };
    const addRow = (t: Telegram) => {
      bump(cache.sources, t.source_address, 1);
      bump(cache.targets, t.target_address, 1);
    };
    const removeRow = (t: Telegram) => {
      bump(cache.sources, t.source_address, -1);
      bump(cache.targets, t.target_address, -1);
    };
    const edge = cache.source ? readListEdge(qiBufferRows) : null;
    if (edge && edge.prev === cache.source) {
      const { added, removed } = edgeMembers(qiBufferRows, edge);
      for (const t of added) addRow(t);
      for (const t of removed) removeRow(t);
      cache.source = qiBufferRows;
    } else {
      cache.sources.clear();
      cache.targets.clear();
      for (const t of qiBufferRows) addRow(t);
      cache.source = qiBufferRows;
    }
    return { sourceCount: cache.sources.size, targetCount: cache.targets.size };
  }, [infoShown, qiBufferRows]);

  // ── ETS-style scroll anchoring (#202) ───────────────────────────────────────
  // Auto-scroll only while the scrollbar sits at the live edge (top for
  // newest-first, bottom for oldest-first). Scrolled away, the viewed rows are
  // anchored. The jump-to-live pill counts telegrams newer than the newest one
  // on screen, so it stays hidden while that newest telegram is visible —
  // which is always the case in live mode. Only meaningful for the timestamp
  // sort, where the live edge exists.
  //
  // Rows are dynamically measured (ResizeObserver), so a new row enters the
  // layout at a fixed row height (no async remeasure). Estimate-
  // based math therefore can't keep an anchored row still. Instead we track a
  // concrete anchor row by key and, after each update, correct scrollTop by the
  // real pixel delta of that row's position — re-run on the next frame so the
  // async re-measure of prepended rows is absorbed too.
  // Only the *primary* level's key matters for the live edge — a secondary
  // TIME tiebreaker doesn't make the list time-ordered top-to-bottom (#311).
  const primarySort = sortConfig[0];
  const isTimeSort = primarySort?.key === 'timestamp' && !deltaSortActive;
  const liveEdge = primarySort?.direction === 'asc' ? 'bottom' : 'top';

  // Fill-axis rubber (½ row) as virtualizer padding — pause backlog stays in the
  // newer-pill only, not in scrollHeight / thumb.
  const liveFillRubberPx = telegramRows.length > 0 ? FILL_RUBBER_PX : 0;

  // Opposite-edge spacer (DOM sibling): settle pad when the list is shorter than
  // the viewport (keep ≥1 full row) + ½-row rubber overscroll.
  const [viewportHeight, setViewportHeight] = useState(0);
  useLayoutEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const measure = () => setViewportHeight(el.clientHeight);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  type ScrollGeom = {
    fillRubberPx: number;
    oppositeSpacerPx: number;
    /** Virtualizer block height at lock — keeps scrollHeight stable on prepend. */
    virtTotalPx: number;
  };
  // Snapshot while scrollbar is held or rubber is active so scrollHeight / spacer
  // do not wobble from live prepend or remeasure mid-gesture.
  const [frozenGeom, setFrozenGeom] = useState<ScrollGeom | null>(null);
  // Temporary pads while a changed telegram selection packs away. A pin row
  // that cannot stay (the list ends before it) is held by a pad of the missing
  // height for one frame; the pad then eases to 0 and the row slides to the
  // settled end. `packFillPx` sits at the live edge, `packOppPx` at the far end.
  const [packFillPx, setPackFillPx] = useState(0);
  const packFillPxRef = useRef(0);
  const [packOppPx, setPackOppPx] = useState(0);
  const packOppPxRef = useRef(0);
  const packSideRef = useRef<'fill' | 'opposite'>('fill');
  const packAnimRafRef = useRef<number | null>(null);
  const packAnimTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const packAnimPendingRef = useRef(false);
  /** A pad is easing shut: every commit of it re-places the scroll. */
  const packHoldRef = useRef(false);
  // One-shot accent wash while a context-hide pack slides the pinned row.
  const [packFlash, setPackFlash] = useState<{ key: string; id: number } | null>(null);
  const packFlashIdRef = useRef(0);
  const packFlashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const armPackRowFlash = (key: string) => {
    const id = ++packFlashIdRef.current;
    setPackFlash({ key, id });
    if (packFlashTimerRef.current != null) clearTimeout(packFlashTimerRef.current);
    packFlashTimerRef.current = setTimeout(() => {
      packFlashTimerRef.current = null;
      if (packFlashIdRef.current === id) setPackFlash(null);
    }, 450);
  };
  // Fading white frame on the pin row, so it is plain which row stayed, and on
  // the last selection too when the pin row has to move. Each row carries its
  // own id: flashing a row again while its frame still fades restarts it.
  const [pinOutline, setPinOutline] = useState<ReadonlyMap<string, number>>(() => new Map());
  const pinOutlineIdRef = useRef(0);
  const pinOutlineTimersRef = useRef(new Set<ReturnType<typeof setTimeout>>());
  /** Last row a jump landed on, so Ctrl-click on Go to time can return to it. */
  const lastGotoKeyRef = useRef<string | null>(null);
  const armPinOutlineFlash = (key: string) => {
    if (!key) return;
    const id = ++pinOutlineIdRef.current;
    setPinOutline(prev => new Map(prev).set(key, id));
    const timers = pinOutlineTimersRef.current;
    const timer = setTimeout(() => {
      timers.delete(timer);
      setPinOutline(prev => {
        if (prev.get(key) !== id) return prev;
        const next = new Map(prev);
        next.delete(key);
        return next;
      });
    }, ROW_OUTLINE_FLASH_MS);
    timers.add(timer);
  };
  useEffect(() => {
    const timers = pinOutlineTimersRef.current;
    return () => {
      if (packFlashTimerRef.current != null) clearTimeout(packFlashTimerRef.current);
      for (const timer of timers) clearTimeout(timer);
      timers.clear();
    };
  }, []);
  const fillRubberPx = frozenGeom?.fillRubberPx ?? (liveFillRubberPx + packFillPx);

  // Stable per row list: the virtualizer lays out every row again whenever this
  // function's identity changes, and asks it for each row's key while doing so.
  // The keys are therefore looked up, not built: a string concatenated per row
  // per update is what a full buffer spends most of a new telegram on.
  const rowKeys = useMemo(() => {
    if (telegramRows !== rowCache.rows) return buildRowKeys(telegramRows).keys;
    rowCache.keys ??= buildRowKeys(telegramRows);
    return rowCache.keys.keys;
  }, [telegramRows, rowCache]);
  // Key handlers outlive the render that built the list. Ctrl+A reads this
  // instead of mapping anchorKey over every row again.
  const rowKeysRef = useRef(rowKeys);
  rowKeysRef.current = rowKeys;
  const getItemKey = useCallback((index: number) => rowKeys[index], [rowKeys]);

  // Typical measured row height. Rows not measured yet are laid out with it and
  // the pause backlog is converted to px with it, so a backlog row takes the
  // same room before and after it is merged: nothing below it moves when it is
  // measured, and the scrollbar thumb stays where it is.
  // Fixed row height — backlog ↔ px conversion and rubber use the same value.
  const rowHeightRef = useRef(ROW_HEIGHT_PX);
  rowHeightRef.current = ROW_HEIGHT_PX;
  const estimateRowSize = useCallback(() => ROW_HEIGHT_PX, []);
  // Last scrollTop this component has seen or written. The difference to the
  // next scroll event is what the user (or the browser's own scroll animation)
  // moved — our writes and the virtualizer's are already accounted for.
  const lastScrollTopRef = useRef(0);
  // Where the browser's own scroll animation is heading: a second wheel notch
  // during it starts from there, not from the current scrollTop.
  const nativeTargetRef = useRef<{ top: number; until: number } | null>(null);
  /** A viewport move of `applied` px that was ours, not the user's. */
  const noteOwnScroll = (applied: number) => {
    if (applied === 0) return;
    lastScrollTopRef.current += applied;
    if (nativeTargetRef.current) nativeTargetRef.current.top += applied;
  };
  const noteOwnScrollRef = useRef(noteOwnScroll);
  // The virtualizer's own writes (remeasure compensation, scrollToIndex).
  const scrollToFn = useCallback((
    offset: number,
    options: { adjustments?: number; behavior?: ScrollBehavior },
    instance: Virtualizer<HTMLDivElement, Element>,
  ) => {
    const el = instance.scrollElement;
    const before = el?.scrollTop ?? 0;
    elementScroll(offset, options, instance);
    if (el && options.behavior !== 'smooth') noteOwnScrollRef.current(el.scrollTop - before);
  }, []);
  // Rendered again after a scroll write of ours moved the virtualizer's window.
  const [, forceRender] = useReducer((n: number) => n + 1, 0);

  // TanStack Virtual returns functions the React compiler cannot memoize.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: telegramRows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: estimateRowSize,
    // Keep above REVEAL_MAX so a backlog step does not blank the viewport.
    overscan: 10,
    paddingStart: liveEdge === 'top' ? fillRubberPx : 0,
    paddingEnd: liveEdge === 'bottom' ? fillRubberPx : 0,
    getItemKey,
    scrollToFn,
  });

  const liveVirtTotalPx = virtualizer.getTotalSize();
  const virtTotalPx = frozenGeom?.virtTotalPx ?? liveVirtTotalPx;
  const rowsHeight = Math.max(0, liveVirtTotalPx - fillRubberPx);
  const contentWithFill = fillRubberPx + rowsHeight;
  const oppositeSettlePadPx =
    viewportHeight > 0 && contentWithFill < viewportHeight
      ? Math.max(0, viewportHeight - ROW_HEIGHT_PX)
      : 0;
  const oppositeRubberPx = telegramRows.length > 0 ? FILL_RUBBER_PX : 0;
  const liveOppositeSpacerPx = oppositeSettlePadPx + oppositeRubberPx;
  const liveGeomRef = useRef<ScrollGeom>({
    fillRubberPx: liveFillRubberPx,
    oppositeSpacerPx: liveOppositeSpacerPx,
    virtTotalPx: liveVirtTotalPx,
  });
  liveGeomRef.current = {
    fillRubberPx: liveFillRubberPx,
    oppositeSpacerPx: liveOppositeSpacerPx,
    virtTotalPx: liveVirtTotalPx,
  };
  // Short-list settle pad held across a metered reveal: the pad drops to 0 the
  // moment the growing list exceeds the viewport, which would clamp scrollTop
  // and snap the viewport. Kept until scrollTop fits the live geometry again.
  const [stickyOppositeSpacerPx, setStickyOppositeSpacerPx] = useState(0);
  const oppositeSpacerPx =
    frozenGeom?.oppositeSpacerPx ?? (Math.max(liveOppositeSpacerPx, stickyOppositeSpacerPx) + packOppPx);
  const rubberBandTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rubberBandRafRef = useRef<number | null>(null);
  /** Active rubber-band animation; survives live prepends (no retarget). */
  const rubberAnimRef = useRef<{
    side: 'fill' | 'opposite';
    from: number;
    to: number;
    t0: number;
    duration: number;
  } | null>(null);
  const atEdgeRef = useRef(listFollow ?? true);
  // After an intentional unfollow, ignore newestFullyVisible until the newest
  // row has left full visibility once — otherwise a short list or edge-row
  // click would re-enable follow immediately.
  const detachedFromEdgeRef = useRef(!(listFollow ?? true));
  // Newer-pill count: merged rows fully scrolled out toward the fill axis plus
  // the filter-visible pause backlog. Synced from the final scrollTop after
  // every commit and scroll (never computed in render, where scrollTop is
  // still the one from before a compensation).
  const [newerCountStore] = useState(createCountStore);
  // Armed on a full pause flush; forces pin (never scrollToEdge) until the
  // merged list actually changes the live-edge key.
  const flushPinRef = useRef(false);
  // In-flight backlog batch: backlog size when requested, rows asked for and
  // when. Lets the merge effect tell "batch landed but every row was filtered
  // out" (pausedCount dropped, edge key unchanged) from an unrelated publish.
  const revealRef = useRef<{ before: number; n: number; at: number } | null>(null);
  // A feed run is topping the rows ahead of the viewport up to FEED_HIGH.
  const feedingRef = useRef(false);
  // Part of a gesture the scroll range clamped away at the fill stop while a
  // backlog waited (signed scrollTop px). Paid out once its rows have landed.
  const owedScrollRef = useRef(0);
  const owedRafRef = useRef<number | null>(null);
  // Clamped travel of a key press: only counted once the list really moved
  // (a key pressed in a text field scrolls nothing).
  const keyOwedRef = useRef<{ px: number; until: number } | null>(null);
  const owedUntilRef = useRef(0);
  const feedRafRef = useRef<number | null>(null);
  // Newer-pill jump: next merge must scrollToEdge (not pin) after Play/flush.
  const jumpToLiveRef = useRef(false);
  // The row held still while anchored, and its offset from the scroll-container
  // top: the selected (last-marked) row while it is on screen (#435), otherwise
  // the top-most visible one. Captured from user scrolls and row clicks only.
  const anchorRef = useRef<{ key: string; offset: number } | null>(
    listAnchorKey ? { key: listAnchorKey, offset: listAnchorOffset } : null
  );
  // The anchor this table last reported. The parent stores reports for the
  // next mount and may hand one back as `listAnchorKey` much later (it does
  // not render for every scroll step); such an echo is not a request to
  // anchor there. `undefined`: nothing reported yet.
  const reportedAnchorKeyRef = useRef<string | null | undefined>(undefined);
  const reportAnchorKey = useCallback((key: string | null, offset?: number) => {
    reportedAnchorKeyRef.current = key;
    const off = offset ?? (key && anchorRef.current?.key === key ? anchorRef.current.offset : 0);
    onListAnchorKeyChange?.(key, key == null ? 0 : off);
  }, [onListAnchorKeyChange]);
  // Last chance before unmount: push the live anchor so the parent can restore
  // the same excerpt after a panel switch (offset may have moved since the
  // last debounced report).
  useEffect(() => () => {
    const a = anchorRef.current;
    if (a) onListAnchorKeyChange?.(a.key, a.offset);
  }, [onListAnchorKeyChange]);
  const programmaticScrollRef = useRef(false);
  // Whether the user is scrolling right now — wheel, touch, keys, or a held
  // scrollbar. Lets pinAnchor tell "the anchor left the rendered window
  // because the user jumped away" from "because rows were inserted" (#435).
  const scrollbarHeldRef = useRef(false);
  const userScrollUntilRef = useRef(0);
  const noteUserScroll = () => { userScrollUntilRef.current = performance.now() + 300; };
  const userScrolling = () => scrollbarHeldRef.current || performance.now() < userScrollUntilRef.current;
  // Latest key-scroll handler for the global key listener (empty deps).
  const handleScrollKeyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  // Latest payout / feed steps for animation frames that outlive a render.
  const payOwedScrollRef = useRef(() => {});
  const feedBacklogAheadRef = useRef(() => {});
  const scheduleRubberBandRef = useRef(() => {});
  const unlockScrollGeometryIfSettledRef = useRef(() => {});
  const inFillRubberZoneRef = useRef<() => boolean>(() => false);
  const inOppositeRubberZoneRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    const release = () => {
      if (!scrollbarHeldRef.current) return;
      scrollbarHeldRef.current = false;
      noteUserScroll();
      if (inFillRubberZoneRef.current() || inOppositeRubberZoneRef.current()) {
        scheduleRubberBandRef.current();
      } else {
        unlockScrollGeometryIfSettledRef.current();
      }
    };
    // Keys scroll the list without it holding focus, so listen globally.
    const onKey = (e: KeyboardEvent) => {
      if (!SCROLL_KEYS.has(e.key)) return;
      userScrollUntilRef.current = performance.now() + 300;
      handleScrollKeyRef.current(e);
    };
    window.addEventListener('pointerup', release);
    window.addEventListener('pointercancel', release);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerup', release);
      window.removeEventListener('pointercancel', release);
      window.removeEventListener('keydown', onKey);
    };
  }, []);
  // The row list the anchor was last seen in. Unchanged list + missing anchor
  // can only mean the viewport moved, never that rows were inserted.
  const anchorRowsRef = useRef<typeof telegramRows | null>(null);
  // Latest rows for callbacks that outlive a render (scroll handlers, frames).
  const telegramRowsRef = useRef(telegramRows);
  useLayoutEffect(() => { telegramRowsRef.current = telegramRows; });
  // Bounds captureAnchor's wait for the virtualizer to draw rows on screen.
  const captureRetriesRef = useRef(0);
  // Set while pinAnchor is bringing back an anchor that left the virtualized
  // window; the scrolls that causes are ours, not the user's.
  const refindingAnchorRef = useRef(false);
  // Zebra among visible non-context (SP match) rows (#266): always alternates,
  // phase-locked so ± context and live prepend keep existing washes. A tagged
  // live prepend patches keys + parity instead of remapping the whole buffer.
  const matchStripeCacheRef = useRef({
    rows: null as readonly TelegramRow[] | null,
    keys: [] as string[],
    parityAt: new Int32Array(0),
    byKey: new Map<string, number>(),
    contextKeys: undefined as ReadonlySet<string> | undefined,
  });
  const resetMatchStripeCache = () => {
    const cache = matchStripeCacheRef.current;
    cache.rows = null;
    cache.keys = [];
    cache.parityAt = new Int32Array(0);
    cache.byKey = new Map();
    cache.contextKeys = undefined;
  };
  const matchStripeAt = useMemo(() => {
    const cache = matchStripeCacheRef.current;
    const isContext = (k: string) => !!contextKeys?.has(k);
    const contextSame = cache.contextKeys === contextKeys
      || (!cache.contextKeys?.size && !contextKeys?.size);
    const edge = telegramRows === rowCache.rows ? rowCache.rowsEdge : null;
    if (
      contextSame
      && edge
      && cache.rows
      && edge.prev === cache.rows
      && cache.keys.length === cache.parityAt.length
    ) {
      const keys = patchStripeKeys(telegramRows, cache.keys, edge, anchorKey);
      if (keys) {
        const patched = patchMatchStripeParity(
          keys,
          isContext,
          cache.byKey,
          cache.parityAt,
          edge,
          cache.keys,
        );
        if (patched) {
          cache.rows = telegramRows;
          cache.keys = keys;
          cache.parityAt = patched.parityAt;
          cache.byKey = patched.next;
          cache.contextKeys = contextKeys;
          return patched.parityAt;
        }
      }
    }
    const keys = buildStripeKeys(telegramRows, anchorKey);
    const { parityAt, next } = assignMatchStripeParity(keys, isContext, cache.byKey);
    cache.rows = telegramRows;
    cache.keys = keys;
    cache.parityAt = parityAt;
    cache.byKey = next;
    cache.contextKeys = contextKeys;
    return parityAt;
  }, [telegramRows, contextKeys, rowCache]);

  // Diff-style overview of the whole buffer, painted under the scrollbar.
  // Zebra is not a wash and is left blank. The stripe walks every visible row,
  // so it follows the list a few times a second instead of on every telegram.
  const OVERVIEW_INTERVAL_MS = 400;
  const overviewRows = useThrottledValue(telegramRows, OVERVIEW_INTERVAL_MS);
  useLayoutEffect(() => {
    const canvas = overviewRef.current;
    if (!canvas) return;
    let frame = 0;
    const paint = () => {
      frame = 0;
      const port = parentRef.current;
      const ctx = canvas.getContext('2d');
      if (!port || !ctx) return;
      // The canvas width/height attributes are a presentational hint and would
      // collapse the bar. Size it from the list port, then lock that CSS size.
      const cssH = port.clientHeight;
      const cssW = LIST_OVERVIEW_WIDTH_PX;
      if (cssH <= 0) return;
      canvas.style.width = `${cssW}px`;
      canvas.style.height = `${cssH}px`;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.max(1, Math.round(cssW * dpr));
      const h = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      const theme = overviewThemeOf(canvas);
      const columns = bucketOverview(overviewRows.length, h, (i, out) => {
        const t = overviewRows[i]!;
        const key = anchorKey(t);
        const selected = mouseKeySet.has(key);
        overviewSample({
          markColor: markColorFromIndex(markColors[key]) ?? null,
          sourceColor: activeSourceColors[t.source_address] ?? null,
          targetColor: activeTargetColors[t.target_address] ?? null,
          marked: markedSet.has(key),
          selected,
          latest: selected && key === lastSelected,
          context: !selected && !!contextKeys?.has(key),
          contextDimmed: spContextWindow,
        }, theme, out);
      });
      paintOverviewColumns(ctx, w, h, columns);
    };
    paint();
    const port = parentRef.current;
    const ro = new ResizeObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(paint);
    });
    if (port) ro.observe(port);
    return () => {
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [
    overviewRows, markColors, markedSet, mouseKeySet, lastSelected, contextKeys,
    activeSourceColors, activeTargetColors, spContextWindow,
  ]);

  // Sync follow prop. Unfollow always leaves the live edge and arms the detach
  // latch; follow from the parent clears the latch. Follow must NOT claim we
  // are at the edge — that would scrollToEdge on the next pause-buffer flush.
  // jumpToLive / handleScroll set atEdge themselves.
  useEffect(() => {
    if (listFollow === undefined) return;
    if (!listFollow) {
      atEdgeRef.current = false;
      detachedFromEdgeRef.current = true;
    } else {
      detachedFromEdgeRef.current = false;
    }
  }, [listFollow]);

  useEffect(() => {
    // Our own report coming back: the anchor has moved on since, keep it.
    if (listAnchorKey === reportedAnchorKeyRef.current) return;
    if (listAnchorKey !== undefined) {
      if (listAnchorKey === null) {
        anchorRef.current = null;
      } else if (!anchorRef.current || anchorRef.current.key !== listAnchorKey) {
        anchorRef.current = { key: listAnchorKey, offset: listAnchorOffset };
      }
    }
  }, [listAnchorKey, listAnchorOffset]);

  // Suppress edge/anchor tracking for scrolls we cause ourselves. Auto-clears on
  // the next frame so a no-op programmatic scroll can't swallow a later real one.
  const markProgrammatic = () => {
    programmaticScrollRef.current = true;
    requestAnimationFrame(() => { programmaticScrollRef.current = false; });
  };

  /**
   * The one place this component moves the viewport. Besides the DOM it keeps
   * in step what would otherwise only catch up with the next scroll event:
   * - the virtualizer's cached offset — its remeasure compensation writes
   *   `cached offset + delta` and would undo a write it has not seen. The
   *   virtualizer then takes the write's scroll event for an echo and does not
   *   re-render, so a moved row window is rendered from here;
   * - our own last-seen scrollTop and the browser's scroll-animation target,
   *   which the browser shifts along with a write made during the animation.
   * `user` marks a write that stands in for the user's own scrolling (overlay
   * thumb, a click on the track): it is tracked like a native scroll, not suppressed.
   * Returns the px actually applied (the browser clamps to the scroll range).
   */
  const writeScrollTop = (next: number, opts?: { user?: boolean }): number => {
    const el = parentRef.current;
    if (!el) return 0;
    const before = el.scrollTop;
    if (!opts?.user) markProgrammatic();
    el.scrollTop = next;
    const applied = el.scrollTop - before;
    if (applied === 0) return 0;
    if (!opts?.user) {
      noteOwnScroll(applied);
      if (virtualizer.scrollOffset != null) {
        const shown = virtualizer.range;
        virtualizer.scrollOffset += applied;
        const range = virtualizer.calculateRange();
        if (shown?.startIndex !== range?.startIndex || shown?.endIndex !== range?.endIndex) forceRender();
      }
    }
    return applied;
  };
  // For callbacks that must not change identity with every render.
  const writeScrollTopRef = useRef(writeScrollTop);
  writeScrollTopRef.current = writeScrollTop;

  const rowOffset = (key: string): number | null => {
    const el = parentRef.current;
    if (!el) return null;
    const row = el.querySelector<HTMLElement>(`[data-akey="${CSS.escape(key)}"]`);
    if (!row) return null;
    return row.getBoundingClientRect().top - el.getBoundingClientRect().top;
  };

  /**
   * Re-read the anchored row's offset after the viewport moved, so a later pin
   * holds the row where it is now instead of pulling it back.
   */
  const refreshAnchorOffset = () => {
    const anchor = anchorRef.current;
    if (!anchor) return;
    const now = rowOffset(anchor.key);
    if (now != null && now !== anchor.offset) anchorRef.current = { key: anchor.key, offset: now };
  };

  /** Settled live-edge scrollTop (edge telegram flush; not into the fill rubber). */
  const settledEdgeScrollTop = () => {
    const el = parentRef.current;
    if (!el) return fillRubberPx;
    if (liveEdge === 'top') return fillRubberPx;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return Math.max(0, max - fillRubberPx);
  };

  const cancelPackFillAnim = () => {
    if (packAnimRafRef.current != null) {
      cancelAnimationFrame(packAnimRafRef.current);
      packAnimRafRef.current = null;
    }
    if (packAnimTimerRef.current != null) {
      clearTimeout(packAnimTimerRef.current);
      packAnimTimerRef.current = null;
    }
    packAnimPendingRef.current = false;
    packHoldRef.current = false;
  };

  /** A pack pad is on screen or about to be. */
  const packActive = () =>
    packAnimRafRef.current != null || packAnimPendingRef.current
    || packFillPxRef.current > 0.5 || packOppPxRef.current > 0.5;

  const setPackPx = (side: 'fill' | 'opposite', value: number) => {
    if (side === 'fill') {
      packFillPxRef.current = value;
      setPackFillPx(value);
    } else {
      packOppPxRef.current = value;
      setPackOppPx(value);
    }
  };

  /**
   * The browser clamps scrollTop the moment the list gets shorter than the
   * scroll position. That move is not the user's: book it as ours, so the
   * scroll event it raises does not re-anchor or re-follow.
   */
  const adoptClampedScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    const clamped = el.scrollTop - lastScrollTopRef.current;
    if (clamped === 0) return;
    noteOwnScroll(clamped);
    if (virtualizer.scrollOffset != null) virtualizer.scrollOffset = el.scrollTop;
  };

  /**
   * Settled scroll range of the list as laid out, pack pads left out: from the
   * first row flush with the top (`lo`) to the last row flush with the bottom
   * (`hi`). The half-row rubber beyond either end is overscroll.
   */
  const settledScrollRange = () => {
    const el = parentRef.current;
    const topEdge = liveEdge === 'top';
    const padAbove = topEdge ? packFillPx : packOppPx;
    const padBelow = topEdge ? packOppPx : packFillPx;
    const max = el ? Math.max(0, el.scrollHeight - el.clientHeight - padAbove - padBelow) : 0;
    const lo = Math.min(max, topEdge ? liveFillRubberPx : oppositeRubberPx);
    const hi = Math.max(lo, max - (topEdge ? oppositeRubberPx : liveFillRubberPx));
    return { lo, hi, padAbove, padBelow };
  };

  /**
   * Scroll to the settled end of the list the pack pad sits on. The pad above
   * the rows closes under a fixed scrollTop; the pad below them takes the
   * scroll range with it.
   */
  const holdPackScroll = () => {
    if (!parentRef.current) return;
    adoptClampedScroll();
    const { lo, hi, padBelow } = settledScrollRange();
    const above = (packSideRef.current === 'fill') === (liveEdge === 'top');
    writeScrollTop(above ? lo : hi + padBelow);
  };

  /** Put a pack pad of `px` on `side`; the commit of it starts the ease to 0. */
  const landPack = (side: 'fill' | 'opposite', px: number) => {
    cancelPackFillAnim();
    const other = side === 'fill' ? 'opposite' : 'fill';
    if ((other === 'fill' ? packFillPxRef.current : packOppPxRef.current) !== 0) setPackPx(other, 0);
    const shown = side === 'fill' ? packFillPx : packOppPx;
    packSideRef.current = side;
    packAnimPendingRef.current = true;
    // The ease starts from the commit of the pad: it has to differ from what is shown.
    setPackPx(side, px === shown ? px + 0.01 : px);
  };

  /** Ease the pack pad of the current side to 0. Each commit of it holds the scroll. */
  const startPackAnim = () => {
    cancelPackFillAnim();
    const side = packSideRef.current;
    const from = side === 'fill' ? packFillPxRef.current : packOppPxRef.current;
    const finish = () => {
      if (from <= 0) {
        packHoldRef.current = false;
        if (anchorRef.current) refreshAnchorOffset();
        return;
      }
      setPackPx(side, 0);
    };
    packHoldRef.current = true;
    if (from < 0.5) {
      finish();
      return;
    }
    const duration = 180;
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - t0) / duration));
      const ease = 1 - (1 - t) ** 3;
      if (t < 1) {
        setPackPx(side, from * (1 - ease));
        packAnimRafRef.current = requestAnimationFrame(step);
        return;
      }
      packAnimRafRef.current = null;
      if (packAnimTimerRef.current != null) {
        clearTimeout(packAnimTimerRef.current);
        packAnimTimerRef.current = null;
      }
      finish();
    };
    packAnimRafRef.current = requestAnimationFrame(step);
    packAnimTimerRef.current = setTimeout(() => {
      packAnimTimerRef.current = null;
      if (packAnimRafRef.current != null) {
        cancelAnimationFrame(packAnimRafRef.current);
        packAnimRafRef.current = null;
      }
      finish();
    }, duration);
  };

  /** Settled opposite-edge scrollTop (not into the opposite rubber overscroll). */
  const settledOppositeScrollTop = () => {
    const el = parentRef.current;
    if (!el) return 0;
    // Opposite spacer sits away from the live edge: bottom for newest-on-top,
    // top for oldest-on-top.
    if (liveEdge === 'bottom') return oppositeRubberPx;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return Math.max(0, max - oppositeRubberPx);
  };

  /** True while overscrolled into the fill-axis rubber zone (outer fillRubber only). */
  const inFillRubberZone = () => {
    const el = parentRef.current;
    if (!el || fillRubberPx <= 0) return false;
    if (liveEdge === 'top') return el.scrollTop < fillRubberPx - 0.5;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return el.scrollTop > max - fillRubberPx + 0.5;
  };

  /**
   * Auto-paused with a backlog the parent can meter out: the fill padding is
   * then the insert slot for the next backlog rows, not a rubber band.
   */
  const backlogFeedActive = () =>
    isPaused && !isManualPause && pausedCount > 0 && !!onPauseReveal;

  /**
   * Manually paused with a backlog: the fill spacer is a hard stop that stays
   * on screen (with its "...paused manually..." label) instead of rubber-
   * banding away; switching to auto pause fills it with the oldest backlog row.
   */
  const manualHoldActive = () => isManualPause && pausedCount > 0;

  /** Fill overscroll that should rubber-band back (nothing waiting to fill it). */
  const inFillRubberBand = () =>
    inFillRubberZone() && !backlogFeedActive() && !manualHoldActive();

  /** Fill spacer fully in the viewport (not partially scrolled away). */
  const fillRubberFullyVisible = () => {
    const el = parentRef.current;
    if (!el || fillRubberPx <= 0) return false;
    if (liveEdge === 'top') return el.scrollTop <= 0.5;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return el.scrollTop >= max - 0.5;
  };

  const [showFillPauseLabels, setShowFillPauseLabels] = useState(false);
  /** Bumps to remount labels so the highlight→dim fade restarts. */
  const [fillPauseFadeKey, setFillPauseFadeKey] = useState(0);
  const fillPauseLabelsShownRef = useRef(false);
  /** One highlight pulse per scrollbar drag past the fill hard-stop. */
  const fillPauseSbPulsedRef = useRef(false);
  const pulseFillPauseLabels = () => {
    setFillPauseFadeKey(k => k + 1);
  };
  const syncFillPauseLabels = () => {
    const next = !!isManualPause && fillRubberFullyVisible();
    if (next && !fillPauseLabelsShownRef.current) {
      pulseFillPauseLabels();
    }
    if (!next) fillPauseSbPulsedRef.current = false;
    fillPauseLabelsShownRef.current = next;
    setShowFillPauseLabels(next);
  };
  useLayoutEffect(() => {
    syncFillPauseLabels();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManualPause, fillRubberPx, liveEdge, telegramRows.length]);

  /** True while overscrolled into the opposite-axis rubber zone. */
  const inOppositeRubberZone = () => {
    const el = parentRef.current;
    if (!el || oppositeRubberPx <= 0) return false;
    const settle = settledOppositeScrollTop();
    if (liveEdge === 'top') return el.scrollTop > settle + 0.5;
    return el.scrollTop < settle - 0.5;
  };

  const lockScrollGeometry = () => {
    // Merging backlog rows needs the live virtualizer height: a frozen
    // scrollHeight would clamp the compensation and snap the viewport.
    if (flushPinRef.current || revealRef.current || feedingRef.current) return;
    setFrozenGeom(prev => prev ?? { ...liveGeomRef.current });
  };

  const unlockScrollGeometryIfSettled = () => {
    if (scrollbarHeldRef.current) return;
    if (rubberAnimRef.current) return;
    if (inOppositeRubberZone() || inFillRubberBand()) return;
    setFrozenGeom(null);
  };

  /** Drop the sticky short-list pad once scrollTop fits the live geometry. */
  const releaseStickySpacerIfFits = () => {
    if (stickyOppositeSpacerPx <= 0 || flushPinRef.current || revealRef.current) return;
    const el = parentRef.current;
    if (!el) return;
    const liveMax = Math.max(0, liveVirtTotalPx + liveOppositeSpacerPx - el.clientHeight);
    if (el.scrollTop <= liveMax + 0.5) setStickyOppositeSpacerPx(0);
  };

  const checkAtEdge = () => {
    const el = parentRef.current;
    if (!el) return true;
    // Settled edge or fill-rubber overscroll both count as at the live edge.
    if (liveEdge === 'top') return el.scrollTop <= fillRubberPx + EDGE_SCROLL_EPS;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return el.scrollTop >= Math.max(0, max - fillRubberPx) - EDGE_SCROLL_EPS;
  };

  const cancelRubberBand = () => {
    if (rubberBandTimerRef.current != null) {
      clearTimeout(rubberBandTimerRef.current);
      rubberBandTimerRef.current = null;
    }
    if (rubberBandRafRef.current != null) {
      cancelAnimationFrame(rubberBandRafRef.current);
      rubberBandRafRef.current = null;
    }
    rubberAnimRef.current = null;
    cancelPackFillAnim();
  };

  /** Opposite rubber must always finish — ignore pause-flush pins. */
  const oppositeRubberBusy = () =>
    rubberAnimRef.current?.side === 'opposite' || inOppositeRubberZone();

  /** Animate scrollTop to `target` on the given rubber side (ease + settle timer). */
  const startRubberBandTo = (
    target: number,
    side: 'fill' | 'opposite',
    onDone?: () => void,
  ) => {
    const el = parentRef.current;
    if (!el) return;
    // Opposite rubber always runs to completion, including during pause flush.
    if (
      side !== 'opposite'
      && (flushPinRef.current || revealRef.current != null || owedScrollRef.current !== 0)
    ) return;
    if (jumpToLiveRef.current) return;
    const start = el.scrollTop;
    const delta = target - start;
    let finished = false;
    const finish = (to: number) => {
      if (finished) return;
      finished = true;
      writeScrollTop(to);
      rubberAnimRef.current = null;
      if (rubberBandTimerRef.current != null) {
        clearTimeout(rubberBandTimerRef.current);
        rubberBandTimerRef.current = null;
      }
      if (rubberBandRafRef.current != null) {
        cancelAnimationFrame(rubberBandRafRef.current);
        rubberBandRafRef.current = null;
      }
      unlockScrollGeometryIfSettled();
      onDone?.();
    };
    lockScrollGeometry();
    if (Math.abs(delta) < 0.5) {
      finish(target);
      return;
    }

    // Keep side/progress; replace timers/frames only.
    if (rubberBandTimerRef.current != null) {
      clearTimeout(rubberBandTimerRef.current);
      rubberBandTimerRef.current = null;
    }
    if (rubberBandRafRef.current != null) {
      cancelAnimationFrame(rubberBandRafRef.current);
      rubberBandRafRef.current = null;
    }

    markProgrammatic();
    const duration = 180;
    const t0 = performance.now();
    rubberAnimRef.current = { side, from: start, to: target, t0, duration };
    const step = (now: number) => {
      const node = parentRef.current;
      const anim = rubberAnimRef.current;
      if (!node || !anim) {
        rubberBandRafRef.current = null;
        return;
      }
      const t = Math.min(1, Math.max(0, (now - anim.t0) / anim.duration));
      const ease = 1 - (1 - t) ** 3;
      writeScrollTop(anim.from + (anim.to - anim.from) * ease);
      if (t < 1) {
        rubberBandRafRef.current = requestAnimationFrame(step);
      } else {
        rubberBandRafRef.current = null;
        finish(anim.to);
      }
    };
    rubberBandRafRef.current = requestAnimationFrame(step);
    rubberBandTimerRef.current = setTimeout(() => {
      rubberBandTimerRef.current = null;
      if (rubberBandRafRef.current != null) {
        cancelAnimationFrame(rubberBandRafRef.current);
        rubberBandRafRef.current = null;
      }
      const anim = rubberAnimRef.current;
      if (!parentRef.current || !anim) return;
      finish(anim.to);
    }, duration);
  };

  const rubberBandFromZone = () => {
    if (inFillRubberBand()) {
      startRubberBandTo(settledEdgeScrollTop(), 'fill');
      return;
    }
    if (inOppositeRubberZone()) {
      startRubberBandTo(settledOppositeScrollTop(), 'opposite');
    }
  };

  const scheduleRubberBand = () => {
    // Do not fight a held scrollbar thumb — rubber runs on pointerup instead.
    if (scrollbarHeldRef.current) return;
    if (fillRubberPx <= 0 && oppositeRubberPx <= 0) return;
    if (rubberBandTimerRef.current != null) clearTimeout(rubberBandTimerRef.current);
    rubberBandTimerRef.current = setTimeout(() => {
      rubberBandTimerRef.current = null;
      rubberBandFromZone();
    }, 90);
  };
  scheduleRubberBandRef.current = scheduleRubberBand;
  unlockScrollGeometryIfSettledRef.current = unlockScrollGeometryIfSettled;
  inFillRubberZoneRef.current = inFillRubberBand;
  inOppositeRubberZoneRef.current = inOppositeRubberZone;

  // Unmount-only. cancelRubberBand closes over the live timers.
  useEffect(() => () => {
    cancelRubberBand();
    if (feedRafRef.current != null) cancelAnimationFrame(feedRafRef.current);
    if (owedRafRef.current != null) cancelAnimationFrame(owedRafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Newest live-edge row fully inside the scrollport. Empty list → false.
  // When layout boxes are unreliable (jsdom), fall back to checkAtEdge().
  const newestFullyVisible = () => {
    const rows = telegramRowsRef.current;
    if (rows.length === 0) return false;
    const el = parentRef.current;
    if (!el) return false;
    const key = anchorKey(rows[liveEdge === 'top' ? 0 : rows.length - 1]);
    const row = el.querySelector<HTMLElement>(`[data-akey="${CSS.escape(key)}"]`);
    if (!row) return false;
    const rr = row.getBoundingClientRect();
    const pr = el.getBoundingClientRect();
    const eps = 2;
    const layoutReliable =
      Math.abs(rr.height - pr.height) > 1 || Math.abs(rr.top - pr.top) > 1;
    if (!layoutReliable) return checkAtEdge();
    return rr.top >= pr.top - eps && rr.bottom <= pr.bottom + eps;
  };

  const enableLiveFollow = () => {
    detachedFromEdgeRef.current = false;
    atEdgeRef.current = true;
    onListFollowChange?.(true);
    anchorRef.current = null;
    reportAnchorKey(null);
  };

  const syncFollowFromNewestVisibility = () => {
    if (isManualPause) return;
    if (detachedFromEdgeRef.current) return;
    // A backlog still waits: following would flush it all at once.
    if (backlogFeedActive()) return;
    if (!newestFullyVisible()) return;
    enableLiveFollow();
  };

  // ── Backlog feed-ahead ──────────────────────────────────────────────────────
  // While auto-paused, the backlog is merged a few rows at a time *ahead* of a
  // scroll toward the live edge, so the rows are already in the list when the
  // viewport reaches them. The scroll itself stays the browser's: the only
  // thing this component adds is the height of the rows it inserted (see the
  // merge effect), plus whatever the fill stop clamped off a gesture that
  // started before any rows were there.

  /** Row px between the viewport (at `scrollTop`) and the fill end of the merged rows. */
  const rowsAheadPx = (scrollTop?: number) => {
    const el = parentRef.current;
    if (!el) return 0;
    const top = scrollTop ?? el.scrollTop;
    if (liveEdge === 'top') return Math.max(0, top - fillRubberPx);
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    return Math.max(0, max - fillRubberPx - top);
  };

  /**
   * Raw backlog rows (oldest first, the order they are merged in) to ask for so
   * that `rows` filter-visible ones land. Rows the filters hide take no room
   * and ride along; a backlog with nothing visible left goes in one piece.
   */
  const rawBatchFor = (rows: number) => {
    const flags = pauseVisRef.current.flags;
    let visible = 0;
    let raw = 0;
    for (let i = flags.length - 1; i >= 0 && visible < rows; i--) {
      raw++;
      if (flags[i]) visible++;
    }
    return Math.max(1, Math.min(pausedCount, raw > 0 ? raw : rows));
  };

  /**
   * Ask the parent to merge the oldest `n` backlog rows. Rows must grow
   * scrollHeight, so no frozen geometry; a short list keeps its settle pad
   * until the viewport fits the live geometry again. `sync` renders the rows
   * before returning, so they are in place for the frame the gesture paints
   * in — not available from inside an effect.
   */
  const requestReveal = (n: number, sync: boolean) => {
    revealRef.current = { before: pausedCount, n, at: performance.now() };
    // Read now: an updater runs in the render that already has the new rows,
    // where the pad of the grown list is gone.
    const settlePad = liveGeomRef.current.oppositeSpacerPx;
    const ask = () => {
      setFrozenGeom(null);
      setStickyOppositeSpacerPx(prev => Math.max(prev, settlePad));
      onPauseReveal?.(n);
    };
    if (sync) flushSync(ask);
    else ask();
  };

  /**
   * One step of a feed run: request the next batch unless one is under way or
   * enough rows lie ahead. The merge effect calls back in on the next frame
   * once the batch has landed, so there is at most one batch per frame.
   */
  const feedBacklogAhead = () => {
    const el = parentRef.current;
    if (!el || !feedingRef.current) return;
    if (!isTimeSort || !backlogFeedActive()) {
      feedingRef.current = false;
      return;
    }
    const pending = revealRef.current;
    if (pending) {
      if (performance.now() - pending.at < REVEAL_TIMEOUT_MS) return;
      revealRef.current = null;
    }
    // Measured from where the viewport is, or from where the browser's scroll
    // animation is taking it if that is nearer to the fill end.
    const native = nativeTargetRef.current;
    let heading = el.scrollTop;
    if (native && performance.now() < native.until) {
      heading = liveEdge === 'top' ? Math.min(heading, native.top) : Math.max(heading, native.top);
    }
    const missingPx = FEED_HIGH_VIEWPORTS * el.clientHeight
      + Math.abs(owedScrollRef.current) - rowsAheadPx(heading);
    if (missingPx <= 0) {
      feedingRef.current = false;
      return;
    }
    const rows = Math.min(REVEAL_MAX, Math.ceil(missingPx / rowHeightRef.current));
    requestReveal(rawBatchFor(rows), true);
  };
  feedBacklogAheadRef.current = feedBacklogAhead;

  const startFeed = () => {
    feedingRef.current = true;
    feedBacklogAhead();
  };

  const scheduleFeed = () => {
    if (feedRafRef.current != null) return;
    feedRafRef.current = requestAnimationFrame(() => {
      feedRafRef.current = null;
      feedBacklogAheadRef.current();
    });
  };

  const cancelFeed = () => {
    feedingRef.current = false;
    revealRef.current = null;
    owedScrollRef.current = 0;
    keyOwedRef.current = null;
    nativeTargetRef.current = null;
    if (feedRafRef.current != null) cancelAnimationFrame(feedRafRef.current);
    if (owedRafRef.current != null) cancelAnimationFrame(owedRafRef.current);
    feedRafRef.current = null;
    owedRafRef.current = null;
  };

  /**
   * Where the browser will take a `deltaY` move, and the part of it the scroll
   * range cannot take (`lost`, signed like `deltaY`). The start is the last
   * scrollTop a scroll event reported — the browser may or may not have
   * applied this move to scrollTop already when its wheel event is handled —
   * or, during the browser's scroll animation, where that is heading.
   */
  const predictNativeScroll = (deltaY: number) => {
    const el = parentRef.current;
    if (!el) return { target: 0, lost: 0 };
    const native = nativeTargetRef.current;
    let base = lastScrollTopRef.current;
    if (native && performance.now() < native.until) base = native.top;
    else if (Math.abs(el.scrollTop - base) > Math.abs(deltaY) + 1) base = el.scrollTop;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    const want = base + deltaY;
    const target = Math.min(max, Math.max(0, want));
    const lost = want - target;
    return { target, lost: Math.abs(lost) < 0.5 ? 0 : lost };
  };

  /** The browser is now heading for `target`; the next move starts from there. */
  const noteNativeTarget = (target: number) => {
    nativeTargetRef.current = { top: target, until: performance.now() + NATIVE_SCROLL_MS };
  };

  /** Book gesture travel the fill stop clamped away; paid out once rows are there. */
  const addOwedScroll = (px: number) => {
    const el = parentRef.current;
    if (!el || px === 0) return;
    const cap = OWED_MAX_VIEWPORTS * el.clientHeight;
    owedScrollRef.current = Math.max(-cap, Math.min(cap, owedScrollRef.current + px));
    owedUntilRef.current = performance.now() + OWED_TIMEOUT_MS;
  };

  /**
   * Pay out a share of the owed travel into the merged rows — never past the
   * settled edge into the fill slot — and come back next frame for the rest.
   * Eased like the browser's own scroll, which may be running alongside.
   */
  const payOwedScroll = () => {
    if (owedRafRef.current != null) {
      cancelAnimationFrame(owedRafRef.current);
      owedRafRef.current = null;
    }
    const el = parentRef.current;
    const owed = owedScrollRef.current;
    if (!el || owed === 0) return;
    if (performance.now() > owedUntilRef.current) {
      owedScrollRef.current = 0;
      return;
    }
    const settled = settledEdgeScrollTop();
    const room = liveEdge === 'top' ? el.scrollTop - settled : settled - el.scrollTop;
    if (room >= 0.5) {
      const step = Math.min(
        Math.abs(owed), room, Math.max(OWED_MIN_STEP_PX, Math.abs(owed) * OWED_STEP_SHARE),
      );
      const applied = writeScrollTop(el.scrollTop + Math.sign(owed) * step);
      const rest = owed - applied;
      owedScrollRef.current =
        applied === 0 || Math.abs(rest) < 0.5 || Math.sign(rest) !== Math.sign(owed) ? 0 : rest;
      refreshAnchorOffset();
      syncNewerCount();
    } else if (!backlogFeedActive() && !revealRef.current && !flushPinRef.current) {
      // Nothing left to scroll into and nothing on its way.
      owedScrollRef.current = 0;
    }
    if (owedScrollRef.current !== 0) {
      owedRafRef.current = requestAnimationFrame(() => {
        owedRafRef.current = null;
        payOwedScrollRef.current();
      });
    }
  };
  payOwedScrollRef.current = payOwedScroll;

  /**
   * The viewport moved by `moved` px that were not ours: the user's scroll or
   * the browser's animation of it — wheel, keys, touch, a dragged thumb alike.
   * Toward the live edge with the merged rows ahead running low starts a feed
   * run; against it nothing is ever merged.
   */
  const trackScrollMove = (moved: number) => {
    const el = parentRef.current;
    if (!el || moved === 0) return;
    const native = nativeTargetRef.current;
    if (native && (performance.now() >= native.until || Math.abs(el.scrollTop - native.top) < 1)) {
      nativeTargetRef.current = null;
    }
    const towardFill = liveEdge === 'top' ? moved < 0 : moved > 0;
    if (!towardFill) {
      // Turned around: what was still owed toward the live edge is void.
      feedingRef.current = false;
      owedScrollRef.current = 0;
      keyOwedRef.current = null;
      nativeTargetRef.current = null;
      return;
    }
    const key = keyOwedRef.current;
    if (key) {
      // The key press did scroll this list: its clamped part counts.
      keyOwedRef.current = null;
      if (performance.now() < key.until) addOwedScroll(key.px);
    }
    if (!isTimeSort || !backlogFeedActive()) return;
    if (owedScrollRef.current !== 0 || rowsAheadPx() < FEED_LOW_VIEWPORTS * el.clientHeight) {
      startFeed();
    }
  };

  // A gesture of `deltaY` px along the pause-buffer fill axis (toward the live
  // edge), reported before the browser has scrolled for it. While a backlog
  // waits it starts the feed as soon as the move would leave too few merged
  // rows ahead, and books the part the fill stop will clamp away. Against the
  // fill axis nothing is ever merged. Empty list: no-op. Without a backlog,
  // follow re-engages at the edge; fill-rubber overscroll rubber-bands back.
  // `scrollsAfter`: the scroll for this gesture is only carried out after the
  // call returns (a key's default action, a wheel forwarded from a pill), so
  // its clamped part is worked out once the rows are in. `unconfirmed`: the
  // gesture may be meant for another control (a key) — its clamped part only
  // counts once this list is seen to move.
  const engageLiveTowardNewer = (
    deltaY: number,
    opts?: { scrollsAfter?: boolean; unconfirmed?: boolean },
  ) => {
    if (telegramRowsRef.current.length === 0) return;
    const el = parentRef.current;
    if (!el) return;
    if (isPaused && pausedCount > 0) {
      // Manual pause: the fill edge is a hard stop (labels pulse instead).
      if (isManualPause) return;
      const atEdge = checkAtEdge();
      const move = predictNativeScroll(deltaY);
      /**
       * Hand rows over and book what the fill stop clamps off this move. A
       * wheel on the list has been clamped in the range as it is now; a
       * scroll that follows this call is clamped in the range the rows have
       * grown by the time `handOver` returns (`sync`), so less of it — often
       * nothing — is lost.
       */
      const handOverAndBook = (handOver: () => void, sync: boolean) => {
        const late = !!opts?.scrollsAfter && sync;
        if (late) handOver();
        const booked = late ? predictNativeScroll(deltaY) : move;
        noteNativeTarget(booked.target);
        if (!opts?.unconfirmed) {
          addOwedScroll(booked.lost);
        } else if (booked.lost !== 0) {
          const held = keyOwedRef.current;
          const now = performance.now();
          keyOwedRef.current = {
            px: (held && now < held.until ? held.px : 0) + booked.lost,
            until: now + KEY_SCROLL_CONFIRM_MS,
          };
        }
        if (!late) handOver();
      };
      if (!onPauseReveal || !isTimeSort) {
        // No row-wise feed (no handler for it, or the rows are not in time
        // order): the whole backlog is handed over at the stop. It must never
        // claim the live edge — that would scrollToEdge on merge.
        if (!atEdge || flushPinRef.current) return;
        detachedFromEdgeRef.current = false;
        // Opposite rubber always finishes — do not cancel it for pause flush.
        if (!oppositeRubberBusy()) cancelRubberBand();
        atEdgeRef.current = false;
        flushPinRef.current = true;
        if (!anchorRef.current) captureAnchor();
        const handOver = () => {
          if (onPauseReveal) requestReveal(pausedCount, true);
          else onPauseFlush?.();
        };
        // Out of time order nothing is held in place, so nothing is owed.
        if (isTimeSort) handOverAndBook(handOver, !!onPauseReveal);
        else handOver();
        return;
      }
      // Plain scrolling with plenty of merged rows still ahead.
      if (
        !atEdge && move.lost === 0
        && rowsAheadPx(move.target) >= FEED_LOW_VIEWPORTS * el.clientHeight
      ) {
        noteNativeTarget(move.target);
        return;
      }
      if (atEdge || move.lost !== 0) {
        detachedFromEdgeRef.current = false;
        if (!oppositeRubberBusy()) cancelRubberBand();
      }
      atEdgeRef.current = false;
      handOverAndBook(startFeed, true);
      return;
    }
    if (!checkAtEdge()) return;
    detachedFromEdgeRef.current = false;
    enableLiveFollow();
    scheduleRubberBand();
  };
  const wheelTowardNewer = (deltaY: number) =>
    liveEdge === 'top' ? deltaY < 0 : deltaY > 0;
  const keyTowardNewer = (key: string) => {
    if (liveEdge === 'top') return key === 'ArrowUp' || key === 'PageUp' || key === 'Home';
    return key === 'ArrowDown' || key === 'PageDown' || key === 'End' || key === ' ';
  };
  const keyScrollDelta = (key: string) => {
    const el = parentRef.current;
    const sign = liveEdge === 'top' ? -1 : 1;
    if (key === 'Home' || key === 'End') {
      // All the way to the end of the scroll range, wherever that is.
      if (!el) return sign;
      const max = Math.max(0, el.scrollHeight - el.clientHeight);
      return liveEdge === 'top' ? Math.min(-1, -el.scrollTop) : Math.max(1, max - el.scrollTop);
    }
    if (key === 'PageUp' || key === 'PageDown' || key === ' ') {
      return sign * (el?.clientHeight ?? 800) * PAGE_STEP_SHARE;
    }
    return sign * KEY_LINE_PX;
  };
  handleScrollKeyRef.current = (e: KeyboardEvent) => {
    if (!keyTowardNewer(e.key)) return;
    // In a text field these keys move the caret, not the list.
    const target = e.target instanceof HTMLElement ? e.target : null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    engageLiveTowardNewer(keyScrollDelta(e.key), { scrollsAfter: true, unconfirmed: true });
  };

  /**
   * Pause live-follow while at the live edge: send-popover open/restore, and
   * mousedown anywhere in the table (TimeBrush-style auto-pause). Mirrors an
   * edge click (#266) without replacing the pause/scroll rubber-band path.
   */
  const pauseLiveFollowAtEdge = useCallback(() => {
    if (!atEdgeRef.current) return;
    atEdgeRef.current = false;
    detachedFromEdgeRef.current = true;
    onListFollowChange?.(false);
  }, [onListFollowChange]);
  const pauseLiveFollowForSend = pauseLiveFollowAtEdge;

  /** Snapshot for send-popover "restore list position" (anchor key + viewport offset). */
  const captureListScroll = useCallback((): ListScrollSnapshot | null => {
    pauseLiveFollowForSend();
    const el = parentRef.current;
    if (!el) return null;
    const scrollTop = el.scrollTop;
    if (anchorRef.current) {
      return { scrollTop, key: anchorRef.current.key, offset: anchorRef.current.offset };
    }
    const items = virtualizer.getVirtualItems();
    const first = items[0];
    if (first == null) return { scrollTop, key: null, offset: 0 };
    const t = telegramRows[first.index];
    if (!t) return { scrollTop, key: null, offset: 0 };
    const key = anchorKey(t);
    const offset = rowOffset(key) ?? (first.start - scrollTop);
    anchorRef.current = { key, offset };
    reportAnchorKey(key);
    return { scrollTop, key, offset };
  }, [virtualizer, telegramRows, reportAnchorKey, pauseLiveFollowForSend]);

  /** Restore the list to the send-popover open snapshot; pauses live-follow.
   *  Resolves after the offset correction so the popover can re-anchor. */
  const restoreListScroll = useCallback((snap: ListScrollSnapshot): Promise<void> => {
    const el = parentRef.current;
    if (!el) return Promise.resolve();
    pauseLiveFollowForSend();
    if (snap.key) {
      const idx = telegramRows.findIndex(r => anchorKey(r) === snap.key);
      if (idx >= 0) {
        markProgrammatic();
        virtualizer.scrollToIndex(idx, { align: 'start' });
        return new Promise(resolve => {
          requestAnimationFrame(() => requestAnimationFrame(() => {
            const found = rowOffset(snap.key!);
            if (found != null) {
              writeScrollTopRef.current(el.scrollTop + found - snap.offset);
              anchorRef.current = { key: snap.key!, offset: snap.offset };
              reportAnchorKey(snap.key!);
            } else {
              writeScrollTopRef.current(snap.scrollTop);
            }
            resolve();
          }));
        });
      }
    }
    writeScrollTopRef.current(snap.scrollTop);
    return Promise.resolve();
  }, [virtualizer, telegramRows, reportAnchorKey, pauseLiveFollowForSend]);

  // Record the row to pin across list updates. `selectedKey` is the row the
  // user is working on; it wins while any part of it is inside the viewport, so
  // rows arriving above it (a reload, Time-Delta-Context) can't push it away
  // (#435). Without one on screen, the top-most visible row is pinned (#202).
  const captureAnchor = (
    selectedKey: string | null = selectedKeyRef.current,
    opts?: { ignoreSelection?: boolean },
  ) => {
    const el = parentRef.current;
    if (!el) return;
    const cRect = el.getBoundingClientRect();
    const cTop = cRect.top;
    if (selectedKey && !opts?.ignoreSelection) {
      const row = el.querySelector<HTMLElement>(`[data-akey="${CSS.escape(selectedKey)}"]`);
      const rr = row?.getBoundingClientRect();
      if (rr && rr.bottom > cTop && rr.top < cRect.bottom) {
        anchorRef.current = { key: selectedKey, offset: rr.top - cTop };
        anchorRowsRef.current = telegramRowsRef.current;
        reportAnchorKey(selectedKey);
        return;
      }
    }
    for (const row of el.querySelectorAll<HTMLElement>('.log-row')) {
      const rr = row.getBoundingClientRect();
      if (rr.bottom - cTop > 0 && rr.top < cRect.bottom) {
        const key = row.getAttribute('data-akey');
        if (key) {
          anchorRef.current = { key, offset: rr.top - cTop };
          anchorRowsRef.current = telegramRowsRef.current;
          reportAnchorKey(key);
          captureRetriesRef.current = 0;
        }
        return;
      }
    }
    // Nothing rendered is on screen: after a long jump (scrollbar drag) the
    // virtualizer has not drawn the new rows yet. A row from the old position
    // must not become the anchor — pinAnchor would scroll back to it — so
    // wait for the next frames instead.
    anchorRef.current = null;
    if (captureRetriesRef.current < 5) {
      captureRetriesRef.current++;
      requestAnimationFrame(() => {
        if (!atEdgeRef.current && !anchorRef.current) captureAnchor();
      });
    } else {
      captureRetriesRef.current = 0;
    }
  };

  /** Rows on screen right now, from the virtual layout (top edge relative to the viewport). */
  const snapshotView = () => {
    const el = parentRef.current;
    if (!el) return;
    // Row offsets count from the top of the row block; with the live edge at
    // the bottom the opposite spacer sits above it.
    const top = el.scrollTop - (liveEdge === 'bottom' ? oppositeSpacerPx : 0);
    const bottom = top + el.clientHeight;
    const snap: ViewSnapRow[] = [];
    for (const item of virtualizer.getVirtualItems()) {
      if (item.end <= top || item.start >= bottom) continue;
      const t = telegramRows[item.index];
      if (!t) continue;
      snap.push({
        key: anchorKey(t),
        offset: item.start - top,
        size: item.size,
        source: t.source_address,
        target: t.target_address,
      });
    }
    viewSnapRef.current = snap;
  };

  // Quick Filter, context and every other action that changes which telegrams
  // are listed: change as little of the view as possible. One row is held in
  // place, the pin row. In order: the row whose ± was clicked, the last
  // selected row, the row that flashed last (until the view is scrolled),
  // then the first row in reading direction that is selected, rail-marked,
  // coloured, or any row at all. Only rows on screen count; of these the
  // first one that is still listed afterwards is held.
  const pinCandidates = (): PinCandidate[] => {
    // Newest-on-top reads from the top; oldest-on-top reads from the bottom.
    const visible = liveEdge === 'bottom' ? [...viewSnapRef.current].reverse() : viewSnapRef.current;
    const out: PinCandidate[] = [];
    const seen = new Set<string>();
    const add = (row: ViewSnapRow | undefined) => {
      if (!row || seen.has(row.key)) return;
      seen.add(row.key);
      out.push({ key: row.key, offset: row.offset });
    };
    const find = (key: string | null) => (key ? visible.find(row => row.key === key) : undefined);
    add(find(explicitPinKeyRef.current));
    add(find(selectedKeyRef.current));
    add(find(stickyPinKeyRef.current));
    for (const row of visible) if (mouseKeySet.has(row.key)) add(row);
    for (const row of visible) if (markedSet.has(row.key)) add(row);
    for (const row of visible) {
      if (
        markColorFromIndex(markColors[row.key])
        || activeSourceColors[row.source]
        || activeTargetColors[row.target]
      ) add(row);
    }
    for (const row of visible) add(row);
    return out;
  };

  /**
   * The telegram selection changed and the list is laid out anew. Scroll so
   * the pin row is back where it was. Where the list ends before that — the
   * row would need a scroll position past a settled end — a pad of the
   * missing height holds it for this frame and then closes: the row slides to
   * the end instead of jumping, and the last selection flashes with it.
   * The pin row flashes in every case: it shows what stayed.
   */
  const settleDisplayPin = (candidates: PinCandidate[]) => {
    const el = parentRef.current;
    if (!el) return;
    const rows = telegramRows;
    adoptClampedScroll();
    const rank = new Map(candidates.map((c, i) => [c.key, i]));
    let pick = -1;
    let index = -1;
    for (let i = 0; i < rows.length && pick !== 0; i++) {
      const r = rank.get(anchorKey(rows[i]));
      if (r != null && (pick < 0 || r < pick)) {
        pick = r;
        index = i;
      }
    }
    const start = index < 0
      ? null
      : virtualizer.measurementsCache[index]?.start
        ?? virtualizer.getOffsetForIndex(index, 'start')?.[0]
        ?? null;
    if (pick < 0 || start == null) {
      // Nothing that was on screen is still listed: there is no row to hold.
      anchorRef.current = null;
      reportAnchorKey(null);
      if (atEdgeRef.current) scrollToEdge();
      return;
    }
    const chosen = candidates[pick];
    const topEdge = liveEdge === 'top';
    // Pack pads laid out in this commit; the position is worked out without them.
    const { lo, hi, padAbove } = settledScrollRange();
    const blockTop = topEdge ? 0 : oppositeSpacerPx;
    const hold = blockTop + start - padAbove - chosen.offset;
    const past = hold < lo - 0.5 ? 'above' : hold > hi + 0.5 ? 'below' : null;
    packSettleScrollRef.current = null;
    if (past === 'above') {
      landPack(topEdge ? 'fill' : 'opposite', lo - hold);
    } else if (past === 'below') {
      landPack(topEdge ? 'opposite' : 'fill', hold - hi);
    } else {
      cancelPackFillAnim();
      // A pad still laid out leaves with the next commit: the row is held
      // with it now and without it then.
      if (packFillPxRef.current !== 0 || packFillPx !== 0 || packOppPxRef.current !== 0 || packOppPx !== 0) {
        packSettleScrollRef.current = hold;
        setPackPx('fill', 0);
        setPackPx('opposite', 0);
      }
      writeScrollTop(hold + padAbove);
    }
    // Offset on screen, for the pins that follow (remeasure, live rows).
    const shown = past ? null : rowOffset(chosen.key);
    anchorRef.current = { key: chosen.key, offset: shown ?? chosen.offset };
    anchorRedrawRef.current = shown == null ? chosen.key : null;
    anchorRowsRef.current = rows;
    reportAnchorKey(chosen.key);
    captureRetriesRef.current = 0;
    stickyPinKeyRef.current = chosen.key;
    armPinOutlineFlash(chosen.key);
    if (past) {
      armPackRowFlash(chosen.key);
      const last = selectedKeyRef.current;
      if (last && last !== chosen.key) armPinOutlineFlash(last);
    }
    if (atEdgeRef.current) {
      const end = past === 'above' ? lo : past === 'below' ? hi : hold;
      const atEdge = topEdge ? end <= lo + EDGE_SCROLL_EPS : end >= hi - EDGE_SCROLL_EPS;
      if (!atEdge) {
        atEdgeRef.current = false;
        detachedFromEdgeRef.current = true;
        onListFollowChange?.(false);
      }
    }
  };

  // Filter / focus / Δt header / per-row ±: leave live-follow and hold the pin
  // row across the reshape this click causes.
  requestDisplayPinRef.current = (key?: string | null) => {
    if (atEdgeRef.current) {
      atEdgeRef.current = false;
      detachedFromEdgeRef.current = true;
      onListFollowChange?.(false);
    }
    explicitPinKeyRef.current = key ?? null;
    if (key) captureAnchor(key);
    displayPinPendingRef.current = true;
    const gen = ++displayPinGenRef.current;
    // No-op ± (no neighbours to add/remove): parent never reshapes — drop the
    // arm after a frame so a later live prepend does not take the pin path.
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (displayPinGenRef.current === gen && displayPinPendingRef.current) {
          displayPinPendingRef.current = false;
          explicitPinKeyRef.current = null;
        }
      });
    });
  };

  // Paint-only overlay thumb — mutated in the DOM, outside React state.
  const sbTrackRef = useRef<HTMLDivElement | null>(null);
  const sbThumbRef = useRef<HTMLDivElement | null>(null);
  const sbDragRef = useRef<{
    pointerId: number;
    startY: number;
    lastY: number;
    startScrollTop: number;
  } | null>(null);

  /**
   * Paint-only thumb: the on-screen excerpt of the scrolled list, on the same
   * scale as the buffer overview. Unpublished pause backlog is not part of it.
   * Always computed from live state — also while the thumb is held.
   */
  const syncOverlayScrollbar = () => {
    const el = parentRef.current;
    const track = sbTrackRef.current;
    const thumb = sbThumbRef.current;
    if (!el || !track || !thumb) return;
    const { clientHeight, scrollHeight, scrollTop } = el;
    if (scrollHeight <= clientHeight + 0.5 || clientHeight <= 0) {
      track.style.display = 'none';
      return;
    }
    track.style.display = '';
    const { thumbHeight } = overlayThumbBox(clientHeight, scrollHeight);
    const top = overlayThumbTop(clientHeight, scrollHeight, scrollTop, thumbHeight);
    thumb.style.top = `${top}px`;
    thumb.style.height = `${thumbHeight}px`;
  };

  /**
   * Floating H-thumb over the row area, only across the scrollable band
   * (freeze edge → overview). Never reserves layout gutter.
   * Hidden while the preferred sheet fits (incl. rem/subpixel slack).
   */
  const syncHOverlayScrollbar = () => {
    const el = parentRef.current;
    const track = hSbTrackRef.current;
    const thumb = hSbThumbRef.current;
    if (!el || !track || !thumb) return;
    const { clientWidth, scrollWidth, scrollLeft } = el;
    const layout = freezeHorizontalBarLayoutPx({
      freezeEdgeWidthPx: freezeEdgePxRef.current,
      viewportWidthPx: clientWidth,
      sheetScrollWidthPx: scrollWidth,
      trailingInsetPx: LIST_OVERVIEW_WIDTH_PX,
    });
    if (
      preferredSheetFitsRef.current
      || scrollWidth <= clientWidth + SHEET_FIT_SLACK_PX
      || layout.trackWidthPx < 1
    ) {
      track.style.display = 'none';
      return;
    }
    track.style.display = '';
    track.style.left = `${layout.edgePadPx}px`;
    track.style.right = `${layout.trailingPadPx}px`;
    const trackW = layout.trackWidthPx;
    const maxScroll = Math.max(0, scrollWidth - clientWidth);
    const thumbWidth = Math.min(
      trackW,
      Math.max(LIST_SB_THUMB_MIN_PX, scrollWidth > 0 ? (clientWidth / scrollWidth) * trackW : trackW),
    );
    const maxThumbLeft = Math.max(0, trackW - thumbWidth);
    const left = maxScroll > 0 ? (scrollLeft / maxScroll) * maxThumbLeft : 0;
    thumb.style.left = `${left}px`;
    thumb.style.width = `${thumbWidth}px`;
  };
  syncHOverlayScrollbarRef.current = syncHOverlayScrollbar;

  /**
   * Bring the newer-pill count and the overlay thumb in line with where the
   * viewport is now. Called once the scroll position is final — after a commit
   * has compensated for inserted rows, and on every scroll — never from
   * render, where scrollTop is still the one from before the compensation.
   */
  const syncNewerCount = () => {
    const el = parentRef.current;
    // Merged rows fully scrolled out toward the fill axis. Merging a backlog
    // row moves it from the backlog term into this one, so the sum holds.
    // Empty list or no time order: the backlog alone.
    // A virtualizer that renders no row has not seen its viewport yet: its
    // layout is estimates only and says nothing about what is scrolled out.
    let mergedOut = 0;
    if (el && isTimeSort && telegramRows.length > 0 && virtualizer.getVirtualItems().length > 0) {
      // Row offsets count from the top of the row block; with the live edge at
      // the bottom the opposite spacer sits above it.
      const blockTop = liveEdge === 'bottom' ? oppositeSpacerPx : 0;
      mergedOut = countMergedScrolledOut(
        liveEdge, el.scrollTop - blockTop, el.clientHeight, virtualizer.measurementsCache,
      );
    }
    newerCountStore.set(mergedOut + Math.max(0, visiblePausedCount));
    syncOverlayScrollbar();
    syncHOverlayScrollbar();
  };

  /**
   * Wheel gesture on the list; the pills forward their wheel here, and scroll
   * the list themselves afterwards (`scrollsAfter`).
   */
  const handleScrollGesture = (deltaY: number, scrollsAfter = false) => {
    noteUserScroll();
    if (wheelTowardNewer(deltaY)) {
      engageLiveTowardNewer(deltaY, { scrollsAfter });
      // Hard-stop overscroll: scrollTop may not change, so remount to
      // restart the pause-label highlight fade on each attempt.
      if (isManualPause && fillRubberFullyVisible()) {
        pulseFillPauseLabels();
      }
    }
    // While backlog rows are being merged the geometry must stay live.
    if (flushPinRef.current || revealRef.current || feedingRef.current) return;
    if (inOppositeRubberZone() || inFillRubberBand()) {
      lockScrollGeometry();
    } else {
      unlockScrollGeometryIfSettled();
    }
    if (inFillRubberBand() || inOppositeRubberZone()) scheduleRubberBand();
  };

  const handleScrollGestureRef = useRef(handleScrollGesture);
  handleScrollGestureRef.current = handleScrollGesture;

  // Pills sit outside the scrollport, so a wheel over them never reaches it.
  // Non-passive: React's root wheel listener cannot preventDefault. Run the
  // gesture while scrollTop is still the pre-tick value, then scroll the port
  // the way the browser would have if the cursor had been on a row.
  const attachPillWheel = useCallback((node: HTMLElement | null) => {
    if (!node) return;
    const onWheel = (e: WheelEvent) => {
      const scroller = parentRef.current;
      if (!scroller) return;
      const dy = wheelDeltaToPx(e.deltaY, e.deltaMode, scroller.clientHeight, WHEEL_LINE_PX);
      const dx = wheelDeltaToPx(e.deltaX, e.deltaMode, scroller.clientWidth, WHEEL_LINE_PX);
      handleScrollGestureRef.current(dy, true);
      // High-res wheels: bank sub-pixel Y; X stays native scrollBy (rare on pills).
      const y = applyWheelScrollY(scroller, dy);
      if (dx !== 0) scroller.scrollBy({ left: dx });
      if (y.consumed || dx !== 0) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    node.addEventListener('wheel', onWheel, { passive: false });
    return () => node.removeEventListener('wheel', onWheel);
  }, []);

  const pillHostRef = useRef<HTMLDivElement>(null);
  const [edgePills, setEdgePills] = useState<EdgePillLayout | null>(null);
  useLayoutEffect(() => {
    const host = pillHostRef.current;
    if (!host) return;
    const measure = () => {
      const newer = host.querySelector<HTMLElement>('[data-jump-to-live-pill]');
      const marks = host.querySelector<HTMLElement>('[data-marks-pill]');
      const rootPx = Number.parseFloat(getComputedStyle(document.documentElement).fontSize);
      const next = layoutEdgePills({
        containerWidth: host.clientWidth,
        newerWidth: newer?.offsetWidth ?? 0,
        marksWidth: marks?.offsetWidth ?? 0,
        newerHeight: newer?.offsetHeight ?? 0,
        marksHeight: marks?.offsetHeight ?? 0,
        inset: Number.isFinite(rootPx) ? rootPx : 16,
      });
      setEdgePills(prev => (
        prev
        && prev.newerLeft === next.newerLeft
        && prev.marksLeft === next.marksLeft
        && prev.newerEdge === next.newerEdge
        && prev.marksEdge === next.marksEdge
          ? prev
          : next
      ));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(host);
    const watchPills = () => {
      const newer = host.querySelector('[data-jump-to-live-pill]');
      const marks = host.querySelector('[data-marks-pill]');
      if (newer) ro.observe(newer);
      if (marks) ro.observe(marks);
    };
    watchPills();
    const mo = new MutationObserver(() => {
      watchPills();
      measure();
    });
    // Direct children only: pill mount/unmount. Pill text growth is a resize.
    mo.observe(host, { childList: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
    };
  }, []);

  /**
   * The scroll range a user-driven write of ours may use. While a backlog is
   * being fed in, the fill slot is not part of it: the write stops on the edge
   * row, and the rows merged next let it continue from there.
   */
  const userScrollRange = () => {
    const el = parentRef.current;
    if (!el) return { min: 0, max: 0 };
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    if (!isTimeSort || !backlogFeedActive()) return { min: 0, max };
    const settled = settledEdgeScrollTop();
    return liveEdge === 'top' ? { min: Math.min(settled, max), max } : { min: 0, max: settled };
  };

  /**
   * Thumb drag → real scrollTop, clamped to the scroll range. `raw` is the
   * unclamped target: past the fill stop it points into the backlog, which the
   * feed then merges until the list has caught up with the thumb.
   */
  const mapThumbDeltaToScrollTop = (startScrollTop: number, deltaY: number) => {
    const el = parentRef.current;
    if (!el) return { next: startScrollTop, raw: startScrollTop };
    const { clientHeight, scrollHeight } = el;
    const { min, max } = userScrollRange();
    // One pixel of the thumb is one pixel of the bar, and the bar is the buffer.
    if (clientHeight <= 0 || max <= 0) return { next: startScrollTop, raw: startScrollTop };
    const virtDelta = deltaY * (scrollHeight / clientHeight);
    const raw = startScrollTop + virtDelta;
    return { next: Math.max(min, Math.min(max, raw)), raw };
  };

  const onSbThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = parentRef.current;
    if (!el) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    scrollbarHeldRef.current = true;
    lockScrollGeometry();
    sbDragRef.current = {
      pointerId: e.pointerId,
      startY: e.clientY,
      lastY: e.clientY,
      startScrollTop: el.scrollTop,
    };
  };

  /**
   * Put the viewport where the held thumb points. Returns whether the thumb
   * points past the fill stop, into the backlog.
   */
  const applyThumbDrag = (): boolean => {
    const drag = sbDragRef.current;
    const el = parentRef.current;
    if (!drag || !el) return false;
    const { next, raw } = mapThumbDeltaToScrollTop(drag.startScrollTop, drag.lastY - drag.startY);
    // The drag is the user scrolling: tracked like a native scroll.
    writeScrollTop(next, { user: true });
    const settled = settledEdgeScrollTop();
    return liveEdge === 'top' ? raw < settled : raw > settled;
  };

  const onSbThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sbDragRef.current;
    const el = parentRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el) return;
    noteUserScroll();
    const towardFill = liveEdge === 'top' ? e.clientY < drag.lastY : e.clientY > drag.lastY;
    drag.lastY = e.clientY;
    const before = el.scrollTop;
    const pastStop = applyThumbDrag();
    // Pulled past the fill stop with a backlog waiting: scrollTop is clamped,
    // so no scroll event will ask for rows — start the feed from here. Each
    // batch that lands shifts the drag's origin, and the list follows the
    // thumb into the merged rows.
    if (pastStop && towardFill && isTimeSort && backlogFeedActive()) startFeed();
    if (
      isManualPause
      && towardFill
      && before === el.scrollTop
      && fillRubberFullyVisible()
      && !fillPauseSbPulsedRef.current
    ) {
      fillPauseSbPulsedRef.current = true;
      pulseFillPauseLabels();
    }
  };

  const onSbThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = sbDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    sbDragRef.current = null;
    fillPauseSbPulsedRef.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    // Global pointerup listener also clears scrollbarHeldRef + rubber/unlock.
  };

  const onHSbThumbPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const el = parentRef.current;
    const track = hSbTrackRef.current;
    const thumb = hSbThumbRef.current;
    if (!el || !track || !thumb) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    hBarDraggingRef.current = true;
    hSbDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startScrollLeft: el.scrollLeft,
      trackWidth: track.clientWidth,
      thumbWidth: Number.parseFloat(thumb.style.width) || thumb.offsetWidth,
    };
  };

  const onHSbThumbPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = hSbDragRef.current;
    const el = parentRef.current;
    if (!drag || drag.pointerId !== e.pointerId || !el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const travel = Math.max(1, drag.trackWidth - drag.thumbWidth);
    const next = drag.startScrollLeft + ((e.clientX - drag.startX) / travel) * maxScroll;
    const left = Math.max(0, Math.min(maxScroll, next));
    if (el.scrollLeft !== left) el.scrollLeft = left;
    syncHScrollRef.current(left, el);
    syncHOverlayScrollbarRef.current();
  };

  const onHSbThumbPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = hSbDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    hSbDragRef.current = null;
    hBarDraggingRef.current = false;
    try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* already released */ }
    // Soft freeze-edge magnet after the thumb is released (same as wheel/scrollend).
    applyHMagnetSnapRef.current();
    syncHOverlayScrollbarRef.current();
  };

  const onHSbTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const el = parentRef.current;
    const thumb = hSbThumbRef.current;
    if (!el || !thumb) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const thumbLeft = Number.parseFloat(thumb.style.left) || 0;
    const thumbWidth = Number.parseFloat(thumb.style.width) || 0;
    const x = e.clientX - rect.left;
    if (x >= thumbLeft && x <= thumbLeft + thumbWidth) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll <= 0 || rect.width <= 0) return;
    hBarDraggingRef.current = true;
    const fraction = Math.min(1, Math.max(0, x / rect.width));
    const left = Math.max(0, Math.min(maxScroll, fraction * maxScroll));
    el.scrollLeft = left;
    syncHScrollRef.current(left, el);
    hBarDraggingRef.current = false;
    // Soft magnet after a track jump, same as thumb pointerup.
    applyHMagnetSnapRef.current();
    syncHOverlayScrollbarRef.current();
  };

  const onSbTrackPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const el = parentRef.current;
    const thumb = sbThumbRef.current;
    if (!el || !thumb || thumb.clientHeight <= 0) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const y = e.clientY - rect.top;
    const thumbTop = Number.parseFloat(thumb.style.top) || 0;
    const thumbHeight = Number.parseFloat(thumb.style.height) || 0;
    const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
    if (maxScroll <= 0 || rect.height <= 0) return;
    if (y >= thumbTop && y <= thumbTop + thumbHeight) return;
    noteUserScroll();
    // The overview is linear along the track, so the click is a place in the
    // buffer. Bring that place to the middle of the viewport. Past the fill
    // stop the remainder is owed and the backlog is fed, same as a thumb drag.
    const before = el.scrollTop;
    const fraction = Math.min(1, Math.max(0, y / rect.height));
    const raw = fraction * el.scrollHeight - el.clientHeight / 2;
    const wanted = Math.max(0, Math.min(maxScroll, raw));
    const { min, max } = userScrollRange();
    const next = Math.max(min, Math.min(max, wanted));
    const applied = writeScrollTop(next, { user: true });
    const shortfall = wanted - next;
    const towardFill = wheelTowardNewer(shortfall !== 0 ? shortfall : next - before);
    if (shortfall !== 0 && towardFill && isTimeSort && backlogFeedActive()) {
      addOwedScroll(shortfall);
      startFeed();
    } else if (isManualPause && towardFill && applied === 0 && fillRubberFullyVisible()) {
      pulseFillPauseLabels();
    }
  };

  const handleScroll = () => {
    const el = parentRef.current;
    if (!el) return;
    syncHScrollRef.current(el.scrollLeft, el);
    // What moved since the last event, minus our own writes (they are booked
    // into lastScrollTopRef as they happen): the user's share of this event.
    const moved = el.scrollTop - lastScrollTopRef.current;
    lastScrollTopRef.current = el.scrollTop;
    // Labels, pill count and thumb track every scroll, also our own.
    syncFillPauseLabels();
    syncNewerCount();
    if (!displaySettleRef.current) snapshotView();
    // An emptied list has no rows to follow or anchor; the browser clamping
    // scrollTop to its vanished range is not the user leaving the live edge.
    if (telegramRowsRef.current.length === 0) return;
    if (refindingAnchorRef.current) return;
    // Nothing but our own compensation moved, or the scroll was horizontal only.
    // Either way the user did not leave the live edge.
    if (moved === 0) return;
    // A pending backlog handover owns the anchor until its rows land: the
    // native scroll of the gesture that armed it must not re-anchor or re-follow.
    if (!flushPinRef.current) followFromScroll();
    trackScrollMove(moved);
  };

  /** Rubber, follow and anchor bookkeeping for a scroll the user caused. */
  const followFromScroll = () => {
    markCursorRef.current = null;
    // A scrolled view picks its pin row again. The flashed fallback no longer sticks.
    stickyPinKeyRef.current = null;
    releaseStickySpacerIfFits();
    if (inOppositeRubberZone() || inFillRubberBand() || scrollbarHeldRef.current) {
      lockScrollGeometry();
    } else {
      unlockScrollGeometryIfSettled();
    }
    if (inFillRubberBand() || inOppositeRubberZone()) scheduleRubberBand();
    if (!isTimeSort && inFillRubberZone() && backlogFeedActive()) {
      // Not in time order there is no row-wise feed: the empty fill slot on
      // screen with a backlog waiting takes the whole backlog.
      engageLiveTowardNewer(0);
      return;
    }
    const newestVisible = newestFullyVisible();

    if (detachedFromEdgeRef.current) {
      // Stay unfollowed until newest has left full visibility at least once.
      // Flush is fill-axis-only (engageLiveTowardNewer), never from scroll alone.
      if (!newestVisible) {
        detachedFromEdgeRef.current = false;
        atEdgeRef.current = false;
      }
      captureAnchor();
      return;
    }

    // Returning to the newest row re-follows — unless a backlog waits, which
    // would flush all at once; it is fed in by fill-axis gestures instead.
    if (newestVisible && !isManualPause && !backlogFeedActive()) {
      enableLiveFollow();
      return;
    }

    if (atEdgeRef.current) {
      atEdgeRef.current = false;
      onListFollowChange?.(false);
      detachedFromEdgeRef.current = true;
    }
    captureAnchor();
  };

  const rowClickBlocked = (target: EventTarget | null) =>
    !!(target instanceof Element && target.closest(
      'button, input, textarea, select, a, [role="checkbox"], [role="button"]',
    ));

  // Shift/Ctrl row press: kill native text selection (mousedown starts it;
  // click-time preventDefault is too late). Also focus the TT shell so
  // Ctrl+A can select all telegrams.
  const handleRowMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    if (!rowClickBlocked(e.target)) {
      tableRootRef.current?.focus({ preventScroll: true });
    }
    if (!(e.shiftKey || e.ctrlKey || e.metaKey)) return;
    if (rowClickBlocked(e.target)) return;
    e.preventDefault();
  };

  // Clicking a row selects it (mouse selection) and pauses live-following
  // (#266). Rail marks stay independent. Buttons / controls inside the row
  // must not change selection (filter, focus, visualize, send, ±, …).
  const handleRowClick = (e: React.MouseEvent, key: string, index: number) => {
    if (rowClickBlocked(e.target)) return;
    const additive = e.ctrlKey || e.metaKey;
    const range = e.shiftKey;
    if (additive || range) e.preventDefault();
    applyRowSelection(key, index, { additive, range });
  };

  const mouseKeysListRef = useRef(mouseKeysList);
  const lastSelectedForKeysRef = useRef(lastSelected);
  useLayoutEffect(() => {
    mouseKeysListRef.current = mouseKeysList;
    lastSelectedForKeysRef.current = lastSelected;
  });

  // Capture-phase: preventDefault before the browser paints a page-wide HTML
  // selection for Ctrl+A. React onKeyDown is too late for that default.
  useEffect(() => bindListSelectionKeys(
    () => tableRootRef.current,
    () => ({
      selectionEmpty: () => mouseKeysListRef.current.length === 0 && lastSelectedForKeysRef.current == null,
      clear: () => {
        setMouseKeysList([]);
        setLastSelected(null);
      },
      selectAll: () => {
        const keys = rowKeysRef.current.slice();
        setMouseKeysList(keys);
        if (keys.length === 0) {
          setLastSelected(null);
          return;
        }
        const prev = lastSelectedForKeysRef.current;
        setLastSelected(prev && keys.includes(prev) ? prev : keys[keys.length - 1]!);
      },
    }),
  ), [setMouseKeysList, setLastSelected]);

  const applyRowSelection = (
    key: string,
    index: number,
    { additive, range }: { additive: boolean; range: boolean },
  ) => {
    // Plain and Ctrl clicks never read the order. Only a Shift range does,
    // and that order is the cached key list.
    const nextKeys = nextListSelection(
      range ? rowKeys : EMPTY_ROW_KEYS,
      mouseKeysList,
      lastSelected,
      key,
      index,
      { additive, range },
    );
    setMouseKeysList(nextKeys);
    setLastSelected(key);
    // Not yet in selectedKeyRef — that follows the state update above.
    const selectedKey = nextKeys.includes(key) ? key : null;

    if (isTimeSort) pauseLiveFollowAtEdge();
    if (!atEdgeRef.current) captureAnchor(selectedKey);
  };

  // Rail mark toggle: independent of selection and of the colour swatch.
  // When the clicked row is selected, toggle the mark on the whole selection.
  const handleRailMarkClick = (e: React.MouseEvent, key: string) => {
    e.stopPropagation();
    const targets = targetsForSelectionAction(key);
    const turningOff = markedSet.has(key);
    setMarkedKeysList(turningOff
      ? markedKeysList.filter(k => !targets.includes(k))
      : [...new Set([...markedKeysList, ...targets])]);
    markCursorRef.current = key;
  };

  const scrollToEdge = () => {
    cancelRubberBand();
    markProgrammatic();
    // Settled edge: edge telegram flush with the viewport — not into fill rubber.
    writeScrollTop(settledEdgeScrollTop());
  };

  const jumpToLive = (releaseManual = false, revealBacklog = false) => {
    // Pill path wants the jump to the merged newest — not a seamless pin.
    flushPinRef.current = false;
    cancelFeed();
    cancelPackFillAnim();
    setPackPx('fill', 0);
    setPackPx('opposite', 0);
    displaySettleRef.current = null;
    packSettleScrollRef.current = null;
    setStickyOppositeSpacerPx(0);
    // Plain click while manually paused: publish the backlog and scroll to
    // the newest telegram, but stay paused and do not follow. Ctrl-click
    // resumes (Play + follow + flush), same as a click while auto-paused.
    // `revealBacklog` is only set by that pill click — a mount-time fallback
    // must not empty the pause buffer.
    if (isManualPause && !releaseManual) {
      if (revealBacklog && pausedCount > 0) {
        jumpToLiveRef.current = true;
        atEdgeRef.current = true;
        onPauseReveal?.(pausedCount);
      } else {
        jumpToLiveRef.current = false;
      }
      scrollToEdge();
      return;
    }
    jumpToLiveRef.current = true;
    enableLiveFollow();
    onJumpToLive?.();
    scrollToEdge();
  };

  // Scrolls to a specific row by index and stops live-following, so the
  // viewed rows stay put while new ones accumulate. Used by "quick goto time"
  // and the quick info bar's click-to-jump metrics (#282, #311). Always flashes
  // the landing row so every jump path (QI chips, marks, external goto) lights up.
  const gotoIndex = (idx: number) => {
    if (idx < 0 || idx >= telegramRows.length) return;
    const targetKey = anchorKey(telegramRows[idx]!);
    atEdgeRef.current = false;
    detachedFromEdgeRef.current = true;
    onListFollowChange?.(false);
    // The old anchor is about to leave the rendered window on purpose.
    anchorRef.current = null;
    markProgrammatic();
    virtualizer.scrollToIndex(idx, { align: 'center' });
    armPinOutlineFlash(targetKey);
    // Pin the row we land on once the virtualizer has settled the scroll (rows
    // are dynamically measured, so give it two frames before capturing).
    requestAnimationFrame(() => requestAnimationFrame(() => {
      const idxNow = telegramRows.findIndex(t => anchorKey(t) === targetKey);
      if (idxNow >= 0) virtualizer.scrollToIndex(idxNow, { align: 'center' });
      // Centering the topmost (or bottommost) row aims into the fill/opposite
      // rubber. Leave that zone before capturing the anchor — otherwise the pin
      // keeps the spacer open after the jump.
      const el = parentRef.current;
      if (el) {
        cancelRubberBand();
        const { lo, hi } = settledScrollRange();
        const clamped = Math.min(hi, Math.max(lo, el.scrollTop));
        if (Math.abs(clamped - el.scrollTop) > 0.5) writeScrollTop(clamped);
      }
      captureAnchor();
      atEdgeRef.current = false;
      detachedFromEdgeRef.current = true;
      onListFollowChange?.(false);
    }));
  };

  // QI metrics may lag a few hundred ms while live-following; resolve by key
  // against the current list so a click still lands on the intended telegram.
  const gotoInfoKey = (key: string | null | undefined) => {
    if (!key) return;
    const idx = telegramRows.findIndex(t => anchorKey(t) === key);
    if (idx >= 0) gotoIndex(idx);
  };

  // Jump between pill rows (#442) — rail marks ∪ selection — in display order,
  // wrapping around. Starting point: last jumped-to / clicked mark; after a
  // user scroll, the row in the middle of the viewport.
  const markedIndices = useMemo(() => {
    if (pillKeySet.size === 0) return [];
    const out: number[] = [];
    telegramRows.forEach((r, i) => { if (pillKeySet.has(anchorKey(r))) out.push(i); });
    return out;
  }, [telegramRows, pillKeySet]);

  const viewportCenterIndex = () => {
    const el = parentRef.current;
    if (!el) return 0;
    const center = el.scrollTop + el.clientHeight / 2;
    const item = virtualizer.getVirtualItems().find(v => v.start <= center && center < v.end);
    return item ? item.index : 0;
  };

  const jumpToMark = (dir: 1 | -1) => {
    if (markedIndices.length === 0) return;
    const cursor = markCursorRef.current;
    const cursorIdx = cursor ? telegramRows.findIndex(r => anchorKey(r) === cursor) : -1;
    const from = cursorIdx !== -1 ? cursorIdx : viewportCenterIndex();
    const target = adjacentMark(markedIndices, from, dir);
    const key = anchorKey(telegramRows[target]);
    markCursorRef.current = key;
    gotoIndex(target);
  };

  // An unmarked row is rail-marked and painted with the exclusive goto colour
  // so the jump stays visible. A row that is already marked keeps its colour.
  // The previous jump row loses its rail mark.
  const paintGoto = (key: string) => {
    if (onGotoMark) {
      onGotoMark(key);
      return;
    }
    const painted = applyGotoMark(markedKeysList, markColors, key);
    if (!painted) return;
    setMarkedKeysList(painted.keys);
    if (painted.colors !== markColors) {
      setInternalMarkColors(painted.colors);
      onMarkColorIndicesChange?.(painted.colors);
    }
  };

  // "Quick goto time" (#282): the telegram next to the time against the time
  // sort, then the same jump as a telegram goto. The info bar's jumps use
  // gotoIndex directly. When the list is not in time order, rows are ordered
  // by time first so the same side-of-sort rule still applies.
  const gotoTime = (targetMs: number) => {
    const rows = telegramRows;
    if (rows.length === 0) return;
    const direction: 'asc' | 'desc' = primarySort?.key === 'timestamp'
      ? primarySort.direction
      : (sortConfig.find(l => l.key === 'timestamp')?.direction ?? 'desc');
    let idx: number;
    if (isTimeSort) {
      idx = indexAgainstTimeSort(rows.map(r => telegramTimeMs(r)), targetMs, direction);
    } else {
      const order = rows
        .map((r, i) => ({ i, ms: telegramTimeMs(r) }))
        .filter(x => !Number.isNaN(x.ms))
        .sort((a, b) => direction === 'asc' ? a.ms - b.ms : b.ms - a.ms);
      const at = indexAgainstTimeSort(order.map(x => x.ms), targetMs, direction);
      idx = at < 0 ? -1 : order[at].i;
    }
    if (idx < 0) return;
    const key = anchorKey(rows[idx]);
    lastGotoKeyRef.current = key;
    paintGoto(key);
    gotoIndex(idx);
  };

  // Ctrl-click on Go to time: scroll back to the last jumped row and flash it.
  // Mark and colour stay as they are.
  const jumpToLastGoto = () => {
    const key = lastGotoKeyRef.current;
    if (!key) return;
    const idx = telegramRows.findIndex(t => anchorKey(t) === key);
    if (idx === -1) return;
    gotoIndex(idx);
  };

  // A requested telegram is not in the list yet: center the nearest row in
  // time without giving that stand-in the goto colour.
  const scrollToNearestTime = (targetMs: number) => {
    const rows = telegramRows;
    if (!isTimeSort || rows.length === 0) return;
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < rows.length; i++) {
      const diff = Math.abs(telegramTimeMs(rows[i]) - targetMs);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    }
    gotoIndex(bestIdx);
  };

  // Newest telegram time, used to seed the goto-time input.
  const newestMs = telegramRows.length > 0
    ? new Date(telegramRows[liveEdge === 'top' ? 0 : telegramRows.length - 1].timestamp).getTime()
    : null;

  // Correct scrollTop so the anchored row keeps its recorded viewport offset.
  const pinAnchor = () => {
    const el = parentRef.current;
    const anchor = anchorRef.current;
    if (!el || !anchor || atEdgeRef.current) return;
    const now = rowOffset(anchor.key);
    if (now == null) {
      // Not rendered. Either the user jumped far away (scrollbar drag) and
      // the scroll handler has not caught up — then the anchor is stale and
      // whatever is on screen now takes over. Or so many rows arrived that the
      // anchor left the virtualized window: it is still in the list, so have
      // the virtualizer bring it back (it copes with unmeasured rows) and then
      // restore its offset.
      if (refindingAnchorRef.current) return;
      // A changed row list means rows were inserted, even while the user's
      // gesture that triggered the flush still counts as scrolling. Only an
      // unchanged list with a missing anchor is the user having jumped away.
      const rowsChanged = anchorRowsRef.current !== telegramRows;
      const inserted = rowsChanged || !userScrolling();
      const idx = inserted ? telegramRows.findIndex(r => anchorKey(r) === anchor.key) : -1;
      if (idx === -1) {
        captureAnchor();
        return;
      }
      // Place the anchor from the virtualizer's layout right now, before paint:
      // an async scrollToIndex would flash the live edge first. Estimates for
      // unmeasured rows are corrected by the virtualizer's own first-measure
      // adjustment and the totalSize pin that follows.
      const start = virtualizer.measurementsCache[idx]?.start
        ?? virtualizer.getOffsetForIndex(idx, 'start')?.[0];
      if (start != null) {
        const max = Math.max(0, el.scrollHeight - el.clientHeight);
        writeScrollTop(Math.min(max, Math.max(0, start - anchor.offset)));
        anchorRowsRef.current = telegramRows;
        refindingAnchorRef.current = true;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          refindingAnchorRef.current = false;
          if (anchorRef.current !== anchor) return;
          const found = rowOffset(anchor.key);
          if (found == null) captureAnchor();
          else if (Math.abs(found - anchor.offset) > 0.5) {
            writeScrollTop(el.scrollTop + found - anchor.offset);
          }
        }));
        return;
      }
      refindingAnchorRef.current = true;
      virtualizer.scrollToIndex(idx, { align: 'start' });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const found = rowOffset(anchor.key);
        if (found != null && anchorRef.current === anchor) {
          writeScrollTop(el.scrollTop + found - anchor.offset);
          anchorRowsRef.current = telegramRowsRef.current;
        }
        // One more frame for the scroll event to pass before tracking resumes.
        requestAnimationFrame(() => {
          refindingAnchorRef.current = false;
          if (found == null) captureAnchor();
          else pinAnchor();
        });
      }));
      return;
    }
    if (refindingAnchorRef.current) return;
    const delta = now - anchor.offset;
    if (Math.abs(delta) > 0.5) writeScrollTop(el.scrollTop + delta);
    anchorRowsRef.current = telegramRows;
  };

  // Changing sort moves (or removes) the live edge — drop the anchor state.
  // Skipped on mount: this effect and the restore-on-mount effect below both
  // run in the same commit, in declaration order, and the DOM has zero
  // scrollTop before either has scrolled anywhere — so without this guard,
  // checkAtEdge() always reads "at edge" here first and clobbers a restored
  // anchor (e.g. a cross-panel goto, #308) before it ever gets applied.
  const sortEffectMounted = useRef(false);
  useEffect(() => {
    if (!sortEffectMounted.current) {
      sortEffectMounted.current = true;
      // Undo the flag on cleanup so StrictMode's dev-only double-invoke
      // (mount → cleanup → mount) still skips on both simulated mounts,
      // instead of treating the second one as a real sortConfig change.
      return () => { sortEffectMounted.current = false; };
    }
    resetMatchStripeCache();
    anchorRef.current = null;
    reportAnchorKey(null);
    const atEdge = checkAtEdge();
    if (atEdge !== atEdgeRef.current) {
      atEdgeRef.current = atEdge;
      onListFollowChange?.(atEdge);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sortConfig]);

  // Restore scroll position/anchor on mount (#203, #341).
  // Declared above the restore effect: a pending jump must not snap to the edge.
  const appliedGotoId = useRef<number | null>(null);
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || telegramRows.length === 0) return;
    restoredRef.current = true;
    // A jump from another panel mounts this list. Don't snap to the live edge
    // first — the goto effect places the row once the viewport has a height.
    if (gotoRequest && appliedGotoId.current !== gotoRequest.id
      && (gotoRequest.telegram || gotoRequest.timeMs != null)) {
      return;
    }

    /** Scroll a known row to `wantOffset` px from the scrollport top (send-popover path). */
    const restoreKeyAtOffset = (key: string, wantOffset: number) => {
      const idx = telegramRows.findIndex(t => anchorKey(t) === key);
      if (idx === -1) return false;
      markProgrammatic();
      virtualizer.scrollToIndex(idx, { align: 'start' });
      requestAnimationFrame(() => requestAnimationFrame(() => {
        const el = parentRef.current;
        const found = rowOffset(key);
        if (el && found != null) {
          writeScrollTopRef.current(el.scrollTop + found - wantOffset);
          anchorRef.current = { key, offset: wantOffset };
          reportAnchorKey(key, wantOffset);
        } else if (found != null) {
          anchorRef.current = { key, offset: found };
          pinAnchor();
        }
      }));
      return true;
    };

    if (atEdgeRef.current) {
      scrollToEdge();
    } else {
      // Prefer the saved viewport excerpt; if that row left the list (filter /
      // focus actions while another panel was open), keep the view as stable
      // as possible via last selection → mouse selection → rail marks.
      const fallbackKeys: string[] = [];
      if (listAnchorKey) fallbackKeys.push(listAnchorKey);
      if (lastSelected) fallbackKeys.push(lastSelected);
      for (const k of mouseKeysList) fallbackKeys.push(k);
      for (const k of markedKeysList) fallbackKeys.push(k);
      let restored = false;
      for (const key of fallbackKeys) {
        if (restoreKeyAtOffset(key, key === listAnchorKey ? listAnchorOffset : 0)) {
          restored = true;
          break;
        }
      }
      if (!restored) {
        if (listAnchorKey) jumpToLive();
        else scrollToEdge();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telegramRows.length]);

  // Jump-to-telegram: rail-mark and paint the goto colour only when the row
  // is not already marked, then center it and flash its outline. Selection
  // stays as the user left it.
  // A filtered row may appear one frame later — the request stays open until then.
  useEffect(() => {
    if (!gotoRequest || appliedGotoId.current === gotoRequest.id) return;
    // The list mounts under the visualizer with no laid-out height. A scroll
    // then clamps to 0 and the virtualizer treats that as the finished jump.
    // Wait until the scroller is on screen; viewportHeight retries this.
    const scroller = parentRef.current;
    // getSize() is the virtualizer's viewport. While it is 0, scrollToIndex
    // clamps to the live edge and then retires the command.
    if (!scroller || scroller.clientHeight <= 0) return;
    if (!gotoRequest.telegram) {
      if (telegramRows.length === 0) return;
      appliedGotoId.current = gotoRequest.id;
      if (gotoRequest.timeMs != null) gotoTime(gotoRequest.timeMs);
      return;
    }
    const key = anchorKey(gotoRequest.telegram);
    lastGotoKeyRef.current = key;
    // The parent already rail-marked this jump. Writing again would race it.
    if (!onGotoMark) paintGoto(key);
    if (telegramRows.length === 0) return;
    const idx = telegramRows.findIndex(t => anchorKey(t) === key);
    if (idx === -1) {
      // Parent may still be rail-marking / force-including the row.
      if (!markedSet.has(key)) return;
      const inBuffer = jumpRows.some(t => anchorKey(t) === key);
      if (inBuffer) return;
      // Gone from the buffer — nearest time stand-in, then retire the request.
      appliedGotoId.current = gotoRequest.id;
      const ms = telegramTimeMs(gotoRequest.telegram);
      if (!Number.isNaN(ms)) scrollToNearestTime(ms);
      return;
    }
    appliedGotoId.current = gotoRequest.id;
    gotoIndex(idx);
    // gotoIndex/gotoTime close over the rows of this render; appliedGotoId
    // keeps a later row update from jumping again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gotoRequest, telegramRows, markedSet, markColors, viewportHeight, jumpRows]);

  // React to list updates before paint: follow the live edge, or keep the
  // viewport where it is.
  // Pause-buffer rows (a fed batch, or isPaused true→false): never
  // scrollToEdge. The viewport is shifted by exactly the height that went in
  // before it, so the rows blend in under whatever scroll is running.
  const prevRowsRef = useRef<{ firstKey: string | null; lastKey: string | null; len: number }>({
    firstKey: null, lastKey: null, len: 0,
  });
  const wasPausedRef = useRef(!!isPaused);
  // Height of the row block as of the last commit (see compensateInsert).
  const prevRowsPxRef = useRef(0);
  const rowsBlockPx = () => {
    const cache = virtualizer.measurementsCache;
    const count = Math.min(cache.length, telegramRows.length);
    return count > 0 ? cache[count - 1].end - cache[0].start : 0;
  };
  const pinFlushViewport = () => {
    atEdgeRef.current = false;
    if (!anchorRef.current) captureAnchor(null, { ignoreSelection: true });
    pinAnchor();
  };
  /**
   * Pause-buffer rows went in at the live edge (`added`), and the buffer cap
   * may have dropped as many at the far end (`dropped`). Shift the viewport by
   * the height that changed before it — and by nothing else. Unlike pinning
   * the anchored row to a recorded offset, this does not undo what the browser
   * scrolled since that offset was recorded: a running scroll, and the
   * browser's animation of it, carry on from the shifted position.
   */
  const compensateInsert = (added: number, dropped: number) => {
    const el = parentRef.current;
    if (!el) return;
    atEdgeRef.current = false;
    const cache = virtualizer.measurementsCache;
    const count = Math.min(cache.length, telegramRows.length);
    let shift = 0;
    if (liveEdge === 'top') {
      // Rows went in above everything that was there.
      if (added > 0 && added < count) shift = cache[added].start - cache[0].start;
    } else if (dropped > 0 && added < count) {
      // Rows went in below; only the ones dropped above move the viewport.
      const keptPx = cache[count - added].start - cache[0].start;
      shift = keptPx - prevRowsPxRef.current;
    }
    if (shift !== 0) {
      const applied = writeScrollTop(el.scrollTop + shift);
      // A held thumb maps from the drag's start scrollTop: same shift.
      if (sbDragRef.current) sbDragRef.current.startScrollTop += applied;
    }
    // Later pins (remeasure, totalSize) hold the anchored row where it is now.
    if (anchorRef.current) refreshAnchorOffset();
    else captureAnchor(null, { ignoreSelection: true });
    anchorRowsRef.current = telegramRows;
  };
  /**
   * After pause-buffer rows are in place: pay out gesture travel the fill stop
   * clamped away, let a held thumb pull the list on, and follow live again if
   * that is where the viewport ended up.
   */
  const settleBatch = () => {
    flushPinRef.current = false;
    payOwedScroll();
    if (sbDragRef.current) applyThumbDrag();
    syncFollowFromNewestVisibility();
    releaseStickySpacerIfFits();
  };
  useLayoutEffect(() => {
    const rows = telegramRows;
    const prev = prevRowsRef.current;
    const firstKey = rows.length > 0 ? anchorKey(rows[0]) : null;
    const lastKey = rows.length > 0 ? anchorKey(rows[rows.length - 1]) : null;
    // Flag-only ± re-renders keep the same ends/length; leave the pin armed
    // until the published row list actually reshapes (parent context expand).
    // Consuming early lets the later reshape jump the clicked row.
    const listChanged = firstKey !== prev.firstKey
      || lastKey !== prev.lastKey
      || rows.length !== prev.len;
    prevRowsRef.current = { firstKey, lastKey, len: rows.length };
    // One-shot: ± / filter asked to hold the viewport across this reshape.
    // Drop gesture-frozen / sticky short-list geometry so the settle pad can
    // close at the opposite end (context ± after opposite rubber would
    // otherwise keep the old pad open until the next unlock).
    const flushing = wasPausedRef.current && !isPaused;
    wasPausedRef.current = !!isPaused;
    const jumpingToLive = jumpToLiveRef.current;
    // The same holds without a click in the table (Focus panel, filter sets):
    // the selection changed when `displayKey` did. Rows that only arrived at
    // the live edge are traffic, as is a backlog being merged.
    const prevLiveKey = liveEdge === 'top' ? prev.firstKey : prev.lastKey;
    const farKeySame = liveEdge === 'top' ? lastKey === prev.lastKey : firstKey === prev.firstKey;
    const grown = rows.length - prev.len;
    const liveRowNow = grown < 0 ? undefined : rows[liveEdge === 'top' ? grown : rows.length - 1 - grown];
    const liveKeyNow = liveRowNow ? anchorKey(liveRowNow) : null;
    const onlyTraffic = farKeySame && liveKeyNow === prevLiveKey;
    const displayChanged = listChanged
      && displayKey !== displayKeyRef.current
      && !onlyTraffic
      && !flushing && !jumpingToLive && !flushPinRef.current && revealRef.current == null;
    const wantDisplayPin = listChanged && (displayPinPendingRef.current || displayChanged);
    let pinCands: PinCandidate[] | null = null;
    if (wantDisplayPin) {
      displayPinPendingRef.current = false;
      // Candidates from the view before this reshape; a clamp of scrollTop by
      // the shorter list is ours, not a scroll of the user.
      pinCands = pinCandidates();
      explicitPinKeyRef.current = null;
      adoptClampedScroll();
      setFrozenGeom(null);
      setStickyOppositeSpacerPx(0);
    }

    // A requested batch has landed when the backlog shrank since it was asked
    // for — also when none of its rows passes the filters.
    const reveal = revealRef.current;
    const revealLanded = reveal != null && (pausedCount < reveal.before || flushing);
    if (revealLanded) {
      revealRef.current = null;
      // One batch per frame: the next step of the run looks again then.
      if (feedingRef.current) scheduleFeed();
    }
    const pinArmed = !jumpingToLive && (flushing || flushPinRef.current || revealLanded);

    if (rows.length === 0) resetMatchStripeCache();
    if (isTimeSort && prev.len === 0 && rows.length > 0 && restoredRef.current) {
      // First rows after the list was emptied (buffer clear): the mount-time
      // restore does not run again, so scrollTop still sits at 0 — inside the
      // fill padding. Always leave that spacer; Clear → autopaused → Load
      // History is detached from follow but must still show the edge row.
      if (jumpToLiveRef.current || atEdgeRef.current) {
        jumpToLiveRef.current = false;
        atEdgeRef.current = true;
        detachedFromEdgeRef.current = false;
      }
      cancelRubberBand();
      scrollToEdge();
      return;
    }
    if (!isTimeSort || prev.len === 0 || rows.length === 0) {
      // Nothing to hold in place: a handed-over backlog is simply done.
      if (flushing || revealLanded || pausedCount === 0) flushPinRef.current = false;
      return;
    }

    // Filter / context reshape: hold the pin row. Placed once the scroll
    // geometry of the new list is live (see the settle effect below).
    if (pinCands) {
      displaySettleRef.current = pinCands;
      return;
    }

    const edgeKey = liveEdge === 'top' ? firstKey : lastKey;
    const prevEdgeKey = liveEdge === 'top' ? prev.firstKey : prev.lastKey;
    if (!prevEdgeKey || edgeKey === prevEdgeKey) {
      if (jumpingToLive) {
        // The backlog is already published (or there was none): land on the
        // edge and drop the arm. Otherwise wait for the merge.
        if (!isPaused || pausedCount === 0) {
          jumpToLiveRef.current = false;
          atEdgeRef.current = true;
          scrollToEdge();
        }
        return;
      }
      if (pinArmed && revealLanded) {
        // The batch landed but no row of it is visible (all filtered out):
        // nothing moved. The feed run asks for the next one, if any is left.
        atEdgeRef.current = false;
        settleBatch();
        return;
      }
      if (pinArmed) {
        // Intermediate unpause before rows merge — hold; keep the flush arm.
        pinFlushViewport();
        return;
      }
      return;
    }

    let added = -1;
    if (liveEdge === 'top') {
      for (let i = 0; i < rows.length; i++) if (anchorKey(rows[i]) === prevEdgeKey) { added = i; break; }
    } else {
      for (let i = rows.length - 1; i >= 0; i--) if (anchorKey(rows[i]) === prevEdgeKey) { added = rows.length - 1 - i; break; }
    }
    const dropped = added > 0 ? prev.len + added - rows.length : 0;

    if (added <= 0) {
      // The previous edge row is gone — the list was replaced or refiltered
      // (e.g. Time-Delta-Context switched off). Keep holding the anchor if its
      // row survived (#435); otherwise start over.
      const anchor = anchorRef.current;
      if (anchor && rows.some(r => anchorKey(r) === anchor.key)) {
        pinAnchor();
        return;
      }
      if (jumpingToLive) {
        jumpToLiveRef.current = false;
        scrollToEdge();
        return;
      }
      if (oppositeRubberBusy()) {
        return;
      }
      if (pinArmed) {
        pinFlushViewport();
        return;
      }
      anchorRef.current = null;
      reportAnchorKey(null);
      return;
    }

    if (jumpingToLive) {
      jumpToLiveRef.current = false;
      atEdgeRef.current = true;
      scrollToEdge();
      return;
    }

    // Opposite rubber always finishes — ahead of pause-flush pin/delta.
    if (oppositeRubberBusy()) {
      return;
    }

    if (pinArmed) {
      // Seamless merge: the inserted height only — never scrollToEdge. Follow
      // only if newest is fully visible afterwards (the user landed on the
      // live edge); a viewport inside the merged rows must not snap to it.
      compensateInsert(added, dropped);
      settleBatch();
      return;
    }

    // Live prepend: only show the new row. Leave spacer / rubber / scrollTop alone
    // while overscrolled or mid-animation (no scrollToEdge, pin, or cancel).
    if (rubberAnimRef.current || inFillRubberZone() || inOppositeRubberZone()) {
      return;
    }

    if (atEdgeRef.current) {
      scrollToEdge();
      return;
    }

    pinAnchor();
    // pausedCount: a batch may land without changing the row list (every row
    // of it filtered out) and still has to be settled.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [telegramRows, isPaused, pausedCount]);

  const totalSize = virtualizer.getTotalSize();
  useLayoutEffect(() => {
    // Do not fight rubber overscroll / animation when rows remeasure / prepend.
    if (rubberAnimRef.current || inFillRubberBand() || inOppositeRubberZone()) return;
    if (packActive() || displaySettleRef.current) return;
    pinAnchor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [totalSize]);

  // The opposite spacer sits above the rows when the live edge is at the
  // bottom: a change in its height (short-list pad, sticky release) shifts
  // every row, so hold the anchor across it.
  useLayoutEffect(() => {
    if (liveEdge !== 'bottom') return;
    if (rubberAnimRef.current || inFillRubberBand() || inOppositeRubberZone()) return;
    if (packActive() || displaySettleRef.current) return;
    pinAnchor();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oppositeSpacerPx]);

  // A pack pad was committed. Landed: scroll to the settled end, which puts
  // the pin row back where it was, and start easing the pad shut. Easing: the
  // scroll follows every step, so the row slides with the pad and nothing else
  // moves. Without a pad: the position a pin asked for once the pad is gone.
  useLayoutEffect(() => {
    if (packAnimPendingRef.current) {
      packAnimPendingRef.current = false;
      holdPackScroll();
      startPackAnim();
      return;
    }
    if (packHoldRef.current) {
      holdPackScroll();
      const left = packSideRef.current === 'fill' ? packFillPx : packOppPx;
      if (left <= 0) {
        packHoldRef.current = false;
        if (anchorRef.current) refreshAnchorOffset();
      }
      return;
    }
    const settled = packSettleScrollRef.current;
    if (settled == null) return;
    packSettleScrollRef.current = null;
    adoptClampedScroll();
    writeScrollTop(settled);
    if (anchorRef.current) refreshAnchorOffset();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [packFillPx, packOppPx]);

  // The telegram selection changed in this commit (or the one before, while
  // the scroll geometry was still frozen by a gesture): place the pin row.
  useLayoutEffect(() => {
    const candidates = displaySettleRef.current;
    if (!candidates) return;
    const geometryLive = frozenGeom == null && stickyOppositeSpacerPx === 0;
    if (!geometryLive && displaySettleTriesRef.current < 2) {
      displaySettleTriesRef.current++;
      return;
    }
    displaySettleTriesRef.current = 0;
    displaySettleRef.current = null;
    settleDisplayPin(candidates);
  });

  // Once the commit's scroll corrections above are through, the position is
  // final: count the newer telegrams from it and place the thumb. Every
  // render, since rows, sizes, spacer, filters and backlog all feed into it;
  // the count only re-renders when it actually changed.
  useLayoutEffect(() => {
    prevRowsPxRef.current = rowsBlockPx();
    syncNewerCount();
    displayKeyRef.current = displayKey;
    if (!displaySettleRef.current) snapshotView();
    // A pin row that was not drawn when it was placed: take its offset on screen now.
    if (anchorRedrawRef.current && !packActive()) {
      const key = anchorRef.current?.key;
      if (key == null || key !== anchorRedrawRef.current) anchorRedrawRef.current = null;
      else if (rowOffset(key) != null) {
        anchorRedrawRef.current = null;
        refreshAnchorOffset();
      }
    }
  });

  // Manual → auto pause while the fill spacer is on screen: the held spacer
  // becomes the slot for the oldest backlog telegram, which slides in next to
  // the edge row without moving it. The rest stays in the pause buffer and is
  // fed in line by line as the user keeps scrolling toward the live edge.
  const prevManualPauseRef = useRef(isManualPause);
  useLayoutEffect(() => {
    const wasManual = prevManualPauseRef.current;
    prevManualPauseRef.current = isManualPause;
    if (!wasManual || isManualPause) return;
    if (flushPinRef.current || revealRef.current || !isTimeSort) return;
    if (!inFillRubberZone() || !backlogFeedActive()) return;
    if (!oppositeRubberBusy()) cancelRubberBand();
    atEdgeRef.current = false;
    // Not a feed run: one row for the slot, the list stays at rest.
    requestReveal(rawBatchFor(1), false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isManualPause]);

  // Visible columns in order, and the matching CSS grid template.
  // The delta column is always shown when enabled, regardless of sort (#311) —
  // it's computed from the visible row order under any sort hierarchy.
  const visibleCols = useMemo(
    () => columnOrder
      .map(id => COLUMNS.find(c => c.id === id)!)
      .filter(c => !c.visibleKey || visibleColumns[c.visibleKey]),
    [visibleColumns, columnOrder],
  );

  // Divider double-click gestures (left column of the handle):
  // plain → fit that column; prefer stealing from the right, but always apply
  //         the full content width (table grows if neighbours hit minWidth so
  //         resize handles stay separately operable)
  // ctrl  → fit that column only; other widths unchanged
  // alt   → fit every visible column
  const handleAutoFitWidth = useCallback((e: React.MouseEvent, col: ColumnDef) => {
    e.preventDefault();
    e.stopPropagation();
    const root = tableRootRef.current;
    if (!root) return;
    const colIndex = visibleCols.findIndex(c => c.id === col.id);
    if (colIndex < 0) return;

    const addrIconCount = addrActionIconCount({
      hasRowFocus: onRowFocus != null,
      hasRowFocusFilter: onRowFocusFilter != null,
      hasQuickTarget: onQuickTarget != null,
    });
    const fitOne = (c: ColumnDef, index: number) => fitTelegramColumnWidthPx({
      root,
      colIndex: index,
      minWidth: c.minWidth,
      // Source/Target: always reserve the action-icon strip (and send on
      // Target) so auto-fit never locks the toggles behind a too-narrow column.
      addrActions: (c.id === 'source' || c.id === 'target')
        ? {
            iconCount: addrIconCount,
            withSend: c.id === 'target' && !!canSend,
          }
        : undefined,
    });

    if (e.altKey) {
      setColumnWidths(prev => {
        const next = { ...prev };
        visibleCols.forEach((c, i) => { next[c.id] = fitOne(c, i); });
        persistWidths(next);
        return next;
      });
      return;
    }

    const fitted = fitOne(col, colIndex);
    if (e.ctrlKey || e.metaKey) {
      setColumnWidths(prev => {
        const next = { ...prev, [col.id]: fitted };
        persistWidths(next);
        return next;
      });
      return;
    }

    setColumnWidths(prev => {
      const next = applyFitKeepTotalWidth({
        widths: prev,
        visibleCols,
        fitIndex: colIndex,
        fittedPx: fitted,
        widthFor: id => prev[id] ?? COLUMNS.find(c => c.id === id)?.defaultWidth ?? fitted,
      });
      persistWidths(next);
      return next;
    });
  }, [visibleCols, persistWidths, onRowFocus, onRowFocusFilter, onQuickTarget, canSend]);

  const sortKeysInConfig = useMemo(
    () => new Set(sortConfig.map(l => l.key)),
    [sortConfig],
  );
  const freezeBoundaryId = useMemo(
    () => resolveFreezeBoundaryColId({
      visibleColIds: visibleCols.map(c => c.id),
      fixColId: fixColumn,
      sortKeysInConfig,
      colSortKey: COL_SORT_KEY,
    }),
    [visibleCols, fixColumn, sortKeysInConfig],
  );
  const freezeLefts = useMemo(() => {
    const rootFs = typeof window !== 'undefined'
      ? parseFloat(getComputedStyle(document.documentElement).fontSize || '16')
      : 16;
    const railWidthPx = 1.25 * (Number.isFinite(rootFs) ? rootFs : 16);
    return freezeStickyLeftPx({
      visibleColIds: visibleCols.map(c => c.id),
      boundaryColId: freezeBoundaryId,
      widthFor: id => widthFor(id as ColId),
      railWidthPx,
    });
  }, [visibleCols, freezeBoundaryId, widthFor]);
  const freezeHSnapOffsets = useMemo(
    () => freezeHorizontalSnapOffsetsPx({
      visibleColIds: visibleCols.map(c => c.id),
      boundaryColId: freezeBoundaryId,
      widthFor: id => widthFor(id as ColId),
    }),
    [visibleCols, freezeBoundaryId, widthFor],
  );
  const freezeHSnapOffsetsRef = useRef(freezeHSnapOffsets);
  freezeHSnapOffsetsRef.current = freezeHSnapOffsets;
  freezeEdgePxRef.current = freezeLefts.edgeWidthPx;
  const hSnappingRef = useRef(false);
  const applyHMagnetSnap = useCallback(() => {
    // Never fight an active h-bar drag — writing scrollLeft mid-drag flickers the thumb.
    if (hSnappingRef.current || hBarDraggingRef.current) return;
    const el = parentRef.current;
    if (!el) return;
    // Preferred sheet fits the viewport → no freeze-edge magnet (and no
    // last-column alone snap). Do not trust scrollWidth alone; snapFloor can
    // inflate it and keep the magnet alive without real overflow.
    if (preferredSheetFitsRef.current) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    if (maxScroll < 1) return;
    // Soft magnet (wheel / scrollend / H-thumb pointerup / track jump).
    const next = magnetSnapScrollLeft(el.scrollLeft, freezeHSnapOffsetsRef.current, {
      maxScroll,
      magnetPx: H_SNAP_MAGNET_PX,
    });
    if (Math.abs(next - el.scrollLeft) < 0.5) return;
    hSnappingRef.current = true;
    el.scrollLeft = next;
    syncHScrollRef.current(next, el);
    syncHOverlayScrollbarRef.current();
    // Hold through the sync cascade (parent ↔ chrome scroll events).
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        hSnappingRef.current = false;
      });
    });
  }, []);
  applyHMagnetSnapRef.current = applyHMagnetSnap;
  const freezeChromeSticky = useCallback((colId: ColId, wash: string): React.CSSProperties | undefined => {
    const left = freezeLefts.leftPxByColId[colId];
    if (left == null) return undefined;
    return {
      position: 'sticky',
      left,
      zIndex: FREEZE_COL_Z,
      background: opaqueFreezeBackground(wash),
    };
  }, [freezeLefts]);
  const freezeRailSticky = useCallback((wash?: string | null): React.CSSProperties => ({
    position: 'sticky',
    left: freezeLefts.railLeftPx,
    zIndex: FREEZE_RAIL_Z,
    background: opaqueFreezeBackground(wash),
  }), [freezeLefts]);

  // Scrollport width — last column floor needs the room past the freeze edge.
  const [hViewportPx, setHViewportPx] = useState(0);
  // Preferred column sum only — never include last-col snapFloor here.
  // Feeding the floored width into minWidth / centerIdeal shrinks the viewport,
  // false-triggers overflow, and locks in a phantom H-scrollbar + last-col magnet.
  const preferredColsPx = useMemo(
    () => visibleCols.reduce((sum, c) => sum + widthFor(c.id), 0),
    [visibleCols, widthFor],
  );
  const lastColLayout = useMemo(() => {
    if (visibleCols.length === 0) return { trackPx: 0, mode: 'flex' as const };
    const last = visibleCols[visibleCols.length - 1]!;
    let leadingCols = 0;
    for (let i = 0; i < visibleCols.length - 1; i++) {
      leadingCols += widthFor(visibleCols[i]!.id);
    }
    return resolveLastColumnTrack({
      preferredWidth: widthFor(last.id),
      minWidth: last.minWidth,
      viewportWidthPx: hViewportPx,
      freezeEdgeWidthPx: freezeLefts.edgeWidthPx,
      leadingWidthPx: freezeLefts.railWidthPx + leadingCols,
    });
  }, [visibleCols, widthFor, hViewportPx, freezeLefts.edgeWidthPx, freezeLefts.railWidthPx]);
  const lastColTrackPx = lastColLayout.trackPx;
  // Sheet fits (preferred last column has room) → no H-bar, no freeze-edge
  // magnet. Otherwise keep preferred width and show a real H-scrollbar — never
  // shrink the last column under preferred (that clipped VALUE hex with no bar).
  const preferredSheetFits = lastColLayout.mode !== 'overflow';
  const preferredSheetFitsRef = useRef(preferredSheetFits);
  preferredSheetFitsRef.current = preferredSheetFits;
  const colTrackPx = useCallback(
    (c: ColumnDef, index: number) => (
      index === visibleCols.length - 1 ? lastColTrackPx : widthFor(c.id)
    ),
    [visibleCols.length, lastColTrackPx, widthFor],
  );
  const colWidthPxById = useMemo(() => {
    const out: Partial<Record<ColId, number>> = {};
    visibleCols.forEach((c, i) => {
      out[c.id] = colTrackPx(c, i);
    });
    return out;
  }, [visibleCols, colTrackPx]);

  // When the sheet fits, last track is minmax(preferred, 1fr) so slack is
  // absorbed in-flow — a viewport-sized px floor caused phantom H-scroll.
  // Snap floor (lastCol > preferred) keeps a fixed px track only under overflow.
  const gridTemplate = useMemo(
    () => visibleCols
      .map((c, i) => {
        if (i !== visibleCols.length - 1) return `${widthFor(c.id)}px`;
        const preferred = widthFor(c.id);
        // Overflow / alone-snap: fixed track. Flex grows with 1fr and must not
        // invent a px floor (that phantom-scrolls).
        if (lastColLayout.mode === 'flex') return `minmax(${preferred}px, 1fr)`;
        return `${lastColTrackPx}px`;
      })
      .join(' '),
    [visibleCols, widthFor, lastColTrackPx, lastColLayout.mode],
  );
  // Painted width: last column may grow via alone-snap under overflow.
  // preferredColsPx stays the layout ideal (never shrink below preferred).
  const paintedColsPx = useMemo(() => {
    if (visibleCols.length === 0) return 0;
    const last = visibleCols[visibleCols.length - 1]!;
    return preferredColsPx - widthFor(last.id) + lastColTrackPx;
  }, [visibleCols, preferredColsPx, widthFor, lastColTrackPx]);
  // Overlay scrollbars / overview float over content — no gutter in size math.
  const sheetMinWidth = `calc(${RAIL_WIDTH} + ${paintedColsPx}px)`;
  const bodyMinWidth = `calc(${RAIL_WIDTH} + ${paintedColsPx}px)`;
  // Ideal center width for the monitor row layout (column px widths stay put).
  useLayoutEffect(() => {
    if (!onSheetMinWidthChange) return;
    const rootFs = typeof window !== 'undefined'
      ? parseFloat(getComputedStyle(document.documentElement).fontSize || '16')
      : 16;
    const railPx = 1.25 * (Number.isFinite(rootFs) ? rootFs : 16);
    onSheetMinWidthChange(Math.ceil(railPx + preferredColsPx));
  }, [preferredColsPx, onSheetMinWidthChange]);
  const [hOverflow, setHOverflow] = useState(false);
  syncHScrollRef.current = (left, source) => {
    const nodes = [parentRef.current, colHRef.current, infoHRef.current, qfHRef.current];
    for (const node of nodes) {
      if (!node || node === source) continue;
      if (node.scrollLeft !== left) node.scrollLeft = left;
    }
  };
  useLayoutEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const measure = () => {
      const cw = el.clientWidth;
      setHViewportPx(prev => (prev === cw ? prev : cw));
      // Flex mode means the preferred sheet fits. A snapFloor track can still
      // inflate scrollWidth for a frame — don't keep the bar then. Ignore
      // rem/rounding noise under SHEET_FIT_SLACK_PX so a phantom H-bar does
      // not appear when every column is already reachable.
      const fits = preferredSheetFitsRef.current;
      const overflow = !fits && el.scrollWidth > cw + SHEET_FIT_SLACK_PX;
      setHOverflow(prev => (prev === overflow ? prev : overflow));
      if (fits && el.scrollLeft !== 0) {
        el.scrollLeft = 0;
        syncHScrollRef.current(0, el);
      }
      syncHOverlayScrollbarRef.current();
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [sheetMinWidth, lastColTrackPx, preferredSheetFits, freezeLefts.edgeWidthPx]);

  // Soft magnetic horizontal snap after a scroll gesture ends (wheel /
  // trackpad / programmatic). H-bar thumb/track gestures suppress magnet
  // while active and keep the user-chosen scrollLeft on release.
  useEffect(() => {
    const el = parentRef.current;
    if (!el) return;
    const supportsScrollEnd = 'onscrollend' in window;
    let debounce = 0;
    const onEnd = () => applyHMagnetSnap();
    const onScrollIdle = () => {
      if (hBarDraggingRef.current || hSnappingRef.current) return;
      window.clearTimeout(debounce);
      debounce = window.setTimeout(onEnd, 140);
    };
    // Only the main port — syncing to the h-bar must not re-enter snap.
    if (supportsScrollEnd) el.addEventListener('scrollend', onEnd);
    else el.addEventListener('scroll', onScrollIdle);
    return () => {
      window.clearTimeout(debounce);
      if (supportsScrollEnd) el.removeEventListener('scrollend', onEnd);
      else el.removeEventListener('scroll', onScrollIdle);
    };
  }, [applyHMagnetSnap, hOverflow]);

  // Which values are selected in each column's filter (the quick-filter
  // button of a row is lit for them). Sets, so a row asks once instead of
  // searching the selection lists. Prefer the dedicated icon filter set
  // (Telegram List) when the parent provides it.
  // Paint overlays flip the icon in the click frame. The parent setter runs
  // in a transition, and the overlay drops once those props catch up.
  const iconFilterSource = filterIconFilters ?? activeFilters;
  const [paintFilters, setPaintFilters] = useState<ActiveFilters | null>(null);
  const [paintFocusSources, setPaintFocusSources] = useState<readonly string[] | null>(null);
  const [paintFocusTargets, setPaintFocusTargets] = useState<readonly string[] | null>(null);
  const [paintFocusFilterSources, setPaintFocusFilterSources] = useState<readonly string[] | null>(null);
  const [paintFocusFilterTargets, setPaintFocusFilterTargets] = useState<readonly string[] | null>(null);
  const [paintVisualizedSources, setPaintVisualizedSources] = useState<readonly string[] | null>(null);
  const [paintVisualizedTargets, setPaintVisualizedTargets] = useState<readonly string[] | null>(null);
  const [paintTargetSources, setPaintTargetSources] = useState<readonly string[] | null>(null);
  const [paintTargetTargets, setPaintTargetTargets] = useState<readonly string[] | null>(null);
  const shownFilters = paintFilters ?? iconFilterSource;
  const shownFocusSources = paintFocusSources ?? focusedSources ?? EMPTY_ROW_KEYS;
  const shownFocusTargets = paintFocusTargets ?? focusedTargets ?? EMPTY_ROW_KEYS;
  const shownFocusFilterSources = paintFocusFilterSources ?? focusSourceAddresses ?? EMPTY_ROW_KEYS;
  const shownFocusFilterTargets = paintFocusFilterTargets ?? focusTargetAddresses ?? EMPTY_ROW_KEYS;
  const shownVisualizedSources = paintVisualizedSources ?? visualizedSources ?? EMPTY_ROW_KEYS;
  const shownVisualizedTargets = paintVisualizedTargets ?? visualizedTargets ?? EMPTY_ROW_KEYS;
  const shownTargetSources = paintTargetSources ?? targetSources ?? EMPTY_ROW_KEYS;
  const shownTargetTargets = paintTargetTargets ?? targetTargets ?? EMPTY_ROW_KEYS;
  const filterPaintRef = useRef(shownFilters);
  const focusSourceRef = useRef(shownFocusSources);
  const focusTargetRef = useRef(shownFocusTargets);
  const focusFilterSourceRef = useRef(shownFocusFilterSources);
  const focusFilterTargetRef = useRef(shownFocusFilterTargets);
  const visualizedSourceRef = useRef(shownVisualizedSources);
  const visualizedTargetRef = useRef(shownVisualizedTargets);
  const targetSourceRef = useRef(shownTargetSources);
  const targetTargetRef = useRef(shownTargetTargets);
  filterPaintRef.current = shownFilters;
  focusSourceRef.current = shownFocusSources;
  focusTargetRef.current = shownFocusTargets;
  focusFilterSourceRef.current = shownFocusFilterSources;
  focusFilterTargetRef.current = shownFocusFilterTargets;
  visualizedSourceRef.current = shownVisualizedSources;
  visualizedTargetRef.current = shownVisualizedTargets;
  targetSourceRef.current = shownTargetSources;
  targetTargetRef.current = shownTargetTargets;
  useEffect(() => {
    if (!paintFilters) return;
    const src = filterIconFilters ?? activeFilters;
    if (
      sameMembers(paintFilters.sources, src.sources)
      && sameMembers(paintFilters.targets, src.targets)
      && sameMembers(paintFilters.types, src.types)
      && sameMembers(paintFilters.dpts, src.dpts)
    ) setPaintFilters(null);
  }, [paintFilters, filterIconFilters, activeFilters]);
  useEffect(() => {
    if (paintFocusSources && sameMembers(paintFocusSources, focusedSources ?? [])) setPaintFocusSources(null);
  }, [paintFocusSources, focusedSources]);
  useEffect(() => {
    if (paintFocusTargets && sameMembers(paintFocusTargets, focusedTargets ?? [])) setPaintFocusTargets(null);
  }, [paintFocusTargets, focusedTargets]);
  useEffect(() => {
    if (paintFocusFilterSources && sameMembers(paintFocusFilterSources, focusSourceAddresses ?? [])) setPaintFocusFilterSources(null);
  }, [paintFocusFilterSources, focusSourceAddresses]);
  useEffect(() => {
    if (paintFocusFilterTargets && sameMembers(paintFocusFilterTargets, focusTargetAddresses ?? [])) setPaintFocusFilterTargets(null);
  }, [paintFocusFilterTargets, focusTargetAddresses]);
  useEffect(() => {
    if (paintVisualizedSources && sameMembers(paintVisualizedSources, visualizedSources ?? [])) setPaintVisualizedSources(null);
  }, [paintVisualizedSources, visualizedSources]);
  useEffect(() => {
    if (paintVisualizedTargets && sameMembers(paintVisualizedTargets, visualizedTargets ?? [])) setPaintVisualizedTargets(null);
  }, [paintVisualizedTargets, visualizedTargets]);
  useEffect(() => {
    if (paintTargetSources && sameMembers(paintTargetSources, targetSources ?? [])) setPaintTargetSources(null);
  }, [paintTargetSources, targetSources]);
  useEffect(() => {
    if (paintTargetTargets && sameMembers(paintTargetTargets, targetTargets ?? [])) setPaintTargetTargets(null);
  }, [paintTargetTargets, targetTargets]);
  const filterSets = useMemo(() => ({
    sources: new Set(shownFilters.sources),
    targets: new Set(shownFilters.targets),
    types: new Set(shownFilters.types),
    dpts: new Set(shownFilters.dpts),
  }), [shownFilters]);
  const focusedSourceSet = useMemo(() => new Set(shownFocusSources), [shownFocusSources]);
  const focusedTargetSet = useMemo(() => new Set(shownFocusTargets), [shownFocusTargets]);
  const focusFilterSourceSet = useMemo(() => new Set(shownFocusFilterSources), [shownFocusFilterSources]);
  const focusFilterTargetSet = useMemo(() => new Set(shownFocusFilterTargets), [shownFocusFilterTargets]);
  const visualizedSourceSet = useMemo(() => new Set(shownVisualizedSources), [shownVisualizedSources]);
  const visualizedTargetSet = useMemo(() => new Set(shownVisualizedTargets), [shownVisualizedTargets]);
  const targetSourceSet = useMemo(() => new Set(shownTargetSources), [shownTargetSources]);
  const targetTargetSet = useMemo(() => new Set(shownTargetTargets), [shownTargetTargets]);

  // Row cells are memoized, so what they call must keep its identity while the
  // handlers behind it change with every render. `rowActions` is one object
  // for the table's lifetime; each entry forwards to this render's handler.
  const rowHandlersRef = useRef<RowActions | null>(null);
  const mouseKeysRef = useRef<readonly string[]>([]);
  mouseKeysRef.current = mouseKeysList;
  const rowsByAnchorRef = useRef(new Map<string, TelegramRow>());
  // Built when the rows change, not on a selection click. A click re-renders
  // the table; walking the whole buffer there delayed the wash.
  const rowsByAnchor = useMemo(() => {
    const map = new Map<string, TelegramRow>();
    for (const row of telegramRows) map.set(anchorKey(row), row);
    return map;
  }, [telegramRows]);
  rowsByAnchorRef.current = rowsByAnchor;
  useLayoutEffect(() => {
    rowHandlersRef.current = {
      contextSideClick: handleContextSideClick,
      selectedKeys: () => mouseKeysRef.current,
      rowValue: (key, field) => {
        const row = rowsByAnchorRef.current.get(key);
        if (!row) return null;
        if (field === 'source') return row.source_address;
        if (field === 'target') return row.target_address;
        if (field === 'type') return row.simplified_type || row.telegram_type || null;
        const main = row.dpt_main;
        if (main == null) return null;
        return dptKey(main, row.dpt_sub);
      },
      quickFilter: (key, value, gesture) => {
        if (gesture.kind === 'toggle') {
          const current = filterPaintRef.current;
          setPaintFilters({
            ...current,
            [key]: nextFilterCategory(current[key], value, gesture.exclusive),
          } as ActiveFilters);
        }
        startTransition(() => onQuickFilter(key, value, gesture));
      },
      quickTarget: (address, mode, gesture) => {
        if (onQuickTarget) {
          const next = gesture.kind === 'navigate'
            ? (mode === 'pa' ? targetSourceRef.current : targetTargetRef.current)
            : nextAddressList(mode === 'pa' ? targetSourceRef.current : targetTargetRef.current, address, gesture);
          if (next) {
            if (mode === 'pa') setPaintTargetSources(next);
            else setPaintTargetTargets(next);
          }
        }
        startTransition(() => onQuickTarget?.(address, mode, gesture));
      },
      quickVisualize: (address, mode, gesture) => {
        const next = nextAddressList(
          mode === 'pa' ? visualizedSourceRef.current : visualizedTargetRef.current,
          address,
          gesture,
        );
        if (next) {
          if (mode === 'pa') setPaintVisualizedSources(next);
          else setPaintVisualizedTargets(next);
        }
        startTransition(() => onQuickVisualize(address, mode, gesture));
      },
      rowFocus: (address, mode, gesture) => {
        const next = nextAddressList(
          mode === 'pa' ? focusSourceRef.current : focusTargetRef.current,
          address,
          gesture,
        );
        if (next) {
          if (mode === 'pa') setPaintFocusSources(next);
          else setPaintFocusTargets(next);
        }
        startTransition(() => onRowFocus?.(address, mode, gesture));
      },
      rowFocusFilter: (address, mode, gesture) => {
        const next = nextAddressList(
          mode === 'pa' ? focusFilterSourceRef.current : focusFilterTargetRef.current,
          address,
          gesture,
        );
        if (next) {
          if (mode === 'pa') setPaintFocusFilterSources(next);
          else setPaintFocusFilterTargets(next);
        }
        startTransition(() => onRowFocusFilter?.(address, mode, gesture));
      },
      // A Read's Response is looked up in the full buffer (incl. the pause
      // backlog) on click, so a Response off screen stays reachable.
      jumpToResponse: read => {
        const followed = matchingResponse(read, jumpRows);
        if (followed) onGotoTelegram?.(followed);
      },
      gotoTelegram: telegram => onGotoTelegram?.(telegram),
      altSend: () => onAltSend?.(),
      ctrlSend: info => onCtrlSend?.(info),
      scheduleCommit: draft => onScheduleCommit?.(draft),
      writeWithSchedule: (draft, payload, opts) => onWriteWithSchedule?.(draft, payload, opts),
      readWithSchedule: draft => onReadWithSchedule?.(draft),
      cancelLinked: rowId => onCancelLinked?.(rowId),
      clearLinked: rowId => onClearLinked?.(rowId),
    };
  });
  const [rowActions] = useState<RowActions>(() => {
    const now = () => rowHandlersRef.current!;
    return {
      contextSideClick: (e, key, side) => now().contextSideClick(e, key, side),
      selectedKeys: () => now().selectedKeys(),
      rowValue: (key, field) => now().rowValue(key, field),
      quickFilter: (key, value, gesture) => now().quickFilter(key, value, gesture),
      quickTarget: (address, mode, gesture) => now().quickTarget(address, mode, gesture),
      quickVisualize: (address, mode, gesture) => now().quickVisualize(address, mode, gesture),
      rowFocus: (address, mode, gesture) => now().rowFocus(address, mode, gesture),
      rowFocusFilter: (address, mode, gesture) => now().rowFocusFilter(address, mode, gesture),
      jumpToResponse: read => now().jumpToResponse(read),
      gotoTelegram: telegram => now().gotoTelegram(telegram),
      altSend: () => now().altSend(),
      ctrlSend: info => now().ctrlSend(info),
      scheduleCommit: draft => now().scheduleCommit(draft),
      writeWithSchedule: (draft, payload, opts) => now().writeWithSchedule(draft, payload, opts),
      readWithSchedule: draft => now().readWithSchedule(draft),
      cancelLinked: rowId => now().cancelLinked(rowId),
      clearLinked: rowId => now().clearLinked(rowId),
    };
  });

  // Multi-level sort indicator (#311): the chevron shows this column's own
  // direction; a small numbered badge additionally marks its position in the
  // hierarchy once more than one level is active (ctrl/cmd-click adds levels).
  const renderSortArrow = (key: SortKey) => {
    const idx = sortConfig.findIndex(l => l.key === key);
    if (idx === -1) return null;
    const icon = sortConfig[idx].direction === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />;
    if (sortConfig.length <= 1) return icon;
    return (
      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.15rem' }}>
        {icon}
        <span
          title={`Sort level ${idx + 1} of ${sortConfig.length}`}
          style={{
            fontSize: '0.6rem', fontWeight: 700, minWidth: '1rem', textAlign: 'center',
            padding: '0 0.2rem', borderRadius: '3px', background: 'var(--bg-tag)', color: 'var(--text-dim)',
          }}
        >
          {idx + 1}
        </span>
      </span>
    );
  };

  // QI fields: light frame only — bar background stays unchanged.
  // flexShrink: 0 so a tight chrome height cannot compress the frames and
  // clip "Write: 48" / "1 DPT" when filter power toggles the status seam.
  const infoLineStyle: React.CSSProperties = {
    display: 'inline-flex', alignItems: 'center', gap: '0.35rem',
    width: '100%', minWidth: 0, flexShrink: 0, boxSizing: 'border-box',
    border: '1px solid var(--border-subtle)',
    borderRadius: '4px',
    padding: '0.15rem 0.45rem',
    fontSize: '0.72rem', color: 'var(--text-dim)',
    overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
    fontVariantNumeric: 'tabular-nums',
  };
  const infoColStyle = (colId: ColId): React.CSSProperties => ({
    padding: `0.35rem var(--tt-cell-pad-x, 0px)`,
    display: 'flex',
    flexDirection: 'column',
    justifyContent: 'center',
    gap: '0.15rem',
    minWidth: 0,
    height: '100%',
    boxSizing: 'border-box',
    position: 'relative',
    ...freezeChromeSticky(colId, 'var(--bg-tag)'),
  });
  // Empty slot keeps the same frame as a filled field.
  const infoBlank = <span style={infoLineStyle} aria-hidden>&nbsp;</span>;
  const projectSourceCount = projectLoaded ? (projectSources?.length ?? 0) : null;
  const projectTargetCount = projectLoaded ? (projectTargets?.length ?? 0) : null;

  return (
    <div
      ref={tableRootRef}
      className="list-focus"
      data-telegram-table
      data-tt-col-sep={columnSeparators ? '' : undefined}
      data-tt-content-pad={contentPadding ? '' : undefined}
      tabIndex={-1}
      onMouseDownCapture={e => {
        // Primary-button press anywhere in the TT (chrome, rows, empty list):
        // auto-pause while following — same idea as TimeBrush right-handle mousedown.
        if (e.button !== 0) return;
        pauseLiveFollowAtEdge();
        const t = e.target;
        if (!(t instanceof Element)) return;
        // Editable fields keep caret focus; everything else claims TT focus so
        // Ctrl+A selects telegrams rather than the page.
        if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (t.closest('button, a, [href], [tabindex]:not([tabindex="-1"])')) return;
        if (e.shiftKey) e.preventDefault();
        tableRootRef.current?.focus({ preventScroll: true });
      }}
      style={{
        position: 'relative',
        flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden',
        userSelect: 'none',
        ['--tt-cell-pad-x' as string]: contentPadding ? `${CONTENT_PAD_X_REM}rem` : '0px',
      }}
    >
      <SendToGaHost
        latestTelegram={latestTelegram}
        onGotoTelegram={onGotoTelegram}
        captureListScroll={captureListScroll}
        restoreListScroll={restoreListScroll}
        linkedStatus={linkedStatus}
        gaJobStatuses={gaJobStatuses}
        onScheduleCommit={onScheduleCommit}
        onWriteWithSchedule={onWriteWithSchedule}
        onReadWithSchedule={onReadWithSchedule}
        onCancelLinked={onCancelLinked}
        onClearLinked={onClearLinked}
        onAltSend={onAltSend}
        onCtrlSend={onCtrlSend}
      >
            <div
        ref={chromeRef}
        data-tt-chrome=""
        style={{
          position: 'relative',
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
        }}
      >
      {(headerLeading != null || headerCenter != null || headerTrailing != null) && (
        <div
          data-tt-header=""
          style={{
            display: 'flex',
            // nowrap: wrapping gives the ear strip a full-width row so pack
            // never sees a tight clientWidth and chevron mode never engages.
            flexWrap: 'nowrap',
            alignItems: 'center',
            justifyContent: headerCenter != null ? 'center' : 'space-between',
            gap: '0.5rem',
            height: PANE_HEADER_H,
            // Flush left/right — leading content lines up with the icon rail below.
            padding: 0,
            flexShrink: 0,
            minWidth: 0,
            width: '100%',
            maxWidth: '100%',
            boxSizing: 'border-box',
            // --tt-header-rule becomes transparent when panel ears are present so
            // the active ear can cover the seam (see App.tsx ear CSS).
            borderBottom: '1px solid var(--tt-header-rule, var(--border-color))',
          }}
        >
          {/* Same width as the column-header icon rail so Filter chrome stacks on it. */}
          <div
            data-tt-header-leading=""
            style={{
              flex: headerCenter != null || headerTrailing != null ? '1 1 0' : '0 0 auto',
              // Allow shrink so MonitorEars can overflow extras into the chevron.
              // Center floor / pack logic own the minimum; min-content would block it.
              // No overflow:hidden — clips the active ear's seam bridge into the panel.
              minWidth: 0,
              alignSelf: 'stretch',
              display: 'flex',
              alignItems: 'flex-end',
              justifyContent: 'flex-start',
              gap: '0.5rem',
              paddingLeft: headerCenter != null ? '0.75rem' : 0,
              boxSizing: 'border-box',
            }}
          >
            {headerLeading}
          </div>
          {headerCenter != null && (
            <div
              data-tt-header-center=""
              style={{
                flex: '0 1 auto',
                minWidth: 0,
                maxWidth: '100%',
                display: 'flex',
                justifyContent: 'center',
                flexWrap: 'wrap',
              }}
            >
              {headerCenter}
            </div>
          )}
          {(headerCenter != null || headerTrailing != null) && (
            <div
              data-tt-header-trailing=""
              style={{
                // Hug the action buttons — leftover width goes to leading/ears
                // so the strip fills before switching to chevron overflow.
                flex: '0 0 auto',
                flexShrink: 0,
                minWidth: headerTrailing != null ? 'min-content' : 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: '0.5rem',
                boxSizing: 'border-box',
              }}
            >
              {headerTrailing}
            </div>
          )}
        </div>
      )}
      {/* Quick info bar (#311): same column grid as the quick filter — two plain
          lines per column (time edges, Δt + rates, buffer/project/filter counts). */}
      {infoShown && infoMetrics && (
        <div {...infoFold.outer} data-info-bar=""><div {...infoFold.inner}>
        <div style={{ position: 'relative', minWidth: 0, backdropFilter: 'var(--glass-blur)' }}>
        <div
          ref={infoHRef}
          onWheel={e => {
            if (e.deltaX === 0 || !parentRef.current) return;
            parentRef.current.scrollLeft += e.deltaX;
          }}
          style={{ overflow: 'hidden', minWidth: 0 }}
        >
        <div
          data-tt-h-wide=""
          style={{
            // Same surface as the column header below.
            // Size to content; minHeight keeps two framed QI lines from being
            // clipped if a sibling chrome change briefly tightens the fold.
            // Glass stays on the non-scrolling wrapper — backdrop-filter on this
            // sheet would break position:sticky freeze columns.
            display: 'flex', borderBottom: '1px solid var(--border-color)', background: 'var(--bg-tag)',
            flexShrink: 0, boxSizing: 'border-box',
            width: '100%', minWidth: sheetMinWidth,
            minHeight: TABLE_BAR_H,
          }}
        >
          <div style={{
            width: RAIL_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column',
            ...freezeRailSticky('var(--bg-tag)'),
          }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'flex-start', justifyContent: 'center' }}>
              <button
                className="quick-filter-bar-toggle open"
                onClick={toggleInfoOpen}
                title="Hide info bar"
              >
                <ChevronDown size={13} />
              </button>
            </div>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }} />
          </div>
          <div
            data-tt-col-grid=""
            style={{
              flex: 1,
              minWidth: 0,
              display: 'grid',
              gridTemplateColumns: gridTemplate,
            }}
          >
          {visibleCols.map(c => {
            if (c.id === 'time') {
              const timeEdge = (which: 'oldest' | 'newest', t: Telegram | null, key: string | null) => (
                t != null && key ? (
                  <span style={infoLineStyle}>
                    <TelegramWhenJump
                      timestamp={t.timestamp}
                      onJump={() => gotoInfoKey(key)}
                      jumpLabel={`Jump to ${which} telegram in the current view`}
                    />
                  </span>
                ) : infoBlank
              );
              return (
                <div key={c.id} style={infoColStyle(c.id)}>
                  {timeEdge('oldest', infoMetrics.oldest, infoMetrics.oldestKey)}
                  {timeEdge('newest', infoMetrics.newest, infoMetrics.newestKey)}
                </div>
              );
            }
            if (c.id === 'delta') {
              const peak = infoMetrics.peakMinute;
              const trough = infoMetrics.troughMinute;
              const rateSpan = rateMode === 's'
                ? 'per second'
                : rateMode === 'h'
                  ? 'within one hour'
                  : 'within one minute';
              // One figure per row: the rate, or — in the Δt facet — the extreme gap in the row's own clock.
              const facet = (
                which: 'low' | 'high',
                rate: InfoRate | null,
                rateTitle: string,
              ): { value: number; key: string; title: string; label?: string } | null => {
                if (rateMode === 'dt') {
                  const ms = which === 'low' ? infoMetrics.minDeltaMs : infoMetrics.maxDeltaMs;
                  const key = which === 'low' ? infoMetrics.minDeltaKey : infoMetrics.maxDeltaKey;
                  const rowLabel = which === 'low' ? infoMetrics.minDeltaStr : infoMetrics.maxDeltaStr;
                  if (!key || (ms == null && !rowLabel)) return null;
                  return {
                    value: ms ?? 0,
                    key,
                    label: rowLabel != null ? toDeltaFacetLabel(rowLabel) : (ms != null ? formatDeltaFacet(ms) : undefined),
                    title: which === 'low'
                      ? 'Lowest Δt in the current view — jump to it'
                      : 'Highest Δt in the current view — jump to it',
                  };
                }
                if (!rate) return null;
                return { value: rateDisplayValue(rate.count, rateMode), key: rate.key, title: rateTitle };
              };
              const infoGoto = (title: string, key: string) => (
                <button
                  type="button"
                  className="quick-filter-bar-toggle"
                  title={title}
                  aria-label={title}
                  onClick={e => {
                    e.stopPropagation();
                    gotoInfoKey(key);
                  }}
                  style={{ flexShrink: 0, margin: 0 }}
                >
                  <Clock size={13} />
                </button>
              );
              // One framed field per row, one figure: rate or Δt, then its goto.
              const deltaRow = (
                which: 'low' | 'high',
                rate: InfoRate | null,
                rateTitle: string,
              ) => {
                const figure = facet(which, rate, rateTitle);
                return (
                  <span style={{ ...infoLineStyle, gap: '0.2rem' }}>
                    {figure ? (
                      <RateReadout
                        value={figure.value}
                        mode={rateMode}
                        onCycle={cycleRateMode}
                        label={figure.label}
                        style={{ color: 'inherit', fontWeight: 400 }}
                      />
                    ) : null}
                    {figure ? infoGoto(figure.title, figure.key) : null}
                    {!figure ? <span aria-hidden>&nbsp;</span> : null}
                  </span>
                );
              };
              return (
                <div key={c.id} style={infoColStyle(c.id)}>
                  {deltaRow(
                    'low',
                    peak,
                    `Most telegrams ${rateSpan} in the current view — jump to the start of that burst`,
                  )}
                  {deltaRow(
                    'high',
                    trough,
                    `Fewest telegrams ${rateSpan} in the current view — jump to the start of that window`,
                  )}
                </div>
              );
            }
            if (c.id === 'source' || c.id === 'target') {
              const isSource = c.id === 'source';
              const bufferCount = isSource
                ? (bufferInfo?.sourceCount ?? 0)
                : (bufferInfo?.targetCount ?? 0);
              const projectCount = isSource ? projectSourceCount : projectTargetCount;
              const filteredCount = isSource ? infoMetrics.sourceCount : infoMetrics.targetCount;
              const kind = (n: number) => (
                isSource
                  ? (n === 1 ? 'source' : 'sources')
                  : (n === 1 ? 'group address' : 'group addresses')
              );
              const topLabel = projectCount != null
                ? `${bufferCount} / ${projectCount}`
                : String(bufferCount);
              const topTitle = projectCount != null
                ? `${bufferCount} ${kind(bufferCount)} in the buffer / ${projectCount} ${kind(projectCount)} in the loaded project`
                : `${bufferCount} ${kind(bufferCount)} in the buffer`;
              const filteredTitle = `${filteredCount} ${kind(filteredCount)} after SP/QF filters`;
              return (
                <div key={c.id} style={infoColStyle(c.id)}>
                  <span style={infoLineStyle} title={topTitle}>{topLabel}</span>
                  <span style={infoLineStyle} title={filteredTitle}>
                    {filteredCount}
                  </span>
                </div>
              );
            }
            if (c.id === 'type') {
              const types = infoMetrics.typeCounts;
              const allTitle = types.map(([t, n]) => `${t}: ${n}`).join(', ') || undefined;
              const top = types[0];
              const bottom = types[1];
              return (
                <div key={c.id} style={infoColStyle(c.id)}>
                  {top
                    ? <span style={infoLineStyle} title={allTitle}>{top[0]}: {top[1]}</span>
                    : <span style={infoLineStyle}>0 types</span>}
                  {bottom
                    ? (
                      <span style={infoLineStyle} title={allTitle}>
                        {bottom[0]}: {bottom[1]}{types.length > 2 ? ` +${types.length - 2}` : ''}
                      </span>
                    )
                    : infoBlank}
                </div>
              );
            }
            if (c.id === 'dpt') {
              return (
                <div key={c.id} style={infoColStyle(c.id)}>
                  <span style={infoLineStyle}>{infoMetrics.dptCount} DPT{infoMetrics.dptCount !== 1 ? 's' : ''}</span>
                  {infoBlank}
                </div>
              );
            }
            return (
              <div key={c.id} style={infoColStyle(c.id)}>
                <span
                  style={infoLineStyle}
                  title={infoMetrics.contextCount > 0
                    ? 'Rows shown only as unfiltered Time-Delta-Context, not real filter matches (#343)'
                    : undefined}
                >
                  {infoMetrics.count} telegram{infoMetrics.count !== 1 ? 's' : ''}
                  {infoMetrics.contextCount > 0 ? ` · ${infoMetrics.contextCount} context` : ''}
                </span>
                {infoBlank}
              </div>
            );
          })}
          </div>
        </div>
        </div>
        </div>
        </div></div>
      )}

      {/* Header — same height as QI / QF / FilterPanel search row. */}
      {headerActionsEl && createPortal(
        <button
          type="button"
          className="tt-header-action tt-header-action-quiet"
          aria-label="Export"
          title="Export the telegrams in the current view (all filters applied, in list order) as CSV"
          onClick={() => downloadTelegramsCsv(telegramRows)}
        >
          <ExportIcon size={14} strokeWidth={2.25} />
          Export
        </button>,
        headerActionsEl,
      )}
      <div
        data-tt-col-header=""
        data-col-header-status={colHeaderOwnsStatusRule ? 'filtering' : undefined}
        style={{ position: 'relative', minWidth: 0, flexShrink: 0, backdropFilter: 'var(--glass-blur)' }}
      >
      <div
        ref={colHRef}
        onWheel={e => {
          if (e.deltaX === 0 || !parentRef.current) return;
          parentRef.current.scrollLeft += e.deltaX;
        }}
        style={{ overflow: 'hidden', minWidth: 0 }}
      >
      <div
        data-tt-h-wide=""
        className={colHeaderOwnsStatusRule ? 'tt-col-header-status filtering' : undefined}
        style={{
          display: 'flex',
          background: 'var(--bg-tag)',
          zIndex: 10,
          // Glass stays on the non-scrolling wrapper — backdrop-filter on this
          // sheet would break position:sticky freeze columns.
          // Always the same 1px structural border — orange is the floating
          // overlay only (geometry-stable on Focus filter power).
          borderBottom: '1px solid var(--border-color)',
          height: TABLE_BAR_H,
          boxSizing: 'border-box',
          width: '100%',
          minWidth: sheetMinWidth,
        }}
      >
        {/* Left icon rail: show info / GotoTime / quick filter */}
        <div style={{
          width: RAIL_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column',
          ...freezeRailSticky('var(--bg-tag)'),
        }}>
          <div style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'flex-start', gap: '0.15rem' }}>
            {showInfoBarToggle && (
              <button
                className="quick-filter-bar-toggle"
                onClick={toggleInfoOpen}
                title="Show info bar"
              >
                <ChevronUp size={13} />
              </button>
            )}
          </div>
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <GotoTimeControl seedMs={newestMs} onGoto={gotoTime} onRecall={jumpToLastGoto} />
          </div>
          <div style={{
            flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
            overflow: 'visible',
          }}>
            {quickOpen ? (
              <CategoryPowerToggle
                enabled={quickEnabled}
                hasSelections={hasQuickContent}
                allowEnableEmpty
                iconSize={11}
                onClick={handleQuickEnabledToggleClick}
                title={
                  quickEnabled
                    ? 'Disable quick filter (keeps patterns) · Ctrl clears all quick-filter cells'
                    : 'Enable quick filter · Ctrl clears all quick-filter cells'
                }
                ariaLabel={quickEnabled ? 'Disable quick filter (keeps patterns)' : 'Enable quick filter'}
              />
            ) : (
              <button
                className="quick-filter-bar-toggle"
                onClick={toggleQuickOpen}
                title="Show quick filter bar"
              >
                <ChevronDown size={13} />
              </button>
            )}
          </div>
        </div>
        <div
          data-tt-col-grid=""
          onMouseMove={showNearestResize}
          onMouseLeave={hideNearestResize}
          style={{
            flex: 1,
            minWidth: 0,
            display: 'grid',
            gridTemplateColumns: gridTemplate,
            color: 'var(--text-main)',
            fontSize: '0.875rem',
            fontWeight: 700,
          }}
        >
        {visibleCols.map((c, i) => (
          <div
            key={c.id}
            className={`header-col${draggingColumn === c.id ? ' drag-source' : ''}${dropTarget?.id === c.id ? ` drop-${dropTarget.side}` : ''}`}
            data-tt-freeze-sticky={freezeLefts.leftPxByColId[c.id] != null ? '' : undefined}
            style={{
              position: freezeLefts.leftPxByColId[c.id] != null ? 'sticky' : 'relative',
              left: freezeLefts.leftPxByColId[c.id],
              zIndex: freezeLefts.leftPxByColId[c.id] != null ? FREEZE_COL_Z : undefined,
              background: freezeLefts.leftPxByColId[c.id] != null
                ? opaqueFreezeBackground('var(--bg-tag)')
                : undefined,
              display: 'flex',
              flexDirection: 'column',
              minWidth: 0,
              paddingLeft: 'var(--tt-cell-pad-x, 0px)',
              paddingRight: 'var(--tt-cell-pad-x, 0px)',
              boxSizing: 'border-box',
            }}
            draggable
            onMouseDownCapture={e => { dragOriginRef.current = e.target; }}
            onDragStart={e => {
              const origin = dragOriginRef.current;
              if (origin instanceof Element && origin.closest('input, textarea, select, .col-resize-handle')) {
                e.preventDefault();
                return;
              }
              setDraggingColumn(c.id);
              setNearResizeCol(null);
              e.dataTransfer.setData('text/plain', c.id);
              e.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={e => {
              if (!draggingColumn || draggingColumn === c.id) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
              const rect = e.currentTarget.getBoundingClientRect();
              const side = e.clientX - rect.left < rect.width / 2 ? 'before' : 'after';
              if (dropTarget?.id !== c.id || dropTarget.side !== side) setDropTarget({ id: c.id, side });
            }}
            onDrop={e => {
              e.preventDefault();
              dropColumn(c.id, dropTarget?.id === c.id ? dropTarget.side : 'before');
            }}
            onDragEnd={endColumnDrag}
            onClick={e => {
              if (!e.altKey) return;
              const origin = e.target;
              if (!(origin instanceof Element)) return;
              if (origin.closest('.col-resize-handle, button:not(.sort-header), a, input, textarea, select')) return;
              e.preventDefault();
              applyAltColumnHeader(c);
            }}
          >
            <div style={{ flex: 1, minHeight: 0, padding: 0, display: 'flex', alignItems: 'center', justifyContent: 'flex-start', gap: '0.4rem' }}>
              {c.id === 'delta' && (deltaBeforeMs > 0 || deltaAfterMs > 0) && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                  {deltaBeforeMs > 0 && (
                    <ContextSideHeaderToggle
                      side="before"
                      state={beforeFlagState}
                      onClick={e => handleHeaderSideClick('before', e)}
                    />
                  )}
                  {deltaAfterMs > 0 && (
                    <ContextSideHeaderToggle
                      side="after"
                      state={afterFlagState}
                      onClick={e => handleHeaderSideClick('after', e)}
                    />
                  )}
                </span>
              )}
              {(c.id === 'source' || c.id === 'target') && (() => {
                const isSource = c.id === 'source';
                const focusOn = isSource ? sourceFocusOn : targetFocusOn;
                const focusCount = isSource ? sourceFilterCount : targetFilterCount;
                const focusEnabled = focusCount > 0;
                const side = isSource ? 'source' : 'target';
                return (
                  <span style={{ display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
                    <button
                      type="button"
                      aria-pressed={focusOn}
                      disabled={!focusEnabled && !onFocusCategorySelect}
                      aria-label={isSource ? 'Filter list by focused sources' : 'Filter list by focused targets'}
                      data-focus-only={isSource ? 'source' : 'target'}
                      data-power={focusEnabled ? (focusOn ? 'on' : 'armed') : 'off'}
                      onClick={e => {
                        e.stopPropagation();
                        const gesture = toggleGesture(e);
                        if (gesture.kind === 'none') return;
                        // Ctrl-only: clear focused filter addresses (header
                        // power has no multi-select to "collect").
                        if (gesture.kind === 'toggle' && !gesture.exclusive && !gesture.navigate) {
                          if (isSource) {
                            onFocusSourceAddressesChange?.([]);
                            setSourceFocusOn(false);
                          } else {
                            onFocusTargetAddressesChange?.([]);
                            setTargetFocusOn(false);
                          }
                          requestDisplayPinRef.current();
                          return;
                        }
                        if (gesture.kind === 'toggle') {
                          if (gesture.navigate) {
                            // Alt / Ctrl-Alt: activate (when armed) + open Focus.
                            if (focusEnabled) {
                              if (isSource) setSourceFocusOn(true);
                              else setTargetFocusOn(true);
                            }
                          } else if (focusEnabled) {
                            // Plain: exclusive power toggle.
                            if (isSource) setSourceFocusOn(on => !on);
                            else setTargetFocusOn(on => !on);
                          }
                        }
                        if (gesture.kind === 'navigate' || (gesture.kind === 'toggle' && gesture.navigate)) {
                          onFocusCategorySelect?.(isSource ? 'pa' : 'ga');
                        }
                        requestDisplayPinRef.current();
                      }}
                      title={!focusEnabled
                        ? `Turn on a ${side} filter toggle in the Focus panel to filter the list · Alt-click opens Focus`
                        : isSource
                          ? (focusOn
                            ? `Filtering the list to ${focusCount} source filter toggle${focusCount === 1 ? '' : 's'} — click to show every source · Ctrl-click clears them · Alt-click keeps filtering and opens Focus`
                            : 'Show only sources whose filter toggle is on in the Focus panel · Ctrl-click clears them · Alt-click activates and opens Focus')
                          : (focusOn
                            ? `Filtering the list to ${focusCount} target filter toggle${focusCount === 1 ? '' : 's'} — click to show every target · Ctrl-click clears them · Alt-click keeps filtering and opens Focus`
                            : 'Show only targets whose filter toggle is on in the Focus panel · Ctrl-click clears them · Alt-click activates and opens Focus')}
                      style={{
                        ...categoryPowerStyle(focusOn, focusEnabled),
                        width: 16,
                        height: 16,
                        padding: 0,
                        justifyContent: 'center',
                        boxSizing: 'border-box',
                        userSelect: 'none',
                        cursor: focusEnabled || onFocusCategorySelect ? 'pointer' : 'not-allowed',
                        opacity: focusEnabled ? 1 : 0.4,
                        transition: 'background 0.15s, border-color 0.15s, color 0.15s',
                      }}
                    >
                      <Search className="filter-icon" size={10} strokeWidth={2.5} aria-hidden />
                    </button>
                    <span
                      onClick={e => {
                        e.stopPropagation();
                        // Plain click only — modifiers belong to the filter toggle.
                        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                        onFocusCategorySelect?.(isSource ? 'pa' : 'ga');
                      }}
                      title={isSource ? 'Switch the Focus panel to Devices' : 'Switch the Focus panel to Group Addresses'}
                      style={{
                        fontWeight: 400, fontSize: '0.68rem', color: 'var(--text-dim)',
                        textTransform: 'none', letterSpacing: 'normal', userSelect: 'none',
                        cursor: onFocusCategorySelect ? 'pointer' : 'default',
                      }}
                    >
                      focus
                    </span>
                  </span>
                );
              })()}
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: 0, display: 'flex', alignItems: 'center', gap: '0.4rem' }}>
              {c.id === 'delta' ? (
                <button
                  className="sort-header"
                  data-repeat-blank={repeatBlank.has(c.id) ? '' : undefined}
                  onClick={e => { if (e.altKey) return; handleDeltaHeaderClick(); }}
                  title={`${deltaSortActive
                    ? 'Sorted by time delta — click to flip direction; click any other column to return to live order'
                    : 'Sort by time delta (exclusive — pauses live scrolling and freezes the current order)'} · ${altHeaderHint(c)}`}
                >
                  {c.label} {deltaSortActive && (deltaSortDirection === 'asc' ? <ChevronUp size={14} /> : <ChevronDown size={14} />)}
                </button>
              ) : c.sortKey ? (
                <button
                  className="sort-header"
                  data-repeat-blank={repeatBlank.has(c.id) ? '' : undefined}
                  onClick={(e) => {
                    if (e.altKey) return;
                    handleColumnSort(c.sortKey!, { additive: e.ctrlKey || e.metaKey });
                  }}
                  title={`Click to sort · ctrl/cmd-click to add as a further sort level (TIME is always the deepest tiebreaker) · ${altHeaderHint(c)}`}
                >
                  {c.label} {renderSortArrow(c.sortKey)}
                </button>
              ) : (
                <span>{c.label}</span>
              )}
            </div>
            <div style={{ flex: 1, minHeight: 0, padding: 0, display: 'flex', alignItems: 'flex-end', justifyContent: 'flex-start', gap: '0.35rem' }}>
              {c.id === 'delta' && !quickOpen && spContextPossible && (
                <CategoryPowerToggle
                  enabled={activeFilters.qfDeltaContextEnabled}
                  hasSelections
                  iconSize={11}
                  onClick={() => {
                    onDeltaContextEnabledChange?.(!activeFilters.qfDeltaContextEnabled);
                    requestDisplayPinRef.current();
                  }}
                  title={activeFilters.qfDeltaContextEnabled
                    ? 'Hide side-panel Time-Delta context'
                    : 'Show side-panel Time-Delta context'}
                  ariaLabel={activeFilters.qfDeltaContextEnabled
                    ? 'Hide side-panel Time-Delta context'
                    : 'Show side-panel Time-Delta context'}
                />
              )}
              {quickOpen && (() => {
                if (c.id === 'delta') {
                  const windowSet = columnHasQuickContent('delta');
                  const qfDeltaOn = activeFilters.qfDeltaContextEnabled;
                  const focusArms = focusIsFiltering;
                  const canArm = windowSet && (qfWouldFilter || focusArms);
                  // Open but neither QF nor Focus filtering: the power stays
                  // toggleable and dimmed, and it does not change the context.
                  const contextPowerIdle = !qfIsFiltering && !focusArms;
                  const idleTitle = qfDeltaOn
                    ? 'Time-Delta context power is on, but inactive until a Quick Filter column is filtering'
                    : 'Time-Delta context power is off, and inactive until a Quick Filter column is filtering';
                  return (
                    <>
                      <CategoryPowerToggle
                        enabled={qfDeltaOn}
                        hasSelections={contextPowerIdle || qfDeltaOn || canArm}
                        iconSize={11}
                        onClick={(e) => handleQuickColumnToggleClick(e, 'delta')}
                        title={contextPowerIdle
                          ? idleTitle
                          : qfDeltaOn
                            ? 'Disable Time-Delta-Context window (keeps values) · Ctrl clears values'
                            : !windowSet
                              ? 'Set a Quick-Filter before/after window first'
                              : !qfWouldFilter && !focusArms
                                ? 'Time-Delta-Context needs an active Quick Filter pattern or Focus filter'
                                : quickEnabled || focusArms
                                  ? 'Enable Time-Delta-Context window · Ctrl clears values'
                                  : 'Enable Time-Delta-Context window (also enables Quick Filter) · Ctrl clears values'}
                        style={contextPowerIdle ? { opacity: 0.45 } : undefined}
                      />
                    </>
                  );
                }
                const hasContent = columnHasQuickContent(c.id);
                const colOn = quickEnabled && isQuickColumnEnabled(c.id);
                return (
                  <CategoryPowerToggle
                    enabled={colOn}
                    hasSelections={hasContent}
                    iconSize={11}
                    onClick={(e) => handleQuickColumnToggleClick(e, c.id)}
                    title={
                      colOn
                        ? `Disable quick filter for ${c.label} · Ctrl clears this column's quick-filter cells`
                        : `Enable quick filter for ${c.label} · Ctrl clears this column's quick-filter cells`
                    }
                  />
                );
              })()}
            </div>
            {i < visibleCols.length - 1 && (
              <div
                className={`col-resize-handle${nearResizeCol === c.id ? ' near' : ''}`}
                data-resize-col={c.id}
                onMouseDown={(e) => handleResizeStart(e, c)}
                onDoubleClick={(e) => handleAutoFitWidth(e, c)}
                title="Drag to resize · double-click fit (prefer keep width; grow table if needed) · Ctrl-double-click fit one · Alt-double-click fit all"
              />
            )}
          </div>
        ))}
        </div>
      </div>
      </div>
      {/* Gear floats on the label row — absolute, no layout shift. */}
      <div
        data-tt-col-header-settings=""
        style={{
          position: 'absolute',
          top: 0,
          right: 0,
          bottom: 0,
          width: 28,
          zIndex: 20,
          pointerEvents: 'none',
        }}
      >
        <button
          ref={columnSettingsBtnRef}
          type="button"
          className={`quick-filter-bar-toggle tt-col-settings-float${columnSettingsOpen ? ' open' : ''}`}
          aria-label="Column settings"
          aria-pressed={columnSettingsOpen}
          data-tt-column-settings=""
          title="Column settings"
          style={{
            position: 'absolute',
            top: '50%',
            right: 0,
            transform: 'translateY(-50%)',
            width: 28,
            height: 28,
            padding: 0,
            flexShrink: 0,
            pointerEvents: 'auto',
            zIndex: 1,
          }}
          onClick={() => {
            if (columnSettingsOpen) {
              setColumnSettingsOpen(false);
              return;
            }
            const root = tableRootRef.current;
            const btn = columnSettingsBtnRef.current;
            if (!root || !btn) {
              setColumnSettingsOpen(true);
              return;
            }
            const rr = root.getBoundingClientRect();
            const br = btn.getBoundingClientRect();
            if (rr.width < 1 || rr.height < 1) {
              setColumnSettingsPos({ left: 12, top: 72 });
            } else {
              const left = Math.max(8, Math.min(br.right - rr.left - COLUMN_SETTINGS_DIALOG_W, rr.width - COLUMN_SETTINGS_DIALOG_W - 8));
              const top = Math.max(8, Math.min(br.bottom - rr.top + 6, rr.height - 48));
              setColumnSettingsPos({ left, top });
            }
            setColumnSettingsOpen(true);
          }}
        >
          <Settings size={16} strokeWidth={2.25} />
        </button>
      </div>
      </div>

      {/* Quick filter bar (#271, #309) — two rows per column.
          Cells stay editable even when a column or the bar is toggled off;
          only filtering is paused. The hide toggle stays full-strength.
          Bottom rule: dark when disabled, gray when on but empty, orange when the
          Quick Filter or the Focus filter is filtering. */}
      {quickFold.mounted && (
        <div {...quickFold.outer}><div {...quickFold.inner}>
        <div
          ref={qfHRef}
          onWheel={e => {
            if (e.deltaX === 0 || !parentRef.current) return;
            parentRef.current.scrollLeft += e.deltaX;
          }}
          style={{ overflow: 'hidden', minWidth: 0 }}
        >
        <div
          ref={qfBarRef}
          className={`quick-filter-bar${!quickEnabled ? '' : (pillQuick || focusIsFiltering) ? ' filtering' : ' idle'}`}
          data-qf-bar-status={!quickEnabled ? 'inactive' : (pillQuick || focusIsFiltering) ? 'filtering' : 'idle'}
          data-tt-h-wide=""
          style={{
            display: 'flex', background: 'var(--bg-panel)',
            // Fixed height: filter power / idle↔filtering must not resize chrome.
            // Field rows are locked to QUICK_FILTER_FIELD_H (see CSS + Δt wrapper).
            height: QUICK_FILTER_BAR_H,
            boxSizing: 'border-box',
            width: '100%', minWidth: sheetMinWidth,
          }}
        >
          <div style={{
            width: RAIL_WIDTH, flexShrink: 0, display: 'flex', flexDirection: 'column',
            ...freezeRailSticky('var(--bg-panel)'),
          }}>
            <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }} />
            <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
              <button
                className="quick-filter-bar-toggle open"
                onClick={toggleQuickOpen}
                title="Hide quick filter bar"
              >
                <ChevronUp size={13} />
              </button>
            </div>
          </div>
          <div
            data-tt-col-grid=""
            style={{
              flex: 1,
              minWidth: 0,
              display: 'grid',
              gridTemplateColumns: gridTemplate,
            }}
          >
          {visibleCols.map(c => (
            <div key={c.id} style={{
              padding: `0.25rem var(--tt-cell-pad-x, 0px)`,
              display: 'flex',
              alignItems: 'center',
              gap: '0.35rem',
              minWidth: 0,
              height: '100%',
              boxSizing: 'border-box',
              position: 'relative',
              ...freezeChromeSticky(c.id, 'var(--bg-panel)'),
            }}>
              <div style={{
                display: 'flex',
                flexDirection: isLineOrderCol(c.id) && lineOrders[c.id] === 'swapped' ? 'column-reverse' : 'column',
                gap: '0.25rem',
                minWidth: 0,
                flex: 1,
              }}>
                {c.id === 'delta' ? (
                  <>
                    <QfDeltaMsField
                      valueMs={qfBeforeMs}
                      placeholder="before"
                      ariaLabel="Time-Delta-Context before (ms)"
                      title={qfDeltaCapTitle(activeFilters.deltaBeforeMs)}
                      dim={!(activeFilters.qfDeltaContextEnabled && (qfIsFiltering || focusIsFiltering))}
                      onCommit={n => setDeltaContextCell(n, qfAfterMs)}
                    />
                    <QfDeltaMsField
                      valueMs={qfAfterMs}
                      placeholder="after"
                      ariaLabel="Time-Delta-Context after (ms)"
                      title={qfDeltaCapTitle(activeFilters.deltaAfterMs)}
                      dim={!(activeFilters.qfDeltaContextEnabled && (qfIsFiltering || focusIsFiltering))}
                      onCommit={n => setDeltaContextCell(qfBeforeMs, n)}
                    />
                  </>
                ) : c.id === 'type' ? (
                  <>
                    <RecentTextField
                      className={qfInputClass(currentPatterns.type?.top ?? '')}
                      value={currentPatterns.type?.top ?? ''}
                      placeholder="name regex…"
                      aria-label={`Quick filter ${c.label}`}
                      recentKey={qfRecentKey('type', 'top')}
                      onChange={v => setQuickCell('type', 'top', v)}
                    />
                    <RecentTextField
                      className={qfInputClass(currentPatterns.type?.bottom ?? '')}
                      value={currentPatterns.type?.bottom ?? ''}
                      placeholder="name regex…"
                      aria-label={`Quick filter ${c.label} direction`}
                      recentKey={qfRecentKey('type', 'bottom')}
                      onChange={v => setQuickCell('type', 'bottom', v)}
                    />
                  </>
                ) : c.id === 'time' ? (
                  <>
                    <ThemedDatetimePicker
                      className={qfInputClass(currentPatterns.time?.top ?? '')}
                      value={currentPatterns.time?.top ?? ''}
                      aria-label={`Quick filter ${c.label} from`}
                      withSeconds
                      recentKey={qfRecentKey('time', 'top')}
                      onChange={v => setQuickCell('time', 'top', v)}
                    />
                    <ThemedDatetimePicker
                      className={qfInputClass(currentPatterns.time?.bottom ?? '')}
                      value={currentPatterns.time?.bottom ?? ''}
                      aria-label={`Quick filter ${c.label} to`}
                      withSeconds
                      recentKey={qfRecentKey('time', 'bottom')}
                      onChange={v => setQuickCell('time', 'bottom', v)}
                    />
                  </>
                ) : c.id === 'value' ? (
                  <>
                    <RecentTextField
                      className={qfInputClass(currentPatterns.value?.top ?? '')}
                      value={currentPatterns.value?.top ?? ''}
                      placeholder={'from / 0x.. / 0b.. / "regex"'}
                      aria-label={`Quick filter ${c.label} from`}
                      recentKey={qfRecentKey('value', 'top')}
                      onChange={v => setQuickCell('value', 'top', v)}
                    />
                    <RecentTextField
                      className={qfInputClass(currentPatterns.value?.bottom ?? '')}
                      value={currentPatterns.value?.bottom ?? ''}
                      placeholder="to / pattern…"
                      aria-label={`Quick filter ${c.label} to`}
                      recentKey={qfRecentKey('value', 'bottom')}
                      onChange={v => setQuickCell('value', 'bottom', v)}
                    />
                  </>
                ) : (
                  <>
                    <RecentTextField
                      className={qfInputClass(currentPatterns[c.id]?.top ?? '')}
                      value={currentPatterns[c.id]?.top ?? ''}
                      placeholder={c.id === 'dpt' ? '1.008-1.011, 16.*' : c.id === 'source' ? '*.1.*, 1.2.12-1.2.91' : '1/5/*, 3/1/1-3/1/127'}
                      aria-label={`Quick filter ${c.label} pattern`}
                      recentKey={qfRecentKey(c.id, 'top')}
                      onChange={v => setQuickCell(c.id, 'top', v)}
                    />
                    <RecentTextField
                      className={qfInputClass(currentPatterns[c.id]?.bottom ?? '')}
                      value={currentPatterns[c.id]?.bottom ?? ''}
                      placeholder={c.id === 'dpt' ? 'description regex…' : 'name regex…'}
                      aria-label={`Quick filter ${c.label} name`}
                      recentKey={qfRecentKey(c.id, 'bottom')}
                      onChange={v => setQuickCell(c.id, 'bottom', v)}
                    />
                  </>
                )}
              </div>
            </div>
          ))}
          </div>
        </div>
        </div>
        </div></div>
      )}
      {/* Extra-view trash: one stable slot just below the ear header so QI
          open/close does not move the control between bands. */}
      {viewDeleteControl != null && (
        <div
          data-tt-view-delete=""
          style={{
            position: 'absolute',
            top: (headerLeading != null || headerCenter != null || headerTrailing != null)
              ? PANE_HEADER_H
              : 0,
            right: 0,
            width: 28,
            height: 28,
            zIndex: 30,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'auto',
          }}
        >
          {viewDeleteControl}
        </div>
      )}
      </div>

      {/* Body area — relative wrapper so the jump-to-live pill (#202) anchors
          below the header, not over it. */}
      <div ref={pillHostRef} style={{ flex: 1, position: 'relative', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>

      {/* Jump-to-live pill — telegrams newer than the newest one on screen
          (including pause-buffer backlog while follow is still on). */}
      {/* Shown whenever something newer is off screen or held back, including
          a manual pause while live-follow is still on. */}
      {isTimeSort && (
        <NewerPill
          store={newerCountStore}
          liveEdge={liveEdge}
          isManualPause={!!isManualPause}
          onJump={e => jumpToLive(e.ctrlKey, !e.ctrlKey)}
          attachWheel={attachPillWheel}
          layout={edgePills}
        />
      )}

      {/* One pause label in the outer band of the newer pill: above it when
          the newest row is at the top, below it when the newest row is at
          the bottom. Only while manually paused and the fill rubber is fully
          on screen. */}
      {showFillPauseLabels && fillRubberPx > 0 && (
        <div
          key={fillPauseFadeKey}
          aria-hidden
          className="fill-rubber-pause-label"
          data-testid="fill-rubber-pause-label"
          data-edge={liveEdge}
          style={{
            left: '50%',
            transform: 'translateX(-50%)',
            height: EDGE_PILL_INSET,
            zIndex: 19,
            ...(liveEdge === 'top' ? { top: 0 } : { bottom: 0 }),
          }}
        >
          ...paused manually...
        </div>
      )}

      {/* Marks pill — rail marks ∪ selection (#310); arrows jump prev/next (#442) */}
      {pillCount > 0 && (
        <div
          className="marks-pill"
          data-marks-pill=""
          data-edge={liveEdge}
          ref={attachPillWheel}
          style={{
            position: 'absolute',
            zIndex: 20,
            ...(edgePills?.marksLeft != null
              ? { left: edgePills.marksLeft, [liveEdge]: edgePills.marksEdge }
              : { right: '1rem', [liveEdge]: edgePills ? edgePills.marksEdge : '1rem' }),
          }}
        >
          <button onClick={() => jumpToMark(-1)} disabled={markedIndices.length === 0} title="Jump to previous mark">
            <ChevronUp size={14} />
          </button>
          <button onClick={() => jumpToMark(1)} disabled={markedIndices.length === 0} title="Jump to next mark">
            <ChevronDown size={14} />
          </button>
          <button
            className="marks-pill-clear"
            title="Alt clears all marks"
            onClick={e => {
              const gesture = lossGesture(e, 'delete-only');
              if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
              if (gesture === 'delete') clearMarks();
            }}
          >
            <X size={13} /> Clear {pillCount} mark{pillCount === 1 ? '' : 's'}
          </button>
        </div>
      )}

      {/* Virtualized Body */}
      <div
        ref={parentRef}
        data-telegram-scroll=""
        onScroll={handleScroll}
        onWheel={e => {
          // Ctrl+wheel zooms the page; it does not scroll the list.
          if (e.ctrlKey) return;
          handleScrollGesture(wheelAxisPx(e.deltaY, e.deltaMode, e.currentTarget.clientHeight));
        }}
        onTouchMove={noteUserScroll}
        // A press on the container itself (not on a row) is the scrollbar.
        onPointerDown={e => {
          if (e.target !== e.currentTarget) return;
          scrollbarHeldRef.current = true;
          lockScrollGeometry();
        }}
        // overflow-anchor off: we compensate scrollTop manually on prepend (#202),
        // so the browser's native anchoring must not also move the viewport.
        // Overlay thumb + overview float over content (no layout gutter).
        style={{
          flex: 1,
          // Native H bar hidden; floating H-thumb paints over the scrollable band.
          overflowX: 'auto',
          overflowY: 'auto',
          minWidth: 0,
          position: 'relative',
          overflowAnchor: 'none',
        }}
        className="custom-scrollbar"
      >
        {telegramRows.length === 0 ? (
          <div style={{ padding: '4rem', textAlign: 'center', color: 'var(--text-dim)', fontSize: '0.875rem', width: '100%', minWidth: bodyMinWidth }}>
            No data available.
          </div>
        ) : (
          <>
            {/* Opposite short-list travel sits outside the virtualizer; fill rubber is paddingStart/End. */}
            {liveEdge === 'bottom' && oppositeSpacerPx > 0 && (
              <div aria-hidden data-tt-h-wide="" style={{ height: `${oppositeSpacerPx}px`, width: '100%', minWidth: bodyMinWidth }} />
            )}
            <div
              data-tt-h-wide=""
              style={{
                height: `${virtTotalPx}px`,
                width: '100%',
                minWidth: bodyMinWidth,
                position: 'relative'
              }}
            >
              {(() => {
                const virtualItems = virtualizer.getVirtualItems();
                const scrolling = virtualizer.isScrolling;
                // Fully inside the viewport (same coords as snapshotView). A
                // clipped edge row does not count — the first/last full row
                // of a repeat-blank column keeps the value instead.
                const port = parentRef.current;
                const viewTop = port
                  ? port.scrollTop - (liveEdge === 'bottom' ? oppositeSpacerPx : 0)
                  : 0;
                const viewBottom = viewTop + (port?.clientHeight ?? 0);
                let topFullyVisible: number | undefined;
                let bottomFullyVisible: number | undefined;
                // Repeat-blank edge detection is cosmetic — skip the O(visible)
                // first-line compares while the thumb is moving.
                if (!scrolling && repeatBlank.size > 0) {
                  for (const item of virtualItems) {
                    if (item.start < viewTop || item.end > viewBottom) continue;
                    if (topFullyVisible == null) topFullyVisible = item.index;
                    bottomFullyVisible = item.index;
                  }
                }
                return virtualItems.map((virtualRow) => {
                const t = telegramRows[virtualRow.index];
                const key = anchorKey(t);
                // Mouse selection drives the cells wash; rail mark is separate.
                const selected = mouseKeySet.has(key);
                const rowMarked = markedSet.has(key);
                const latest = selected && key === lastSelected;
                // Present only as unfiltered Time-Delta-Context, not a real filter
                // match (#343) — a distinct wash, but selection still takes priority.
                const isContextRow = !!contextKeys?.has(key);
                const isContext = !selected && isContextRow;
                // Explicit rail row colour washes the cells strip; GA / device
                // colours stay on their own address cells and must not composite
                // over the row-colour wash (transparent mixes would blend them).
                const markColor = markColorFromIndex(markColors[key]);
                const gaColor = activeTargetColors[t.target_address];
                const sourceColor = activeSourceColors[t.source_address];
                const stripeBase = matchStripeAt[virtualRow.index] % 2 === 0
                  ? 'var(--bg-subtle)'
                  : 'var(--bg-panel)';
                const sourceCellWash = sourceColor
                  ? `color-mix(in srgb, ${sourceColor} 9%, ${stripeBase})`
                  : undefined;
                const targetCellWash = gaColor
                  ? `color-mix(in srgb, ${gaColor} 9%, ${stripeBase})`
                  : undefined;
                const target = t.target_address;
                // ∧ / ∨: a selected anchor later / earlier than this context row
                // whose − / + window reaches it.
                const railSigns = !scrolling && isContextRow && railParents.length > 0
                  ? contextRailSigns(timeMs(t.timestamp), railParents, deltaBeforeMs, deltaAfterMs)
                  : { before: false, after: false };
                // Selection / zebra / context / rail-colour wash stays on the
                // cells only — the icon rail is never covered by the row
                // highlight. GA colour is not a row wash.
                const cellsBackground = latest
                  ? 'color-mix(in srgb, var(--accent-primary) 34%, transparent)'
                  : selected
                    ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)'
                    : isContext
                      ? (spContextWindow
                        ? 'color-mix(in srgb, var(--warning, #f59e0b) 6%, transparent)'
                        : 'color-mix(in srgb, var(--warning, #f59e0b) 12%, transparent)')
                      : markColor
                        ? `color-mix(in srgb, ${markColor} 9%, transparent)`
                        : matchStripeAt[virtualRow.index] % 2 === 0 ? 'var(--bg-subtle)' : 'transparent';
                // Rail tint: explicit mark wins (row colour, else grey). Else a
                // mouse-selected row is treated as implicitly marked and reuses
                // that row's selection wash. Changing selection never clears
                // existing marks. Swatch fill stays empty unless a colour is set.
                const railBackground = rowMarked
                  ? (markColor
                    ? `color-mix(in srgb, ${markColor} 34%, transparent)`
                    : 'color-mix(in srgb, var(--text-dim) 28%, transparent)')
                  : selected
                    ? (latest
                      ? 'color-mix(in srgb, var(--accent-primary) 34%, transparent)'
                      : 'color-mix(in srgb, var(--accent-primary) 16%, transparent)')
                    : undefined;
                const railSignStyle: React.CSSProperties = {
                  minHeight: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: 'var(--text-dim)',
                  fontSize: '0.7rem',
                  fontVariantNumeric: 'tabular-nums',
                  lineHeight: 1,
                };
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    data-akey={key}
                    onMouseDown={handleRowMouseDown}
                    onClick={(e) => handleRowClick(e, key, virtualRow.index)}
                    style={{
                      // Use top (not transform) so position:sticky freeze
                      // columns still stick to the horizontal scrollport —
                      // a translateY ancestor creates a containing block and
                      // lets frozen cells scroll away.
                      position: 'absolute',
                      top: virtualRow.start,
                      left: 0,
                      width: '100%',
                      height: ROW_HEIGHT_PX,
                      boxSizing: 'border-box',
                      display: 'flex',
                      borderBottom: '1px solid var(--border-color)',
                      fontSize: '0.8125rem',
                      // Fixed height — virtualizer does not measure rows.
                      contain: 'layout style',
                    }}
                    title={isContext ? 'Unfiltered Time-Delta-Context — this telegram did not match the active filters' : undefined}
                    className={`log-row${selected ? ' marked' : ''}${latest ? ' latest' : ''}${isContext ? ' context' : ''}${rowMarked ? ' row-marked' : ''}`}
                    data-pack-flash={packFlash?.key === key ? String(packFlash.id) : undefined}
                  >
                    {pinOutline.has(key) ? (
                      <span
                        key={pinOutline.get(key)}
                        className={ROW_OUTLINE_FLASH_CLASS}
                        data-pin-outline={pinOutline.get(key)}
                        aria-hidden
                      />
                    ) : null}
                    {/* Row icon rail (same width as header / QF / QI so columns line up).
                        Click the rail (not the swatch): toggle the rail mark
                        (whole selection when this row is selected). Selection
                        alone tints the rail like the cells wash (implicit mark)
                        without writing markedKeys. Centre swatch: colour;
                        assigning marks (and clears) also cover the selection.
                        ∧ / ∨ flag a context row that a selected row's − / +
                        window reaches. */}
                    <div
                      data-row-rail=""
                      role="button"
                      tabIndex={0}
                      aria-pressed={rowMarked}
                      title={rowMarked ? 'Unmark this message' : 'Mark this message'}
                      onClick={e => handleRailMarkClick(e, key)}
                      onKeyDown={e => {
                        if (e.key !== 'Enter' && e.key !== ' ') return;
                        e.preventDefault();
                        handleRailMarkClick(e as unknown as React.MouseEvent, key);
                      }}
                      style={{
                        ...ROW_RAIL_STYLE,
                        alignSelf: 'stretch',
                        display: 'grid',
                        gridTemplateRows: '1fr auto 1fr',
                        cursor: 'pointer',
                        ...freezeRailSticky(railBackground),
                      }}
                    >
                      <div
                        aria-label={railSigns.before ? 'A selected context anchor is after this row' : undefined}
                        data-context-rail={railSigns.before ? 'before' : undefined}
                        style={railSignStyle}
                      >
                        {railSigns.before ? '∧' : null}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0.15rem 0' }}>
                        <button
                          type="button"
                          data-row-color=""
                          aria-label={markColor ? 'Row colour' : 'Set row colour'}
                          title={markColor
                            ? 'Row colour — click for the next palette colour (Ctrl/Cmd-click clears colour and rail mark)'
                            : 'Set a row colour (also sets the rail mark; Ctrl/Cmd-click clears)'}
                          onClick={e => handleRailColorClick(e, key)}
                          style={{
                            width: 10,
                            height: 10,
                            flexShrink: 0,
                            padding: 0,
                            borderRadius: '50%',
                            cursor: 'pointer',
                            // Empty until a colour is chosen — mark tint lives on the rail, not the circle.
                            background: markColor ?? 'transparent',
                            border: markColor
                              ? `1.5px solid ${markColor}`
                              : '1.5px dashed var(--text-dim)',
                            // Set colours stay full strength whether the row is marked or not.
                            opacity: markColor ? 1 : 0.45,
                          }}
                        />
                      </div>
                      <div
                        aria-label={railSigns.after ? 'A selected context anchor is before this row' : undefined}
                        data-context-rail={railSigns.after ? 'after' : undefined}
                        style={railSignStyle}
                      >
                        {railSigns.after ? '∨' : null}
                      </div>
                    </div>
                    {/* Marked / latest / context / zebra wash — cells only, not the rail. */}
                    <div
                      data-row-cells=""
                      style={{
                        flex: 1,
                        minWidth: 0,
                        display: 'flex',
                        alignSelf: 'stretch',
                        background: cellsBackground,
                        position: 'relative',
                        // Sticky frozen cells: opaque base + row wash (see opaqueFreezeBackground).
                        ['--tt-freeze-bg' as string]: opaqueFreezeBackground(
                          cellsBackground === 'transparent' ? null : cellsBackground,
                        ),
                      }}
                    >
                      {packFlash?.key === key ? (
                        <div
                          key={packFlash.id}
                          data-pack-flash-wash=""
                          aria-hidden
                          className="pack-row-flash-wash"
                        />
                      ) : null}
                      <RowCells
                        t={t}
                        rowKey={key}
                        blanked={(() => {
                          if (scrolling || repeatBlank.size === 0) return '';
                          // Ascending → bottommost fully visible row keeps the
                          // value; descending / unsorted → topmost fully visible.
                          // That viewport edge stays filled when a run continues
                          // past a clipped or scrolled-off neighbour.
                          const suffixOf = (row: TelegramRow) => (
                            isGroupRead(row)
                              ? readOutcomeLabelSuffix(readOutcomes.get(readFollowKey(row)) ?? 'unanswered')
                              : ''
                          );
                          const ids: ColId[] = [];
                          for (const col of visibleCols) {
                            if (!repeatBlank.has(col.id)) continue;
                            const asc = columnSortsAscending(col);
                            if (asc && virtualRow.index === bottomFullyVisible) continue;
                            if (!asc && virtualRow.index === topFullyVisible) continue;
                            const neighbor = asc
                              ? telegramRows[virtualRow.index + 1]
                              : telegramRows[virtualRow.index - 1];
                            if (!neighbor) continue;
                            const same = columnFirstLine(t, col.id, firstLineCtx, { typeSuffix: suffixOf(t) })
                              === columnFirstLine(neighbor, col.id, firstLineCtx, { typeSuffix: suffixOf(neighbor) });
                            if (same) ids.push(col.id);
                          }
                          return ids.join(',');
                        })()}
                        visibleCols={visibleCols}
                        gridTemplate={gridTemplate}
                        visibleColumns={visibleColumns}
                        isContextRow={isContextRow}
                        flaggedBefore={beforeSet.has(key) || (contextForAll && !contextKeys?.has(key))}
                        flaggedAfter={afterSet.has(key) || (contextForAll && !contextKeys?.has(key))}
                        deltaContextEnabled={deltaFlagsOn}
                        deltaBeforeMs={deltaBeforeMs}
                        deltaAfterMs={deltaAfterMs}
                        timeSortAsc={timeSortAsc}
                        projectByGa={projectByGa}
                        sourceFiltered={filterSets.sources.has(t.source_address)}
                        targetFiltered={filterSets.targets.has(target)}
                        typeFiltered={filterSets.types.has(t.simplified_type || t.telegram_type)}
                        dptFiltered={t.dpt_main != null && filterSets.dpts.has(dptKey(t.dpt_main, t.dpt_sub))}
                        sourceFocused={focusedSourceSet.has(t.source_address)}
                        targetFocused={!!target && focusedTargetSet.has(target)}
                        sourceFocusFiltered={focusFilterSourceSet.has(t.source_address)}
                        targetFocusFiltered={!!target && focusFilterTargetSet.has(target)}
                        sourceVisualized={visualizedSourceSet.has(t.source_address)}
                        targetVisualized={!!target && visualizedTargetSet.has(target)}
                        sourceTargeted={targetSourceSet.has(t.source_address)}
                        targetTargeted={!!target && targetTargetSet.has(target)}
                        answered={isGroupRead(t) && readHasLaterResponse(gaReadIndex, t)}
                        readOutcome={isGroupRead(t)
                          ? (readOutcomes.get(readFollowKey(t)) ?? 'unanswered')
                          : null}
                        hasQuickTarget={onQuickTarget != null}
                        hasRowFocus={onRowFocus != null}
                        hasRowFocusFilter={onRowFocusFilter != null}
                        canSend={!!canSend}
                        panelMatched={Boolean(target && sendPanelAddresses?.has(target))}
                        jobActive={Boolean(target && activeSendJobAddresses?.has(target))}
                        latestTelegram={latestTelegram}
                        lineOrders={lineOrders}
                        timeFacets={timeFacets}
                        onTimeFacetsChange={setTimeFacets}
                        valueFacets={valueFacets}
                        onValueFacetsChange={setValueFacets}
                        onToggleLineOrder={toggleLineOrder}
                        actions={rowActions}
                        sourceCellWash={sourceCellWash}
                        targetCellWash={targetCellWash}
                        freezeLeftByColId={freezeLefts.leftPxByColId}
                        colWidthPxById={colWidthPxById}
                        contentPadXPx={contentPadding ? CONTENT_PAD_X_REM * 16 * 2 : 0}
                      />
                    </div>
                  </div>
                );
              });
              })()}
            </div>
            {liveEdge === 'top' && oppositeSpacerPx > 0 && (
              <div aria-hidden data-tt-h-wide="" style={{ height: `${oppositeSpacerPx}px`, width: '100%', minWidth: bodyMinWidth }} />
            )}
          </>
        )}
      </div>

      {/* Whole-buffer overview, under the scrollbar: mark, row colour, PA, GA cell wash. */}
      <canvas
        ref={overviewRef}
        data-testid="buffer-overview"
        aria-hidden
        className="list-sb-overview"
        style={{ bottom: 0 }}
      />
      {/* Visual scrollbar only — thumb sized as if pausedCount rows were in
          scrollHeight; real scrollHeight / scroll behavior unchanged.
          Always mounted; syncOverlayScrollbar toggles display. */}
      <div
        ref={sbTrackRef}
        className="list-sb-track"
        data-testid="list-scrollbar-track"
        aria-hidden
        style={{ display: 'none', bottom: 0 }}
        onPointerDown={onSbTrackPointerDown}
      >
        <div
          ref={sbThumbRef}
          className="list-sb-thumb"
          data-testid="list-scrollbar-thumb"
          onPointerDown={onSbThumbPointerDown}
          onPointerMove={onSbThumbPointerMove}
          onPointerUp={onSbThumbPointerUp}
          onPointerCancel={onSbThumbPointerUp}
        />
      </div>
      {/* Floating H-thumb over rows — only the scrollable band past the freeze
          edge (left) through the overview inset (right). No layout gutter.
          Always mounted; syncHOverlayScrollbar toggles display. */}
      <div
        ref={hSbTrackRef}
        className="list-hsb-track"
        data-tt-h-scroll=""
        data-testid="list-h-scrollbar-track"
        aria-hidden
        style={{ display: 'none' }}
        onPointerDown={onHSbTrackPointerDown}
      >
        <div
          ref={hSbThumbRef}
          className="list-hsb-thumb"
          data-testid="list-h-scrollbar-thumb"
          onPointerDown={onHSbThumbPointerDown}
          onPointerMove={onHSbThumbPointerMove}
          onPointerUp={onHSbThumbPointerUp}
          onPointerCancel={onHSbThumbPointerUp}
        />
      </div>
      </div>
      </SendToGaHost>
      <div
        ref={focusFrameRef}
        data-telegram-focus-frame=""
        data-seam-top={focusFrameSeamTop ? '' : undefined}
        data-seam-left={focusFrameSeamLeft ? '' : undefined}
        aria-hidden
      />
      {statusRuleIsOrange && statusRuleFadeTop != null && (
        <div
          aria-hidden
          data-status-rule-fade=""
          style={filterStatusRuleFadeStyle(statusRuleFadeTop)}
        />
      )}
      {columnSettingsOpen && (
        <ColumnSettingsDialog
          visibleColumns={visibleColumns}
          onToggle={col => onToggleColumn?.(col)}
          freezeableColumns={FREEZEABLE_COL_IDS}
          fixColumn={fixColumn}
          onFixColumnChange={persistFixColumn}
          columnSeparators={columnSeparators}
          onColumnSeparatorsChange={persistColumnSeparators}
          contentPadding={contentPadding}
          onContentPaddingChange={persistContentPadding}
          pos={columnSettingsPos}
          onPosChange={setColumnSettingsPos}
          boundsEl={tableRootRef.current}
          onClose={() => setColumnSettingsOpen(false)}
        />
      )}
    </div>
  );
};

/**
 * Memoized: the table renders for its own props, its own state and the
 * contexts it reads — not because its parent rendered for something else.
 */
export const TelegramTable = React.memo(TelegramTableImpl);

// Add styles for quick filter buttons and resize handles (replace on HMR).
const TELEGRAM_TABLE_STYLE_ID = 'spectrumknx-telegram-table-styles';
for (const orphan of Array.from(document.querySelectorAll('style'))) {
  if (orphan.id === TELEGRAM_TABLE_STYLE_ID) continue;
  const text = orphan.textContent ?? '';
  // Drop prior HMR copies of this injected sheet (they stacked and kept stale rules).
  if (text.includes('.col-resize-handle') && text.includes('.quick-filter-bar-input')) {
    orphan.remove();
  }
}
const style = (document.getElementById(TELEGRAM_TABLE_STYLE_ID) as HTMLStyleElement | null)
  ?? document.createElement('style');
style.id = TELEGRAM_TABLE_STYLE_ID;
style.textContent = `
  /* Hide native scrollbar on the telegram list port — overlay thumb paints instead. */
  .custom-scrollbar {
    scrollbar-width: none;
  }
  .custom-scrollbar::-webkit-scrollbar {
    width: 0;
    height: 0;
  }

  /* Row selection is the telegram selection model — native text drag/Shift
     highlight on address cells must not fight Shift-range selection. */
  .log-row {
    user-select: none;
    contain: layout style;
    content-visibility: auto;
    contain-intrinsic-size: auto ${ROW_HEIGHT_PX}px;
  }

  /* Hover wash on cells only (same surface as selection / zebra / mark washes). */
  .log-row:hover [data-row-cells]::before {
    content: '';
    position: absolute;
    inset: 0;
    background: var(--bg-hover);
    pointer-events: none;
  }

  .list-sb-overview {
    position: absolute;
    top: 0;
    right: 0;
    width: ${LIST_OVERVIEW_WIDTH_PX}px;
    height: auto;
    z-index: 14;
    pointer-events: none;
  }

  .list-sb-track {
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: ${LIST_SB_WIDTH_PX}px;
    z-index: 15;
    pointer-events: auto;
    overflow: hidden;
  }

  .list-sb-thumb {
    position: absolute;
    left: 0;
    width: 100%;
    background: var(--scrollbar-thumb);
    border-radius: 10px;
    cursor: default;
    pointer-events: auto;
  }

  .list-sb-thumb:hover,
  .list-sb-thumb:active {
    background: var(--scrollbar-thumb-hover);
  }

  /* Floating H-thumb: over rows, only the scrollable band (freeze → overview). */
  .list-hsb-track {
    position: absolute;
    bottom: 0;
    height: ${LIST_SB_WIDTH_PX}px;
    z-index: 16;
    pointer-events: auto;
    overflow: hidden;
    background: transparent;
  }

  .list-hsb-thumb {
    position: absolute;
    top: 0;
    height: 100%;
    background: var(--scrollbar-thumb);
    border-radius: 10px;
    cursor: default;
    pointer-events: auto;
  }

  .list-hsb-thumb:hover,
  .list-hsb-thumb:active {
    background: var(--scrollbar-thumb-hover);
  }

  .quick-filter-btn, .quick-visualize-btn, .quick-target-btn, .quick-focus-btn {
    background: transparent;
    border: none;
    cursor: pointer;
    color: var(--text-dim);
    padding: 0.2rem;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    opacity: 0;
    transition: all 0.2s;
    position: relative;
  }

  /* PA/GA strip: less padding so icons sit closer than type/DPT singles. */
  .tt-addr-actions .quick-filter-btn,
  .tt-addr-actions .quick-visualize-btn,
  .tt-addr-actions .quick-target-btn,
  .tt-addr-actions .quick-focus-btn,
  .tt-addr-actions .quick-send-btn {
    padding: 0.05rem;
  }

  .quick-filter-btn:focus, .quick-filter-btn:focus-visible,
  .quick-visualize-btn:focus, .quick-visualize-btn:focus-visible,
  .quick-target-btn:focus, .quick-target-btn:focus-visible,
  .quick-focus-btn:focus, .quick-focus-btn:focus-visible {
    /* Beat .log-row:hover … opacity: 0.6 so the focus ring stays full strength. */
    opacity: 1 !important;
  }

  .quick-filter-btn.active,
  .quick-visualize-btn.active,
  .quick-target-btn.active,
  .quick-focus-btn.active {
    opacity: 1;
    color: var(--accent-primary);
  }

  /* Filter↔cancel swap is telegram-list only. Focus-panel shares
     .quick-filter-btn but uses the List icon (Telegram List tab parity). */
  .log-row .quick-filter-btn .cancel-icon {
    display: none;
  }

  .log-row .quick-filter-btn.active:hover .filter-icon {
    display: none;
  }

  .log-row .quick-filter-btn.active:hover .cancel-icon {
    display: block;
    color: var(--error); /* red for cancel */
  }

  .log-row:hover .quick-filter-btn:not(.active),
  .log-row:hover .quick-visualize-btn:not(.active),
  .log-row:hover .quick-target-btn:not(.active),
  .log-row:hover .quick-focus-btn:not(.active),
  .log-row.marked .quick-filter-btn:not(.active),
  .log-row.marked .quick-visualize-btn:not(.active),
  .log-row.marked .quick-target-btn:not(.active),
  .log-row.marked .quick-focus-btn:not(.active),
  .log-row.row-marked .quick-filter-btn:not(.active),
  .log-row.row-marked .quick-visualize-btn:not(.active),
  .log-row.row-marked .quick-target-btn:not(.active),
  .log-row.row-marked .quick-focus-btn:not(.active) {
    opacity: 0.6;
  }

  /* .quick-send-btn look lives in index.css (shared with Filter / Focus / overlays). */

  .quick-filter-btn:hover, .quick-visualize-btn:hover, .quick-target-btn:hover, .quick-focus-btn:hover {
    opacity: 1 !important;
    background: var(--bg-hover);
    color: var(--accent-primary);
    transform: scale(1.1);
  }

  /* Packed strip: no hover scale (would overlap neighbours). */
  .tt-addr-actions .quick-filter-btn:hover,
  .tt-addr-actions .quick-visualize-btn:hover,
  .tt-addr-actions .quick-target-btn:hover,
  .tt-addr-actions .quick-focus-btn:hover,
  .tt-addr-actions .quick-send-btn:hover {
    transform: none;
  }

  .quick-target-btn:hover {
    color: var(--accent-primary);
  }

  @keyframes fill-pause-label-fade {
    from { color: var(--text-main); }
    to { color: var(--text-dim); }
  }

  /* Context-hide pack: brief accent wash on the row that slides into place. */
  @keyframes pack-row-flash {
    0% { opacity: 1; }
    100% { opacity: 0; }
  }

  .pack-row-flash-wash {
    position: absolute;
    inset: 0;
    pointer-events: none;
    background: color-mix(in srgb, var(--accent-primary) 26%, transparent);
    animation: pack-row-flash 420ms ease-out forwards;
  }

  .fill-rubber-pause-label {
    position: absolute;
    display: flex;
    justify-content: center;
    align-items: center;
    font-style: italic;
    font-size: 0.75rem;
    font-weight: 500;
    pointer-events: none;
    white-space: nowrap;
    overflow: hidden;
    color: var(--text-dim);
    animation: fill-pause-label-fade 550ms ease-out forwards;
  }

  .jump-to-live-pill {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.85rem;
    border: 1px solid var(--accent-primary);
    border-radius: 999px;
    background: var(--accent-primary);
    color: white;
    font-size: 0.75rem;
    font-weight: 600;
    cursor: pointer;
    box-shadow: var(--shadow-lg);
    transition: transform 0.15s, filter 0.15s;
  }

  .jump-to-live-pill:hover {
    filter: brightness(1.08);
    transform: scale(1.03);
  }

  .marks-pill {
    display: flex;
    align-items: stretch;
    border: 1px solid color-mix(in srgb, var(--text-main) 45%, transparent);
    border-radius: 999px;
    background: var(--bg-panel);
    overflow: hidden;
  }

  .marks-pill button {
    display: flex;
    align-items: center;
    gap: 0.3rem;
    padding: 0.3rem 0.45rem;
    border: none;
    background: transparent;
    color: var(--text-dim);
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    transition: color 0.15s, background 0.15s;
  }

  .marks-pill button:first-child {
    padding-left: 0.6rem;
  }

  .marks-pill .marks-pill-clear {
    padding-right: 0.7rem;
    border-left: 1px solid var(--border-color);
  }

  .marks-pill button:hover:not(:disabled) {
    color: var(--accent-primary);
    background: var(--bg-hover);
  }

  .marks-pill button:disabled {
    opacity: 0.4;
    cursor: default;
  }


  .quick-filter-bar {
    border-bottom: 1px solid var(--border-subtle);
    transition: border-color 0.15s;
  }
  /* Idle and filtering share the exact same in-flow border — orange is only
     data-status-rule-fade (covers this 1px). No transparent swap, no height jump. */
  .quick-filter-bar.idle,
  .quick-filter-bar.filtering {
    border-bottom-color: var(--text-dim);
  }
  /* Focus ownership: class still marks state; orange is data-status-rule-fade. */
  .tt-col-header-status.filtering {
    border-bottom-color: var(--border-color);
  }

  /* Lock QF field rows so Δt DurationField and text inputs share one height. */
  .quick-filter-bar .quick-filter-bar-input {
    height: ${QUICK_FILTER_FIELD_H}px;
    box-sizing: border-box;
    line-height: 1.2;
    padding-top: 0;
    padding-bottom: 0;
  }
  .quick-filter-bar [data-duration-field] {
    height: ${QUICK_FILTER_FIELD_H}px !important;
    box-sizing: border-box !important;
    padding-top: 0 !important;
    padding-bottom: 0 !important;
  }

  .quick-filter-bar-toggle {
    background: transparent;
    border: none;
    cursor: pointer;
    color: var(--text-dim);
    padding: 0.05rem;
    border-radius: 4px;
    display: flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    transition: all 0.15s;
  }

  .quick-filter-bar-toggle:hover {
    background: var(--bg-hover);
    color: var(--accent-primary);
  }

  .quick-filter-bar-toggle.open {
    color: var(--accent-primary);
  }

  /* Float above scrolling column labels — same fill as the col header. */
  .tt-col-settings-float {
    background:
      linear-gradient(var(--bg-tag), var(--bg-tag)),
      var(--bg-panel);
    box-shadow: -6px 0 8px -2px color-mix(in srgb, var(--bg-tag) 85%, transparent);
  }
  .tt-col-settings-float:hover {
    background: var(--bg-hover);
  }
  .tt-col-settings-float.open {
    background:
      linear-gradient(var(--bg-tag), var(--bg-tag)),
      var(--bg-panel);
  }

  .quick-filter-bar-input {
    width: 100%;
    min-width: 0;
    background: var(--bg-tag);
    border: 1px solid var(--border-color);
    border-radius: 5px;
    padding: 0.25rem 0.45rem;
    color: var(--text-main);
    font-size: 0.72rem;
    font-family: var(--font-mono, monospace);
    outline: none;
    transition: border-color 0.15s;
  }

  .quick-filter-bar-input::placeholder {
    color: var(--text-dim);
    opacity: 0.32;
    font-style: italic;
    font-weight: 400;
  }

  .quick-filter-bar-input:focus {
    border-color: var(--accent-primary);
  }

  .quick-filter-bar-input.idle {
    background: var(--bg-dark);
  }

  .goto-time-popover {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.4rem;
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    box-shadow: var(--shadow-lg);
  }

  .goto-time-input {
    background: var(--bg-tag);
    border: 1px solid var(--border-color);
    border-radius: 5px;
    padding: 0.25rem 0.45rem;
    color: var(--text-main);
    font-size: 0.75rem;
    font-family: var(--font-mono, monospace);
    outline: none;
    transition: border-color 0.15s;
  }

  .goto-time-input:focus {
    border-color: var(--accent-primary);
  }

  .goto-time-go {
    background: var(--accent-primary);
    border: none;
    border-radius: 5px;
    padding: 0.3rem 0.7rem;
    color: white;
    font-size: 0.72rem;
    font-weight: 600;
    cursor: pointer;
    transition: filter 0.15s;
  }

  .goto-time-go:hover:not(:disabled) {
    filter: brightness(1.08);
  }

  .goto-time-go:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }

  /* Column reordering: the dragged header dims, and a bar on the hovered
     header shows the side the column will land on. */
  .header-col {
    cursor: grab;
  }

  .sort-header[data-repeat-blank] {
    text-decoration: underline dotted var(--accent-primary);
    text-underline-offset: 0.18em;
  }

  .header-col.drag-source {
    opacity: 0.4;
  }

  .header-col.drop-before {
    box-shadow: inset 3px 0 0 var(--accent-primary);
  }

  .header-col.drop-after {
    box-shadow: inset -3px 0 0 var(--accent-primary);
  }

  /* Optional column separators: hairline, very low contrast (layout-neutral). */
  [data-telegram-table][data-tt-col-sep] [data-tt-col-grid] > *:not(:last-child)::after {
    content: '';
    position: absolute;
    top: 0;
    right: 0;
    bottom: 0;
    width: 1px;
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    pointer-events: none;
    z-index: 1;
  }

  .col-resize-handle {
    position: absolute;
    top: 0;
    right: -4px;
    width: 8px;
    height: 100%;
    cursor: col-resize;
    z-index: 2;
    user-select: none;
  }

  .col-resize-handle::after {
    content: '';
    position: absolute;
    top: 20%;
    right: 3px;
    width: 2px;
    height: 60%;
    background: transparent;
    border-radius: 1px;
    transition: background 0.15s;
  }

  /* The grip is only 8px; hovering the header reveals the divider nearest the pointer. */
  .col-resize-handle.near::after,
  .col-resize-handle:hover::after {
    background: var(--accent-primary);
  }

/* Empty-edge ±: identical button layout; only visibility is hover-gated. */
button.tt-context-edge-slot {
  opacity: 0;
  pointer-events: none;
}
.log-row:hover button.tt-context-edge-slot,
button.tt-context-edge-slot:focus-visible,
button.tt-context-edge-slot[data-context-side-on] {
  opacity: 1;
  pointer-events: auto;
}
/* Idle row ±: dim via filter so it multiplies with edge-slot opacity
   (hidden stays hidden; row-hover idle edges match other idle buttons). */
button[data-context-flag]:not([data-context-side-on]) {
  filter: opacity(var(--tt-context-idle-opacity, 1));
}
button[data-context-flag]:not([data-context-side-on]):hover,
button[data-context-flag]:not([data-context-side-on]):focus-visible {
  filter: none;
}
${ROW_OUTLINE_FLASH_CSS}
.log-row > .${ROW_OUTLINE_FLASH_CLASS} {
  position: absolute;
  inset: 0;
  pointer-events: none;
  z-index: 4;
}
`;
if (!style.parentNode) document.head.appendChild(style);
