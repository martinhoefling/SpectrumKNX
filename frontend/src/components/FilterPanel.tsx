/* eslint-disable react-hooks/refs -- list selection keeps the latest order for key bindings */
import React, { useState, useMemo, useEffect, useLayoutEffect, useImperativeHandle, forwardRef, useCallback, memo, useRef } from 'react';
import { FloatingScrollArea } from './FloatingScrollArea';
import { onPaneDragEnd } from '../utils/paneDragLock';
import {
  invalidateSidePaneChrome,
  longestAddressEstimatePx,
  schedulePaneMeasure,
  sidePaneListMinWidthPx,
} from '../utils/sidePaneListMinWidth';
import { Filter, ChevronDown, ChevronRight, SlidersHorizontal, X, Crosshair, FolderInput, AlertTriangle, Power, FoldVertical, ListChecks, Plus, Minus, RotateCcw } from 'lucide-react';
import {
  type FilterOptions,
  type ActiveFilters,
  type FilterCounts,
  type FilterSet,
  type FilterableTelegram,
  DIRECTIONS,
  defaultFilterSets,
  emptyActiveFilters,
  cloneActiveFilters,
  FILTER_SET_NAME_PLACEHOLDER,
  type AddFilterSetOpts,
  dptKey,
  countSelections,
  clearCategorySelections,
  categoryHasSelections,
  countCategorySelections,
  isCategoryEnabled,
  toggleCategoryEnabled,
  syncCategoryPowers,
  clampQfDeltaToMax,
  countFacetFilterOptions,
  countFilterOptions,
  filtersForFacetCounts,
  hasActiveFilters,
  enabledFilters,
  appliedFilterSets,
  withFilterSetEnabledFromCategories,
  type FilterSection,
  READ_OUTCOME_UNANSWERED,
  READ_OUTCOME_ANSWERED_ONE,
  READ_OUTCOME_ANSWERED_MULTI,
  readTypeSelectionState,
  answeredReadSelectionState,
  readOutcomeSelected,
  toggleReadTypeParent,
  toggleAnsweredReadParent,
  toggleReadOutcome,
} from '../types/filters';
import type { Tristate } from '../utils/tristate';
import { compareKnxAddress } from '../utils/knxAddress';
import { panePropsEqual } from '../utils/paneMemo';
import { anyHasName } from './filterTreeLabel';
import { KnxAddressTree } from './KnxAddressTree';
import { FilterNestedTree, nestedSearchHidesLeaves } from './FilterNestedTree';
import { DptTypeTree } from './DptTypeTree';
import { TriCheckbox } from './TriCheckbox';
import { DurationField } from './DurationField';
import { FieldClearReserve } from './FieldClearButton';
import { dptWidthLabel } from '../utils/dpt';
import { SendToGaPopover } from './SendToGaPopover';
import { PANE_HEADER_H, filterStatusSearchNarrowFadeStyle } from './ResizablePane';
import { assignTargetColors, clearTargetColors, nextTargetColor, useTargetColors } from '../utils/targetColors';
import {
  COLLAPSIBLE_FILTER_SECTION_IDS,
  FILTER_SECTION_IDS,
  FILTER_TREE_IDS,
  emptyCategoryChromeMap,
  exclusiveSectionsMap,
  patchFilterPanelUi,
  readFilterPanelUi,
  resolveExclusiveOpenSection,
  type CategoryFilterChrome,
  type CategoryChromeMap,
  type CollapsibleFilterSectionId,
  type FilterChromeCategory,
  type SourceTreeView,
  type TargetTreeView,
  type SourceTargetOfSubView,
  type TargetDestinationOfSubView,
} from '../utils/filterPanelUi';
import { apiUrl } from '../utils/basePath';
import {
  mergeFocusEntries,
  unionActiveAddresses,
} from '../utils/focusBufferAssociation';
import {
  buildAddressGroupAssociationTree,
  buildDeviceToGasMap,
  buildDeviceToGasMapFromTelegrams,
  buildFlatAssociationBranches,
  buildFunctionTree,
  buildGaToDevicesMap,
  buildGaToDevicesMapFromTelegrams,
  buildLocationTree,
  buildTradeTree,
  filterNestedTreeByAddresses,
  liftLeavesToAssociationBranches,
  mergeAssociationLeafMaps,
} from '../utils/filterProjectTrees';
import { makeAnyTextMatcher } from '../utils/quickFilter';
import type { BuildingData } from './BuildingOverlay';
import type { Telegram } from '../hooks/useWebSocket';
import { EventTypeLabel } from './EventTypeLabel';
import { TtDirectionLabel } from './TtCellLabels';
import { ttAddrClass, ttAddrSubtitleClass, ttDptKeyClass, ttDptSubtitleClass, ttTypeClass } from '../utils/telegramCellStyles';
import { toggleButtonColors } from './filterControls';
import { useStickyChecked } from '../hooks/useStickyChecked';
import { applyToggleInDomain, applyToggleMany, checkboxGesture, checkboxTitle, flashLoss, lossGesture, soloExclusiveTurnOn, type ToggleGesture } from '../utils/toggleClick';
import { SiblingSelectionProvider, useSiblingSelection, type SiblingSelectionApi } from '../utils/siblingSelection';
import { SiblingLeafList } from './SiblingLeafList';
import { isPinnedFilterSet } from '../types/filters';
import { LeafQuickActions } from './telegramCell';
import { useCollapse } from '../hooks/useCollapse';
import {
  BadgeColumn,
  BadgeColumnScope,
  COUNT_PILL_STYLE,
  FilterCountBadge,
  sumCategoryMarkedTelegramCounts,
  widestFilterCount,
} from './BadgeColumn';

/** Matches Focus-panel icon/checkbox slot so the key line stays one row tall. */
const FILTER_LEAF_ICON_SLOT = '1.625rem';
/**
 * Horizontal pad inside leaf / tree rows. Category body already pads 0.75rem;
 * header telegram badges add this so they line up with row `BadgeColumn`s.
 */
const FILTER_LEAF_INLINE_PAD = '0.25rem';

/**
 * Animated fold for one filter-set's category stack (same motion as TT info/QF bars).
 * Stays mounted while closing so height can ease to zero.
 */
const FilterSetFold: React.FC<{
  open: boolean;
  /**
   * Category open → body may shrink into the set (scroll); kept through close.
   * Does not flex-grow — later sets / Time-Delta stay on this set's bottom edge.
   */
  fill: boolean;
  children: React.ReactNode;
}> = ({ open, fill, children }) => {
  const fold = useCollapse(open);
  if (!fold.mounted) return null;
  const shrink = fill && (open || fold.outer['data-collapse-phase'] === 'closing');
  return (
    <div
      {...fold.outer}
      data-filter-set-body=""
      style={shrink ? { flex: '1 1 auto', minHeight: 0 } : undefined}
    >
      <div
        {...fold.inner}
        style={shrink ? { flex: '1 1 auto', minHeight: 0, overflow: 'hidden' } : undefined}
      >
        {children}
      </div>
    </div>
  );
};

const rowActionBtnStyle: React.CSSProperties = {
  background: 'transparent', border: 'none', cursor: 'pointer',
  color: 'var(--text-dim)', padding: '0.15rem', borderRadius: '3px',
  display: 'flex', alignItems: 'center',
};

const LastSeenButton: React.FC<{ onClick: () => void }> = ({ onClick }) => (
  <button
    onClick={onClick}
    title="Toggle target"
    style={rowActionBtnStyle}
    onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
    onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
  >
    <Crosshair size={12} />
  </button>
);

/** Read-outcome leaf: colored suffix, then dimmed explanatory text in parentheses. */
function readOutcomeLeafLabel(text: string, suffix: string, suffixColor: string) {
  return (
    <span style={{ fontSize: '0.8125rem', display: 'inline-flex', alignItems: 'baseline', gap: '0.3rem' }}>
      <span style={{ color: suffixColor, fontWeight: 500 }}>{suffix}</span>
      <span style={{ color: 'var(--text-dim)' }}>({text})</span>
    </span>
  );
}

/** A filter reset restores this Time-Delta window; a fresh panel still starts empty. */
const FILTER_RESET_DELTA_MS = 1000;

function resetFilterValues(prev: ActiveFilters): ActiveFilters {
  return clampQfDeltaToMax(syncCategoryPowers({
    ...emptyActiveFilters(),
    deltaBeforeMs: FILTER_RESET_DELTA_MS,
    deltaAfterMs: FILTER_RESET_DELTA_MS,
    // Quick-Filter before/after is not part of the filter reset.
    qfDeltaBeforeMs: prev.qfDeltaBeforeMs,
    qfDeltaAfterMs: prev.qfDeltaAfterMs,
  }, prev));
}

/** Commit-on-blur DurationField wrapper for SP Time-Delta-Context max (ms). */
const DeltaMaxDurationField: React.FC<{
  valueMs: number;
  placeholder: string;
  ariaLabel: string;
  title: string;
  onCommit: (n: number) => void;
}> = ({ valueMs, placeholder, ariaLabel, title, onCommit }) => {
  const [draft, setDraft] = useState(valueMs > 0 ? String(valueMs) : '');
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- copy the committed max into the draft
    setDraft(valueMs > 0 ? String(valueMs) : '');
  }, [valueMs]);
  return (
    <DurationField
      col="sp-delta"
      unit="ms"
      value={draft}
      placeholder={placeholder}
      ariaLabel={ariaLabel}
      title={title}
      onChange={setDraft}
      onBlur={sanitized => {
        const n = sanitized.trim() === '' ? 0 : Math.floor(Number(sanitized));
        if (!Number.isFinite(n) || n < 0) return;
        setDraft(n > 0 ? String(n) : '');
        onCommit(n);
      }}
    />
  );
};

// ─── FilterPanel component ────────────────────────────────────────────────────

interface FilterPanelProps {
  options: FilterOptions;
  activeFilters: ActiveFilters;
  onFiltersChange: (f: ActiveFilters) => void;
  /** The pane is open. While it is closed, new counts alone do not render it. */
  active?: boolean;
  /**
   * Unfiltered buffer tallies (fallback / Focus). Leaf + header badges use
   * facet counts derived in-panel from `telegrams` + the open set’s marks.
   */
  counts?: FilterCounts;
  /**
   * Live buffer: Devices/Groups list buffer PAs/GAs, and Association
   * device→GA / GA→device pairs (merged with project KO links when loaded).
   */
  telegrams?: readonly FilterableTelegram[];
  onQuickLastSeen?: (address: string, mode: 'ga' | 'pa') => void;
  /** Focus-panel membership. A leaf's focus toggle reads and writes these. */
  focusGas?: readonly string[];
  focusDevices?: readonly string[];
  onFocusChange?: (addresses: string[], mode: 'ga' | 'pa') => void;
  /** Focus-filter toggles. These addresses filter the telegram list. */
  focusFilterGas?: readonly string[];
  focusFilterDevices?: readonly string[];
  onFocusFilterChange?: (addresses: string[], mode: 'ga' | 'pa') => void;
  /** Visualization membership. GA toggles plot those targets; device toggles plot their GAs. */
  visualizedGas?: readonly string[];
  visualizedDevices?: readonly string[];
  onVisualizedChange?: (addresses: string[], mode: 'ga' | 'pa') => void;
  /** Last-seen membership. One mode is on at a time; the other list is empty. */
  lastSeenGas?: readonly string[];
  lastSeenDevices?: readonly string[];
  onLastSeenChange?: (addresses: string[], mode: 'ga' | 'pa') => void;
  /** Shift/Alt on a toggle opens the matching pane. Focus also names the tab. */
  onNavigateFocus?: (mode: 'ga' | 'pa') => void;
  /**
   * Alt on a focus-filter icon opens the telegram list. `armed` is true when
   * that side still has a focus-filter toggle on after the click.
   */
  onFocusFilterNavigate?: (mode: 'ga' | 'pa', armed: boolean) => void;
  onNavigateVisualizer?: () => void;
  onNavigateLastSeen?: () => void;
  /**
   * Whether an ETS project is loaded. Source/target/DPT options are derived from
   * the project, so when it's absent (e.g. Home Assistant companion mode without
   * an uploaded project) filtering by them is unavailable. `undefined` means the
   * status isn't known yet, in which case no notice is shown.
   */
  projectLoaded?: boolean;
  /**
   * Project building from the app. Passed as `null` while it is still loading
   * or absent, so this pane does not fetch in parallel. Omitted, the pane
   * loads `/api/building` itself (its tests).
   */
  building?: BuildingData | null;
  /** Opens the project upload flow (Settings). Enables the notice's CTA button. */
  onUploadProject?: () => void;
  writeEnabled?: boolean;
  /** Jump from the send popover's last-value timestamp to the telegram list. */
  onGotoTelegram?: (telegram: Telegram) => void;
  /** GAs in the Write-to-bus panel — blue send icons in target trees. */
  sendPanelAddresses?: ReadonlySet<string>;
  /** GAs with an active send job — fuchsia send icons. */
  activeSendJobAddresses?: ReadonlySet<string>;
  /**
   * Master enable/disable of the whole filter set (#370, #436). When `false` the
   * list shows all telegrams while `activeFilters` is preserved. Absent behaves as
   * enabled; the toggle renders only when `onFiltersEnabledChange` is provided.
   */
  filtersEnabled?: boolean;
  onFiltersEnabledChange?: (enabled: boolean) => void;
  /**
   * Optional hint that an SP filter would apply. Prefer deriving from
   * `filtersEnabled` + applied filter sets; used as fallback without multi-sets.
   * Time-Delta is undimmed only while the SP actually filters.
   */
  contextPossible?: boolean;
  /** When set, shows a left-aligned ChevronRight in the header to collapse the pane. */
  onTogglePanel?: () => void;
  /**
   * Parent draws chevron / "Filter" / badge at a fixed position (App overlay).
   * Header bar height + border stay so the pane seam still lines up.
   */
  omitHeaderTitle?: boolean;
  /** Named AND-sets; OR'd when matching. Absent → no tab strip. */
  filterSets?: FilterSet[];
  activeFilterSetId?: string;
  onActiveFilterSetIdChange?: (id: string) => void;
  onFilterSetsChange?: (sets: FilterSet[]) => void;
  /** Insert empty set after a row / at start, or duplicate when opts.duplicateId is set. */
  onAddFilterSet?: (opts?: AddFilterSetOpts) => void;
  onRemoveFilterSet?: (id: string) => void;
  /** Content floor: checkbox + widest PA/GA + toggles + badge (+ tree chrome). */
  onContentMinWidthChange?: (px: number) => void;
}

/** Imperative master on/off (same as Power / count badge) for a parent-drawn badge. */
export type FilterPanelHandle = {
  toggleMaster: (e: React.MouseEvent) => void;
  /** Select and expand a filter set (e.g. Telegram List after a TT row filter click). */
  revealFilterSet: (id: string) => void;
};

/** Filter-set / category expand-chevron column — shared left edge for set + category headers. */
const FILTER_SET_CHEVRON_COL_PX = 18;
/** Horizontal padding inside the filter-set name field. */
export const FILTER_SET_NAME_PAD_X = '0.45rem';
/**
 * Left inset of name glyphs vs. the name-field edge (1px border + pad).
 * TT header "Filter" uses the same so it lines up with set names.
 */
export const FILTER_SET_NAME_TEXT_INSET = `calc(1px + ${FILTER_SET_NAME_PAD_X})`;
/** Fixed title column for Source/Target/Type/DPT so count badges share one left edge. */
const FILTER_CATEGORY_TITLE_COL = '4.5rem';
/** Selection-count column immediately after the title column. */
const FILTER_CATEGORY_COUNT_COL = '1.75rem';

/** Divider under a search field. `narrows` wins over `typed`. */
type SearchRule = 'idle' | 'typed' | 'narrows';

function searchRuleOf(raw: string, narrows: boolean): SearchRule {
  if (raw.length === 0) return 'idle';
  return narrows ? 'narrows' : 'typed';
}

function searchRuleColor(rule: SearchRule): string {
  // Narrows keeps a hard orange edge; soft fade hangs below via ::after.
  if (rule === 'narrows') return 'var(--warning)';
  if (rule === 'typed') return 'var(--text-dim)';
  return 'var(--border-color)';
}

/** True when `query` hides a leaf that Compact/Verdichten would still show. */
function addressQueryHides(
  leaves: readonly { address?: string; name?: string | null }[],
  query: string,
  keep: (address: string) => boolean,
): boolean {
  if (!query.trim()) return false;
  const match = makeAnyTextMatcher(query);
  return leaves.some(leaf => {
    const address = leaf.address ?? '';
    if (!address || !keep(address)) return false;
    return !match(address, leaf.name ?? '');
  });
}

interface SectionProps {
  id: string;
  title: string;
  children: React.ReactNode;
  /**
   * Category enable (Source/Target/Type/DPT/Time-Delta). Checkbox right of the
   * leading chevron — same column as the filter-set enable checkbox.
   */
  enabled?: boolean;
  onEnabledChange?: (enabled: boolean) => void;
  /** Ctrl/Cmd+click on the title (or enable control) clears this category's checkboxes / delta ms. */
  onClearSelections?: () => void;
  /** Whether this category currently has checkbox / delta selections. */
  hasSelections?: boolean;
  /** Checked entries in this category — badge immediately after the title column. */
  selectionCount?: number;
  /**
   * Sum of facet telegram tallies for checked leaves — right-aligned header badge.
   * Omit when counts are unavailable.
   */
  markedTelegramY?: number;
  enabledLabel?: string;
  disabledLabel?: string;
  /**
   * When false the section stays open with no chevron.
   */
  collapsible?: boolean;
  /**
   * Controlled open state for collapsible categories (exclusive accordion).
   * Ignored when `collapsible={false}`.
   */
  open?: boolean;
  /**
   * Gray inset frame, independent of `open` so it can move on mousedown
   * before the fold starts on mouseup. Source/Target/Type/DPT only.
   */
  framed?: boolean;
  /** Preview the frame for the pending open state (mousedown). */
  onFrameIntent?: (nextOpen: boolean) => void;
  /** Parent closes siblings when this opens; also handles nested-tree collapse. */
  onOpenChange?: (open: boolean) => void;
  /**
   * Fixed chrome under the header (view tabs, then search row). Stays outside
   * the scrollable body; a divider separates it from the list below.
   */
  toolbar?: React.ReactNode;
  /**
   * Divider under the search row: idle (empty field), typed (text, list
   * unchanged), narrows (the text hides at least one row).
   */
  searchRule?: SearchRule;
  /**
   * Chevron before enable-checkbox/title (filter-set column alignment).
   * Source/Target/Type/DPT and Time-Delta use this; trailing chevron is legacy-only.
   */
  leadingChevron?: boolean;
  /**
   * When open, may use remaining pane height for scrolling (category accordion),
   * but size to content first — never stretch taller than the list.
   * Time-Delta stays content-sized (`false`).
   */
  growWhenOpen?: boolean;
  /**
   * Visual-only dim (e.g. Time-Delta while SP is not filtering). Controls stay
   * interactive; Power state is unchanged.
   */
  appearanceDimmed?: boolean;
}

