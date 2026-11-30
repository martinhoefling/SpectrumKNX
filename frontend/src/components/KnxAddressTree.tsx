import React, { useState, useMemo } from 'react';
import { ChevronDown, ChevronRight, Clock } from 'lucide-react';
import { SendToGaPopover } from './SendToGaPopover';
import { TriCheckbox } from './TriCheckbox';
import { anyHasName, ChevronSpacer, CHEVRON_SIZE, FilterTreeLabel } from './filterTreeLabel';
import { keyColCh } from '../utils/keyColCh';
import type { FilterOption } from '../types/filters';
import type { Telegram } from '../hooks/useWebSocket';
import { patchFilterPanelUi, readFilterPanelUi, TREE_ALL_COLLAPSED, treeAllCollapsedKey } from '../utils/filterPanelUi';
import type { Tristate, TristateTarget } from '../utils/tristate';
import { checkboxTitle, invertOthers, isAltInvertClick } from '../utils/toggleClick';
import { BadgeColumn, FilterCountBadge, sumLeafCounts } from './BadgeColumn';

interface KnxAddressTreeProps {
  entries: FilterOption[];
  selected: string[];
  /** Group names keyed by address prefix (e.g. {"0": "Zentral", "0/1": "Wetter"} or {"1": "", "1.0": "EG"}) */
  groupNames: Record<string, string>;
  /** separator: '/' for GAs, '.' for PAs */
  separator: '/' | '.';
  onToggle: (addresses: string[]) => void;
  counts?: Record<string, number>;
  /** Side-panel-filtered tallies (x in x/y badges). Absent → show y only. */
  filteredCounts?: Record<string, number>;
  searchQuery: string;
  /** When false, the leaf stays in selection math but is not rendered (Verdichten). */
  keepLeaf?: (address: string) => boolean;
  onLastSeen?: (address: string) => void;
  writeEnabled?: boolean;
  onGotoTelegram?: (telegram: Telegram) => void;
  /** GAs present in the Write-to-bus panel — keep send icon blue. */
  sendPanelAddresses?: ReadonlySet<string>;
  /** GAs with an active send-panel job — fuchsia send icon. */
  activeSendJobAddresses?: ReadonlySet<string>;
  /** Persists expand/collapse under this id (`source`, `target`). */
  treeId?: string;
  /** Focus / visualize / last-seen / colour for one leaf. Replaces the clock when set. */
  leafExtras?: (address: string) => { actions: React.ReactNode; pin: boolean };
  /** Same buttons for a branch, over all of its descendant leaf addresses. */
  branchExtras?: (addresses: string[]) => { actions: React.ReactNode; pin: boolean };
}

function getCheckState(leafAddresses: string[], selected: string[]): Tristate {
  const count = leafAddresses.filter(a => selected.includes(a)).length;
  if (count === 0) return 'off';
  if (count === leafAddresses.length) return 'on';
  return 'partial';
}

function applyLeafSet(
  selected: string[],
  leaves: string[],
  target: TristateTarget,
): string[] {
  if (target === 'off') return selected.filter(a => !leaves.includes(a));
  return [...new Set([...selected, ...leaves])];
}

interface LeafRowProps {
  address: string;
  name: string;
  keyColCh: number;
  dptMain?: number | null;
  dptSub?: number | null;
  checked: boolean;
  count?: number;
  filteredCount?: number;
  onToggle: () => void;
  /** Alt-click on the checkbox: invert every other visible leaf. */
  onInvertOthers: () => void;
  onLastSeen?: () => void;
  isGA?: boolean;
  writeEnabled?: boolean;
  onGotoTelegram?: (telegram: Telegram) => void;
  panelMatched?: boolean;
  jobActive?: boolean;
  actions?: React.ReactNode;
  /** Keep the action strip visible without hover (a toggle is on, or a colour is set). */
  pinActions?: boolean;
  reserveNameLine?: boolean;
}

const LEAF_ICON_SLOT = '1.625rem';

