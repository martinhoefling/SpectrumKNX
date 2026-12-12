import React, { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FloatingScrollArea } from './FloatingScrollArea';
import { onPaneDragEnd } from '../utils/paneDragLock';
import {
  invalidateSidePaneChrome,
  longestAddressEstimatePx,
  schedulePaneMeasure,
  sidePaneListMinWidthPx,
} from '../utils/sidePaneListMinWidth';
import { bindListSelectionKeys, nextListSelection, selectionTargets } from '../utils/listSelectionKeys';
import { Filter, FoldVertical, ListChecks, X } from 'lucide-react';
import type { FilterOption } from '../types/filters';
import { compareKnxAddress } from '../utils/knxAddress';
import { useStickyChecked } from '../hooks/useStickyChecked';
import { usePersistedScroll } from '../hooks/usePersistedScroll';
import { AddressActions } from './telegramCell';
import { SendToGaPopover } from './SendToGaPopover';
import { assignTargetColors, nextTargetColor } from '../utils/targetColors';
import { badgeColumnWidth, COUNT_PILL_STYLE } from './BadgeColumn';
import { toggleButtonColors } from './filterControls';
import { TriCheckbox } from './TriCheckbox';
import { ttAddrClass, ttAddrSubtitleClass } from '../utils/telegramCellStyles';
import { makeAnyTextMatcher } from '../utils/quickFilter';
import { filterStatusSearchNarrowFadeStyle } from './ResizablePane';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';
import {
  applyToggleMany,
  checkboxGesture,
  checkboxTitle,
  soloExclusiveTurnOn,
  toggleGesture,
  type ToggleGesture,
} from '../utils/toggleClick';

/** Selection wash — same accent mix as the telegram-list mouse selection. */
const SELECTED_WASH = 'color-mix(in srgb, var(--accent-primary) 16%, transparent)';
const LATEST_SELECTED_WASH = 'color-mix(in srgb, var(--accent-primary) 34%, transparent)';

/** Height of an icon column, so the controls line up with the address. Width follows the button. */
const ICON_SLOT = '1.625rem';