/** Power look: filled when on+selected; blue outline when on+empty; blue icon when off+selected. */
// eslint-disable-next-line react-refresh/only-export-components -- shared Power-button style
export function categoryPowerStyle(enabled: boolean, hasSelections: boolean): React.CSSProperties {
  const filled = enabled && hasSelections;
  const accent = enabled || hasSelections;
  return {
    background: filled ? 'var(--accent-primary)' : 'transparent',
    border: `1px solid ${enabled ? 'var(--accent-primary)' : 'var(--border-hover)'}`,
    cursor: 'pointer',
    flexShrink: 0,
    color: filled ? 'white' : accent ? 'var(--accent-primary)' : 'var(--text-dim)',
    display: 'flex',
    alignItems: 'center',
    padding: '0.15rem',
    borderRadius: '999px',
  };
}

/**
 * Footprint of FilterMasterToggle (13px icon + 0.25rem pad + 1px border).
 * Set / Time-Delta checkboxes sit centered in this slot so they share the
 * TT header Power column before "Filter".
 */
export const FILTER_ENABLE_CONTROL_PX = 23;

// eslint-disable-next-line react-refresh/only-export-components -- shared enable-control slot style
export const filterEnableControlSlotStyle: React.CSSProperties = {
  width: FILTER_ENABLE_CONTROL_PX,
  height: FILTER_ENABLE_CONTROL_PX,
  flexShrink: 0,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  boxSizing: 'border-box',
};

export interface CategoryPowerToggleProps {
  enabled: boolean;
  hasSelections: boolean;
  onClick: (e: React.MouseEvent) => void;
  title: string;
  ariaLabel?: string;
  /** Icon size; category sections use 12, denser chrome may use 11. */
  iconSize?: number;
  style?: React.CSSProperties;
  /**
   * Empty + off stays operable (QF master). Default: SP categories — inactive
   * empty is aria-disabled; caller usually no-ops the click.
   */
  allowEnableEmpty?: boolean;
}

/**
 * Compact Power on/off (category / QF column) — same look as FilterPanel sections.
 * Inactive + empty cannot be turned on unless `allowEnableEmpty` (caller no-op);
 * armed keeps content.
 */
export const CategoryPowerToggle: React.FC<CategoryPowerToggleProps> = ({
  enabled,
  hasSelections,
  onClick,
  title,
  ariaLabel,
  iconSize = 12,
  style,
  allowEnableEmpty = false,
}) => (
  <button
    type="button"
    onClick={onClick}
    title={title}
    aria-label={ariaLabel ?? title}
    aria-pressed={enabled}
    aria-disabled={!enabled && !hasSelections && !allowEnableEmpty ? true : undefined}
    data-power={hasSelections ? (enabled ? 'on' : 'armed') : 'off'}
    style={{
      ...categoryPowerStyle(enabled, hasSelections),
      transition: 'background 0.15s, border-color 0.15s, color 0.15s',
      ...style,
    }}
  >
    <Power size={iconSize} strokeWidth={2.5} aria-hidden />
  </button>
);

export interface FilterMasterToggleProps {
  filtersEnabled: boolean;
  onClick: (e: React.MouseEvent) => void;
  title: string;
  ariaLabel: string;
  style?: React.CSSProperties;
}

/** Global filter master — only on / off (no armed / selection coupling). */
export const FilterMasterToggle: React.FC<FilterMasterToggleProps> = ({
  filtersEnabled,
  onClick,
  title,
  ariaLabel,
  style,
}) => {
  return (
    <button
      type="button"
      onClick={onClick}
      title={title}
      aria-label={ariaLabel}
      aria-pressed={filtersEnabled}
      data-power={filtersEnabled ? 'on' : 'off'}
      style={{
        background: filtersEnabled ? 'var(--accent-primary)' : 'transparent',
        border: `1px solid ${filtersEnabled ? 'var(--accent-primary)' : 'var(--border-hover)'}`,
        cursor: 'pointer',
        flexShrink: 0,
        color: filtersEnabled ? 'white' : 'var(--text-dim)',
        display: 'flex',
        alignItems: 'center',
        width: FILTER_ENABLE_CONTROL_PX,
        height: FILTER_ENABLE_CONTROL_PX,
        padding: 0,
        justifyContent: 'center',
        boxSizing: 'border-box',
        borderRadius: '999px',
        transition: 'background 0.15s, border-color 0.15s, color 0.15s',
        ...style,
      }}
    >
      <Power size={13} strokeWidth={2.5} aria-hidden={true} style={{ flexShrink: 0, display: 'block' }} />
    </button>
  );
};

const Section: React.FC<SectionProps> = ({
  id, title, children, enabled, onEnabledChange, onClearSelections,
  hasSelections = false, selectionCount = 0,
  markedTelegramY,
  enabledLabel, disabledLabel,
  collapsible = true, open: openProp = false, framed = false, onFrameIntent, onOpenChange, toolbar, searchRule = 'idle',
  leadingChevron = false, growWhenOpen = true,
  appearanceDimmed = false,
}) => {
  const open = collapsible ? openProp : true;
  const collapseCategory = () => {
    if (!collapsible) return;
    onOpenChange?.(false);
  };
  const toggle = () => {
    if (!collapsible) return;
    onOpenChange?.(!open);
  };
  const showPower = typeof onEnabledChange === 'function' && enabledLabel != null && disabledLabel != null;
  const powerTitle = enabled ? enabledLabel : disabledLabel;
  // Off categories dim (including leading-chevron Source/Target/… rows).
  // Whole-section appearanceDimmed is on the wrapper; keep title/power rules local.
  const powerDimmed = showPower && !enabled;
  /** Empty or powered-off categories: name looks inactive. */
  const titleDimmed = powerDimmed || !hasSelections;
  const clearSelections = () => {
    onClearSelections?.();
    if (collapsible) collapseCategory();
  };
  const titleClick = (e: React.MouseEvent) => {
    if ((e.ctrlKey || e.metaKey) && onClearSelections) {
      clearSelections();
      return;
    }
    if (collapsible) toggle();
  };
  // Frame leads the fold: mousedown draws or removes it, mouseup starts the
  // height animation. Pointer events cover a release outside the header;
  // mouse events cover tests and browsers that do not emit a pointer first.
  const headerPress = useRef(false);
  const committedByPress = useRef(false);
  const frameLeadsFold = collapsible && id !== 'delta' && !!onFrameIntent;
  const armHeaderPress = (e: React.MouseEvent) => {
    if (!frameLeadsFold || e.button !== 0 || headerPress.current) return;
    if ((e.target as Element | null)?.closest?.('[role="checkbox"]')) return;
    headerPress.current = true;
    const clear = (e.ctrlKey || e.metaKey) && !!onClearSelections;
    if (clear) {
      if (open) onFrameIntent?.(false);
    } else {
      onFrameIntent?.(!open);
    }
    const pointerId = (e.nativeEvent as Partial<PointerEvent>).pointerId;
    const headerEl = e.currentTarget as HTMLElement;
    if (typeof pointerId === 'number' && headerEl.setPointerCapture) {
      try { headerEl.setPointerCapture(pointerId); } catch { /* already released */ }
    }
  };
  const commitHeaderPress = (e: React.MouseEvent) => {
    if (!headerPress.current || e.button !== 0) return;
    headerPress.current = false;
    // The click is a later task (after React has re-rendered). Keep the flag
    // until that click, or it toggles back with the new open state.
    committedByPress.current = true;
    titleClick(e);
  };
  const onHeaderClick = (e: React.MouseEvent) => {
    // Release already started the fold. A real click (detail > 0) follows in
    // a later task; a bare click() in tests has detail 0 and still toggles.
    if (committedByPress.current && e.detail > 0) {
      committedByPress.current = false;
      return;
    }
    committedByPress.current = false;
    titleClick(e);
  };
  const titleHint = onClearSelections
    ? (collapsible
      ? `${title} · Ctrl clears selections and collapses`
      : `${title} · Ctrl clears values`)
    : title;
  const enableTitle = onClearSelections
    ? `${powerTitle} · Ctrl clears ${collapsible ? 'selections and collapses' : 'values'}`
    : (powerTitle ?? title);
  const onEnableClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if ((e.ctrlKey || e.metaKey) && onClearSelections) {
      clearSelections();
      return;
    }
    // Inactive + empty cannot be turned on; active becomes inactive when emptied.
    if (!enabled && !hasSelections) return;
    onEnabledChange!(!enabled);
  };
  // Leading chevron: enable checkbox shares the filter-set checkbox column.
  const powerButton = !showPower ? null : (
    <span style={filterEnableControlSlotStyle}>
      <TriCheckbox
        state={enabled ? 'on' : 'off'}
        label={powerTitle ?? title}
        title={enableTitle}
        // Empty category / Time-Delta window: show off and non-interactive.
        disabled={!hasSelections}
        onChange={(_t, e) => onEnableClick(e)}
      />
    </span>
  );
  const sectionOpen = open || !collapsible;
  const fold = useCollapse(sectionOpen);
  const closing = fold.outer['data-collapse-phase'] === 'closing';
  const headerHighlighted = collapsible && open;
  const deltaTop = id === 'delta';
  // Open categories: content height, shrink into remaining space when the list
  // is taller (scroll). Never flex-grow — that made the unfold animate to the
  // empty pane height instead of the content max. Time-Delta stays fixed-size.
  // Keep the shrink box through the close animation so height eases from current size.
  const fills = collapsible && growWhenOpen && (open || closing);
  const chevron = collapsible
    ? (open
      ? <ChevronDown size={14} style={{ flexShrink: 0, color: 'var(--text-dim)' }} aria-hidden />
      : <ChevronRight size={14} style={{ flexShrink: 0, color: 'var(--text-dim)' }} aria-hidden />)
    : null;
  const countBadge = selectionCount > 0 ? (
    <span
      data-category-selection-count=""
      aria-hidden
      style={{
        ...COUNT_PILL_STYLE,
        fontSize: '0.75rem',
        lineHeight: 1,
        padding: '0.15rem 0.45rem',
        minWidth: FILTER_CATEGORY_COUNT_COL,
        margin: '-0.2rem 0',
        boxSizing: 'border-box',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontVariantNumeric: 'tabular-nums',
        background: 'color-mix(in srgb, currentColor 15%, transparent)',
        border: '1px solid color-mix(in srgb, currentColor 30%, transparent)',
        color: 'inherit',
      }}
    >
      {selectionCount}
    </span>
  ) : null;
  // Open Source/Target/Type/DPT: gray frame on top, right, and bottom.
  // `framed` updates on mousedown; the fold waits for mouseup. Drawn as an
  // inset overlay so the box size stays put. Distinct from an open set's
  // accent edges. Time-Delta keeps a single top rule only.
  const categoryFrame = !deltaTop && framed;
  const frameStroke = '2px solid var(--border-hover)';
  const wrapperStyle: React.CSSProperties = fills
    ? {
        flex: '0 1 auto',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        borderBottom: '1px solid var(--border-color)',
        // Whole category (header + Power + body) when SP context is inactive.
        opacity: appearanceDimmed ? 0.55 : 1,
      }
    : {
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        borderTop: deltaTop ? '1px solid var(--border-color)' : undefined,
        borderBottom: deltaTop ? 'none' : '1px solid var(--border-color)',
        opacity: appearanceDimmed ? 0.55 : 1,
      };
  return (
    <div data-filter-category={id} data-appearance-dimmed={appearanceDimmed ? '' : undefined} style={wrapperStyle}>
      <div
        role={collapsible ? 'button' : undefined}
        tabIndex={collapsible ? 0 : undefined}
        aria-expanded={collapsible ? open : undefined}
        aria-label={collapsible ? title : undefined}
        title={titleHint}
        onClick={frameLeadsFold ? onHeaderClick : titleClick}
        onMouseDown={frameLeadsFold ? armHeaderPress : undefined}
        onMouseUp={frameLeadsFold ? commitHeaderPress : undefined}
        onPointerDown={frameLeadsFold ? armHeaderPress : undefined}
        onPointerUp={frameLeadsFold ? commitHeaderPress : undefined}
        onKeyDown={collapsible ? (e => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            titleClick(e as unknown as React.MouseEvent);
          }
        }) : undefined}
        style={{
          display: 'flex', alignItems: 'center', gap: leadingChevron ? '0.5rem' : '0.45rem',
          width: '100%',
          boxSizing: 'border-box',
          // Same left pad / vertical rhythm as the filter-set header row.
          padding: leadingChevron ? '0.6rem 0.75rem' : '0.55rem 0.75rem',
          flexShrink: 0,
          cursor: collapsible || onClearSelections ? 'pointer' : 'default',
          background: headerHighlighted ? 'var(--bg-tag)' : 'transparent',
          borderBottom: headerHighlighted ? '1px solid var(--border-color)' : 'none',
        }}
      >
        {leadingChevron && (
          <span
            aria-hidden
            data-category-chevron=""
            style={{
              // Same left column as the filter-set expand chevron.
              width: FILTER_SET_CHEVRON_COL_PX, flexShrink: 0, display: 'flex',
              alignItems: 'center', justifyContent: 'center',
              color: 'var(--text-dim)',
            }}
          >
            {chevron}
          </span>
        )}
        {powerButton}
        {leadingChevron && !deltaTop ? (
          <>
            {/* Fixed title width → badge sits right of the title, badges stack vertically. */}
            <span
              data-category-title=""
              style={{
                flexShrink: 0,
                width: FILTER_CATEGORY_TITLE_COL,
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                opacity: powerDimmed ? 0.55 : 1,
                color: titleDimmed ? 'var(--text-dim)' : 'var(--text-main)',
                fontWeight: 600, fontSize: '0.8125rem',
                cursor: 'inherit',
              }}
            >
              {title}
            </span>
            <span
              data-category-selection-count-slot=""
              style={{
                flexShrink: 0,
                width: FILTER_CATEGORY_COUNT_COL,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'flex-start',
                opacity: powerDimmed ? 0.55 : 1,
                color: titleDimmed ? 'var(--text-dim)' : 'var(--text-main)',
              }}
            >
              {countBadge}
            </span>
          </>
        ) : (
          <span
            style={{
              flex: 1, minWidth: 0,
              overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              opacity: powerDimmed ? 0.55 : 1,
              color: titleDimmed ? 'var(--text-dim)' : 'var(--text-main)',
              fontWeight: 600, fontSize: '0.8125rem',
              cursor: 'inherit',
            }}
          >
            {title}
          </span>
        )}
        {/* Sum of marked-leaf telegram tallies — same right column as leaf badges. */}
        {leadingChevron && !deltaTop && markedTelegramY != null && (
          <span
            data-category-telegram-count=""
            style={{
              marginLeft: 'auto',
              // Body 0.75rem + leaf/tree row 0.25rem — keep header badge on that edge.
              marginRight: FILTER_LEAF_INLINE_PAD,
              flexShrink: 0,
              display: 'inline-flex',
              alignItems: 'center',
              opacity: powerDimmed ? 0.55 : 1,
            }}
          >
            <BadgeColumn>
              <FilterCountBadge y={markedTelegramY} />
            </BadgeColumn>
          </span>
        )}
        {!leadingChevron && (
          <span
            aria-hidden
            style={{
              width: 14, flexShrink: 0, display: 'flex',
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            {chevron}
          </span>
        )}
      </div>
      {fold.mounted && (
        <div
          {...fold.outer}
          data-filter-category-fold={id}
          style={fills ? { flex: '0 1 auto', minHeight: 0 } : undefined}
        >
          <div
            {...fold.inner}
            style={fills
              ? { flex: '0 1 auto', minHeight: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column' }
              : undefined}
          >
            {toolbar != null && (
              <div
                data-filter-category-chrome={id}
                data-search-rule={searchRule}
                style={{
                  flexShrink: 0,
                  padding: '0.45rem 0.75rem 0.55rem',
                  borderBottom: `1px solid ${searchRuleColor(searchRule)}`,
                  // Category content stays full strength even when Power is off.
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '0.45rem',
                }}
              >
                {toolbar}
              </div>
            )}
            {/* Fade overlays the category body — no in-flow height (avoids a
                white gap under the search rule when the wash turns transparent). */}
            <div style={{
              position: 'relative',
              ...(fills
                ? { flex: '0 1 auto', minHeight: 0, display: 'flex', flexDirection: 'column' as const }
                : { flexShrink: 0 }),
            }}>
              {searchRule === 'narrows' && (
                <div
                  aria-hidden
                  data-search-rule-fade=""
                  style={filterStatusSearchNarrowFadeStyle()}
                />
              )}
              {collapsible && growWhenOpen ? (
                <FloatingScrollArea
                  frameProps={{ 'data-filter-category-body': id } as React.HTMLAttributes<HTMLDivElement>}
                  frameStyle={{ flex: '0 1 auto', minHeight: 0 }}
                  style={{
                    padding: toolbar != null ? '0.45rem 0.75rem 0.75rem' : '0 0.75rem 0.75rem',
                  }}
                >
                  {children}
                </FloatingScrollArea>
              ) : (
                <div
                  data-filter-category-body={id}
                  style={{
                    flexShrink: 0,
                    padding: toolbar != null ? '0.45rem 0.75rem 0.75rem' : '0 0.75rem 0.75rem',
                  }}
                >
                  {children}
                </div>
              )}
            </div>
          </div>
        </div>
      )}
      {categoryFrame && (
        <div
          aria-hidden
          data-filter-category-frame=""
          style={{
            position: 'absolute',
            // Cover the static 1px bottom rule so the stroke stays one line
            // without growing the category.
            top: 0,
            right: 0,
            bottom: -1,
            left: 0,
            pointerEvents: 'none',
            zIndex: 1,
            borderTop: frameStroke,
            borderRight: frameStroke,
            borderBottom: frameStroke,
          }}
        />
      )}
    </div>
  );
};

/** Text filter / Compact / Verdichten — one autarkic instance per category. */
const CategoryFilterBar: React.FC<{
  category: FilterChromeCategory;
  chrome: CategoryFilterChrome;
  onChange: (patch: Partial<CategoryFilterChrome>) => void;
  compactReady: boolean;
  /** Ctrl/Cmd-click Compact while on: re-seed sticky list from current marks. */
  onCompactRefresh?: () => void;
}> = ({ category, chrome, onChange, compactReady, onCompactRefresh }) => (
  <div
    data-filter-search-row=""
    data-filter-category-bar={category}
    style={{
      boxSizing: 'border-box',
      display: 'flex', alignItems: 'center', gap: '0.35rem',
    }}
  >
    <div style={{
      flex: 1, display: 'flex', alignItems: 'center', gap: '0.35rem',
      background: 'var(--bg-tag)', border: '1px solid var(--border-color)',
      borderRadius: '6px', padding: '0.2rem 0.45rem',
      transition: 'border-color 0.2s', minWidth: 0,
      height: '1.7rem', boxSizing: 'border-box',
    }}>
      <Filter size={12} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
      <input
        type="text"
        placeholder="filter..."
        value={chrome.search}
        onChange={e => onChange({ search: e.target.value })}
        style={{
          background: 'transparent', border: 'none', outline: 'none',
          color: 'var(--text-main)', fontSize: '0.75rem', width: '100%',
          fontFamily: 'inherit',
          minWidth: 0,
          lineHeight: 1.2,
        }}
      />
      <FieldClearReserve
        visible={Boolean(chrome.search)}
        onClear={() => onChange({ search: '' })}
        size={10}
      />
    </div>
    <button
      type="button"
      aria-label="Compact"
      aria-pressed={chrome.checkedOnly}
      disabled={!compactReady}
      title={compactReady
        ? (chrome.checkedOnly
          ? 'Show marked entries — Ctrl-click refreshes (drops unselected)'
          : 'Show marked entries')
        : 'Mark an entry to compact the list'}
      onClick={(e) => {
        if (!compactReady) return;
        if ((e.ctrlKey || e.metaKey) && chrome.checkedOnly) {
          e.preventDefault();
          onCompactRefresh?.();
          return;
        }
        onChange({ checkedOnly: !chrome.checkedOnly });
      }}
      style={{
        flexShrink: 0,
        borderRadius: '6px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '1.7rem',
        height: '1.7rem',
        padding: 0,
        cursor: compactReady ? 'pointer' : 'not-allowed',
        opacity: compactReady ? 1 : 0.4,
        ...toggleButtonColors(chrome.checkedOnly),
      }}
    >
      <ListChecks size={13} />
    </button>
    <button
      type="button"
      aria-label="Verdichten"
      aria-pressed={chrome.verdichten}
      title="Hide entries with no telegrams"
      onClick={() => onChange({ verdichten: !chrome.verdichten })}
      style={{
        flexShrink: 0,
        cursor: 'pointer',
        borderRadius: '6px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: '1.7rem',
        height: '1.7rem',
        padding: 0,
        ...toggleButtonColors(chrome.verdichten),
      }}
    >
      <FoldVertical size={13} />
    </button>
  </div>
);

interface OptionRowProps {
  label: string;
  sublabel?: string;
  /**
   * Source/Target/DPT leaf chrome: key + controls on line 1, name/description
   * full-width on line 2 (Focus-panel parity).
   */
  leafRole?: 'source' | 'target' | 'dpt';
  /** Replaces the key cell (Type/Direction labels). Ignored when `leafRole` styles the key. */
  labelContent?: React.ReactNode;
  checked: boolean;
  /** Tri-state override (Read parent / answered mid-node). Defaults from `checked`. */
  checkState?: Tristate;
  /** Extra left indent for nested Type leaves under Read. */
  indentPx?: number;
  /** y — unfiltered buffer hits for this leaf. */
  count?: number;
  /** Keep trailing icons visible without hover (a toggle is on, or a colour is set). */
  pinActions?: boolean;
  /** x — SP-filtered buffer hits for this leaf. Absent → show y only. */
  filteredCount?: number;
  /** Plain / modifier toggle. */
  onToggle: (e?: React.MouseEvent) => void;
  /** Row click selects the leaf. Checkbox, send, and toggles do not. */
  onRowSelect?: (e: React.MouseEvent) => void;
  /** When set, wash comes from the sibling-selection context for this list. */
  selectionGroup?: string;
  selectionKey?: string;
  onRemove?: () => void;
  /** Content immediately after the address key (send-to-GA). */
  afterAddress?: React.ReactNode;
  /**
   * Trailing quick actions (last-seen). Visible while hovered; permanently
   * while the leaf is selected (Focus-panel parity).
   */
  actions?: React.ReactNode;
  /** Renders the row dimmed: selected, but currently switched off (#437). */
  muted?: boolean;
  /** Colour swatch of the entry (#509); a click moves on to the next colour. */
  swatch?: { color: string | null; onClick: () => void };
  /**
   * Source/Target: keep an empty name line so leaves share one height.
   * Off when the list has no ETS names (no project).
   */
  reserveNameLine?: boolean;
}

export const OptionRow: React.FC<OptionRowProps> = ({
  label, sublabel, leafRole, labelContent, checked, checkState, indentPx = 0,
  count, onToggle, onRowSelect, selectionGroup, selectionKey,
  onRemove, afterAddress, actions, muted, swatch, pinActions = false,
  reserveNameLine = false,
}) => {
  const [hovered, setHovered] = useState(false);
  const sel = useSiblingSelection();
  const rowSelected = !!(
    selectionGroup && selectionKey && sel?.group === selectionGroup && sel.keys.includes(selectionKey)
  );
  const rowLatest = rowSelected && sel?.last === selectionKey;
  const showActions = checked || hovered || pinActions || Boolean(swatch?.color) || rowSelected;
  const rowBackground = rowLatest
    ? 'color-mix(in srgb, var(--accent-primary) 34%, transparent)'
    : rowSelected
      ? 'color-mix(in srgb, var(--accent-primary) 16%, transparent)'
      : hovered
        ? 'var(--bg-hover)'
        : 'transparent';
  const runToggle = (e?: React.MouseEvent) => {
    if (e && (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey)) e.preventDefault();
    onToggle(e);
  };
  const tri: Tristate = checkState ?? (checked ? 'on' : 'off');
  const keyNode = leafRole === 'source' || leafRole === 'target' ? (
    <div
      className={ttAddrClass(leafRole)}
      title={label}
      style={{
        height: '1rem', lineHeight: '1rem',
        flexShrink: 0, whiteSpace: 'nowrap',
      }}
    >
      {label}
    </div>
  ) : leafRole === 'dpt' ? (
    <span
      className={ttDptKeyClass()}
      title={label}
      style={{ height: '1rem', lineHeight: '1rem' }}
    >
      {label}
    </span>
  ) : (
    labelContent ?? (
      <div
        title={label}
        style={{
          height: '1rem', lineHeight: '1rem',
          fontSize: '0.8125rem', color: 'var(--text-main)', fontFamily: "'JetBrains Mono', monospace",
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}
      >
        {label}
      </div>
    )
  );
  const subTitle = (sublabel ?? '').trim();
  const showSub = leafRole === 'source' || leafRole === 'target'
    ? Boolean(subTitle) || reserveNameLine
    : leafRole != null || sublabel !== undefined;
  const subClass = leafRole === 'source' || leafRole === 'target'
    ? ttAddrSubtitleClass(leafRole)
    : leafRole === 'dpt'
      ? ttDptSubtitleClass()
      : undefined;

  return (
    <div
      data-filter-leaf=""
      data-leaf-selected={rowSelected ? '' : undefined}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '0.35rem',
        borderRadius: '6px', transition: 'background 0.15s',
        // Flat lists / Type have no tree chevron — keep flush; nest via indentPx.
        padding: `0.28rem 0.25rem 0.28rem ${0.25 + indentPx / 16}rem`,
        opacity: muted ? 0.5 : 1,
        background: rowBackground,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div
        onClick={e => runToggle(e)}
        style={{
          flexShrink: 0, height: FILTER_LEAF_ICON_SLOT, cursor: 'pointer',
          display: 'flex', alignItems: 'center', userSelect: 'none',
        }}
      >
        <TriCheckbox
          state={tri}
          label={label}
          title={checkboxTitle('Toggle filter')}
          onChange={(_target, e) => runToggle(e)}
        />
      </div>

      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0,
          minHeight: FILTER_LEAF_ICON_SLOT,
        }}>
          <div
            data-filter-addr-cluster=""
            onClick={e => (onRowSelect ? onRowSelect(e) : runToggle(e))}
            style={{
              display: 'inline-flex', alignItems: 'center', gap: '0.2rem',
              flexShrink: 0, cursor: 'pointer', userSelect: 'none',
            }}
          >
            {keyNode}
            {afterAddress && (
              <div onClick={e => e.stopPropagation()}>{afterAddress}</div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }} aria-hidden />

          {swatch && (
            <button
              onClick={swatch.onClick}
              aria-label={`Colour of ${label}`}
              title={swatch.color
                ? 'Telegrams to this address are marked in this colour - click for the next colour'
                : 'Mark telegrams to this address with a colour'}
              style={{
                width: 14, height: 14, flexShrink: 0, padding: 0, borderRadius: '50%', cursor: 'pointer',
                background: swatch.color ?? 'transparent',
                border: swatch.color ? `1.5px solid ${swatch.color}` : '1.5px dashed var(--text-dim)',
                opacity: showActions ? 1 : 0, transition: 'opacity 0.15s',
                pointerEvents: showActions ? 'auto' : 'none',
              }}
            />
          )}

          {actions && (
            <div
              data-filter-leaf-actions=""
              onClick={e => e.stopPropagation()}
              style={{
                display: 'flex', alignItems: 'center', flexShrink: 0,
                opacity: showActions ? 1 : 0, transition: 'opacity 0.15s',
                pointerEvents: showActions ? 'auto' : 'none',
              }}
            >
              {actions}
            </div>
          )}

          {count !== undefined && (
            <BadgeColumn>
              <FilterCountBadge y={count} showZero />
            </BadgeColumn>
          )}

          {onRemove && (
            <button
              onClick={onRemove}
              title="Remove filter"
              style={{
                background: 'transparent', border: 'none', cursor: 'pointer',
                color: 'var(--text-dim)', padding: '0.2rem', borderRadius: '4px',
                display: 'flex', alignItems: 'center', transition: 'all 0.2s',
              }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--error)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
            >
              <X size={14} />
            </button>
          )}
        </div>

        {showSub && (
          <div
            className={subClass}
            title={subTitle || undefined}
            onClick={e => (onRowSelect ? onRowSelect(e) : runToggle(e))}
            style={{
              cursor: 'pointer', userSelect: 'none',
              ...(subClass ? undefined : {
                fontSize: '0.65rem', color: 'var(--text-dim)',
                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
              }),
            }}
          >
            {subTitle || '\u00A0'}
          </div>
        )}
      </div>
    </div>
  );
};

