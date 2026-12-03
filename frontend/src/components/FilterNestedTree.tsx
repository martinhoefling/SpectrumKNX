import React, { useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Crosshair } from 'lucide-react';
import { SendToGaPopover } from './SendToGaPopover';
import { TriCheckbox } from './TriCheckbox';
import { anyHasName, ChevronSpacer, CHEVRON_SIZE, FilterTreeLabel } from './filterTreeLabel';
import { keyColCh } from '../utils/keyColCh';
import type { Telegram } from '../hooks/useWebSocket';
import {
  collectLeafAddresses,
  type NestedFilterNode,
} from '../utils/filterProjectTrees';
import { patchFilterPanelUi, readFilterPanelUi, TREE_ALL_COLLAPSED, treeAllCollapsedKey } from '../utils/filterPanelUi';
import { BadgeColumn, FilterCountBadge, sumLeafCounts } from './BadgeColumn';
import type { Tristate, TristateTarget } from '../utils/tristate';
import { applyToggleInDomain, checkboxGesture, checkboxTitle, soloExclusiveTurnOn } from '../utils/toggleClick';
import { foldOptsFromEvent, nextOpenMap } from '../utils/branchFold';
import { LIST_LATEST_WASH, LIST_SELECTED_WASH, useSiblingSelection } from '../utils/siblingSelection';
import { SiblingLeafList } from './SiblingLeafList';
import { makeAnyTextMatcher } from '../utils/quickFilter';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';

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
  /** Full yellow frame: ETS sending GA under this device. */
  sending?: boolean;
  /** Dimmed yellow frame: link seen on the bus. */
  observed?: boolean;
  onToggle: (e: React.MouseEvent) => void;
  onSelect?: (e: React.MouseEvent) => void;
  mouseSelected?: boolean;
  mouseLatest?: boolean;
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

/** Branch row: chevron, tristate, label, and the same quick-action strip as a leaf. */
const BranchRow: React.FC<{
  open: boolean;
  onToggleOpen: (e: React.MouseEvent) => void;
  checkState: Tristate;
  label: string;
  sublabel?: string;
  keyColCh: number;
  addrRole: 'source' | 'target';
  observed: boolean;
  onCheck: (target: TristateTarget) => void;
  actions?: React.ReactNode;
  pinActions?: boolean;
  groupTotal?: number;
  /** Association address branch: PA/GA stack instead of a grouping title. */
  branchOption?: NestedFilterNode['branchOption'];
  branchRole?: NestedFilterNode['branchRole'];
  reserveNameLine?: boolean;
  writeEnabled?: boolean;
  onGotoTelegram?: (telegram: Telegram) => void;
  panelMatched?: boolean;
  jobActive?: boolean;
}> = ({
  open, onToggleOpen, checkState, label, sublabel, keyColCh: colCh, addrRole, observed,
  onCheck, actions, pinActions = false, groupTotal,
  branchOption, branchRole, reserveNameLine = true,
  writeEnabled, onGotoTelegram, panelMatched = false, jobActive = false,
}) => {
  const [hovered, setHovered] = useState(false);
  const branchRef = useRef<HTMLDivElement>(null);
  useClearHoverOnBlur(() => {
    setHovered(false);
    if (branchRef.current) branchRef.current.style.background = 'transparent';
  });
  const showActions = pinActions || hovered;
  const isAddress = !!branchOption?.address;
  const isGA = isAddress && branchRole === 'target';
  const stackRole = isAddress ? (isGA ? 'target' : 'source') : addrRole;
  const actionStrip = actions ? (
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
  ) : null;
  return (
    <div
      ref={branchRef}
      data-filter-branch=""
      data-assoc-address={isAddress ? branchOption.address : undefined}
      title={isAddress ? leafFrameTitle(isGA, branchOption.sending, observed) : undefined}
      style={{
        display: 'flex', alignItems: isAddress ? 'flex-start' : 'center', gap: '0.4rem',
        padding: '0.3rem 0.25rem', borderRadius: '5px', cursor: 'pointer',
        userSelect: 'none',
      }}
      onMouseEnter={e => { (e.currentTarget as HTMLElement).style.background = 'var(--bg-hover)'; setHovered(true); }}
      onMouseLeave={e => { (e.currentTarget as HTMLElement).style.background = 'transparent'; setHovered(false); }}
    >
      <div
        onClick={onToggleOpen}
        style={{
          color: 'var(--text-dim)', flexShrink: 0, display: 'flex',
          ...(isAddress ? { height: LEAF_ICON_SLOT, alignItems: 'center' } : null),
        }}
      >
        {open ? <ChevronDown size={CHEVRON_SIZE} /> : <ChevronRight size={CHEVRON_SIZE} />}
      </div>
      <div style={isAddress ? { height: LEAF_ICON_SLOT, display: 'flex', alignItems: 'center', flexShrink: 0 } : undefined}>
        <TriCheckbox
          state={checkState}
          label={label}
          onChange={onCheck}
        />
      </div>
      <div
        style={{
          flex: 1, minWidth: 0,
          // Address branches must not clip PA/GA; name groups may ellipsize.
          overflow: isAddress ? 'visible' : 'hidden',
        }}
        onClick={onToggleOpen}
      >
        <FilterTreeLabel
          keyText={label}
          descText={sublabel}
          keyColCh={colCh}
          variant={isAddress ? 'leaf' : 'group'}
          addrRole={stackRole}
          observed={observed}
          sending={isAddress ? !!branchOption.sending : undefined}
          reserveNameLine={isAddress ? reserveNameLine : undefined}
          afterAddress={writeEnabled && isGA ? (
            <div onClick={e => e.stopPropagation()}>
              <SendToGaPopover
                address={branchOption.address!}
                name={branchOption.name}
                dptMain={branchOption.main}
                dptSub={branchOption.sub}
                panelMatched={panelMatched}
                jobActive={jobActive}
                onGotoTelegram={onGotoTelegram}
              />
            </div>
          ) : undefined}
          actions={isAddress ? actionStrip : undefined}
        />
      </div>
      {!isAddress ? actionStrip : null}
      {groupTotal !== undefined && (
        <BadgeColumn>
          <FilterCountBadge y={groupTotal} />
        </BadgeColumn>
      )}
    </div>
  );
};