const LeafRow: React.FC<LeafRowProps> = ({
  address, name, keyColCh: colCh, dptMain, dptSub, checked, count, onToggle, onInvertOthers, onLastSeen, isGA, writeEnabled, onGotoTelegram,
  panelMatched = false, jobActive = false, actions, pinActions = false, reserveNameLine = true,
}) => {
  const [hovered, setHovered] = useState(false);
  // Selected leaves, and leaves with a toggle or colour, keep icons visible without hover.
  const showActions = checked || hovered || pinActions;
  return (
    <div
      data-filter-leaf=""
      onClick={onToggle}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '0.35rem', padding: '0.28rem 0.25rem',
        borderRadius: '5px', cursor: 'pointer', userSelect: 'none',
        transition: 'background 0.15s',
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; setHovered(true); }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; setHovered(false); }}
    >
      <div style={{ height: LEAF_ICON_SLOT, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <ChevronSpacer />
      </div>
      <div style={{ height: LEAF_ICON_SLOT, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <TriCheckbox
          state={checked ? 'on' : 'off'}
          label={address}
          title={checkboxTitle('Toggle filter')}
          onChange={(target, e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) e.preventDefault();
            if (isAltInvertClick(e)) {
              onInvertOthers();
              return;
            }
            if ((target === 'on') !== checked) onToggle();
          }}
        />
      </div>
      <FilterTreeLabel
        keyText={address}
        descText={name || undefined}
        keyColCh={colCh}
        variant="leaf"
        addrRole={isGA ? 'target' : 'source'}
        reserveNameLine={reserveNameLine}
        afterAddress={writeEnabled && isGA ? (
          <div onClick={e => e.stopPropagation()}>
            <SendToGaPopover
              address={address}
              name={name}
              dptMain={dptMain}
              dptSub={dptSub}
              panelMatched={panelMatched}
              jobActive={jobActive}
              onGotoTelegram={onGotoTelegram}
            />
          </div>
        ) : undefined}
        actions={(
          <>
            {actions && (
              <span
                data-filter-leaf-actions=""
                onClick={e => e.stopPropagation()}
                style={{
                  display: 'inline-flex', alignItems: 'center', flexShrink: 0,
                  opacity: showActions ? 1 : 0,
                  transition: 'opacity 0.15s',
                  pointerEvents: showActions ? 'auto' : 'none',
                }}
              >
                {actions}
              </span>
            )}
            {onLastSeen && (
              <button
                onClick={e => { e.stopPropagation(); onLastSeen(); }}
                title="Show last seen values"
                style={{
                  background: 'transparent', border: 'none', cursor: 'pointer',
                  color: 'var(--text-dim)', padding: '0.15rem', borderRadius: '3px',
                  display: 'flex', alignItems: 'center',
                  opacity: showActions ? 1 : 0,
                  transition: 'opacity 0.15s',
                  flexShrink: 0,
                  pointerEvents: showActions ? 'auto' : 'none',
                }}
              >
                <Clock size={12} />
              </button>
            )}
            {count !== undefined && (
              <BadgeColumn>
                <FilterCountBadge y={count} showZero />
              </BadgeColumn>
            )}
          </>
        )}
      />
    </div>
  );
};

interface GroupNodeProps {
  label: string;
  sublabel?: string;
  keyColCh: number;
  leafAddresses: string[];
  selected: string[];
  /** Aggregated telegram count of every leaf under this group. */
  count?: number;
  filteredCount?: number;
  children: React.ReactNode;
  open: boolean;
  onToggleOpen: (e: React.MouseEvent) => void;
  onToggleAll: (target: TristateTarget) => void;
  actions?: React.ReactNode;
  /** Keep the action strip visible without hover (a toggle is on, or a colour is set). */
  pinActions?: boolean;
}

const GroupNode: React.FC<GroupNodeProps> = ({
  label, sublabel, keyColCh: colCh, leafAddresses, selected, count, children, open, onToggleOpen, onToggleAll,
  actions, pinActions = false,
}) => {
  const state = getCheckState(leafAddresses, selected);
  const [hovered, setHovered] = useState(false);
  const showActions = pinActions || state !== 'off' || hovered;

  return (
    <div>
      <div
        data-filter-branch=""
        style={{
          display: 'flex', alignItems: 'center', gap: '0.4rem',
          padding: '0.3rem 0.25rem', borderRadius: '5px', cursor: 'pointer',
          userSelect: 'none',
        }}
        onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; setHovered(true); }}
        onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; setHovered(false); }}
      >
        <div onClick={onToggleOpen} style={{ color: 'var(--text-dim)', flexShrink: 0, display: 'flex' }}>
          {open ? <ChevronDown size={CHEVRON_SIZE} /> : <ChevronRight size={CHEVRON_SIZE} />}
        </div>
        <TriCheckbox state={state} label={label} onChange={onToggleAll} />
        <div style={{ flex: 1, minWidth: 0, overflow: 'hidden' }} onClick={onToggleOpen}>
          <FilterTreeLabel
            keyText={label}
            descText={sublabel}
            keyColCh={colCh}
            variant="group"
          />
        </div>
        {actions ? (
          <span
            data-filter-branch-actions=""
            onClick={e => e.stopPropagation()}
            style={{
              display: 'inline-flex', alignItems: 'center', flexShrink: 0,
              opacity: showActions ? 1 : 0,
              transition: 'opacity 0.15s',
              pointerEvents: showActions ? 'auto' : 'none',
            }}
          >
            {actions}
          </span>
        ) : null}
        {count !== undefined && (
          <BadgeColumn>
            <FilterCountBadge y={count}  />
          </BadgeColumn>
        )}
      </div>
      {open && <div style={{ paddingLeft: '1.25rem' }}>{children}</div>}
    </div>
  );
};