const IconSlot: React.FC<{ children?: React.ReactNode }> = ({ children }) => (
  <span data-icon-slot="" style={{ height: ICON_SLOT, flexShrink: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}>
    {children}
  </span>
);

interface FocusListProps {
  mode: 'ga' | 'pa';
  entries: FilterOption[];
  /**
   * Addresses the Filter pane limits this list to. Entries outside it are not
   * listed, focused or not. `undefined` = no limit (full project); `[]` = none.
   */
  limitTo?: readonly string[];
  /** Addresses pinned to the top of this list. */
  focused: string[];
  onFocusedChange: (focused: string[]) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  /** Colours of group addresses; only the GA list offers the swatch. */
  targetColors?: Record<string, string>;
  /** Live filter of this list. Persisted by the owner. */
  search: string;
  onSearchChange: (search: string) => void;
  /** Hide entries with no telegram in the buffer. A row with a quick-filter or last-seen toggle on stays. */
  compact: boolean;
  onCompactChange: (compact: boolean) => void;
  /** Show only focused entries. Disabled while this list has none. */
  checkedOnly?: boolean;
  onCheckedOnlyChange?: (checkedOnly: boolean) => void;
  /**
   * Telegrams per address in the SP+QF-matched buffer. Absent until counts load.
   * Shown as the badge, read by Verdichten, and an address with at least one
   * telegram is highlighted.
   */
  counts?: Record<string, number>;
  /** Addresses whose last-seen toggle is on. The Last Seen table reads this. */
  lastSeen?: string[];
  onLastSeenChange?: (addresses: string[]) => void;
  /** Addresses whose filter toggle is on. Controlled when `onQuickFilterChange` is set. */
  quickFilter?: string[];
  onQuickFilterChange?: (addresses: string[]) => void;
  /** Addresses whose visualization toggle is on. Independent of `focused`. */
  visualized?: string[];
  onVisualizedChange?: (addresses: string[]) => void;
  /** Rendered at the end of the search row, after Compact and Verdichten. */
  toolbarExtra?: React.ReactNode;
  /**
   * Minimum pane width from checkbox + widest address + toggles + badge.
   * Reported whenever the row chrome or the longest address changes.
   */
  onContentMinWidthChange?: (px: number) => void;
  /** Alt on a toggle opens the matching panel. */
  onNavigateFocus?: () => void;
  onNavigateList?: () => void;
  /**
   * Focus-filter Alt (exclusive+nav) / Ctrl-Alt (collect+nav). `armed` is true when the filter list is
   * non-empty after the click, so the column header may turn on.
   */
  onFocusFilterNavigate?: (armed: boolean) => void;
  onNavigateVisualizer?: () => void;
  onNavigateLastSeen?: () => void;
}

type FocusEntry = FilterOption & { address: string };

/** A controlled toggle list the owner left out. One array, so memos keyed on it hold. */
const NO_ADDRESSES: string[] = [];

interface FocusRowProps {
  entry: FocusEntry;
  mode: 'ga' | 'pa';
  focused: boolean;
  /** Mouse multi-selection (independent of the focus checkbox). */
  selected: boolean;
  /** Last row clicked into the selection — stronger wash. */
  latestSelected: boolean;
  /** Quick filter is a local toggle. It does not change the source or target filter. */
  quickFilter: boolean;
  /** Last-seen toggle. The Last Seen table lists these addresses. */
  lastSeen: boolean;
  /** Absent hides the badge. A loaded count of 0 is still shown. */
  count?: number;
  /** The buffer holds a telegram of this address, which highlights it. */
  inBuffer: boolean;
  writeEnabled?: boolean;
  panelMatched?: boolean;
  jobActive?: boolean;
  color?: string;
  /** Shared width of this list's telegram column, sized to its widest count. */
  badgeWidth: string;
  visualized: boolean;
  /** Empty name line when the list has at least one ETS name. */
  reserveNameLine: boolean;
  actions: FocusRowActions;
}

/**
 * What a row can do, keyed by address. The list hands every row the same
 * object for its whole life, so a row renders for its own values only.
 */
interface FocusRowActions {
  focus: (address: string, gesture: ToggleGesture) => void;
  quickFilter: (address: string, gesture: ToggleGesture) => void;
  lastSeen: (address: string, gesture: ToggleGesture) => void;
  visualize: (address: string, gesture: ToggleGesture) => void;
  color: (address: string) => void;
  clearColor: (address: string) => void;
  /** Mouse selection (plain / Ctrl / Shift). */
  select: (address: string, e: React.MouseEvent) => void;
}

// Memoized: the list holds every address of the project, and a new tally
// changes the count of only a few of them.
const FocusRow = memo(function FocusRow({
  entry, mode, focused, selected, latestSelected, quickFilter, lastSeen, visualized, count, inBuffer,
  writeEnabled, panelMatched = false, jobActive = false, color, badgeWidth, reserveNameLine, actions,
}: FocusRowProps) {
  const [hovered, setHovered] = useState(false);
  useClearHoverOnBlur(() => setHovered(false));
  const address = entry.address;
  const name = (entry.name ?? '').trim();
  const addrRole = mode === 'ga' ? 'target' : 'source';
  const onFocus = (gesture: ToggleGesture) => actions.focus(address, gesture);
  // Checkbox: additive toggle.
  const onCheck = (gesture: ToggleGesture) =>
    onFocus(gesture.kind === 'toggle' ? { ...gesture, exclusive: false } : gesture);
  const onQuickFilter = (gesture: ToggleGesture) => actions.quickFilter(address, gesture);
  const onLastSeen = (gesture: ToggleGesture) => actions.lastSeen(address, gesture);
  const onVisualize = (gesture: ToggleGesture) => actions.visualize(address, gesture);
  const showActions = focused || hovered || selected || quickFilter || lastSeen || visualized || !!color;
  const control = (
    e: React.MouseEvent,
    act: (gesture: ToggleGesture) => void,
    readGesture: typeof toggleGesture = toggleGesture,
  ) => {
    e.stopPropagation();
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) e.preventDefault();
    const gesture = readGesture(e);
    if (gesture.kind === 'none') return;
    act(gesture);
  };
  const background = latestSelected
    ? LATEST_SELECTED_WASH
    : selected
      ? SELECTED_WASH
      : hovered
        ? 'var(--bg-hover)'
        : 'transparent';

  return (
    <div
      data-focus-address={address}
      data-focus-selected={selected ? '' : undefined}
      aria-selected={selected}
      onClick={e => actions.select(address, e)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        width: '100%', boxSizing: 'border-box',
        display: 'flex', alignItems: 'flex-start', gap: '0.35rem', padding: '0.28rem 0.45rem',
        borderRadius: '6px', transition: 'background 0.15s', userSelect: 'none',
        cursor: 'pointer',
        background,
      }}
    >
      {/* The slot is the click target; the box inside takes the filter pane's look. */}
      <div
        onClick={e => control(e, onCheck, checkboxGesture)}
        style={{ flexShrink: 0, cursor: 'pointer', display: 'flex', alignItems: 'center', height: ICON_SLOT }}
      >
        <TriCheckbox
          state={focused ? 'on' : 'off'}
          label={`Focus ${address}`}
          title={checkboxTitle('Focus this address')}
          onChange={(_target, e) => control(e, onCheck, checkboxGesture)}
        />
      </div>
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column' }}>
        <div data-focus-address-line="" style={{ display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0 }}>
          {/* Address stays fully visible; pane min-width covers the widest PA/GA. */}
          <div data-focus-addr-cluster="" style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.2rem',
            flexShrink: 0,
          }}>
            <div className={ttAddrClass(addrRole)} title={address} style={{
              flexShrink: 0, height: '1rem', lineHeight: '1rem', whiteSpace: 'nowrap',
              ...(inBuffer ? { fontWeight: 700 } : null),
            }}>{address}</div>
            {mode === 'ga' && writeEnabled && (
              <div onClick={e => e.stopPropagation()}>
                <SendToGaPopover
                  address={address}
                  name={entry.name}
                  dptMain={entry.main}
                  dptSub={entry.sub}
                  panelMatched={panelMatched}
                  jobActive={jobActive}
                />
              </div>
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }} aria-hidden />
          <div
            data-focus-actions=""
            style={{
              display: 'flex', alignItems: 'center', gap: '0.125rem', flexShrink: 0,
              opacity: showActions ? 1 : 0,
              pointerEvents: showActions ? 'auto' : 'none',
            }}
          >
            <AddressActions
              inline
              mode={mode}
              address={address}
              name={entry.name}
              dptMain={entry.main}
              dptSub={entry.sub}
              filterOn={quickFilter}
              visualizeOn={visualized}
              lastSeenOn={lastSeen}
              onFilter={(_address, _mode, gesture) => onQuickFilter(gesture)}
              onVisualize={(_address, _mode, gesture) => onVisualize(gesture)}
              onLastSeen={(_address, _mode, gesture) => onLastSeen(gesture)}
            />
            <IconSlot>
              <button
                type="button"
                aria-label={`Colour of ${address}`}
                title={color
                  ? (mode === 'ga'
                    ? 'Telegrams to this address are marked in this colour - click for the next colour, ctrl-click clears it'
                    : 'Telegrams from this device are marked in this colour - click for the next colour, ctrl-click clears it')
                  : (mode === 'ga'
                    ? 'Mark telegrams to this address with a colour'
                    : 'Mark telegrams from this device with a colour')}
                onClick={e => {
                  e.stopPropagation();
                  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
                    e.preventDefault();
                    actions.clearColor(address);
                    return;
                  }
                  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  actions.color(address);
                }}
                style={{
                  width: 14, height: 14, flexShrink: 0, padding: 0, borderRadius: '50%', cursor: 'pointer',
                  background: color ?? 'transparent',
                  border: color ? `1.5px solid ${color}` : '1.5px dashed var(--text-dim)',
                }}
              />
            </IconSlot>
          </div>
          <span
            data-badge-slot=""
            style={{
              width: badgeWidth, flexShrink: 0, display: 'inline-flex', justifyContent: 'flex-end', alignItems: 'center',
              fontSize: '0.65rem', fontWeight: 600,
            }}
          >
            {count !== undefined && (
              <span title="Telegrams" style={COUNT_PILL_STYLE}>{count}</span>
            )}
          </span>
        </div>
        {(name || reserveNameLine) && (
          <div data-focus-name="" className={ttAddrSubtitleClass(addrRole)} title={name || undefined}>
            {name || '\u00A0'}
          </div>
        )}
      </div>
    </div>
  );
});