function leafFrameTitle(isGA: boolean | undefined, sending?: boolean, observed?: boolean): string | undefined {
  if (sending) {
    return isGA ? 'Sending group address (ETS)' : 'Sending device for this group address (ETS)';
  }
  if (observed) {
    // GA leaf: weaker destination hint; PA leaf: dimmed sender hint.
    return isGA ? 'Seen on bus as destination' : 'Seen as sender on bus';
  }
  return undefined;
}

const LeafRow: React.FC<LeafRowProps> = ({
  address, name, keyColCh: colCh, dptMain, dptSub, checked, count,
  sending, observed, onToggle, onSelect, mouseSelected = false, mouseLatest = false, onLastSeen, isGA, writeEnabled, onGotoTelegram,
  panelMatched = false, jobActive = false, actions, pinActions = false, reserveNameLine = true,
}) => {
  const [hovered, setHovered] = useState(false);
  useClearHoverOnBlur(() => setHovered(false));
  const showActions = checked || hovered || pinActions || mouseSelected;
  const background = mouseLatest
    ? LIST_LATEST_WASH
    : mouseSelected
      ? LIST_SELECTED_WASH
      : hovered
        ? 'var(--bg-hover)'
        : 'transparent';
  return (
    <div
      data-filter-leaf=""
      data-leaf-selected={mouseSelected ? '' : undefined}
      onClick={e => onSelect?.(e)}
      title={leafFrameTitle(isGA, sending, observed)}
      style={{
        display: 'flex', alignItems: 'flex-start', gap: '0.35rem', padding: '0.28rem 0.25rem',
        borderRadius: '5px', cursor: 'pointer', userSelect: 'none',
        transition: 'background 0.15s',
        background,
      }}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
    >
      <div style={{ height: LEAF_ICON_SLOT, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <ChevronSpacer />
      </div>
      <div style={{ height: LEAF_ICON_SLOT, display: 'flex', alignItems: 'center', flexShrink: 0 }}>
        <TriCheckbox
          state={checked ? 'on' : 'off'}
          label={address}
          title={checkboxTitle('Toggle filter')}
          onChange={(_target, e) => {
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) e.preventDefault();
            onToggle(e);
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
        sending={sending}
        observed={observed}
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
                title="Toggle target"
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
                <Crosshair size={12} />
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

function storedOpen(treeId: string | undefined): Record<string, boolean> {
  if (!treeId) return {};
  const prefix = `${treeId}:`;
  const map: Record<string, boolean> = {};
  for (const [key, open] of Object.entries(readFilterPanelUi().trees)) {
    if (key.startsWith(prefix)) map[key.slice(prefix.length)] = open;
  }
  return map;
}

type TreeTextMatch = (...values: (string | number | null | undefined)[]) => boolean;

function nodeMatchesSearch(node: NestedFilterNode, active: boolean, match: TreeTextMatch): boolean {
  if (!active) return true;
  if (match(node.label, node.sublabel ?? '')) return true;
  for (const leaf of node.leaves ?? []) {
    if (match(leaf.address, leaf.name ?? '')) return true;
  }
  return (node.children ?? []).some(child => nodeMatchesSearch(child, active, match));
}

function leafPassesFilters(
  leaf: { address?: string; name?: string | null },
  active: boolean,
  match: TreeTextMatch,
  keepLeaf: ((address: string) => boolean) | undefined,
  nodeLabel: string,
  nodeSublabel?: string,
): boolean {
  if (leaf.address && keepLeaf && !keepLeaf(leaf.address)) return false;
  return !active
    || match(leaf.address, leaf.name ?? '', nodeLabel, nodeSublabel ?? '');
}

/**
 * Search hides a leaf the list would otherwise show (Verdichten/Compact still
 * apply). Parent labels that keep their leaves count as still visible.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared tree-search helper
export function nestedSearchHidesLeaves(
  nodes: NestedFilterNode[],
  searchQuery: string,
  keepLeaf?: (address: string) => boolean,
): boolean {
  if (!searchQuery.trim()) return false;
  const count = (query: string) => {
    const active = query.trim().length > 0;
    const match = makeAnyTextMatcher(query);
    let n = 0;
    const walk = (list: NestedFilterNode[]) => {
      for (const node of list) {
        if (!nodeMatchesSearch(node, active, match) || !nodeHasVisibleLeaf(node, active, match, keepLeaf)) continue;
        for (const leaf of node.leaves ?? []) {
          if (leafPassesFilters(leaf, active, match, keepLeaf, node.label, node.sublabel)) n += 1;
        }
        walk(node.children ?? []);
      }
    };
    walk(nodes);
    return n;
  };
  return count(searchQuery) < count('');
}

/** True when the node still has a Verdichten/search-visible leaf under it. */
function nodeHasVisibleLeaf(
  node: NestedFilterNode,
  active: boolean,
  match: TreeTextMatch,
  keepLeaf: ((address: string) => boolean) | undefined,
): boolean {
  for (const leaf of node.leaves ?? []) {
    if (leafPassesFilters(leaf, active, match, keepLeaf, node.label, node.sublabel)) return true;
  }
  return (node.children ?? []).some(child =>
    nodeMatchesSearch(child, active, match) && nodeHasVisibleLeaf(child, active, match, keepLeaf),
  );
}

function descendantNodeIds(node: NestedFilterNode): string[] {
  const ids: string[] = [];
  for (const child of node.children ?? []) {
    ids.push(child.id, ...descendantNodeIds(child));
  }
  return ids;
}

/** Group labels and leaf addresses separately (each tier shares its own key column). */
function collectTreeKeysByTier(nodes: NestedFilterNode[]): { groups: string[]; leaves: string[] } {
  const groups: string[] = [];
  const leaves: string[] = [];
  const walk = (list: NestedFilterNode[]) => {
    for (const node of list) {
      groups.push(node.label);
      for (const leaf of node.leaves ?? []) {
        if (leaf.address) leaves.push(leaf.address);
      }
      walk(node.children ?? []);
    }
  };
  walk(nodes);
  return { groups, leaves };
}

function nestedLeavesHaveNames(nodes: NestedFilterNode[]): boolean {
  for (const node of nodes) {
    if ((node.branchOption?.name ?? '').trim()) return true;
    if (anyHasName(node.leaves ?? [])) return true;
    if (nestedLeavesHaveNames(node.children ?? [])) return true;
  }
  return false;
}

interface FilterNestedTreeProps {
  nodes: NestedFilterNode[];
  selected: string[];
  onToggle: (addresses: string[]) => void;
  counts?: Record<string, number>;
  /** Side-panel-filtered tallies (x in x/y badges). Absent → show y only. */
  filteredCounts?: Record<string, number>;
  searchQuery: string;
  treeId?: string;
  /** When false, the leaf stays in selection math but is not rendered (Verdichten). */
  keepLeaf?: (address: string) => boolean;
  /** GA leaves get send/write actions; PA leaves do not. */
  isGA?: boolean;
  onLastSeen?: (address: string) => void;
  writeEnabled?: boolean;
  onGotoTelegram?: (telegram: Telegram) => void;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  /** Focus / visualize / last-seen / colour for one leaf. */
  leafExtras?: (address: string) => { actions: React.ReactNode; pin: boolean };
  /** Same buttons for a branch, over all of its descendant leaf addresses. */
  branchExtras?: (addresses: string[]) => { actions: React.ReactNode; pin: boolean };
  /** Hide italic group descriptions (space type, function type, …). */
  hideGroupSublabel?: boolean;
  /** Shown when nodes is empty after load. */
  emptyLabel?: string;
}

export const FilterNestedTree: React.FC<FilterNestedTreeProps> = ({
  nodes, selected, onToggle, counts, searchQuery, treeId, keepLeaf, isGA,
  onLastSeen, writeEnabled, onGotoTelegram, sendPanelAddresses, activeSendJobAddresses,
  leafExtras, branchExtras, hideGroupSublabel = false,
  emptyLabel = 'Nothing to show',
}) => {
  const reserveNameLine = useMemo(() => nestedLeavesHaveNames(nodes), [nodes]);
  const searchActive = searchQuery.trim().length > 0;
  const matchSearch = useMemo(() => makeAnyTextMatcher(searchQuery), [searchQuery]);
  const [openMap, setOpenMap] = useState<Record<string, boolean>>(() => storedOpen(treeId));
  const allCollapsed = openMap[TREE_ALL_COLLAPSED] === true;
  const isOpen = (id: string, fallback: boolean) =>
    openMap[id] ?? (allCollapsed ? false : fallback);
  const sel = useSiblingSelection();

  type OpenTarget = { id: string; fallback: boolean; childIds?: string[] };

  const toggleOpen = (target: OpenTarget, siblings: OpenTarget[], e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    const open = isOpen(target.id, target.fallback);
    const opts = foldOptsFromEvent(e ?? { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false }, open);
    if (!opts) return;
    setOpenMap(prev => {
      const updated = nextOpenMap(prev, target, siblings, opts);
      if (opts.open) delete updated[TREE_ALL_COLLAPSED];
      return updated;
    });
    if (treeId) {
      const touched = nextOpenMap({}, target, siblings, opts);
      const trees: Record<string, boolean> = {};
      if (opts.open) trees[treeAllCollapsedKey(treeId)] = false;
      for (const [id, isOn] of Object.entries(touched)) trees[`${treeId}:${id}`] = isOn;
      patchFilterPanelUi({ trees });
    }
  };

  const visible = useMemo(
    () => nodes.filter(n => nodeMatchesSearch(n, searchActive, matchSearch)),
    [nodes, searchActive, matchSearch],
  );

  const { groupKeyCol, leafKeyCol } = useMemo(() => {
    const { groups, leaves } = collectTreeKeysByTier(nodes);
    return { groupKeyCol: keyColCh(groups), leafKeyCol: keyColCh(leaves) };
  }, [nodes]);

  if (nodes.length === 0) {
    return (
      <div style={{ fontSize: '0.75rem', color: 'var(--text-dim)', padding: '0.35rem 0.25rem' }}>
        {emptyLabel}
      </div>
    );
  }

  const renderNode = (node: NestedFilterNode, depth: number, siblings: NestedFilterNode[]): React.ReactNode => {
    if (!nodeMatchesSearch(node, searchActive, matchSearch)) return null;
    if (!nodeHasVisibleLeaf(node, searchActive, matchSearch, keepLeaf)) return null;
    const allLeaves = collectLeafAddresses(node);
    const open = isOpen(node.id, depth === 0);
    const childIds = descendantNodeIds(node);
    const visibleChildren = (node.children ?? []).filter(c =>
      nodeMatchesSearch(c, searchActive, matchSearch) && nodeHasVisibleLeaf(c, searchActive, matchSearch, keepLeaf),
    );
    const visibleLeaves = (node.leaves ?? []).filter(leaf =>
      leafPassesFilters(leaf, searchActive, matchSearch, keepLeaf, node.label, node.sublabel),
    );
    const state = getCheckState(allLeaves, selected);
    const groupTotal = sumLeafCounts(allLeaves, counts);
    const target: OpenTarget = { id: node.id, fallback: depth === 0, childIds };
    const siblingTargets: OpenTarget[] = siblings.map(s => ({
      id: s.id,
      fallback: depth === 0,
      childIds: descendantNodeIds(s),
    }));
    const onToggleOpen = (e: React.MouseEvent) => toggleOpen(target, siblingTargets, e);
    const branchExtra = branchExtras?.(allLeaves);
    const pinBranch = !!branchExtra?.pin || state !== 'off';

    return (
      <div key={node.id}>
        <BranchRow
          open={open}
          onToggleOpen={onToggleOpen}
          checkState={state}
          label={node.label}
          sublabel={node.branchOption
            ? (node.branchOption.name || undefined)
            : (hideGroupSublabel ? undefined : node.sublabel)}
          keyColCh={groupKeyCol}
          addrRole={node.branchRole ?? (node.observedRole === 'target' ? 'target' : 'source')}
          observed={!!node.observed}
          onCheck={target => onToggle(applyLeafSet(selected, allLeaves, target))}
          actions={branchExtra?.actions}
          pinActions={pinBranch}
          groupTotal={groupTotal}
          branchOption={node.branchOption}
          branchRole={node.branchRole}
          reserveNameLine={reserveNameLine}
          writeEnabled={writeEnabled}
          onGotoTelegram={onGotoTelegram}
          panelMatched={!!(node.branchOption?.address && sendPanelAddresses?.has(node.branchOption.address))}
          jobActive={!!(node.branchOption?.address && activeSendJobAddresses?.has(node.branchOption.address))}
        />
        {open && (
          <div style={{ paddingLeft: '1.25rem' }}>
            <SiblingLeafList
              groupId={node.id}
              order={visibleLeaves.flatMap(leaf => leaf.address ? [leaf.address] : [])}
            >
            {visibleLeaves.map(leaf => {
              const isOn = selected.includes(leaf.address!);
              const extra = leafExtras?.(leaf.address!);
              const domain = visibleLeaves.flatMap(item => item.address ? [item.address] : []);
              const mouseOn = sel?.group === node.id && !!sel.keys.includes(leaf.address!);
              return (
              <LeafRow
                key={leaf.address}
                address={leaf.address!}
                name={leaf.name ?? ''}
                keyColCh={leafKeyCol}
                dptMain={leaf.main}
                dptSub={leaf.sub}
                checked={isOn}
                count={counts != null ? (counts[leaf.address!] ?? 0) : undefined}
                sending={!!leaf.sending}
                observed={!!leaf.observed}
                onToggle={e => {
                  const gesture = checkboxGesture(e);
                  if (gesture.kind !== 'toggle') return;
                  const domainSet = new Set(domain);
                  const picked = (sel?.targetsFor(leaf.address!) ?? [leaf.address!]).filter(id => domainSet.has(id));
                  const ids = picked.length > 0 ? picked : [leaf.address!];
                  const inside = selected.filter(id => domainSet.has(id));
                  const turnOn = gesture.exclusive
                    ? soloExclusiveTurnOn(inside, ids)
                    : !selected.includes(leaf.address!);
                  onToggle(applyToggleInDomain(selected, domain, ids, turnOn, gesture.exclusive));
                }}
                onSelect={e => sel?.select(node.id, domain, leaf.address!, e)}
                mouseSelected={mouseOn}
                mouseLatest={mouseOn && sel?.last === leaf.address}
                onLastSeen={onLastSeen ? () => onLastSeen(leaf.address!) : undefined}
                isGA={isGA}
                writeEnabled={writeEnabled}
                onGotoTelegram={onGotoTelegram}
                panelMatched={!!sendPanelAddresses?.has(leaf.address!)}
                jobActive={!!activeSendJobAddresses?.has(leaf.address!)}
                actions={extra?.actions}
                pinActions={extra?.pin}
                reserveNameLine={reserveNameLine}
              />
            );
            })}
            </SiblingLeafList>
            {visibleChildren.map(child => renderNode(child, depth + 1, visibleChildren))}
          </div>
        )}
      </div>
    );
  };

  if (visible.length === 0) return null;

  return <div>{visible.map(n => renderNode(n, 0, visible))}</div>;
};