function uniqueTelegramAddresses(
  telegrams: readonly { source_address?: string; target_address?: string }[] | undefined,
  field: 'source_address' | 'target_address',
): string[] {
  if (!telegrams?.length) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const t of telegrams) {
    const a = t[field];
    if (!a || seen.has(a)) continue;
    seen.add(a);
    out.push(a);
  }
  return out;
}

const TreeViewSwitch = <T extends string>({
  value, options, onChange,
}: {
  value: T;
  options: { id: T; label: string; disabled?: boolean; title?: string }[];
  onChange: (next: T) => void;
}) => (
  <div
    role="tablist"
    style={{
      display: 'flex', gap: '0.2rem',
      padding: '0.12rem', borderRadius: '7px', background: 'var(--bg-tag)',
      minWidth: 0,
    }}
  >
    {options.map(opt => {
      const active = value === opt.id;
      const disabled = !!opt.disabled;
      return (
        <button
          key={opt.id}
          type="button"
          role="tab"
          aria-selected={active}
          aria-disabled={disabled || undefined}
          disabled={disabled}
          title={opt.title}
          onClick={() => !disabled && onChange(opt.id)}
          style={{
            flex: 1, border: 'none', minWidth: 0,
            padding: '0.2rem 0.3rem', borderRadius: '5px',
            fontSize: '0.65rem', fontWeight: 600,
            cursor: disabled ? 'not-allowed' : 'pointer',
            opacity: disabled ? 0.4 : 1,
            background: active ? 'var(--bg-panel)' : 'transparent',
            color: active ? 'var(--text-main)' : 'var(--text-dim)',
            boxShadow: active ? '0 0 0 1px var(--border-color)' : 'none',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
          }}
        >
          {opt.label}
        </button>
      );
    })}
  </div>
);