type OpenTarget = { id: string; fallback: boolean; childIds?: string[] };

function storedOpen(treeId: string | undefined): Record<string, boolean> {
  if (!treeId) return {};
  const prefix = `${treeId}:`;
  const map: Record<string, boolean> = {};
  for (const [key, open] of Object.entries(readFilterPanelUi().trees)) {
    if (key.startsWith(prefix)) map[key.slice(prefix.length)] = open;
  }
  return map;
}

export const KnxAddressTree: React.FC<KnxAddressTreeProps> = ({
  entries, selected, groupNames, separator, onToggle, counts, searchQuery, keepLeaf, onLastSeen, writeEnabled, onGotoTelegram,
  leafExtras, branchExtras,
  sendPanelAddresses, activeSendJobAddresses, treeId,
}) => {
  const reserveNameLine = useMemo(() => anyHasName(entries), [entries]);

  const q = searchQuery.toLowerCase();
  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => storedOpen(treeId));
  const allCollapsed = openMap[TREE_ALL_COLLAPSED] === true;
  const isOpen = (id: string, fallback: boolean) =>
    openMap[id] ?? (allCollapsed ? false : fallback);
  const leafShown = (entry: FilterOption) =>
    !!entry.address && (!keepLeaf || keepLeaf(entry.address));
  /**
   * Toggle one branch.
   * Ctrl/Cmd+click → same open/closed state for every sibling under the parent.
   * Alt+click → also expand or collapse every nested sub-branch under the target(s).
   * Plain close keeps nested open-state so reopening restores sub-branches.
   */
  const toggleOpen = (target: OpenTarget, siblings: OpenTarget[], e?: React.MouseEvent) => {
    const next = !isOpen(target.id, target.fallback);
    const deep = !!e?.altKey;
    const targets = e?.ctrlKey || e?.metaKey ? siblings : [target];
    setOpenMap(prev => {
      const updated = { ...prev };
      if (next) delete updated[TREE_ALL_COLLAPSED];
      for (const t of targets) {
        updated[t.id] = next;
        if (deep) {
          for (const child of t.childIds ?? []) updated[child] = next;
        }
      }
      return updated;
    });
    if (treeId) {
      const trees: Record<string, boolean> = {};
      if (next) trees[treeAllCollapsedKey(treeId)] = false;
      for (const t of targets) {
        trees[`${treeId}:${t.id}`] = next;
        if (deep) {
          for (const child of t.childIds ?? []) trees[`${treeId}:${child}`] = next;
        }
      }
      patchFilterPanelUi({ trees });
    }
  };

  // Build tree structure: level1 → level2 → leaves
  const tree = useMemo(() => {
    const map = new Map<string, Map<string, FilterOption[]>>();
    for (const entry of entries) {
      const parts = entry.address!.split(separator);
      const l1 = parts[0];
      const l2 = parts.length >= 2 ? `${parts[0]}${separator}${parts[1]}` : l1;
      if (!map.has(l1)) map.set(l1, new Map());
      const l1map = map.get(l1)!;
      if (!l1map.has(l2)) l1map.set(l2, []);
      l1map.get(l2)!.push(entry);
    }
    return map;
  }, [entries, separator]);

  // Filter entries by search query (+ optional Verdichten keepLeaf)
  const matchesSearch = (entry: FilterOption) =>
    leafShown(entry)
    && (!q || entry.address!.toLowerCase().includes(q) || (entry.name ?? '').toLowerCase().includes(q));

  const invertDomain = useMemo(
    () => entries.filter(matchesSearch).map(e => e.address!),
    // matchesSearch closes over q / keepLeaf / leafShown
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [entries, q, keepLeaf],
  );

  const toggleLeaf = (address: string) => {
    onToggle(selected.includes(address) ? selected.filter(a => a !== address) : [...selected, address]);
  };
  const invertLeafOthers = (address: string) => {
    onToggle(invertOthers(selected, invertDomain, address));
  };

  const l1Siblings: OpenTarget[] = useMemo(
    () => [...tree.entries()].map(([key, l2map]) => ({
      id: key,
      fallback: true,
      childIds: [...l2map.keys()].filter(k => k !== key),
    })),
    [tree],
  );

  /**
   * Separate shared widths for groups vs leaves so short area/line keys are not
   * padded out to the longest leaf address.
   */
  const { groupKeyCol, leafKeyCol } = useMemo(() => {
    const groups: string[] = [];
    const leaves: string[] = [];
    for (const [l1, l2map] of tree.entries()) {
      groups.push(l1);
      for (const [l2, entries] of l2map.entries()) {
        groups.push(l2);
        for (const e of entries) {
          if (e.address) leaves.push(e.address);
        }
      }
    }
    return { groupKeyCol: keyColCh(groups), leafKeyCol: keyColCh(leaves) };
  }, [tree]);

  return (
    <div>
      {[...tree.entries()].map(([l1Key, l2map]) => {
        const allL1Leaves = [...l2map.values()].flat().map(e => e.address!);
        const visibleL2 = [...l2map.entries()].filter(([, leaves]) =>
          leaves.some(matchesSearch)
        );
        if (visibleL2.length === 0) return null;

        const l1Name = groupNames[l1Key] || undefined;

        // If all leaves are in a single l2 group with the same key as l1 (2-part address), skip l1 level
        const singleGroup = l2map.size === 1 && [...l2map.keys()][0] === l1Key;
        const l1Target: OpenTarget = {
          id: l1Key,
          fallback: true,
          childIds: [...l2map.keys()].filter(k => k !== l1Key),
        };

        if (singleGroup) {
          // Only 1 level deep — render leaves directly under a single group node
          const leaves = [...l2map.values()][0].filter(matchesSearch);
          return (
            <GroupNode
              key={l1Key}
              label={l1Key}
              sublabel={l1Name}
              keyColCh={groupKeyCol}
              leafAddresses={allL1Leaves}
              selected={selected}
              count={sumLeafCounts(allL1Leaves, counts)}
              open={isOpen(l1Key, true)}
              onToggleOpen={e => toggleOpen(l1Target, l1Siblings, e)}
              onToggleAll={(target) => onToggle(applyLeafSet(selected, allL1Leaves, target))}
              actions={branchExtras?.(allL1Leaves)?.actions}
              pinActions={branchExtras?.(allL1Leaves)?.pin}
            >
              {leaves.map(e => {
                const isOn = selected.includes(e.address!);
                const extra = leafExtras?.(e.address!);
                return (
                <LeafRow key={e.address} address={e.address!} name={e.name ?? ''} keyColCh={leafKeyCol}
                  checked={isOn}
                  dptMain={e.main} dptSub={e.sub}
                  count={counts != null ? (counts[e.address!] ?? 0) : undefined}
                  onToggle={() => toggleLeaf(e.address!)}
                  onInvertOthers={() => invertLeafOthers(e.address!)}
                  onLastSeen={onLastSeen ? () => onLastSeen(e.address!) : undefined}
                  isGA={separator === '/'} writeEnabled={writeEnabled} onGotoTelegram={onGotoTelegram}
                  panelMatched={!!sendPanelAddresses?.has(e.address!)}
                  jobActive={!!activeSendJobAddresses?.has(e.address!)}
                  actions={extra?.actions}
                  pinActions={extra?.pin}
                  reserveNameLine={reserveNameLine}
                />
              );
              })}
            </GroupNode>
          );
        }

        // Collapse every mid-level branch under this area, not only search-visible ones.
        const allL2Keys = [...l2map.keys()];
        const l2Siblings: OpenTarget[] = allL2Keys.map(id => ({ id, fallback: false }));
        return (
          <GroupNode
            key={l1Key}
            label={l1Key}
            sublabel={l1Name}
            keyColCh={groupKeyCol}
            leafAddresses={allL1Leaves}
            selected={selected}
            count={sumLeafCounts(allL1Leaves, counts)}
            open={isOpen(l1Key, true)}
            onToggleOpen={e => toggleOpen(l1Target, l1Siblings, e)}
            onToggleAll={(target) => onToggle(applyLeafSet(selected, allL1Leaves, target))}
            actions={branchExtras?.(allL1Leaves)?.actions}
            pinActions={branchExtras?.(allL1Leaves)?.pin}
          >
            {visibleL2.map(([l2Key, leaves]) => {
              const visibleLeaves = leaves.filter(matchesSearch);
              if (visibleLeaves.length === 0) return null;
              const l2Leaves = leaves.map(e => e.address!);
              const l2Name = groupNames[l2Key] || undefined;
              const l2Target: OpenTarget = { id: l2Key, fallback: false };
              const l2Extra = branchExtras?.(l2Leaves);

              return (
                <GroupNode
                  key={l2Key}
                  label={l2Key}
                  sublabel={l2Name}
                  keyColCh={groupKeyCol}
                  leafAddresses={l2Leaves}
                  selected={selected}
                  count={sumLeafCounts(l2Leaves, counts)}
                  open={isOpen(l2Key, false)}
                  onToggleOpen={e => toggleOpen(l2Target, l2Siblings, e)}
                  onToggleAll={(target) => onToggle(applyLeafSet(selected, l2Leaves, target))}
                  actions={l2Extra?.actions}
                  pinActions={l2Extra?.pin}
                >
                  {visibleLeaves.map(e => {
                    const isOn = selected.includes(e.address!);
                    const extra = leafExtras?.(e.address!);
                    return (
                    <LeafRow key={e.address} address={e.address!} name={e.name ?? ''} keyColCh={leafKeyCol}
                      checked={isOn}
                      dptMain={e.main} dptSub={e.sub}
                      count={counts != null ? (counts[e.address!] ?? 0) : undefined}
                      onToggle={() => toggleLeaf(e.address!)}
                      onInvertOthers={() => invertLeafOthers(e.address!)}
                      onLastSeen={onLastSeen ? () => onLastSeen(e.address!) : undefined}
                      isGA={separator === '/'} writeEnabled={writeEnabled} onGotoTelegram={onGotoTelegram}
                      panelMatched={!!sendPanelAddresses?.has(e.address!)}
                      jobActive={!!activeSendJobAddresses?.has(e.address!)}
                      actions={extra?.actions}
                      pinActions={extra?.pin}
                      reserveNameLine={reserveNameLine}
                    />
                  );
                  })}
                </GroupNode>
              );
            })}
          </GroupNode>
        );
      })}
    </div>
  );
};