/**
 * Every project address of one kind. Focused rows stay above a divider, both
 * groups in address order. Toggling focus keeps the surrounding rows in place.
 * Mouse selection (click / Ctrl / Shift) is independent of the focus checkbox.
 * An icon or checkbox click on a selected row applies to every selected row.
 */
export const FocusList: React.FC<FocusListProps> = ({
  mode, entries, limitTo, focused, onFocusedChange, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, targetColors = {},
  search, onSearchChange, compact, onCompactChange, checkedOnly = false, onCheckedOnlyChange, counts,
  lastSeen: lastSeenProp, onLastSeenChange,
  quickFilter: quickFilterProp, onQuickFilterChange,
  visualized: visualizedProp, onVisualizedChange, toolbarExtra,
  onContentMinWidthChange,
  onNavigateFocus, onNavigateList, onNavigateVisualizer, onNavigateLastSeen,
  onFocusFilterNavigate,
}) => {
  const scrollKey = mode === 'ga' ? 'focus-ga' : 'focus-pa';
  const scrollerRef = usePersistedScroll(scrollKey);
  const anchorRef = useRef<{ address: string; top: number } | null>(null);
  const [ownQuickFilter, setOwnQuickFilter] = useState<string[]>([]);
  const [ownLastSeen, setOwnLastSeen] = useState<string[]>([]);
  const [ownVisualized, setOwnVisualized] = useState<string[]>([]);
  /** Mouse multi-selection — Ctrl adds/removes, Shift ranges, plain replaces. */
  const [selected, setSelected] = useState<string[]>([]);
  const [lastSelected, setLastSelected] = useState<string | null>(null);
  const lastSeen = onLastSeenChange ? (lastSeenProp ?? NO_ADDRESSES) : ownLastSeen;
  const setLastSeen = (addresses: string[]) => (onLastSeenChange ? onLastSeenChange(addresses) : setOwnLastSeen(addresses));
  const quickFilter = onQuickFilterChange ? (quickFilterProp ?? NO_ADDRESSES) : ownQuickFilter;
  const setQuickFilter = (addresses: string[]) => (onQuickFilterChange ? onQuickFilterChange(addresses) : setOwnQuickFilter(addresses));
  const visualized = onVisualizedChange ? (visualizedProp ?? NO_ADDRESSES) : ownVisualized;
  const setVisualized = (addresses: string[]) => (onVisualizedChange ? onVisualizedChange(addresses) : setOwnVisualized(addresses));
  const focusedSet = useMemo(() => new Set(focused), [focused]);
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const quickFilterSet = useMemo(() => new Set(quickFilter), [quickFilter]);
  const lastSeenSet = useMemo(() => new Set(lastSeen), [lastSeen]);
  const visualizedSet = useMemo(() => new Set(visualized), [visualized]);

  const verdichtenKept = useStickyChecked(compact, focused, false);
  // A colour keeps the row for as long as Verdichten stays on, including after
  // the colour itself is cleared.
  const coloredAddresses = useMemo(
    () => Object.entries(targetColors).filter(([, color]) => !!color).map(([address]) => address),
    [targetColors],
  );
  const colorKept = useStickyChecked(compact, coloredAddresses);
  // Address order is settled once per project, not with every tally or keystroke.
  const projectRows = useMemo(
    () => entries
      .filter((entry): entry is FocusEntry => !!entry.address)
      .sort((a, b) => compareKnxAddress(a.address, b.address)),
    [entries],
  );
  const projectEmptyLive = projectRows.length === 0;
  const reserveNameLine = useMemo(
    () => projectRows.some(entry => Boolean((entry.name ?? '').trim())),
    [projectRows],
  );
  // `undefined` = no filter limit (full project). `[]` = active filter with no
  // addresses for this tab (show none). Non-empty = only those addresses.
  const liveRows = useMemo(() => {
    if (limitTo == null) return projectRows;
    if (limitTo.length === 0) return [];
    const allowed = new Set(limitTo);
    return projectRows.filter(entry => allowed.has(entry.address));
  }, [projectRows, limitTo]);
  // While Compact is on, a row that qualified (focus, toggle, or colour) stays
  // after that checkbox, those toggles, and the colour are cleared. Only the
  // rows this list can show count, not pins in the other focus list.
  const compactSources = useMemo(() => {
    const own = new Set(liveRows.map(entry => entry.address));
    const colored = Object.entries(targetColors)
      .filter(([address, color]) => !!color && own.has(address))
      .map(([address]) => address);
    return [...new Set([...focused, ...quickFilter, ...lastSeen, ...visualized, ...colored].filter(address => own.has(address)))];
  }, [liveRows, focused, quickFilter, lastSeen, visualized, targetColors]);
  // Ctrl-click Compact bumps this to drop sticky rows that are no longer selected.
  const [compactRefresh, setCompactRefresh] = useState(0);
  const compactKept = useStickyChecked(checkedOnly, compactSources, true, compactRefresh);
  // An empty compact set would hide every row. Turn Compact off so the full list returns.
  useEffect(() => {
    if (checkedOnly && compactKept.size === 0) onCheckedOnlyChange?.(false);
  }, [checkedOnly, compactKept, onCheckedOnlyChange]);
  // Compact also keeps rows that left the live set (no matching telegram /
  // association) until Ctrl-click refresh or Compact is toggled off.
  const rows = useMemo(() => {
    if (!checkedOnly || compactKept.size === 0) return liveRows;
    const have = new Set(liveRows.map(entry => entry.address));
    const extras: FocusEntry[] = [];
    for (const address of compactKept) {
      if (have.has(address)) continue;
      const known = projectRows.find(entry => entry.address === address);
      extras.push(known ?? { address, name: '' });
    }
    if (extras.length === 0) return liveRows;
    return [...liveRows, ...extras].sort((a, b) => compareKnxAddress(a.address, b.address));
  }, [checkedOnly, compactKept, liveRows, projectRows]);
  const projectEmpty = projectEmptyLive && rows.length === 0;
  const compactReady = checkedOnly || compactSources.length > 0;
  const badgeWidth = useMemo(() => {
    let widest = 0;
    if (counts) for (const count of Object.values(counts)) if (count > widest) widest = count;
    return badgeColumnWidth(widest);
  }, [counts]);
  // Only Verdichten picks rows by their count. While it is off, a new tally
  // leaves the list as it is and just the changed badges render.
  const hideCounts = compact ? counts : undefined;
  const { pinned, rest, searchNarrows } = useMemo(() => {
    const matchesSearch = makeAnyTextMatcher(search);
    const matches = (entry: FocusEntry) => {
      if (!matchesSearch(entry.address, entry.name)) return false;
      const toggleOn = quickFilterSet.has(entry.address) || lastSeenSet.has(entry.address) || visualizedSet.has(entry.address);
      const kept = toggleOn || colorKept.has(entry.address);
      if (hideCounts && (hideCounts[entry.address] ?? 0) === 0 && !verdichtenKept.has(entry.address) && !kept) return false;
      if (checkedOnly && !compactKept.has(entry.address)) return false;
      return true;
    };
    // `rows` is in address order, so both groups come out in it.
    const shown = rows.filter(matches);
    // A row the other filters would still show, hidden only by the search text.
    const searchNarrows = search.trim().length > 0 && rows.some(entry => {
      if (matchesSearch(entry.address, entry.name)) return false;
      const toggleOn = quickFilterSet.has(entry.address) || lastSeenSet.has(entry.address) || visualizedSet.has(entry.address);
      const kept = toggleOn || colorKept.has(entry.address);
      if (hideCounts && (hideCounts[entry.address] ?? 0) === 0 && !verdichtenKept.has(entry.address) && !kept) return false;
      if (checkedOnly && !compactKept.has(entry.address)) return false;
      return true;
    });
    // Compact: keep address order — (un)focus must not float rows across the divider.
    if (checkedOnly) return { pinned: shown, rest: [] as FocusEntry[], searchNarrows };
    return {
      pinned: shown.filter(entry => focusedSet.has(entry.address)),
      rest: shown.filter(entry => !focusedSet.has(entry.address)),
      searchNarrows,
    };
  }, [rows, focusedSet, quickFilterSet, lastSeenSet, visualizedSet, colorKept, compactKept, search, checkedOnly, hideCounts, verdichtenKept]);

  useLayoutEffect(() => {
    const pending = anchorRef.current;
    const scroller = scrollerRef.current;
    if (!pending || !scroller) return;
    anchorRef.current = null;
    const anchor = [...scroller.querySelectorAll<HTMLElement>('[data-focus-address]')]
      .find(row => row.dataset.focusAddress === pending.address);
    if (!anchor) return;
    scroller.scrollTop += anchor.getBoundingClientRect().top - pending.top;
  });

  const rememberAnchor = (address: string) => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const rows = [...scroller.querySelectorAll<HTMLElement>('[data-focus-address]')];
    const index = rows.findIndex(row => row.dataset.focusAddress === address);
    const anchor = rows[index + 1] ?? rows[index - 1];
    if (anchor?.dataset.focusAddress) {
      anchorRef.current = { address: anchor.dataset.focusAddress, top: anchor.getBoundingClientRect().top };
    }
  };

  // Visible leaf addresses (after search / Compact / Verdichten): the
  // Shift-click selection range.
  const shownAddresses = useMemo(
    () => [...pinned, ...rest].map(entry => entry.address),
    [pinned, rest],
  );
  const shownAddressesRef = useRef(shownAddresses);
  // eslint-disable-next-line react-hooks/refs -- click handlers read the rows shown right now
  shownAddressesRef.current = shownAddresses;

  const selectedRef = useRef(selected);
  // eslint-disable-next-line react-hooks/refs -- click handlers read the current selection
  selectedRef.current = selected;
  const lastSelectedRef = useRef(lastSelected);
  // eslint-disable-next-line react-hooks/refs -- key handlers read the current selection
  lastSelectedRef.current = lastSelected;

  /** If the clicked row is in the mouse selection, act on every selected row. */
  const targetsFor = (address: string): readonly string[] => (
    selectionTargets(selectedRef.current, address)
  );

  const applyRowSelection = (address: string, e: React.MouseEvent) => {
    const additive = e.ctrlKey || e.metaKey;
    const range = e.shiftKey;
    if (additive || range) e.preventDefault();
    const shown = shownAddressesRef.current;
    const index = shown.indexOf(address);
    const nextKeys = nextListSelection(
      shown,
      selectedRef.current,
      lastSelected,
      address,
      index,
      { additive, range },
    );
    setSelected(nextKeys);
    setLastSelected(address);
  };

  const commit = (
    address: string,
    current: readonly string[],
    apply: (next: string[]) => void,
    gesture: ToggleGesture,
    navigate?: () => void,
    anchor = false,
  ) => {
    if (gesture.kind === 'none') return;
    const targets = targetsFor(address);
    if (gesture.kind === 'toggle') {
      let turnOn = !current.includes(address);
      if (gesture.exclusive) turnOn = soloExclusiveTurnOn(current, targets);
      const next = applyToggleMany(current, targets, turnOn, gesture.exclusive);
      if (anchor && (next.length !== current.length || next.some((item, index) => item !== current[index]))) {
        rememberAnchor(address);
      }
      apply(next);
      if (!gesture.navigate) return;
    }
    navigate?.();
  };

  const applyColor = (address: string) => {
    const targets = targetsFor(address);
    const inUse = entries.flatMap(item => item.address ? [item.address] : []);
    const color = nextTargetColor(targetColors, address, inUse);
    assignTargetColors(targets, color);
  };

  const clearColor = (address: string) => {
    assignTargetColors(targetsFor(address), null);
  };

  // The rows keep one `actions` object for their whole life; it forwards to the
  // handlers of the latest render, which close over the current selections.
  const handlers: FocusRowActions = {
    focus: (address, gesture) => commit(address, focused, onFocusedChange, gesture, onNavigateFocus, true),
    quickFilter: (address, gesture) => {
      if (gesture.kind === 'none') return;
      const targets = targetsFor(address);
      if (gesture.kind === 'navigate') {
        if (onFocusFilterNavigate) onFocusFilterNavigate(quickFilter.length > 0);
        else onNavigateList?.();
        return;
      }
      const turnOn = gesture.exclusive
        ? soloExclusiveTurnOn(quickFilter, targets)
        : !quickFilter.includes(address);
      const next = applyToggleMany(quickFilter, targets, turnOn, gesture.exclusive);
      setQuickFilter(next);
      if (gesture.navigate) {
        if (onFocusFilterNavigate) onFocusFilterNavigate(next.length > 0);
        else onNavigateList?.();
      }
    },
    lastSeen: (address, gesture) => commit(address, lastSeen, setLastSeen, gesture, onNavigateLastSeen),
    visualize: (address, gesture) => commit(address, visualized, setVisualized, gesture, onNavigateVisualizer),
    color: applyColor,
    clearColor,
    select: applyRowSelection,
  };
  const handlersRef = useRef(handlers);
  useLayoutEffect(() => { handlersRef.current = handlers; });
  const [actions] = useState<FocusRowActions>(() => ({
    focus: (address, gesture) => handlersRef.current.focus(address, gesture),
    quickFilter: (address, gesture) => handlersRef.current.quickFilter(address, gesture),
    lastSeen: (address, gesture) => handlersRef.current.lastSeen(address, gesture),
    visualize: (address, gesture) => handlersRef.current.visualize(address, gesture),
    color: address => handlersRef.current.color(address),
    clearColor: address => handlersRef.current.clearColor(address),
    select: (address, e) => handlersRef.current.select(address, e),
  }));

  const renderRow = (entry: FocusEntry) => {
    const address = entry.address;
    const count = counts?.[address] ?? 0;
    const isSelected = selectedSet.has(address);
    return (
      <FocusRow
        key={address}
        entry={entry}
        mode={mode}
        focused={focusedSet.has(address)}
        selected={isSelected}
        latestSelected={isSelected && address === lastSelected}
        quickFilter={quickFilterSet.has(address)}
        lastSeen={lastSeenSet.has(address)}
        visualized={visualizedSet.has(address)}
        count={counts != null ? count : undefined}
        inBuffer={count > 0}
        writeEnabled={writeEnabled}
        panelMatched={!!sendPanelAddresses?.has(address)}
        jobActive={!!activeSendJobAddresses?.has(address)}
        color={targetColors[address]}
        badgeWidth={badgeWidth}
        reserveNameLine={reserveNameLine}
        actions={actions}
      />
    );
  };

  const emptyCopy = projectEmpty
    ? (mode === 'ga' ? 'No group addresses.' : 'No devices.')
    : 'No matches.';

  const listRootRef = useRef<HTMLDivElement>(null);
  const contentMinWidthRef = useRef(0);

  // Pane floor: cached chrome + widest address; rAF-coalesced, paused while dragging.
  useLayoutEffect(() => {
    if (!onContentMinWidthChange) return;
    const root = listRootRef.current;
    if (!root) return;
    invalidateSidePaneChrome(root);
    let cancelRaf: (() => void) | undefined;
    const recompute = (force = false) => {
      cancelRaf?.();
      cancelRaf = schedulePaneMeasure(() => {
        const fallback = longestAddressEstimatePx(entries.map(e => e.address));
        // Focus handle overlays (edge=start) — no gutter in the outer floor.
        const next = sidePaneListMinWidthPx(root, '[data-focus-address]', fallback, {
          handleGutterPx: 0,
        });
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
  }, [onContentMinWidthChange, entries, badgeWidth, mode, pinned.length, rest.length]);

  // Capture-phase: preventDefault before the browser paints a page-wide HTML
  // selection for Ctrl+A. React onKeyDown is too late for that default.
  useEffect(() => bindListSelectionKeys(
    () => listRootRef.current,
    () => ({
      selectionEmpty: () => selectedRef.current.length === 0 && lastSelectedRef.current == null,
      clear: () => {
        setSelected([]);
        setLastSelected(null);
      },
      selectAll: () => {
        const keys = shownAddressesRef.current;
        setSelected(keys);
        setLastSelected(keys.length > 0 ? keys[keys.length - 1]! : null);
      },
    }),
  ), []);

  return (
    <div
      ref={listRootRef}
      className="list-focus"
      tabIndex={-1}
      onMouseDownCapture={e => {
        if (e.button !== 0) return;
        const t = e.target;
        if (!(t instanceof Element)) return;
        // Search / other editables keep caret focus; row clicks claim list focus
        // so Ctrl+A selects addresses rather than the page.
        if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (e.shiftKey) e.preventDefault();
        listRootRef.current?.focus({ preventScroll: true });
      }}
      style={{
        flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column',
        userSelect: 'none',
      }}
    >
      <div
        data-search-rule={search.length === 0 ? 'idle' : searchNarrows ? 'narrows' : 'typed'}
        style={{
          padding: '0.75rem',
          borderBottom: `1px solid ${
            search.length === 0
              ? 'var(--border-color)'
              : searchNarrows
                ? 'var(--warning)'
                : 'var(--text-dim)'
          }`,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: '0.35rem',
        }}
      >
        <div style={{
          flex: 1, minWidth: 0, display: 'flex', alignItems: 'center', gap: '0.5rem',
          background: 'var(--bg-tag)', border: '1px solid var(--border-color)',
          borderRadius: '7px', padding: '0.45rem 0.65rem',
        }}>
          <Filter size={13} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
          <input
            type="text"
            placeholder="filter..."
            aria-label={mode === 'ga' ? 'Search group addresses' : 'Search devices'}
            value={search}
            onChange={e => onSearchChange(e.target.value)}
            style={{
              background: 'transparent', border: 'none', outline: 'none',
              color: 'var(--text-main)', fontSize: '0.8125rem', flex: 1, minWidth: 0,
              fontFamily: 'inherit', userSelect: 'text',
            }}
          />
          {search && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => onSearchChange('')}
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', padding: 0, color: 'var(--text-dim)' }}
            >
              <X size={11} />
            </button>
          )}
        </div>
        <button
          type="button"
          aria-label="Compact"
          aria-pressed={checkedOnly}
          disabled={!compactReady}
          title={compactReady
            ? (checkedOnly
              ? 'Show focused entries, active toggles and coloured entries — Ctrl-click refreshes (drops unselected)'
              : 'Show focused entries, active toggles and coloured entries')
            : 'Focus an entry, turn on a toggle, or set a colour to compact the list'}
          onClick={(e) => {
            if (!compactReady) return;
            if ((e.ctrlKey || e.metaKey) && checkedOnly) {
              e.preventDefault();
              setCompactRefresh(n => n + 1);
              return;
            }
            onCheckedOnlyChange?.(!checkedOnly);
          }}
          style={{
            flexShrink: 0, borderRadius: '7px',
            display: 'flex', alignItems: 'center', padding: '0.4rem',
            cursor: compactReady ? 'pointer' : 'not-allowed',
            opacity: compactReady ? 1 : 0.4,
            ...toggleButtonColors(checkedOnly),
          }}
        >
          <ListChecks size={14} />
        </button>
        <button
          type="button"
          aria-label="Verdichten"
          aria-pressed={compact}
          title="Hide entries with no telegrams"
          onClick={() => onCompactChange(!compact)}
          style={{
            flexShrink: 0, cursor: 'pointer', borderRadius: '7px',
            display: 'flex', alignItems: 'center', padding: '0.4rem',
            ...toggleButtonColors(compact),
          }}
        >
          <FoldVertical size={14} />
        </button>
        {toolbarExtra}
      </div>
      {/* Fade overlays the list — no in-flow height (avoids a white gap). */}
      <div style={{ flex: 1, minHeight: 0, position: 'relative', display: 'flex', flexDirection: 'column' }}>
        {searchNarrows && (
          <div
            aria-hidden
            data-search-rule-fade=""
            style={filterStatusSearchNarrowFadeStyle()}
          />
        )}
        <FloatingScrollArea
          ref={scrollerRef}
          data-panel-scroll={scrollKey}
          frameStyle={{ flex: 1 }}
          style={{ userSelect: 'none' }}
        >
          {pinned.length + rest.length === 0 ? (
            <div style={{ padding: '1rem 0.75rem', fontSize: '0.75rem', color: 'var(--text-dim)' }}>{emptyCopy}</div>
          ) : (
            <>
              {pinned.map(renderRow)}
              {pinned.length > 0 && rest.length > 0 && (
                <div style={{ position: 'relative', height: 0 }}>
                  <div
                    role="separator"
                    style={{
                      position: 'absolute', left: '0.45rem', right: '0.45rem', top: 0, height: 2,
                      transform: 'translateY(-50%)', borderRadius: 1, background: 'var(--text-dim)',
                      pointerEvents: 'none',
                    }}
                  />
                </div>
              )}
              {rest.map(renderRow)}
            </>
          )}
        </FloatingScrollArea>
      </div>
    </div>
  );
};