// Memoized: the pane lists every address of the project, and renders for its
// own props — not with each render of the page around it.
export const FilterPanel = memo(forwardRef<FilterPanelHandle, FilterPanelProps>(function FilterPanel({
  options,
  activeFilters,
  onFiltersChange,
  counts,
  telegrams,
  onQuickLastSeen,
  focusGas,
  focusDevices,
  onFocusChange,
  focusFilterGas,
  focusFilterDevices,
  onFocusFilterChange,
  visualizedGas,
  visualizedDevices,
  onVisualizedChange,
  lastSeenGas,
  lastSeenDevices,
  onLastSeenChange,
  onNavigateFocus,
  onFocusFilterNavigate,
  onNavigateVisualizer,
  onNavigateLastSeen,
  projectLoaded,
  building: buildingProp,
  onUploadProject,
  writeEnabled,
  onGotoTelegram,
  sendPanelAddresses,
  activeSendJobAddresses,
  filtersEnabled = true,
  onFiltersEnabledChange,
  contextPossible = true,
  onTogglePanel,
  omitHeaderTitle = false,
  filterSets,
  activeFilterSetId,
  onActiveFilterSetIdChange,
  onFilterSetsChange,
  onAddFilterSet,
  onRemoveFilterSet,
  onContentMinWidthChange,
}, ref) {
  const panelRootRef = useRef<HTMLDivElement>(null);
  const contentMinWidthRef = useRef(0);
  const targetColors = useTargetColors();
  const [initialUi] = useState(readFilterPanelUi);
  const [openSectionId, setOpenSectionId] = useState<CollapsibleFilterSectionId | null>(
    () => resolveExclusiveOpenSection(initialUi.sections),
  );
  // Gray category frame. Tracks the open section, except between mousedown
  // (frame moves) and mouseup (fold starts).
  const [framedSectionId, setFramedSectionId] = useState<CollapsibleFilterSectionId | null>(
    () => resolveExclusiveOpenSection(initialUi.sections),
  );
  const [seenOpenSection, setSeenOpenSection] = useState(openSectionId);
  if (seenOpenSection !== openSectionId) {
    setSeenOpenSection(openSectionId);
    setFramedSectionId(openSectionId);
  }
  const categoryFrameProps = (id: CollapsibleFilterSectionId) => ({
    framed: framedSectionId === id,
    onFrameIntent: (nextOpen: boolean) => setFramedSectionId(nextOpen ? id : null),
  });
  // Time-Delta is independent of the exclusive category accordion (filter-set style).
  const [openDelta, setOpenDelta] = useState(() => initialUi.sections.delta !== false);
  const [categories, setCategories] = useState<CategoryChromeMap>(initialUi.categories);
  const [sourceView, setSourceViewState] = useState<SourceTreeView>(initialUi.sourceView);
  const [targetView, setTargetViewState] = useState<TargetTreeView>(initialUi.targetView);
  const [sourceTargetOfSubView, setSourceTargetOfSubViewState] = useState<SourceTargetOfSubView>(
    initialUi.sourceTargetOfSubView,
  );
  const [targetDestinationOfSubView, setTargetDestinationOfSubViewState] = useState<TargetDestinationOfSubView>(
    initialUi.targetDestinationOfSubView,
  );
  const [readOutcomesOpen, setReadOutcomesOpen] = useState(
    () => initialUi.trees['type-read'] === true,
  );

  const sectionTreeIds = (id: CollapsibleFilterSectionId): string | string[] | undefined => {
    if (id === 'source') {
      return [
        'source-line', 'source-location', 'source-trades',
        'source-target-of-groups', 'source-target-of-hierarchy', 'source-target-of-functions',
      ];
    }
    if (id === 'target') {
      return [
        'target-groups', 'target-functions',
        'target-destination-of-devices', 'target-destination-of-line',
        'target-destination-of-location', 'target-destination-of-trades',
      ];
    }
    if (id === 'dpt') return 'dpt';
    return undefined;
  };

  // Persist exclusive accordion prefs (legacy multi-open → single open).
  useEffect(() => {
    patchFilterPanelUi({ sections: exclusiveSectionsMap(openSectionId) });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once on mount
  }, []);

  /** Exclusive accordion: at most one collapsible category open. */
  const setSectionOpen = (id: CollapsibleFilterSectionId, nextOpen: boolean) => {
    if (nextOpen) {
      const collapsePrefixes: string[] = [];
      for (const sid of COLLAPSIBLE_FILTER_SECTION_IDS) {
        if (sid === id) continue;
        const trees = sectionTreeIds(sid);
        if (!trees) continue;
        if (Array.isArray(trees)) collapsePrefixes.push(...trees);
        else collapsePrefixes.push(trees);
      }
      setOpenSectionId(id);
      patchFilterPanelUi({
        sections: exclusiveSectionsMap(id),
        ...(collapsePrefixes.length ? { collapseTreePrefix: collapsePrefixes } : {}),
      });
      return;
    }
    setOpenSectionId(cur => (cur === id ? null : cur));
    const trees = sectionTreeIds(id);
    patchFilterPanelUi({
      section: { id, open: false },
      ...(trees ? { collapseTreePrefix: trees } : {}),
    });
  };

  /** Collapse Source/Target/Type/DPT (and nested trees) — used when switching filter sets. */
  const collapseAllCategories = () => {
    setOpenSectionId(null);
    patchFilterPanelUi({
      sections: exclusiveSectionsMap(null),
      collapseTreePrefix: [...FILTER_TREE_IDS],
    });
  };
  const [fetchedBuilding, setBuilding] = useState<BuildingData | null>(null);
  const sourceSelRef = useRef<SiblingSelectionApi | null>(null);
  const targetSelRef = useRef<SiblingSelectionApi | null>(null);
  const buildingFromParent = buildingProp !== undefined;
  // Without a loaded project there is no structure to show, whatever was fetched before.
  const building = projectLoaded === true
    ? (buildingFromParent ? buildingProp : fetchedBuilding)
    : null;
  /** Remove control only with ≥2 sets (sole set cannot be deleted). */
  const canRemoveSets = (filterSets?.length ?? 0) >= 2;
  const [openFilterSetId, setOpenFilterSetId] = useState<string | null>(
    () => filterSets?.[0]?.id ?? null,
  );
  // Accent frame can move on mousedown, before the fold starts on mouseup.
  const [framedFilterSetId, setFramedFilterSetId] = useState<string | null>(
    () => filterSets?.[0]?.id ?? null,
  );
  const [seenOpenFilterSet, setSeenOpenFilterSet] = useState(openFilterSetId);
  if (seenOpenFilterSet !== openFilterSetId) {
    setSeenOpenFilterSet(openFilterSetId);
    setFramedFilterSetId(openFilterSetId);
  }
  const setHeaderPress = useRef<string | null>(null);
  const setCommittedByPress = useRef(false);
  const prevFilterSetIdsRef = useRef<string[]>(filterSets?.map(s => s.id) ?? []);
  const patchCategory = (id: FilterChromeCategory, patch: Partial<CategoryFilterChrome>) => {
    setCategories(prev => {
      const next = { ...prev, [id]: { ...prev[id], ...patch } };
      return next;
    });
    patchFilterPanelUi({ category: { id, patch } });
  };
  // Always one selected tab when sets exist (fall back to the first set).
  const resolvedActiveFilterSetId = filterSets && filterSets.length > 0
    ? (filterSets.some(s => s.id === activeFilterSetId) ? activeFilterSetId! : filterSets[0]!.id)
    : activeFilterSetId;
  useEffect(() => {
    if (!filterSets || filterSets.length === 0 || !onActiveFilterSetIdChange) return;
    if (resolvedActiveFilterSetId && resolvedActiveFilterSetId !== activeFilterSetId) {
      onActiveFilterSetIdChange(resolvedActiveFilterSetId);
    }
  }, [filterSets, activeFilterSetId, resolvedActiveFilterSetId, onActiveFilterSetIdChange]);
  const selectFilterSet = (id: string) => {
    if (!onActiveFilterSetIdChange || id === resolvedActiveFilterSetId) return;
    // Leaving the previous set and entering the next: both start with categories closed.
    collapseAllCategories();
    onActiveFilterSetIdChange(id);
  };
  const openFilterSet = (id: string, nextOpen: boolean) => {
    if (nextOpen) {
      // Accordion switch without a selection change (same set re-opened) still
      // collapses categories so the newly shown set never inherits an open section.
      if (id !== openFilterSetId) collapseAllCategories();
      selectFilterSet(id);
      setOpenFilterSetId(id);
      return;
    }
    setOpenFilterSetId(cur => (cur === id ? null : cur));
  };
  const armSetPress = (id: string, open: boolean, e: React.MouseEvent) => {
    if (e.button !== 0 || setHeaderPress.current) return;
    const target = e.target as Element | null;
    if (target?.closest?.('[role="checkbox"], input, button, [data-filter-set-actions]')) return;
    setHeaderPress.current = id;
    setFramedFilterSetId(open ? null : id);
    const pointerId = (e.nativeEvent as Partial<PointerEvent>).pointerId;
    const headerEl = e.currentTarget as HTMLElement;
    if (typeof pointerId === 'number' && headerEl.setPointerCapture) {
      try { headerEl.setPointerCapture(pointerId); } catch { /* already released */ }
    }
  };
  const commitSetPress = (id: string, open: boolean, e: React.MouseEvent) => {
    if (setHeaderPress.current !== id || e.button !== 0) return;
    setHeaderPress.current = null;
    // The click is a later task (after React has re-rendered). Keep the flag
    // until that click, or it toggles back with the new open state.
    setCommittedByPress.current = true;
    openFilterSet(id, !open);
  };
  const onSetHeaderClick = (id: string, open: boolean, e: React.MouseEvent) => {
    // Release already started the fold. A real click (detail > 0) follows in
    // a later task; a bare click() in tests has detail 0 and still toggles.
    if (setCommittedByPress.current && e.detail > 0) {
      setCommittedByPress.current = false;
      return;
    }
    setCommittedByPress.current = false;
    openFilterSet(id, !open);
  };
  /** Select + expand a set even when it was already active but collapsed. */
  const revealFilterSet = useCallback((id: string) => {
    if (!filterSets?.some(s => s.id === id)) return;
    if (id !== openFilterSetId) collapseAllCategories();
    if (id !== resolvedActiveFilterSetId) onActiveFilterSetIdChange?.(id);
    setOpenFilterSetId(id);
  }, [filterSets, openFilterSetId, resolvedActiveFilterSetId, onActiveFilterSetIdChange]);
  // All sets may be collapsed. A newly added set is selected + opened; if the
  // open set was removed, clear the open id.
  useEffect(() => {
    if (!filterSets || filterSets.length === 0) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- no sets left, so none can stay open
      setOpenFilterSetId(null);
      prevFilterSetIdsRef.current = [];
      return;
    }
    const ids = filterSets.map(s => s.id);
    const prevIds = prevFilterSetIdsRef.current;
    if (ids.length > prevIds.length) {
      const addedId = ids.find(id => !prevIds.includes(id));
      if (addedId) {
        collapseAllCategories();
        setOpenFilterSetId(addedId);
        if (addedId !== activeFilterSetId) onActiveFilterSetIdChange?.(addedId);
      }
    } else if (openFilterSetId && !ids.includes(openFilterSetId)) {
      setOpenFilterSetId(null);
    }
    prevFilterSetIdsRef.current = ids;
  }, [filterSets, openFilterSetId, activeFilterSetId, onActiveFilterSetIdChange]);
  /**
   * Leaf checkboxes / sticky / association chrome follow the *open* set’s own
   * arrays. Badges already use `set.filters`; without this, a stale
   * `activeFilters` prop (still pointing at another set after "+") shows
   * another set’s checks under an empty badge.
   */
  const editingFilters = useMemo(() => {
    if (filterSets && openFilterSetId) {
      const open = filterSets.find(s => s.id === openFilterSetId);
      if (open) return open.filters;
    }
    return activeFilters;
  }, [filterSets, openFilterSetId, activeFilters]);
  /** Unfiltered buffer tallies (header sum ignores other categories). */
  const bufferCounts = useMemo(() => {
    if (telegrams != null) return countFilterOptions(telegrams);
    return counts;
  }, [telegrams, counts]);
  /**
   * Leaf y: buffer hits given the other *active* categories of this filter set.
   */
  const facetCounts = useMemo(() => {
    const facetFilters = filtersForFacetCounts(editingFilters);
    if (telegrams != null) {
      if (!hasActiveFilters(facetFilters)) return countFilterOptions(telegrams);
      return countFacetFilterOptions(telegrams, facetFilters);
    }
    return counts;
  }, [telegrams, editingFilters, counts]);
  const patchFilterSet = (id: string, patch: Partial<Pick<FilterSet, 'name' | 'enabled'>>) => {
    if (!filterSets || !onFilterSetsChange) return;
    const nextPatch = patch.name !== undefined && isPinnedFilterSet(filterSets, id)
      ? { enabled: patch.enabled }
      : patch;
    if (nextPatch.name === undefined && nextPatch.enabled === undefined) return;
    onFilterSetsChange(filterSets.map(s => (s.id === id ? { ...s, ...nextPatch } : s)));
  };
  const renameFilterSet = (id: string, name: string) => {
    // Empty → placeholder so every set keeps the minimum name width.
    const trimmed = name.trim() || FILTER_SET_NAME_PLACEHOLDER;
    patchFilterSet(id, { name: trimmed });
  };
  const toggleFilterSetEnabled = (id: string) => {
    if (!filterSets || !onFilterSetsChange) return;
    const set = filterSets.find(s => s.id === id);
    if (!set) return;
    // Checked / unchecked only — independent of leaf selections.
    // Master follows first-set-on / last-set-off in App.
    const on = set.enabled !== false;
    onFilterSetsChange(filterSets.map(s => (
      s.id === id ? { ...s, enabled: !on } : s
    )));
  };
  const setSourceView = (next: SourceTreeView) => {
    setSourceViewState(next);
    patchFilterPanelUi({ sourceView: next });
  };
  const setTargetView = (next: TargetTreeView) => {
    setTargetViewState(next);
    patchFilterPanelUi({ targetView: next });
  };
  const setSourceTargetOfSubView = (next: SourceTargetOfSubView) => {
    setSourceTargetOfSubViewState(next);
    patchFilterPanelUi({ sourceTargetOfSubView: next });
  };
  const setTargetDestinationOfSubView = (next: TargetDestinationOfSubView) => {
    setTargetDestinationOfSubViewState(next);
    patchFilterPanelUi({ targetDestinationOfSubView: next });
  };
  const sourceChrome = categories.source;
  const targetChrome = categories.target;
  const dptChrome = categories.dpt;
  // Source/target/DPT options come from the ETS project. Without one, those
  // filters are empty and searching them turns up nothing — surface why.
  const showNoProjectNotice = projectLoaded === false;
  const noProject = projectLoaded === false;
  // Project-only trees (lines/locations/trades, hierarchy/functions, assoc
  // sub-views) stay hidden; Association is Groups / Devices only.
  const sourceViewShown: SourceTreeView = noProject
    ? (sourceView === 'target-of' ? 'target-of' : 'flat')
    : sourceView;
  const targetViewShown: TargetTreeView = noProject
    ? (targetView === 'destination-of' ? 'destination-of' : 'flat')
    : targetView;
  const sourceTargetOfSubViewShown: SourceTargetOfSubView = noProject ? 'flat' : sourceTargetOfSubView;
  const targetDestinationOfSubViewShown: TargetDestinationOfSubView = noProject ? 'flat' : targetDestinationOfSubView;

  useEffect(() => {
    if (buildingFromParent || projectLoaded !== true) return;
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
  }, [buildingFromParent, projectLoaded]);

  const locationTree = useMemo(
    () => (building ? buildLocationTree(building) : []),
    [building],
  );
  const tradeTree = useMemo(
    () => (building ? buildTradeTree(building, options.sources) : []),
    [building, options.sources],
  );
  const functionTree = useMemo(
    () => (building ? buildFunctionTree(building, options.targets) : []),
    [building, options.targets],
  );
  const sourceQ = sourceChrome.search;
  const targetQ = targetChrome.search;
  const dptQ = dptChrome.search;
  const sourceMatch = useMemo(() => makeAnyTextMatcher(sourceQ), [sourceQ]);
  const targetMatch = useMemo(() => makeAnyTextMatcher(targetQ), [targetQ]);
  const dptMatch = useMemo(() => makeAnyTextMatcher(dptQ), [dptQ]);
  const sourceSearchActive = sourceQ.trim().length > 0;
  const targetSearchActive = targetQ.trim().length > 0;
  const dptSearchActive = dptQ.trim().length > 0;

  const listedSources = useMemo(
    () => mergeFocusEntries(
      options.sources,
      unionActiveAddresses(
        options.sources.map(s => s.address),
        editingFilters.sources,
        uniqueTelegramAddresses(telegrams, 'source_address'),
      ),
    ),
    [options.sources, editingFilters.sources, telegrams],
  );
  const listedTargets = useMemo(
    () => mergeFocusEntries(
      options.targets,
      unionActiveAddresses(
        options.targets.map(t => t.address),
        editingFilters.targets,
        uniqueTelegramAddresses(telegrams, 'target_address'),
      ),
    ),
    [options.targets, editingFilters.targets, telegrams],
  );

  // Association (symmetric):
  // Source Assoc GAs = set targets ∪ buffer GAs of selected set sources.
  // Target Assoc devices = set sources ∪ buffer devices of selected set targets.
  // Leaves: buffer first, KO fallback when a listed address has no bus traffic yet.
  const selectedTargetSet = useMemo(() => new Set(editingFilters.targets), [editingFilters.targets]);
  const selectedSourceSet = useMemo(() => new Set(editingFilters.sources), [editingFilters.sources]);
  const projectGaToDevices = useMemo(
    () => (building ? buildGaToDevicesMap(building, options.sources) : new Map()),
    [building, options.sources],
  );
  const bufferGaToDevices = useMemo(
    () => (telegrams?.length
      ? buildGaToDevicesMapFromTelegrams(telegrams, options.sources)
      : new Map()),
    [telegrams, options.sources],
  );
  const projectDeviceToGas = useMemo(
    () => (building ? buildDeviceToGasMap(building, options.targets) : new Map()),
    [building, options.targets],
  );
  const bufferDeviceToGas = useMemo(
    () => (telegrams?.length
      ? buildDeviceToGasMapFromTelegrams(telegrams, options.targets)
      : new Map()),
    [telegrams, options.targets],
  );
  const gaToDevices = useMemo(
    () => mergeAssociationLeafMaps(projectGaToDevices, bufferGaToDevices),
    [projectGaToDevices, bufferGaToDevices],
  );
  const deviceToGas = useMemo(
    () => mergeAssociationLeafMaps(projectDeviceToGas, bufferDeviceToGas),
    [projectDeviceToGas, bufferDeviceToGas],
  );
  const resolveGaDevices = useCallback(
    (leaf: { address?: string }) => (leaf.address ? gaToDevices.get(leaf.address) : undefined),
    [gaToDevices],
  );
  const resolveDeviceGas = useCallback(
    (leaf: { address?: string }) => (leaf.address ? deviceToGas.get(leaf.address) : undefined),
    [deviceToGas],
  );
  const sourceAssocAllowedGas = useMemo(() => {
    const gas = new Set(editingFilters.targets);
    if (selectedSourceSet.size > 0 && telegrams?.length) {
      for (const t of telegrams) {
        if (
          t.target_address
          && t.source_address
          && selectedSourceSet.has(t.source_address)
        ) {
          gas.add(t.target_address);
        }
      }
    }
    return gas;
  }, [editingFilters.targets, selectedSourceSet, telegrams]);
  const sourceAssocTargetEntries = useMemo(() => {
    if (sourceAssocAllowedGas.size === 0) return [];
    const targetByAddr = new Map(
      options.targets.filter(t => t.address).map(t => [t.address!, t] as const),
    );
    return [...sourceAssocAllowedGas]
      .map(ga => {
        const base = targetByAddr.get(ga) ?? { address: ga, name: '' };
        // GA seen on bus → weaker frame on the Source Assoc branch.
        return bufferGaToDevices.has(ga) ? { ...base, observed: true } : base;
      })
      .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  }, [options.targets, sourceAssocAllowedGas, bufferGaToDevices]);
  const targetAssocAllowedPas = useMemo(() => {
    const pas = new Set(editingFilters.sources);
    if (selectedTargetSet.size > 0 && telegrams?.length) {
      for (const t of telegrams) {
        if (
          t.source_address
          && t.target_address
          && selectedTargetSet.has(t.target_address)
        ) {
          pas.add(t.source_address);
        }
      }
    }
    return pas;
  }, [editingFilters.sources, selectedTargetSet, telegrams]);
  const targetAssocSourceEntries = useMemo(() => {
    if (targetAssocAllowedPas.size === 0) return [];
    const sourceByAddr = new Map(
      options.sources.filter(s => s.address).map(s => [s.address!, s] as const),
    );
    return [...targetAssocAllowedPas]
      .map(pa => {
        const base = sourceByAddr.get(pa) ?? { address: pa, name: '' };
        // Device seen as bus sender → dimmed frame on the Target Assoc PA branch.
        return bufferDeviceToGas.has(pa) ? { ...base, observed: true } : base;
      })
      .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  }, [options.sources, targetAssocAllowedPas, bufferDeviceToGas]);
  // Source Association: Target structure, GA branches → device leaves.
  const sourceAssocGroupsTree = useMemo(
    () => buildFlatAssociationBranches(sourceAssocTargetEntries, resolveGaDevices, 'assoc-ga'),
    [sourceAssocTargetEntries, resolveGaDevices],
  );
  const sourceAssocHierarchyTree = useMemo(
    () => buildAddressGroupAssociationTree(
      sourceAssocTargetEntries,
      options.ga_group_names ?? {},
      '/',
      resolveGaDevices,
      'assoc-ga',
    ),
    [sourceAssocTargetEntries, options.ga_group_names, resolveGaDevices],
  );
  const sourceAssocFunctionsTree = useMemo(() => {
    if (sourceAssocAllowedGas.size === 0) return [];
    return liftLeavesToAssociationBranches(
      filterNestedTreeByAddresses(functionTree, sourceAssocAllowedGas),
      resolveGaDevices,
      'assoc-ga',
    );
  }, [functionTree, sourceAssocAllowedGas, resolveGaDevices]);
  // Target Association: Source structure, device branches → GA leaves.
  const targetAssocDevicesTree = useMemo(
    () => buildFlatAssociationBranches(targetAssocSourceEntries, resolveDeviceGas, 'assoc-dev'),
    [targetAssocSourceEntries, resolveDeviceGas],
  );
  const targetAssocLinesTree = useMemo(
    () => buildAddressGroupAssociationTree(
      targetAssocSourceEntries,
      options.pa_line_names ?? {},
      '.',
      resolveDeviceGas,
      'assoc-dev',
    ),
    [targetAssocSourceEntries, options.pa_line_names, resolveDeviceGas],
  );
  const targetAssocLocationsTree = useMemo(() => {
    if (targetAssocAllowedPas.size === 0) return [];
    return liftLeavesToAssociationBranches(
      filterNestedTreeByAddresses(locationTree, targetAssocAllowedPas),
      resolveDeviceGas,
      'assoc-dev',
    );
  }, [locationTree, targetAssocAllowedPas, resolveDeviceGas]);
  const targetAssocTradesTree = useMemo(() => {
    if (targetAssocAllowedPas.size === 0) return [];
    return liftLeavesToAssociationBranches(
      filterNestedTreeByAddresses(tradeTree, targetAssocAllowedPas),
      resolveDeviceGas,
      'assoc-dev',
    );
  }, [tradeTree, targetAssocAllowedPas, resolveDeviceGas]);

  // Type has no list chrome — always show every type / direction option.
  const filteredTypes = options.types;
  const filteredDirections = DIRECTIONS;

  const filteredDpts = useMemo(() =>
    options.dpts.filter(d =>
      !dptSearchActive
      || dptMatch(d.label ?? '', dptKey(d.main!, d.sub), d.main != null ? dptWidthLabel(d.main) : '')
    ), [options.dpts, dptSearchActive, dptMatch]);

  // Every filter-set instance always exposes Source / Target / Type / DPT.
  // Empty option lists (no ETS project yet) still show the category chrome;
  // Compact / Verdichten / search only filter that category's leaves.
  const showSources = true;
  const showTargets = true;
  const showDpts = true;
  const showTypes = true;

  const toggle = <T extends string | number>(list: T[], value: T): T[] =>
    list.includes(value) ? list.filter(v => v !== value) : [...list, value];

  /** Leaf checkbox. Plain is exclusive among siblings. Ctrl adds. Alt and Shift do nothing. */
  const toggleLeaf = (
    list: string[],
    domain: readonly string[],
    value: string,
    e: React.MouseEvent | undefined,
    targets: readonly string[],
  ): string[] => {
    const gesture = e ? checkboxGesture(e) : { kind: 'toggle' as const, exclusive: true, navigate: false };
    if (gesture.kind !== 'toggle') return list;
    const domainSet = new Set(domain);
    const picked = targets.filter(id => domainSet.has(id));
    const ids = picked.length > 0 ? picked : [value];
    const inside = list.filter(id => domainSet.has(id));
    const turnOn = gesture.exclusive
      ? soloExclusiveTurnOn(inside, ids)
      : !list.includes(value);
    return applyToggleInDomain(list, domain, ids, turnOn, gesture.exclusive);
  };

  // Live count for a DPT filter key. Bare mains ("1") are already aggregated
  // in the counts map by tally (#273) — do not re-sum subtypes.
  const dptCount = (key: string, map: Record<string, number> | undefined = facetCounts?.dpts): number =>
    (map ?? {})[key] ?? 0;

  // Compact (checkedOnly): sticky marked leaves — unchecking keeps them listed.
  // Ctrl-click Compact bumps the nonce to drop sticky rows that are no longer selected.
  const [sourceCompactRefresh, setSourceCompactRefresh] = useState(0);
  const [targetCompactRefresh, setTargetCompactRefresh] = useState(0);
  const sourceKept = useStickyChecked(sourceChrome.checkedOnly, editingFilters.sources, true, sourceCompactRefresh);
  const targetKept = useStickyChecked(targetChrome.checkedOnly, editingFilters.targets, true, targetCompactRefresh);
  const dptKept = useStickyChecked(dptChrome.checkedOnly, editingFilters.dpts, true);
  // An empty compact set hides every leaf. Turn that category's Compact off.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- compact with nothing checked turns itself off
    if (sourceChrome.checkedOnly && sourceKept.size === 0) patchCategory('source', { checkedOnly: false });
    if (targetChrome.checkedOnly && targetKept.size === 0) patchCategory('target', { checkedOnly: false });
    if (dptChrome.checkedOnly && dptKept.size === 0) patchCategory('dpt', { checkedOnly: false });
  }, [sourceChrome.checkedOnly, sourceKept, targetChrome.checkedOnly, targetKept, dptChrome.checkedOnly, dptKept]);
  const filteredSources = useMemo(() => {
    const listed = sourceChrome.checkedOnly
      ? mergeFocusEntries(
        listedSources,
        unionActiveAddresses(listedSources.map(s => s.address), [...sourceKept]),
      )
      : listedSources;
    return listed
      .filter(s => !sourceSearchActive || sourceMatch(s.address ?? '', s.name ?? ''))
      .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  }, [listedSources, sourceChrome.checkedOnly, sourceKept, sourceSearchActive, sourceMatch]);
  const sourceReserveNameLine = useMemo(() => anyHasName(filteredSources), [filteredSources]);
  const filteredTargets = useMemo(() => {
    const listed = targetChrome.checkedOnly
      ? mergeFocusEntries(
        listedTargets,
        unionActiveAddresses(listedTargets.map(t => t.address), [...targetKept]),
      )
      : listedTargets;
    return listed
      .filter(s => !targetSearchActive || targetMatch(s.address ?? '', s.name ?? ''))
      .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  }, [listedTargets, targetChrome.checkedOnly, targetKept, targetSearchActive, targetMatch]);
  const targetReserveNameLine = useMemo(() => anyHasName(filteredTargets), [filteredTargets]);
  const sourceCompactReady = sourceChrome.checkedOnly || editingFilters.sources.length > 0;
  const targetCompactReady = targetChrome.checkedOnly || editingFilters.targets.length > 0;
  const dptCompactReady = dptChrome.checkedOnly || editingFilters.dpts.length > 0;

  const inSticky = (kept: Set<string>, key: string, dptBareMain = false) => {
    if (kept.has(key)) return true;
    if (!dptBareMain) return false;
    const dot = key.indexOf('.');
    return dot > 0 && kept.has(key.slice(0, dot));
  };

  // Compact = marked checkboxes. Verdichten = badge y only (buffer hits), never
  // filtered x / selection state. Flat is just the display view.
  const keepSourceLeaf = (address: string) => {
    if (sourceChrome.checkedOnly && !inSticky(sourceKept, address)) return false;
    if (sourceChrome.verdichten && facetCounts != null && (facetCounts.sources[address] ?? 0) <= 0) {
      return false;
    }
    return true;
  };
  const keepTargetLeaf = (address: string) => {
    if (targetChrome.checkedOnly && !inSticky(targetKept, address)) return false;
    if (targetChrome.verdichten && facetCounts != null && (facetCounts.targets[address] ?? 0) <= 0) {
      return false;
    }
    return true;
  };
  // Association leaves are the other side: Source Association → devices; Target Association → GAs.
  // Compact/Verdichten of the host chrome apply via the leaf category's sticky/counts.
  const keepAssocSourceLeaf = (address: string) => {
    if (sourceChrome.checkedOnly && !inSticky(sourceKept, address)) return false;
    if (sourceChrome.verdichten && facetCounts != null && (facetCounts.sources[address] ?? 0) <= 0) {
      return false;
    }
    return true;
  };
  const keepAssocTargetLeaf = (address: string) => {
    if (targetChrome.checkedOnly && !inSticky(targetKept, address)) return false;
    if (targetChrome.verdichten && facetCounts != null && (facetCounts.targets[address] ?? 0) <= 0) {
      return false;
    }
    return true;
  };
  const keepDptLeaf = (key: string) => {
    if (dptChrome.checkedOnly && !inSticky(dptKept, key, true)) return false;
    if (!dptChrome.verdichten || facetCounts == null) return true;
    return dptCount(key) > 0;
  };

  const sourceFlatView = sourceViewShown === 'flat';
  const targetFlatView = targetViewShown === 'flat';
  const sourceTargetOfView = sourceViewShown === 'target-of';
  const targetDestinationOfView = targetViewShown === 'destination-of';

  const showSourceCategory = showSources;
  const showTargetCategory = showTargets;
  const showTypeCategory = showTypes;
  const showDptCategory = showDpts;
  // Unfiltered tallies. A checkbox recounts facet badges; sizing the shared
  // column from those would shrink it and slide every icon in the row.
  const badgeMax = useMemo(
    () => widestFilterCount(bufferCounts),
    [bufferCounts],
  );

  const commit = (next: ActiveFilters) => {
    // Clamp after the Power sync: whether the SP window caps the Quick-Filter
    // window depends on the Time-Delta Power the sync may just have armed.
    const synced = clampQfDeltaToMax(syncCategoryPowers(next, editingFilters));
    const targetId = openFilterSetId ?? resolvedActiveFilterSetId;
    // When the open accordion set is not the App-selected set yet (e.g. right
    // after "+"), write that set’s arrays directly so we never mutate another
    // set via a stale activeFilterSetId. First category on ⇒ set on; last off ⇒ set off.
    if (
      filterSets &&
      onFilterSetsChange &&
      targetId &&
      targetId !== resolvedActiveFilterSetId
    ) {
      onActiveFilterSetIdChange?.(targetId);
      onFilterSetsChange(filterSets.map(s => (
        s.id === targetId
          ? withFilterSetEnabledFromCategories(s, synced, s.filters)
          : s
      )));
      return;
    }
    onFiltersChange(synced);
  };

  const update = (patch: Partial<ActiveFilters>) =>
    commit({ ...editingFilters, ...patch });

  const activeCount = filterSets && filterSets.length > 0
    ? filterSets.reduce((n, s) => n + countSelections(s.filters), 0)
    : countSelections(activeFilters);
  const showMasterToggle = typeof onFiltersEnabledChange === 'function';

  // Time-Delta Power: editable whenever a window is set. Undimmed only while the
  // SP actually filters (master on + ≥1 applied set / selection).
  const deltaHas = categoryHasSelections(activeFilters, 'delta');
  const spActuallyFilters = filtersEnabled && (
    filterSets && filterSets.length > 0
      ? appliedFilterSets(filterSets).length > 0
      : (contextPossible && hasActiveFilters(enabledFilters(activeFilters)))
  );
  const deltaSpContextPossible = spActuallyFilters;
  const deltaPowerOn = activeFilters.deltaContextEnabled && deltaHas;

  /**
   * Drop focus / focus-filter / visualize / last-seen / colour for these addresses.
   * A filter reset that clears checkboxes also clears the leaf and branch buttons.
   */
  const clearLeafButtons = useCallback((addresses: readonly string[], mode: 'ga' | 'pa') => {
    if (addresses.length === 0) return;
    const drop = new Set(addresses);
    const strip = (list: readonly string[] | undefined) => {
      const cur = list ?? [];
      const next = cur.filter(a => !drop.has(a));
      return next.length === cur.length ? null : next;
    };
    const focusCur = mode === 'ga' ? focusGas : focusDevices;
    const filterCur = mode === 'ga' ? focusFilterGas : focusFilterDevices;
    const vizCur = mode === 'ga' ? visualizedGas : visualizedDevices;
    const lastCur = mode === 'ga' ? lastSeenGas : lastSeenDevices;
    const focusNext = strip(focusCur);
    if (focusNext) onFocusChange?.(focusNext, mode);
    const filterNext = strip(filterCur);
    if (filterNext) onFocusFilterChange?.(filterNext, mode);
    const vizNext = strip(vizCur);
    if (vizNext) onVisualizedChange?.(vizNext, mode);
    const lastNext = strip(lastCur);
    if (lastNext) onLastSeenChange?.(lastNext, mode);
    clearTargetColors(addresses);
  }, [
    focusGas, focusDevices, focusFilterGas, focusFilterDevices,
    visualizedGas, visualizedDevices, lastSeenGas, lastSeenDevices,
    onFocusChange, onFocusFilterChange, onVisualizedChange, onLastSeenChange,
  ]);

  /** Wipe every quick-action button (both modes) and every address colour. */
  const clearAllLeafButtons = useCallback(() => {
    onFocusChange?.([], 'ga');
    onFocusChange?.([], 'pa');
    onFocusFilterChange?.([], 'ga');
    onFocusFilterChange?.([], 'pa');
    onVisualizedChange?.([], 'ga');
    onVisualizedChange?.([], 'pa');
    onLastSeenChange?.([], 'ga');
    onLastSeenChange?.([], 'pa');
    clearTargetColors(Object.keys(targetColors));
  }, [onFocusChange, onFocusFilterChange, onVisualizedChange, onLastSeenChange, targetColors]);

  /**
   * Wipe every filter set, recreate the initial sole set, collapse chrome, master off.
   * Without multi-set props: clear the single ActiveFilters blob (legacy / History).
   */
  /** Ctrl on Reset all: empty every set and keep the sets. */
  const clearSelectionsKeepSets = useCallback(() => {
    if (!filterSets || !onFilterSetsChange) {
      onFiltersChange(resetFilterValues(activeFilters));
      return;
    }
    const next = filterSets.map(s => {
      const cleared = cloneActiveFilters(resetFilterValues(s.filters));
      return withFilterSetEnabledFromCategories(s, cleared, s.filters);
    });
    onFilterSetsChange(next);
    const active = next.find(s => s.id === resolvedActiveFilterSetId) ?? next[0];
    if (active) onFiltersChange(active.filters);
  }, [activeFilters, filterSets, onFilterSetsChange, onFiltersChange, resolvedActiveFilterSetId]);

  const resetAllFilters = useCallback(() => {
    // Fresh arrays — never alias DEFAULT_FILTERS leaf lists into a live set.
    // Side-panel before/after come back as 1000 ms. Quick-Filter before/after stay.
    const cleared = resetFilterValues(activeFilters);
    if (filterSets && onFilterSetsChange) {
      const initial = defaultFilterSets().map(s => ({ ...s, filters: cloneActiveFilters(cleared) }));
      onFilterSetsChange(initial);
      const id = initial[0]!.id;
      onActiveFilterSetIdChange?.(id);
      setOpenFilterSetId(id);
      // Also push cleared filters so App refreshes global Time-Delta from DEFAULT.
      onFiltersChange(cleared);
    } else {
      onFiltersChange(cleared);
    }
    clearAllLeafButtons();
    // Collapse every category section and nested tree (same as per-category Ctrl+clear),
    // reset every category's flat-list / Compact / Verdichten / search chrome.
    const sections: Record<string, boolean> = {};
    for (const id of FILTER_SECTION_IDS) sections[id] = false;
    const resetCategories = emptyCategoryChromeMap();
    patchFilterPanelUi({
      categories: resetCategories,
      sections,
      collapseTreePrefix: [...FILTER_TREE_IDS],
      sourceView: 'flat',
      targetView: 'flat',
      sourceTargetOfSubView: 'flat',
      targetDestinationOfSubView: 'flat',
    });
    setCategories(resetCategories);
    setSourceViewState('flat');
    setTargetViewState('flat');
    setSourceTargetOfSubViewState('flat');
    setTargetDestinationOfSubViewState('flat');
    setOpenSectionId(null);
    setOpenDelta(false);
    onFiltersEnabledChange?.(false);
  }, [
    activeFilters, filterSets, onFilterSetsChange, onFiltersChange,
    onFiltersEnabledChange, onActiveFilterSetIdChange, clearAllLeafButtons,
  ]);

  /** Clear one set's selections (keep name / id); used by Ctrl+Minus. */
  const initializeFilterSet = useCallback((id: string) => {
    if (!filterSets || !onFilterSetsChange) return;
    const current = filterSets.find(s => s.id === id);
    if (!current) return;
    const before = current.filters;
    const cleared = resetFilterValues(before);
    // Clearing every category turns set Power off (last category off).
    onFilterSetsChange(filterSets.map(s => (
      s.id === id
        ? withFilterSetEnabledFromCategories(s, cloneActiveFilters(cleared), before)
        : s
    )));
    if (id === resolvedActiveFilterSetId) onFiltersChange(cleared);
    if (openFilterSetId === id) collapseAllCategories();
    clearLeafButtons(before.sources, 'pa');
    clearLeafButtons(before.targets, 'ga');
  }, [
    filterSets, onFilterSetsChange, resolvedActiveFilterSetId,
    onFiltersChange, openFilterSetId, clearLeafButtons,
  ]);

  const handleMasterToggle = useCallback(() => {
    if (!onFiltersEnabledChange) return;
    // Manual master flip. Set Power can also drive master (first on / last off) in App.
    // Full wipe is the header "Reset all" button (no Ctrl+Power).
    onFiltersEnabledChange(!filtersEnabled);
  }, [filtersEnabled, onFiltersEnabledChange]);

  useImperativeHandle(ref, () => ({
    toggleMaster: handleMasterToggle,
    revealFilterSet,
  }), [handleMasterToggle, revealFilterSet]);

  const masterToggleTitle = filtersEnabled
    ? 'Disable all filters (keeps filter sets)'
    : 'Enable all filters';
  const masterToggleAria = filtersEnabled ? 'Disable all filters (keeps them)' : 'Enable all filters';

  const clearSection = (section: FilterSection | 'delta') => {
    if (section === 'sources') clearLeafButtons(editingFilters.sources, 'pa');
    else if (section === 'targets') clearLeafButtons(editingFilters.targets, 'ga');
    commit(clearCategorySelections(editingFilters, section));
  };

  /** Leading-chevron + enable checkbox props for Source/Target/Type/DPT. */
  const categoryEnableProps = (section: FilterSection, filters: ActiveFilters) => {
    const has = categoryHasSelections(filters, section);
    const name = section === 'sources' ? 'Source'
      : section === 'targets' ? 'Target'
      : section === 'types' ? 'Type'
        : 'DPT';
    return {
      leadingChevron: true as const,
      // Empty categories render off (and non-interactive); synced state keeps them disabled.
      enabled: has && isCategoryEnabled(filters, section),
      onEnabledChange: () => {
        commit(toggleCategoryEnabled(editingFilters, section));
      },
      enabledLabel: `Disable ${name} filters (keeps selections)`,
      disabledLabel: has
        ? `Enable ${name} filters`
        : `Enable ${name} filters (select entries first)`,
    };
  };

  /** Header badge = sum of marked leaves’ buffer tallies (no other-category filter). */
  const categoryTelegramProps = (section: FilterSection, filters: ActiveFilters) => {
    const y = sumCategoryMarkedTelegramCounts(filters, section, bufferCounts);
    if (y == null) return {};
    return { markedTelegramY: y };
  };

  const listed = (mode: 'ga' | 'pa', gas: readonly string[] | undefined, devices: readonly string[] | undefined) =>
    (mode === 'ga' ? gas : devices) ?? [];

  type QuickKind = 'focus' | 'focusFilter' | 'visualize' | 'lastSeen';
  const currentFor = (kind: QuickKind, mode: 'ga' | 'pa') => (
    kind === 'focus' ? listed(mode, focusGas, focusDevices)
      : kind === 'focusFilter' ? listed(mode, focusFilterGas, focusFilterDevices)
        : kind === 'visualize' ? listed(mode, visualizedGas, visualizedDevices)
          : listed(mode, lastSeenGas, lastSeenDevices)
  );
  const applyFor = (kind: QuickKind) => (
    kind === 'focus' ? onFocusChange
      : kind === 'focusFilter' ? onFocusFilterChange
        : kind === 'visualize' ? onVisualizedChange
          : onLastSeenChange
  );
  const openFor = (kind: QuickKind, mode: 'ga' | 'pa', armed: boolean) => {
    if (kind === 'focus') onNavigateFocus?.(mode);
    else if (kind === 'focusFilter') onFocusFilterNavigate?.(mode, armed);
    else if (kind === 'visualize') onNavigateVisualizer?.();
    else onNavigateLastSeen?.();
  };

  const runLeafToggle = (
    kind: QuickKind,
    addresses: readonly string[],
    mode: 'ga' | 'pa',
    gesture: ToggleGesture,
  ) => {
    if (gesture.kind === 'none' || addresses.length === 0) return;
    const current = currentFor(kind, mode);
    if (gesture.kind === 'navigate') {
      openFor(kind, mode, current.length > 0);
      return;
    }
    const turnOn = gesture.exclusive
      ? soloExclusiveTurnOn(current, addresses)
      : !current.includes(addresses[0]!);
    const next = applyToggleMany(current, addresses, turnOn, gesture.exclusive);
    applyFor(kind)?.(next, mode);
    if (gesture.navigate) openFor(kind, mode, next.length > 0);
  };

  /** Colour plus the focus / focus-filter / visualize / last-seen toggles for one leaf. */
  const leafQuick = (address: string, mode: 'ga' | 'pa') => {
    const focused = listed(mode, focusGas, focusDevices).includes(address);
    const focusFiltered = listed(mode, focusFilterGas, focusFilterDevices).includes(address);
    const visualized = listed(mode, visualizedGas, visualizedDevices).includes(address);
    const lastSeenOn = listed(mode, lastSeenGas, lastSeenDevices).includes(address);
    const color = targetColors[address];
    const domain = (mode === 'ga' ? options.targets : options.sources)
      .flatMap(entry => entry.address ? [entry.address] : []);
    const selRef = mode === 'pa' ? sourceSelRef : targetSelRef;
    const targets = () => selRef.current?.targetsFor(address) ?? [address];
    return {
      pin: focused || focusFiltered || visualized || lastSeenOn || !!color,
      actions: (
        <LeafQuickActions
          mode={mode}
          address={address}
          focusOn={focused}
          focusFilterOn={focusFiltered}
          visualizeOn={visualized}
          lastSeenOn={lastSeenOn}
          color={color}
          onFocus={onFocusChange ? (_a, m, g) => runLeafToggle('focus', targets(), m, g) : undefined}
          onFocusFilter={onFocusFilterChange ? (_a, m, g) => runLeafToggle('focusFilter', targets(), m, g) : undefined}
          onVisualize={onVisualizedChange ? (_a, m, g) => runLeafToggle('visualize', targets(), m, g) : undefined}
          onLastSeen={onLastSeenChange ? (_a, m, g) => runLeafToggle('lastSeen', targets(), m, g) : undefined}
          onColor={() => {
            const ids = targets();
            assignTargetColors(ids, nextTargetColor(targetColors, address, domain));
          }}
          onClearColor={() => clearTargetColors(targets())}
        />
      ),
    };
  };

  /**
   * Same buttons as a leaf, applied to every descendant address of a branch.
   * Active when every leaf is on; a click turns the whole group on or off.
   */
  const branchQuick = (addresses: string[], mode: 'ga' | 'pa') => {
    if (addresses.length === 0) return { pin: false, actions: null as React.ReactNode };
    const focusList = listed(mode, focusGas, focusDevices);
    const filterList = listed(mode, focusFilterGas, focusFilterDevices);
    const vizList = listed(mode, visualizedGas, visualizedDevices);
    const lastList = listed(mode, lastSeenGas, lastSeenDevices);
    const allFocused = addresses.every(a => focusList.includes(a));
    const allFiltered = addresses.every(a => filterList.includes(a));
    const allVisualized = addresses.every(a => vizList.includes(a));
    const allLastSeen = addresses.every(a => lastList.includes(a));
    const colors = addresses.map(a => targetColors[a] ?? null);
    const sameColor = colors.every(c => c === colors[0]) ? colors[0] : null;
    const pin = allFocused || allFiltered || allVisualized || allLastSeen
      || addresses.some(a => focusList.includes(a) || filterList.includes(a) || vizList.includes(a) || lastList.includes(a) || !!targetColors[a]);
    const domain = (mode === 'ga' ? options.targets : options.sources)
      .flatMap(entry => entry.address ? [entry.address] : []);
    const runBranchToggle = (
      kind: QuickKind,
      gesture: ToggleGesture,
    ) => {
      if (gesture.kind === 'none') return;
      const current = currentFor(kind, mode);
      if (gesture.kind === 'navigate') {
        openFor(kind, mode, current.length > 0);
        return;
      }
      const turnOn = gesture.exclusive
        ? soloExclusiveTurnOn(current, addresses)
        : !addresses.every(a => current.includes(a));
      const next = applyToggleMany(current, addresses, turnOn, gesture.exclusive);
      applyFor(kind)?.(next, mode);
      if (gesture.navigate) openFor(kind, mode, next.length > 0);
    };
    return {
      pin,
      actions: (
        <LeafQuickActions
          mode={mode}
          address={addresses[0]!}
          group
          focusOn={allFocused}
          focusFilterOn={allFiltered}
          visualizeOn={allVisualized}
          lastSeenOn={allLastSeen}
          color={sameColor}
          onFocus={onFocusChange ? (_a, _m, g) => runBranchToggle('focus', g) : undefined}
          onFocusFilter={onFocusFilterChange ? (_a, _m, g) => runBranchToggle('focusFilter', g) : undefined}
          onVisualize={onVisualizedChange ? (_a, _m, g) => runBranchToggle('visualize', g) : undefined}
          onLastSeen={onLastSeenChange ? (_a, _m, g) => runBranchToggle('lastSeen', g) : undefined}
          onColor={() => assignTargetColors(
            addresses,
            nextTargetColor(targetColors, addresses[0]!, domain, sameColor),
          )}
          onClearColor={() => clearTargetColors(addresses)}
        />
      ),
    };
  };
  const sourceLeafExtras = (address: string) => leafQuick(address, 'pa');
  const targetLeafExtras = (address: string) => leafQuick(address, 'ga');
  const sourceBranchExtras = (addresses: string[]) => branchQuick(addresses, 'pa');
  const targetBranchExtras = (addresses: string[]) => branchQuick(addresses, 'ga');
  const legacyLastSeen = onLastSeenChange ? undefined : onQuickLastSeen;

  const sourceToolbar = (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flex: 1, minWidth: 0 }}>
        <TreeViewSwitch
          value={sourceViewShown}
          onChange={setSourceView}
          options={noProject
            ? [
                { id: 'flat', label: 'Devices' },
                { id: 'target-of', label: 'Association' },
              ]
            : [
                { id: 'flat', label: 'Devices' },
                { id: 'line', label: 'Lines' },
                { id: 'location', label: 'Locations' },
                { id: 'trades', label: 'Trades' },
                { id: 'target-of', label: 'Association' },
              ]}
        />
        {sourceTargetOfView && !noProject && (
          <TreeViewSwitch
            value={sourceTargetOfSubViewShown}
            onChange={setSourceTargetOfSubView}
            options={[
              { id: 'flat', label: 'Groups' },
              { id: 'groups', label: 'Hierarchy' },
              { id: 'functions', label: 'Functions' },
            ]}
          />
        )}
      </div>
      <CategoryFilterBar
        category="source"
        chrome={sourceChrome}
        onChange={patch => patchCategory('source', patch)}
        compactReady={sourceCompactReady}
        onCompactRefresh={() => setSourceCompactRefresh(n => n + 1)}
      />
    </>
  );

  const sourceBody = sourceTargetOfView ? (
    sourceTargetOfSubViewShown === 'flat' ? (
      <FilterNestedTree
        treeId="source-target-of-groups"
        nodes={sourceAssocGroupsTree}
        selected={editingFilters.sources}
        onToggle={addresses => update({ sources: addresses })}
        counts={facetCounts?.sources}
        searchQuery={sourceQ}
        keepLeaf={keepAssocSourceLeaf}
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
        leafExtras={sourceLeafExtras}
        branchExtras={sourceBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        emptyLabel="No GA–device associations"
      />
    ) : sourceTargetOfSubViewShown === 'functions' ? (
      <FilterNestedTree
        treeId="source-target-of-functions"
        nodes={sourceAssocFunctionsTree}
        selected={editingFilters.sources}
        onToggle={addresses => update({ sources: addresses })}
        counts={facetCounts?.sources}
        searchQuery={sourceQ}
        keepLeaf={keepAssocSourceLeaf}
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
        leafExtras={sourceLeafExtras}
        branchExtras={sourceBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        hideGroupSublabel
        emptyLabel="No GA–device associations in functions"
      />
    ) : (
      <FilterNestedTree
        treeId="source-target-of-hierarchy"
        nodes={sourceAssocHierarchyTree}
        selected={editingFilters.sources}
        onToggle={addresses => update({ sources: addresses })}
        counts={facetCounts?.sources}
        searchQuery={sourceQ}
        keepLeaf={keepAssocSourceLeaf}
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
        leafExtras={sourceLeafExtras}
        branchExtras={sourceBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        emptyLabel="No GA–device associations in hierarchy"
      />
    )
  ) : sourceFlatView ? (
    (() => {
      // Address order stays put when a checkbox changes — no pin-to-top.
      const shown = filteredSources.filter(s => keepSourceLeaf(s.address!));
      const order = shown.flatMap(s => s.address ? [s.address] : []);
      const renderSourceLeaf = (s: (typeof filteredSources)[number]) => {
        const extra = sourceLeafExtras(s.address!);
        return (
        <OptionRow
          key={s.address!}
          label={s.address!}
          leafRole="source"
          sublabel={s.name ?? ''}
          reserveNameLine={sourceReserveNameLine}
          checked={editingFilters.sources.includes(s.address!)}
          count={facetCounts ? (facetCounts?.sources[s.address!] ?? 0) : undefined}
          selectionGroup="source-flat"
          selectionKey={s.address!}
          onRowSelect={e => sourceSelRef.current?.select('source-flat', order, s.address!, e)}
          onToggle={e => update({
            sources: toggleLeaf(
              editingFilters.sources,
              order,
              s.address!,
              e,
              sourceSelRef.current?.targetsFor(s.address!) ?? [s.address!],
            ),
          })}
          pinActions={extra.pin}
          actions={(
            <>
              {extra.actions}
              {legacyLastSeen && <LastSeenButton onClick={() => legacyLastSeen(s.address!, 'pa')} />}
            </>
          )}
        />
        );
      };
      return (
        <SiblingLeafList groupId="source-flat" order={order}>
          {shown.map(renderSourceLeaf)}
        </SiblingLeafList>
      );
    })()
  ) : sourceViewShown === 'location' && projectLoaded ? (
    <FilterNestedTree
      treeId="source-location"
      nodes={locationTree}
      selected={editingFilters.sources}
      onToggle={addresses => update({ sources: addresses })}
      counts={facetCounts?.sources}
      searchQuery={sourceQ}
      keepLeaf={keepSourceLeaf}
      onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
      leafExtras={sourceLeafExtras}
        branchExtras={sourceBranchExtras}
      hideGroupSublabel
      emptyLabel="No locations in project"
    />
  ) : sourceViewShown === 'trades' && projectLoaded ? (
    <FilterNestedTree
      treeId="source-trades"
      nodes={tradeTree}
      selected={editingFilters.sources}
      onToggle={addresses => update({ sources: addresses })}
      counts={facetCounts?.sources}
      searchQuery={sourceQ}
      keepLeaf={keepSourceLeaf}
      onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
      leafExtras={sourceLeafExtras}
      branchExtras={sourceBranchExtras}
      hideGroupSublabel
      emptyLabel="No trades in project"
    />
  ) : (
    <KnxAddressTree
      treeId="source-line"
      entries={filteredSources}
      selected={editingFilters.sources}
      groupNames={options.pa_line_names ?? {}}
      separator="."
      onToggle={addresses => update({ sources: addresses })}
      counts={facetCounts?.sources}
      searchQuery={sourceQ}
      keepLeaf={keepSourceLeaf}
      onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'pa') : undefined}
      leafExtras={sourceLeafExtras}
        branchExtras={sourceBranchExtras}
      writeEnabled={writeEnabled}
      onGotoTelegram={onGotoTelegram}
    />
  );

  const targetToolbar = (
    <>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', flex: 1, minWidth: 0 }}>
        <TreeViewSwitch
          value={targetViewShown}
          onChange={setTargetView}
          options={noProject
            ? [
                { id: 'flat', label: 'Groups' },
                { id: 'destination-of', label: 'Association' },
              ]
            : [
                { id: 'flat', label: 'Groups' },
                { id: 'groups', label: 'Hierarchy' },
                { id: 'functions', label: 'Functions' },
                { id: 'destination-of', label: 'Association' },
              ]}
        />
        {targetDestinationOfView && !noProject && (
          <TreeViewSwitch
            value={targetDestinationOfSubViewShown}
            onChange={setTargetDestinationOfSubView}
            options={[
              { id: 'flat', label: 'Devices' },
              { id: 'line', label: 'Lines' },
              { id: 'location', label: 'Locations' },
              { id: 'trades', label: 'Trades' },
            ]}
          />
        )}
      </div>
      <CategoryFilterBar
        category="target"
        chrome={targetChrome}
        onChange={patch => patchCategory('target', patch)}
        compactReady={targetCompactReady}
        onCompactRefresh={() => setTargetCompactRefresh(n => n + 1)}
      />
    </>
  );

  const targetBody = targetDestinationOfView ? (
    targetDestinationOfSubViewShown === 'flat' ? (
      <FilterNestedTree
        treeId="target-destination-of-devices"
        nodes={targetAssocDevicesTree}
        selected={editingFilters.targets}
        onToggle={addresses => update({ targets: addresses })}
        counts={facetCounts?.targets}
        searchQuery={targetQ}
        keepLeaf={keepAssocTargetLeaf}
        isGA
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
        leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        emptyLabel="No device–GA associations"
      />
    ) : targetDestinationOfSubViewShown === 'location' ? (
      <FilterNestedTree
        treeId="target-destination-of-location"
        nodes={targetAssocLocationsTree}
        selected={editingFilters.targets}
        onToggle={addresses => update({ targets: addresses })}
        counts={facetCounts?.targets}
        searchQuery={targetQ}
        keepLeaf={keepAssocTargetLeaf}
        isGA
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
        leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        hideGroupSublabel
        emptyLabel="No device–GA associations in locations"
      />
    ) : targetDestinationOfSubViewShown === 'trades' ? (
      <FilterNestedTree
        treeId="target-destination-of-trades"
        nodes={targetAssocTradesTree}
        selected={editingFilters.targets}
        onToggle={addresses => update({ targets: addresses })}
        counts={facetCounts?.targets}
        searchQuery={targetQ}
        keepLeaf={keepAssocTargetLeaf}
        isGA
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
        leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        hideGroupSublabel
        emptyLabel="No device–GA associations in trades"
      />
    ) : (
      <FilterNestedTree
        treeId="target-destination-of-line"
        nodes={targetAssocLinesTree}
        selected={editingFilters.targets}
        onToggle={addresses => update({ targets: addresses })}
        counts={facetCounts?.targets}
        searchQuery={targetQ}
        keepLeaf={keepAssocTargetLeaf}
        isGA
        onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
        leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
        writeEnabled={writeEnabled}
        onGotoTelegram={onGotoTelegram}
        sendPanelAddresses={sendPanelAddresses}
        activeSendJobAddresses={activeSendJobAddresses}
        emptyLabel="No device–GA associations in lines"
      />
    )
  ) : targetFlatView ? (
    (() => {
      // Address order stays put when a checkbox changes — no pin-to-top.
      const shown = filteredTargets.filter(t => keepTargetLeaf(t.address!));
      const order = shown.flatMap(t => t.address ? [t.address] : []);
      const renderTargetLeaf = (t: (typeof filteredTargets)[number]) => {
        const extra = targetLeafExtras(t.address!);
        return (
        <OptionRow
          key={t.address!}
          label={t.address!}
          leafRole="target"
          sublabel={t.name ?? ''}
          reserveNameLine={targetReserveNameLine}
          checked={editingFilters.targets.includes(t.address!)}
          count={facetCounts ? (facetCounts?.targets[t.address!] ?? 0) : undefined}
          selectionGroup="target-flat"
          selectionKey={t.address!}
          onRowSelect={e => targetSelRef.current?.select('target-flat', order, t.address!, e)}
          onToggle={e => update({
            targets: toggleLeaf(
              editingFilters.targets,
              order,
              t.address!,
              e,
              targetSelRef.current?.targetsFor(t.address!) ?? [t.address!],
            ),
          })}
          pinActions={extra.pin}
          afterAddress={writeEnabled ? (
            <SendToGaPopover
              address={t.address!}
              name={t.name}
              dptMain={t.main}
              dptSub={t.sub}
              panelMatched={!!sendPanelAddresses?.has(t.address!)}
              jobActive={!!activeSendJobAddresses?.has(t.address!)}
              onGotoTelegram={onGotoTelegram}
            />
          ) : undefined}
          actions={(
            <>
              {extra.actions}
              {legacyLastSeen && <LastSeenButton onClick={() => legacyLastSeen(t.address!, 'ga')} />}
            </>
          )}
        />
        );
      };
      return (
        <SiblingLeafList groupId="target-flat" order={order}>
          {shown.map(renderTargetLeaf)}
        </SiblingLeafList>
      );
    })()
  ) : targetViewShown === 'functions' && projectLoaded ? (
    <FilterNestedTree
      treeId="target-functions"
      nodes={functionTree}
      selected={editingFilters.targets}
      onToggle={addresses => update({ targets: addresses })}
      counts={facetCounts?.targets}
      searchQuery={targetQ}
      keepLeaf={keepTargetLeaf}
      isGA
      onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
      leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
      writeEnabled={writeEnabled}
      onGotoTelegram={onGotoTelegram}
      sendPanelAddresses={sendPanelAddresses}
      activeSendJobAddresses={activeSendJobAddresses}
      hideGroupSublabel
      emptyLabel="No functions in project"
    />
  ) : (
    <KnxAddressTree
      treeId="target-groups"
      entries={filteredTargets}
      selected={editingFilters.targets}
      groupNames={options.ga_group_names ?? {}}
      separator="/"
      onToggle={addresses => update({ targets: addresses })}
      counts={facetCounts?.targets}
      searchQuery={targetQ}
      keepLeaf={keepTargetLeaf}
      onLastSeen={legacyLastSeen ? addr => legacyLastSeen(addr, 'ga') : undefined}
      leafExtras={targetLeafExtras}
        branchExtras={targetBranchExtras}
      writeEnabled={writeEnabled}
      onGotoTelegram={onGotoTelegram}
      sendPanelAddresses={sendPanelAddresses}
      activeSendJobAddresses={activeSendJobAddresses}
    />
  );

  // Divider under the search row follows the list the open view actually shows.
  const sourceSearchNarrows = (() => {
    if (!sourceQ) return false;
    if (sourceTargetOfView) {
      const nodes = sourceTargetOfSubViewShown === 'flat'
        ? sourceAssocGroupsTree
        : sourceTargetOfSubViewShown === 'functions'
          ? sourceAssocFunctionsTree
          : sourceAssocHierarchyTree;
      return nestedSearchHidesLeaves(nodes, sourceQ, keepAssocSourceLeaf);
    }
    if (sourceViewShown === 'location' && projectLoaded) {
      return nestedSearchHidesLeaves(locationTree, sourceQ, keepSourceLeaf);
    }
    if (sourceViewShown === 'trades' && projectLoaded) {
      return nestedSearchHidesLeaves(tradeTree, sourceQ, keepSourceLeaf);
    }
    return addressQueryHides(filteredSources, sourceQ, keepSourceLeaf);
  })();
  const targetSearchNarrows = (() => {
    if (!targetQ) return false;
    if (targetDestinationOfView) {
      const nodes = targetDestinationOfSubViewShown === 'flat'
        ? targetAssocDevicesTree
        : targetDestinationOfSubViewShown === 'location'
          ? targetAssocLocationsTree
          : targetDestinationOfSubViewShown === 'trades'
            ? targetAssocTradesTree
            : targetAssocLinesTree;
      return nestedSearchHidesLeaves(nodes, targetQ, keepAssocTargetLeaf);
    }
    if (targetViewShown === 'functions' && projectLoaded) {
      return nestedSearchHidesLeaves(functionTree, targetQ, keepTargetLeaf);
    }
    return addressQueryHides(filteredTargets, targetQ, keepTargetLeaf);
  })();
  const dptSearchNarrows = dptSearchActive && options.dpts.some(d => {
    if (d.main == null) return false;
    const key = dptKey(d.main, d.sub);
    if (!keepDptLeaf(key)) return false;
    return !dptMatch(d.label ?? '', key, dptWidthLabel(d.main));
  });
  const sourceSearchRule = searchRuleOf(sourceChrome.search, sourceSearchNarrows);
  const targetSearchRule = searchRuleOf(targetChrome.search, targetSearchNarrows);
  const dptSearchRule = searchRuleOf(dptChrome.search, dptSearchNarrows);

  // Pane floor: cached chrome + widest address; rAF-coalesced, paused while dragging.
  useLayoutEffect(() => {
    if (!onContentMinWidthChange) return;
    const root = panelRootRef.current;
    if (!root) return;
    invalidateSidePaneChrome(root);
    let cancelRaf: (() => void) | undefined;
    const recompute = (force = false) => {
      cancelRaf?.();
      cancelRaf = schedulePaneMeasure(() => {
        const fallback = longestAddressEstimatePx([
          ...(options.sources ?? []).map(s => s.address),
          ...(options.targets ?? []).map(t => t.address),
        ]);
        // Content is flush to the seam (handle overlays); no end-edge gutter.
        const next = sidePaneListMinWidthPx(
          root,
          '[data-filter-leaf], [data-filter-branch]',
          fallback,
          { handleGutterPx: 0 },
        );
        if (next == null || next === contentMinWidthRef.current) return;
        contentMinWidthRef.current = next;
        onContentMinWidthChange(next);
      }, force);
    };
    recompute(true);
    const ro = new ResizeObserver(() => recompute(false));
    ro.observe(root);
    const unsubDrag = onPaneDragEnd(() => recompute(true));
    return () => {
      cancelRaf?.();
      ro.disconnect();
      unsubDrag();
    };
  }, [onContentMinWidthChange, options.sources, options.targets, openSectionId, sourceView, targetView]);

  return (
    <div
      ref={panelRootRef}
      style={{
        height: '100%', overflow: 'hidden', display: 'flex', flexDirection: 'column',
      }}
    >
      {/* Header — shares a continuous top row with the telegram-list header (no
          vertical seam). Pane border starts below via ResizablePane. */}
      <div style={{
        height: PANE_HEADER_H, padding: '0 0.75rem', borderBottom: '1px solid var(--border-color)',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        flexShrink: 0, boxSizing: 'border-box',
      }}>
        {!omitHeaderTitle ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
            {onTogglePanel ? (
              <div style={{
                width: 18, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center',
              }}>
                <button
                  type="button"
                  className="icon-button"
                  onClick={onTogglePanel}
                  title="Toggle filter panel"
                  aria-label="Toggle filter panel"
                  style={{ color: 'var(--accent-primary)' }}
                >
                  <ChevronRight size={18} />
                </button>
              </div>
            ) : (
              <SlidersHorizontal size={15} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
            )}
            {showMasterToggle ? (
              <FilterMasterToggle
                filtersEnabled={filtersEnabled}
                onClick={handleMasterToggle}
                title={masterToggleTitle}
                ariaLabel={masterToggleAria}
              />
            ) : activeCount > 0 ? (
              <span
                style={{
                  fontSize: '0.65rem', fontWeight: 700, padding: '0.1rem 0.45rem',
                  borderRadius: '999px',
                  background: filtersEnabled ? 'var(--accent-primary)' : 'var(--text-dim)',
                  color: 'white',
                }}
              >
                {activeCount}
              </span>
            ) : null}
            <span style={{ fontWeight: 700, fontSize: '0.875rem', paddingLeft: FILTER_SET_NAME_TEXT_INSET }}>Filter</span>
          </div>
        ) : (
          <span aria-hidden />
        )}
        {/* Same right rail as filter-set ± / Write-to-bus Reset+Plus. */}
        <div
          data-filter-header-actions=""
          style={{
            marginLeft: 'auto',
            display: 'flex',
            alignItems: 'center',
            gap: '0.1rem',
            flexShrink: 0,
          }}
        >
          <button
            type="button"
            className="icon-button"
            onClick={e => {
              const gesture = lossGesture(e);
              if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
              if (gesture === 'reset') { clearSelectionsKeepSets(); return; }
              if (gesture === 'delete') resetAllFilters();
            }}
            title="Ctrl clears every set · Alt removes every set"
            aria-label="Reset all"
            style={{
              color: 'var(--text-dim)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              width: 22,
              height: 22,
              padding: 0,
              boxSizing: 'border-box',
            }}
          >
            <RotateCcw size={15} />
          </button>
        </div>
      </div>

      {/* Filter-set accordion (or plain categories when sets are not provided). */}
      <div style={{
        flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>
      <BadgeColumnScope max={badgeMax}>
      <div style={{
        flex: 1, minHeight: 0, height: '100%',
        display: 'flex', flexDirection: 'column', overflow: 'hidden',
      }}>

        {filterSets && filterSets.length > 0 ? (
          <>
            {filterSets.map(set => {
              // Set header always shown (even for a sole set); accordion open state.
              const open = openFilterSetId === set.id;
              const framed = framedFilterSetId === set.id;
              // While a category is open the set may shrink for scrolling, but stays
              // content-sized (no flex-grow) so the next set / Time-Delta sits on its
              // bottom edge instead of being pushed to the pane floor.
              const setFills = open && openSectionId != null;
              // Checked / unchecked only — no coupling to leaf selections.
              const setOn = set.enabled !== false;
              const pinned = !!filterSets && isPinnedFilterSet(filterSets, set.id);
              const label = set.name.trim() || FILTER_SET_NAME_PLACEHOLDER;
              const removable = canRemoveSets && !pinned;
              // Sizer text: full name (or placeholder) so the field fits the value.
              const nameSizer = label;
              const setCheckTitle = setOn
                ? `Disable filter set ${label}`
                : `Enable filter set ${label}`;
              return (
                <div
                  key={set.id}
                  data-filter-set={set.id}
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    ...(setFills
                      ? { flex: '0 1 auto', minHeight: 0 }
                      : { flexShrink: 0 }),
                    // Collapsed: bottom separator. Framed: accent on top, bottom
                    // and the left edge. The frame follows mousedown; the fold
                    // waits for mouseup. Transparent edges keep the row put.
                    borderTop: framed
                      ? '1px solid var(--accent-primary)'
                      : '1px solid transparent',
                    borderBottom: framed
                      ? '1px solid var(--accent-primary)'
                      : '1px solid var(--border-color)',
                    borderLeft: framed
                      ? '1px solid var(--accent-primary)'
                      : '1px solid transparent',
                  }}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-expanded={open}
                    aria-label={label}
                    title={label}
                    onClick={e => onSetHeaderClick(set.id, open, e)}
                    onMouseDown={e => armSetPress(set.id, open, e)}
                    onMouseUp={e => commitSetPress(set.id, open, e)}
                    onPointerDown={e => armSetPress(set.id, open, e)}
                    onPointerUp={e => commitSetPress(set.id, open, e)}
                    onKeyDown={e => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        openFilterSet(set.id, !open);
                      }
                    }}
                    style={{
                      // Same left pad + chevron column + gap as the TT header so the
                      // set checkbox lines up under the global master Power; name glyphs
                      // share FILTER_SET_NAME_TEXT_INSET with the TT "Filter" label.
                      // Never dim the set row or its controls (check / name / ±).
                      // Empty row space (beside the compact name) toggles open/closed like the chevron.
                      display: 'flex', alignItems: 'center', gap: '0.5rem',
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '0.6rem 0.75rem',
                      flexShrink: 0,
                      cursor: 'pointer',
                      background: open
                        ? 'color-mix(in srgb, var(--accent-primary) 14%, var(--bg-tag))'
                        : 'var(--bg-subtle)',
                      // Soft rule under the header only — accent edges live on the set.
                      borderBottom: open
                        ? '1px solid var(--border-color)'
                        : '1px solid transparent',
                    }}
                  >
                    <span
                      aria-hidden
                      data-filter-set-chevron=""
                      style={{
                        width: FILTER_SET_CHEVRON_COL_PX, flexShrink: 0, display: 'flex',
                        alignItems: 'center', justifyContent: 'center',
                        color: 'var(--text-dim)',
                      }}
                    >
                      {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                    {onFilterSetsChange && (
                      <span style={filterEnableControlSlotStyle}>
                        <TriCheckbox
                          state={setOn ? 'on' : 'off'}
                          label={setCheckTitle}
                          title={setCheckTitle}
                          onChange={(_target, e) => {
                            selectFilterSet(set.id);
                            if (!filterSets || !onFilterSetsChange) return;
                            if (e.altKey || e.shiftKey) return;
                            if (e.ctrlKey || e.metaKey) {
                              toggleFilterSetEnabled(set.id);
                              return;
                            }
                            const enabled = filterSets.filter(s => s.enabled !== false);
                            const sole = enabled.length === 1 && enabled[0]?.id === set.id;
                            onFilterSetsChange(filterSets.map(s => ({
                              ...s,
                              enabled: sole ? false : s.id === set.id,
                            })));
                          }}
                        />
                      </span>
                    )}
                    {/* Inline-grid sizer: field is as wide as the full name, but
                        flex-shrinks so the ± rail stays visible on narrow panes. */}
                    <span
                      data-filter-set-name=""
                      style={{
                        display: 'inline-grid',
                        // Column is the name text. The field must not use the
                        // input's default width, or it covers the header and
                        // clicks there no longer toggle like the chevron.
                        gridTemplateColumns: 'max-content',
                        flex: '0 1 auto',
                        minWidth: 0,
                        maxWidth: '100%',
                        alignItems: 'center',
                      }}
                    >
                      <span
                        aria-hidden
                        style={{
                          gridArea: '1 / 1',
                          visibility: 'hidden',
                          whiteSpace: 'pre',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          fontFamily: 'inherit',
                          padding: `0 ${FILTER_SET_NAME_PAD_X}`,
                          border: '1px solid transparent',
                          height: '1.7rem',
                          boxSizing: 'border-box',
                          pointerEvents: 'none',
                        }}
                      >
                        {nameSizer}
                      </span>
                      {pinned ? (
                        <span
                          aria-label={`Filter set name ${label}`}
                          title={label}
                          onClick={e => {
                            e.stopPropagation();
                            selectFilterSet(set.id);
                          }}
                          style={{
                            gridArea: '1 / 1',
                            width: '100%',
                            minWidth: 0,
                            boxSizing: 'border-box',
                            height: '1.7rem',
                            display: 'flex',
                            alignItems: 'center',
                            background: 'var(--bg-tag)',
                            border: '1px solid var(--border-color)',
                            borderRadius: '6px',
                            color: 'var(--text-main)',
                            fontSize: '0.8125rem',
                            fontWeight: 600,
                            fontFamily: 'inherit',
                            padding: `0 ${FILTER_SET_NAME_PAD_X}`,
                            cursor: 'pointer',
                          }}
                        >
                          {label}
                        </span>
                      ) : (
                      <input
                        type="text"
                        size={1}
                        placeholder={FILTER_SET_NAME_PLACEHOLDER}
                        value={set.name}
                        aria-label={`Filter set name ${label}`}
                        title="Name of this filter set"
                        onClick={e => {
                          e.stopPropagation();
                          selectFilterSet(set.id);
                        }}
                        onFocus={() => selectFilterSet(set.id)}
                        onChange={e => {
                          selectFilterSet(set.id);
                          patchFilterSet(set.id, { name: e.target.value });
                        }}
                        onBlur={e => {
                          const next = e.target.value.trim() || FILTER_SET_NAME_PLACEHOLDER;
                          if (next !== set.name) renameFilterSet(set.id, next);
                        }}
                        onKeyDown={e => {
                          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                          e.stopPropagation();
                        }}
                        style={{
                          gridArea: '1 / 1',
                          width: '100%',
                          minWidth: 0,
                          boxSizing: 'border-box',
                          height: '1.7rem',
                          background: 'var(--bg-tag)',
                          border: '1px solid var(--border-color)',
                          borderRadius: '6px',
                          color: 'var(--text-main)',
                          fontSize: '0.8125rem',
                          fontWeight: 600,
                          fontFamily: 'inherit',
                          padding: `0 ${FILTER_SET_NAME_PAD_X}`,
                          outline: 'none',
                        }}
                      />
                      )}
                    </span>
                    {(onRemoveFilterSet || onAddFilterSet) && (
                      <div
                        data-filter-set-actions=""
                        onClick={e => e.stopPropagation()}
                        style={{
                          marginLeft: 'auto',
                          display: 'flex',
                          alignItems: 'center',
                          gap: '0.1rem',
                          flexShrink: 0,
                        }}
                      >
                        {onRemoveFilterSet && (
                          <button
                            type="button"
                            className="icon-button"
                            title={removable
                              ? `Ctrl resets filter set ${label} · Alt removes it`
                              : `Ctrl resets filter set ${label}`}
                            aria-label={removable
                              ? `Remove filter set ${label}`
                              : `Reset filter set ${label}`}
                            aria-disabled={!removable ? true : undefined}
                            onClick={e => {
                              e.stopPropagation();
                              const gesture = lossGesture(e);
                              if (gesture === 'flash') { flashLoss(e.currentTarget); return; }
                              if (gesture === 'reset') { initializeFilterSet(set.id); return; }
                              if (gesture === 'delete' && removable) onRemoveFilterSet(set.id);
                            }}
                            style={{
                              color: 'var(--text-dim)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 22,
                              height: 22,
                              padding: 0,
                              boxSizing: 'border-box',
                            }}
                          >
                            {/* Heavier stroke: Minus reads smaller than Plus at the same box. */}
                            <Minus size={15} strokeWidth={2.5} />
                          </button>
                        )}
                        {onAddFilterSet && (
                          <button
                            type="button"
                            className="icon-button"
                            title="Add an empty filter set below"
                            aria-label={`Add filter set below ${label}`}
                            onClick={e => {
                              e.stopPropagation();
                              onAddFilterSet({ afterId: set.id });
                            }}
                            style={{
                              color: 'var(--text-dim)',
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              width: 22,
                              height: 22,
                              padding: 0,
                              boxSizing: 'border-box',
                            }}
                          >
                            <Plus size={15} strokeWidth={2.5} />
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                  <FilterSetFold open={open} fill={openSectionId != null}>
        {/* No-project notice — source/target/DPT filters need an ETS project */}
        {showNoProjectNotice && (
          <div style={{
            margin: '0.75rem', padding: '0.85rem',
            border: '1px solid var(--border-color)', borderRadius: '8px',
            background: 'var(--bg-subtle)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem' }}>
              <AlertTriangle size={14} style={{ color: 'var(--warning-text)', flexShrink: 0 }} />
              <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-main)' }}>
                No ETS project loaded
              </span>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', lineHeight: 1.5, marginBottom: onUploadProject ? '0.7rem' : 0 }}>
              Filtering by source, target and DPT needs the group and device names
              from your ETS project. Upload a <code>.knxproj</code> file to enable it.
            </div>
            {onUploadProject && (
              <button
                onClick={onUploadProject}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.4rem',
                  width: '100%', justifyContent: 'center',
                  padding: '0.5rem 0.65rem', borderRadius: '6px', cursor: 'pointer',
                  border: '1px solid var(--accent-primary)',
                  background: 'rgba(99,102,241,0.12)', color: 'var(--accent-primary)',
                  fontSize: '0.78rem', fontWeight: 600, fontFamily: 'inherit',
                }}
              >
                <FolderInput size={14} />
                Upload ETS project
              </button>
            )}
          </div>
        )}

        {/* Source */}
        {showSourceCategory && (
          <Section
            id="source"
            title="Source"
            open={openSectionId === 'source'}
            {...categoryFrameProps('source')}
            onOpenChange={open => setSectionOpen('source', open)}
            onClearSelections={() => clearSection('sources')}
            hasSelections={categoryHasSelections(set.filters, 'sources')}
            selectionCount={countCategorySelections(set.filters, 'sources')}
            toolbar={sourceToolbar}
            searchRule={sourceSearchRule}
            {...categoryEnableProps('sources', set.filters)}
            {...categoryTelegramProps('sources', set.filters)}
          >
            <SiblingSelectionProvider apiRef={sourceSelRef}>{sourceBody}</SiblingSelectionProvider>
          </Section>
        )}

        {/* Target */}
        {showTargetCategory && (
          <Section
            id="target"
            title="Target"
            open={openSectionId === 'target'}
            {...categoryFrameProps('target')}
            onOpenChange={open => setSectionOpen('target', open)}
            onClearSelections={() => clearSection('targets')}
            hasSelections={categoryHasSelections(set.filters, 'targets')}
            selectionCount={countCategorySelections(set.filters, 'targets')}
            toolbar={targetToolbar}
            searchRule={targetSearchRule}
            {...categoryEnableProps('targets', set.filters)}
            {...categoryTelegramProps('targets', set.filters)}
          >
            <SiblingSelectionProvider apiRef={targetSelRef}>{targetBody}</SiblingSelectionProvider>
          </Section>
        )}

        {/* Type — Write/Read(→outcomes)/Response plus Incoming/Outgoing (#194). */}
        {showTypeCategory && (
          <Section
            id="type"
            title="Type"
            open={openSectionId === 'type'}
            {...categoryFrameProps('type')}
            onOpenChange={open => setSectionOpen('type', open)}
            onClearSelections={() => clearSection('types')}
            hasSelections={categoryHasSelections(set.filters, 'types')}
            selectionCount={countCategorySelections(set.filters, 'types')}
            {...categoryEnableProps('types', set.filters)}
            {...categoryTelegramProps('types', set.filters)}
          >
            {filteredTypes.map(t => {
              if (t !== 'Read') {
                return (
                  <OptionRow
                    key={t}
                    label={t}
                    labelContent={(
                      <EventTypeLabel kind={t} className={ttTypeClass(t)} />
                    )}
                    checked={editingFilters.types.includes(t)}
                    count={facetCounts ? (facetCounts?.types[t] ?? 0) : undefined}
                    onToggle={() => update({ types: toggle(editingFilters.types, t) })}
                  />
                );
              }
              const readState = readTypeSelectionState(editingFilters.types);
              const answeredState = answeredReadSelectionState(editingFilters.types);
              const nestOpen = readOutcomesOpen;
              const Chevron = nestOpen ? ChevronDown : ChevronRight;
              return (
                <React.Fragment key="Read">
                  <OptionRow
                    label="Read"
                    labelContent={(
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', minWidth: 0 }}>
                        <EventTypeLabel
                          kind="Read"
                          className={ttTypeClass('Read')}
                        />
                        <button
                          type="button"
                          title={nestOpen ? 'Collapse Read outcomes' : 'Expand Read outcomes'}
                          aria-expanded={nestOpen}
                          onClick={e => {
                            e.stopPropagation();
                            const next = !readOutcomesOpen;
                            setReadOutcomesOpen(next);
                            patchFilterPanelUi({ tree: { id: 'type-read', open: next } });
                          }}
                          style={{
                            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                            color: 'var(--text-dim)', display: 'flex', alignItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Chevron size={14} strokeWidth={2.25} aria-hidden />
                        </button>
                      </span>
                    )}
                    checked={readState === 'on'}
                    checkState={readState}
                    count={facetCounts ? (facetCounts?.types.Read ?? 0) : undefined}
                    onToggle={() => update({ types: toggleReadTypeParent(editingFilters.types) })}
                  />
                  {nestOpen && (
                    <OptionRow
                      label="unanswered"
                      labelContent={readOutcomeLeafLabel('unanswered', '-', 'var(--warning-text)')}
                      checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_UNANSWERED)}
                      indentPx={14}
                      count={facetCounts ? (facetCounts?.types[READ_OUTCOME_UNANSWERED] ?? 0) : undefined}
                      onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_UNANSWERED) })}
                    />
                  )}
                  {nestOpen && (
                    <>
                      <OptionRow
                        label="answered"
                        labelContent={(
                          <span style={{ fontSize: '0.8125rem' }}>answered</span>
                        )}
                        checked={answeredState === 'on'}
                        checkState={answeredState}
                        indentPx={14}
                        count={facetCounts ? (
                          (facetCounts.types[READ_OUTCOME_ANSWERED_ONE] ?? 0)
                          + (facetCounts.types[READ_OUTCOME_ANSWERED_MULTI] ?? 0)
                        ) : undefined}
                        onToggle={() => update({ types: toggleAnsweredReadParent(editingFilters.types) })}
                      />
                      <OptionRow
                        label="by one"
                        labelContent={readOutcomeLeafLabel('by one', '+1', 'var(--success)')}
                        checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_ANSWERED_ONE)}
                        indentPx={28}
                        count={facetCounts ? (facetCounts?.types[READ_OUTCOME_ANSWERED_ONE] ?? 0) : undefined}
                        onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_ANSWERED_ONE) })}
                      />
                      <OptionRow
                        label="by multiple"
                        labelContent={readOutcomeLeafLabel('by multiple', '+x', 'var(--success)')}
                        checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_ANSWERED_MULTI)}
                        indentPx={28}
                        count={facetCounts ? (facetCounts?.types[READ_OUTCOME_ANSWERED_MULTI] ?? 0) : undefined}
                        onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_ANSWERED_MULTI) })}
                      />
                    </>
                  )}
                </React.Fragment>
              );
            })}
            {filteredDirections.map(d => (
              <OptionRow
                key={d}
                label={d}
                labelContent={<TtDirectionLabel direction={d} />}
                checked={editingFilters.directions.includes(d)}
                count={facetCounts ? (facetCounts?.directions[d] ?? 0) : undefined}
                onToggle={() => update({ directions: toggle(editingFilters.directions, d) })}
              />
            ))}
          </Section>
        )}

        {/* DPT — tree or flat leaf subtypes */}
        {showDptCategory && (
          <Section
            id="dpt"
            title="DPT"
            open={openSectionId === 'dpt'}
            {...categoryFrameProps('dpt')}
            onOpenChange={open => setSectionOpen('dpt', open)}
            onClearSelections={() => clearSection('dpts')}
            hasSelections={categoryHasSelections(set.filters, 'dpts')}
            selectionCount={countCategorySelections(set.filters, 'dpts')}
            toolbar={(
              <CategoryFilterBar
                category="dpt"
                chrome={dptChrome}
                onChange={patch => patchCategory('dpt', patch)}
                compactReady={dptCompactReady}
              />
            )}
            searchRule={dptSearchRule}
            {...categoryEnableProps('dpts', set.filters)}
            {...categoryTelegramProps('dpts', set.filters)}
          >
            <DptTypeTree
              persistKey="dpt"
              entries={filteredDpts}
              selected={editingFilters.dpts}
              onChange={dpts => update({ dpts })}
              counts={facetCounts?.dpts}
              searchQuery={dptQ}
              keepLeaf={keepDptLeaf}
            />
          </Section>
        )}


                  </FilterSetFold>
                </div>
              );
            })}
          </>
        ) : (
          <>
        {/* No-project notice — source/target/DPT filters need an ETS project */}
        {showNoProjectNotice && (
          <div style={{
            margin: '0.75rem', padding: '0.85rem',
            border: '1px solid var(--border-color)', borderRadius: '8px',
            background: 'var(--bg-subtle)',
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', marginBottom: '0.4rem' }}>
              <AlertTriangle size={14} style={{ color: 'var(--warning-text)', flexShrink: 0 }} />
              <span style={{ fontSize: '0.8125rem', fontWeight: 700, color: 'var(--text-main)' }}>
                No ETS project loaded
              </span>
            </div>
            <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', lineHeight: 1.5, marginBottom: onUploadProject ? '0.7rem' : 0 }}>
              Filtering by source, target and DPT needs the group and device names
              from your ETS project. Upload a <code>.knxproj</code> file to enable it.
            </div>
            {onUploadProject && (
              <button
                onClick={onUploadProject}
                style={{
                  display: 'flex', alignItems: 'center', gap: '0.4rem',
                  width: '100%', justifyContent: 'center',
                  padding: '0.5rem 0.65rem', borderRadius: '6px', cursor: 'pointer',
                  border: '1px solid var(--accent-primary)',
                  background: 'rgba(99,102,241,0.12)', color: 'var(--accent-primary)',
                  fontSize: '0.78rem', fontWeight: 600, fontFamily: 'inherit',
                }}
              >
                <FolderInput size={14} />
                Upload ETS project
              </button>
            )}
          </div>
        )}

        {/* Source */}
        {showSourceCategory && (
          <Section
            id="source"
            title="Source"
            open={openSectionId === 'source'}
            {...categoryFrameProps('source')}
            onOpenChange={open => setSectionOpen('source', open)}
            onClearSelections={() => clearSection('sources')}
            hasSelections={categoryHasSelections(activeFilters, 'sources')}
            selectionCount={countCategorySelections(activeFilters, 'sources')}
            toolbar={sourceToolbar}
            searchRule={sourceSearchRule}
            {...categoryEnableProps('sources', activeFilters)}
            {...categoryTelegramProps('sources', activeFilters)}
          >
            <SiblingSelectionProvider apiRef={sourceSelRef}>{sourceBody}</SiblingSelectionProvider>
          </Section>
        )}

        {/* Target */}
        {showTargetCategory && (
          <Section
            id="target"
            title="Target"
            open={openSectionId === 'target'}
            {...categoryFrameProps('target')}
            onOpenChange={open => setSectionOpen('target', open)}
            onClearSelections={() => clearSection('targets')}
            hasSelections={categoryHasSelections(activeFilters, 'targets')}
            selectionCount={countCategorySelections(activeFilters, 'targets')}
            toolbar={targetToolbar}
            searchRule={targetSearchRule}
            {...categoryEnableProps('targets', activeFilters)}
            {...categoryTelegramProps('targets', activeFilters)}
          >
            <SiblingSelectionProvider apiRef={targetSelRef}>{targetBody}</SiblingSelectionProvider>
          </Section>
        )}

        {/* Type — Write/Read(→outcomes)/Response plus Incoming/Outgoing (#194). */}
        {showTypeCategory && (
          <Section
            id="type"
            title="Type"
            open={openSectionId === 'type'}
            {...categoryFrameProps('type')}
            onOpenChange={open => setSectionOpen('type', open)}
            onClearSelections={() => clearSection('types')}
            hasSelections={categoryHasSelections(activeFilters, 'types')}
            selectionCount={countCategorySelections(activeFilters, 'types')}
            {...categoryEnableProps('types', activeFilters)}
            {...categoryTelegramProps('types', activeFilters)}
          >
            {filteredTypes.map(t => {
              if (t !== 'Read') {
                return (
                  <OptionRow
                    key={t}
                    label={t}
                    labelContent={(
                      <EventTypeLabel kind={t} className={ttTypeClass(t)} />
                    )}
                    checked={editingFilters.types.includes(t)}
                    count={facetCounts ? (facetCounts?.types[t] ?? 0) : undefined}
                    onToggle={() => update({ types: toggle(editingFilters.types, t) })}
                  />
                );
              }
              const readState = readTypeSelectionState(editingFilters.types);
              const answeredState = answeredReadSelectionState(editingFilters.types);
              const nestOpen = readOutcomesOpen;
              const Chevron = nestOpen ? ChevronDown : ChevronRight;
              return (
                <React.Fragment key="Read">
                  <OptionRow
                    label="Read"
                    labelContent={(
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.2rem', minWidth: 0 }}>
                        <EventTypeLabel
                          kind="Read"
                          className={ttTypeClass('Read')}
                        />
                        <button
                          type="button"
                          title={nestOpen ? 'Collapse Read outcomes' : 'Expand Read outcomes'}
                          aria-expanded={nestOpen}
                          onClick={e => {
                            e.stopPropagation();
                            const next = !readOutcomesOpen;
                            setReadOutcomesOpen(next);
                            patchFilterPanelUi({ tree: { id: 'type-read', open: next } });
                          }}
                          style={{
                            background: 'none', border: 'none', padding: 0, cursor: 'pointer',
                            color: 'var(--text-dim)', display: 'flex', alignItems: 'center',
                            flexShrink: 0,
                          }}
                        >
                          <Chevron size={14} strokeWidth={2.25} aria-hidden />
                        </button>
                      </span>
                    )}
                    checked={readState === 'on'}
                    checkState={readState}
                    count={facetCounts ? (facetCounts?.types.Read ?? 0) : undefined}
                    onToggle={() => update({ types: toggleReadTypeParent(editingFilters.types) })}
                  />
                  {nestOpen && (
                    <OptionRow
                      label="unanswered"
                      labelContent={readOutcomeLeafLabel('unanswered', '-', 'var(--warning-text)')}
                      checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_UNANSWERED)}
                      indentPx={14}
                      count={facetCounts ? (facetCounts?.types[READ_OUTCOME_UNANSWERED] ?? 0) : undefined}
                      onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_UNANSWERED) })}
                    />
                  )}
                  {nestOpen && (
                    <>
                      <OptionRow
                        label="answered"
                        labelContent={(
                          <span style={{ fontSize: '0.8125rem' }}>answered</span>
                        )}
                        checked={answeredState === 'on'}
                        checkState={answeredState}
                        indentPx={14}
                        count={facetCounts ? (
                          (facetCounts.types[READ_OUTCOME_ANSWERED_ONE] ?? 0)
                          + (facetCounts.types[READ_OUTCOME_ANSWERED_MULTI] ?? 0)
                        ) : undefined}
                        onToggle={() => update({ types: toggleAnsweredReadParent(editingFilters.types) })}
                      />
                      <OptionRow
                        label="by one"
                        labelContent={readOutcomeLeafLabel('by one', '+1', 'var(--success)')}
                        checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_ANSWERED_ONE)}
                        indentPx={28}
                        count={facetCounts ? (facetCounts?.types[READ_OUTCOME_ANSWERED_ONE] ?? 0) : undefined}
                        onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_ANSWERED_ONE) })}
                      />
                      <OptionRow
                        label="by multiple"
                        labelContent={readOutcomeLeafLabel('by multiple', '+x', 'var(--success)')}
                        checked={readOutcomeSelected(editingFilters.types, READ_OUTCOME_ANSWERED_MULTI)}
                        indentPx={28}
                        count={facetCounts ? (facetCounts?.types[READ_OUTCOME_ANSWERED_MULTI] ?? 0) : undefined}
                        onToggle={() => update({ types: toggleReadOutcome(editingFilters.types, READ_OUTCOME_ANSWERED_MULTI) })}
                      />
                    </>
                  )}
                </React.Fragment>
              );
            })}
            {filteredDirections.map(d => (
              <OptionRow
                key={d}
                label={d}
                labelContent={<TtDirectionLabel direction={d} />}
                checked={editingFilters.directions.includes(d)}
                count={facetCounts ? (facetCounts?.directions[d] ?? 0) : undefined}
                onToggle={() => update({ directions: toggle(editingFilters.directions, d) })}
              />
            ))}
          </Section>
        )}

        {/* DPT — tree or flat leaf subtypes */}
        {showDptCategory && (
          <Section
            id="dpt"
            title="DPT"
            open={openSectionId === 'dpt'}
            {...categoryFrameProps('dpt')}
            onOpenChange={open => setSectionOpen('dpt', open)}
            onClearSelections={() => clearSection('dpts')}
            hasSelections={categoryHasSelections(activeFilters, 'dpts')}
            selectionCount={countCategorySelections(activeFilters, 'dpts')}
            toolbar={(
              <CategoryFilterBar
                category="dpt"
                chrome={dptChrome}
                onChange={patch => patchCategory('dpt', patch)}
                compactReady={dptCompactReady}
              />
            )}
            searchRule={dptSearchRule}
            {...categoryEnableProps('dpts', activeFilters)}
            {...categoryTelegramProps('dpts', activeFilters)}
          >
            <DptTypeTree
              persistKey="dpt"
              entries={filteredDpts}
              selected={editingFilters.dpts}
              onChange={dpts => update({ dpts })}
              counts={facetCounts?.dpts}
              searchQuery={dptQ}
              keepLeaf={keepDptLeaf}
            />
          </Section>
        )}
          </>
        )}

      {/* Global Time-Delta — filter-set style (leading chevron), under the set stack. */}
      <Section
        id="delta"
        title="Time-Delta Context"
        collapsible
        leadingChevron
        growWhenOpen={false}
        open={openDelta}
        onOpenChange={next => {
          setOpenDelta(next);
          patchFilterPanelUi({ section: { id: 'delta', open: next } });
        }}
        enabled={deltaPowerOn}
        appearanceDimmed={!deltaSpContextPossible}
        onEnabledChange={on => {
          if (on && !deltaHas) return;
          update({ deltaContextEnabled: on });
        }}
        onClearSelections={() => clearSection('delta')}
        hasSelections={deltaHas}
        enabledLabel={!deltaSpContextPossible
          ? 'Disable Time-Delta-Context max (keeps values · inactive: SP is not filtering)'
          : 'Disable Time-Delta-Context max (keeps values)'}
        disabledLabel={!deltaHas
          ? 'Enable Time-Delta-Context max (set a before/after window first)'
          : !deltaSpContextPossible
            ? 'Enable Time-Delta-Context max (inactive: SP is not filtering)'
            : 'Enable Time-Delta-Context max'}
      >
        <div style={{ padding: '0.25rem 0' }}>
          <div style={{ fontSize: '0.7rem', color: 'var(--text-dim)', marginBottom: '0.75rem', lineHeight: 1.5 }}>
            Global Time-Delta-Context window around side-panel filter matches (all filter sets).
            While enabled, Quick-Filter before/after cannot exceed these values;
            when off the Quick-Filter window is free.
            Power stays editable with a before/after window set; the section is dimmed
            while the SP is not filtering. Quick-Filter power does not change it.
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
            <DeltaMaxDurationField
              valueMs={activeFilters.deltaBeforeMs}
              placeholder="max before ms"
              ariaLabel="Time-Delta-Context max before (ms)"
              title="Time-Delta-Context max before"
              onCommit={n => update({ deltaBeforeMs: n })}
            />
            <DeltaMaxDurationField
              valueMs={activeFilters.deltaAfterMs}
              placeholder="max after ms"
              ariaLabel="Time-Delta-Context max after (ms)"
              title="Time-Delta-Context max after"
              onCommit={n => update({ deltaAfterMs: n })}
            />
          </div>
        </div>
      </Section>

      </div>
      </BadgeColumnScope>
      </div>
    </div>
  );
}), panePropsEqual);

// Add styles for filter section
const style = document.createElement('style');
style.textContent = `
  .filter-chip-removed {
    /* Placeholder to remove old styles if needed, but we'll just rewrite the whole block */
  }
`;
document.head.appendChild(style);
