import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  RefreshCw, Building2, ChevronDown, ChevronRight, Cpu, Layers, Filter, ListFilter, Crosshair, Activity, Sparkles,
  LineChart,
  ListChecks, ListX, Folder, Briefcase,
} from 'lucide-react';
import { apiUrl } from '../utils/basePath';
import { ClearableFieldFrame, FIELD_CLEAR_PAD_RIGHT } from './FieldClearButton';
import { registerDescendants, useExpanded } from '../utils/buildingExpansion';
import { clearDeviceSelection, setOnlySelected, useBuildingSelection, useDeviceSelected } from '../utils/buildingSelection';
import { GaNameWidthContext } from '../utils/gaNameWidth';
import { useLastSeenValues } from '../hooks/useLastSeenValues';
import { SendToGaPopover } from './SendToGaPopover';
import { GaValuesTable } from './GaValuesTable';
import { BusValueText } from './BusValueText';
import { TelegramWhenJump, telegramEventType } from './TelegramWhenJump';
import { TriCheckbox } from './TriCheckbox';
import { formatDpt as formatDptKey } from '../utils/knxSend';
import { SENDING_GA_FRAME } from '../utils/sendingGaHighlight';
import { ttAddrClass } from '../utils/telegramCellStyles';
import type { Telegram } from '../hooks/useWebSocket';
import { makeAnyTextMatcher } from '../utils/quickFilter';

type TextMatch = (...values: (string | number | null | undefined)[]) => boolean;
let cachedSearchQuery = '';
let cachedSearchMatch: TextMatch = () => true;
function searchMatchFor(query: string): TextMatch {
  if (query === cachedSearchQuery) return cachedSearchMatch;
  cachedSearchQuery = query;
  cachedSearchMatch = makeAnyTextMatcher(query);
  return cachedSearchMatch;
}
function searchActive(query: string): boolean {
  return query.trim().length > 0;
}

// GA name column width is clamped to keep a single very long name from blowing
// up the shared table layout, while still giving short project names their
// natural width (#306).
const MIN_GA_NAME_WIDTH_CH = 8;
const MAX_GA_NAME_WIDTH_CH = 60;

// ── Types (mirror /api/building response) ──────────────────────────────────────

export interface GaRef {
  address: string;
  name: string;
  /** This GA's own DPT, resolved from the project — may differ from the KO's
   * declared DPT even within the same main category (#307). */
  dpt?: { main: number; sub: number | null; name?: string | null } | null;
}

export interface Ko {
  /** Key of the KO in the project; the device's `tree` refers to KOs by it (#296). */
  id?: string | null;
  number: number | null;
  name: string;
  text: string;
  function_text: string;
  dpts: { main: number; sub: number | null; name?: string | null }[];
  flags?: { transmit?: boolean };
  group_addresses: GaRef[];
}

export interface Channel {
  id: string;
  name: string;
  kos: Ko[];
}

/** A channel or folder of a device's KOs, nested as ETS shows them (#296). */
export interface KoTreeNode {
  type: 'Channel' | 'Folder';
  id: string;
  name: string;
  /** KOs directly in this node, by `Ko.id`. */
  ko_ids: string[];
  nodes: KoTreeNode[];
}

export interface DeviceNode {
  address: string;
  name: string;
  manufacturer: string;
  hardware: string;
  channels: Channel[];
  kos: Ko[];
  /** Channels and folders as in ETS; empty when the project has no tree for the device. */
  tree?: KoTreeNode[];
}

/** An ETS trade ("Gewerk", #420): devices by individual address, nested. */
export interface TradeNode {
  kind: 'trade';
  id: string;
  name: string;
  number: string;
  devices: string[];
  trades: TradeNode[];
}

export interface FunctionGA {
  address: string;
  name: string;
  dpts?: { main: number; sub: number | null; name?: string | null }[];
}

export interface FunctionNode {
  id: string;
  name: string;
  type: string;
  /** ETS function-type name (e.g. FT-1 -> "Licht schalten"), resolved by
   * xknxproject from ETS master data (#307). */
  type_name?: string;
  group_addresses: FunctionGA[];
}

export interface SpaceNode {
  kind: 'space';
  type: string;
  name: string;
  spaces: SpaceNode[];
  devices: DeviceNode[];
  functions?: FunctionNode[];
}

export interface BuildingData {
  status: string;
  tree: SpaceNode[];
  unassigned_devices: DeviceNode[];
  /** ETS trades; empty (or absent from older backends) when the project uses none. */
  trades?: TradeNode[];
}

interface BuildingOverlayProps {
  /** Add a device's individual address to the source filter. Ctrl keeps the others. */
  onFilterDevice: (pa: string, exclusive?: boolean) => void;
  /** Add several devices to the source filter, e.g. all of a trade (#420). */
  onFilterDevices?: (pas: string[], exclusive?: boolean) => void;
  /** Add a set of connected group addresses to the target filter. */
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  /** Open the last-seen overlay for one or more addresses. */
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  /** Open the visualization panel plotting one or more group addresses (#307). */
  onVisualizeGAs: (addresses: string[]) => void;
  /** Open the live KO status view for a device (#153). */
  onDeviceStatus: (device: DeviceNode) => void;
  /** Jump the telegram list to a last-seen telegram. */
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  /** Newest telegram from the live websocket feed; keeps expanded GA tables current. */
  latestTelegram?: Telegram | null;
  searchQuery?: string;
  onSearchQueryChange?: (query: string) => void;
}

// ── Group-address collection helpers ─────────────────────────────────────────────

const koGAs = (ko: Ko): string[] => ko.group_addresses.map(g => g.address);

const channelGAs = (ch: Channel): string[] => [...new Set(ch.kos.flatMap(koGAs))];

const deviceGAs = (d: DeviceNode): string[] =>
  [...new Set([...d.channels.flatMap(channelGAs), ...d.kos.flatMap(koGAs)])];

/** All KOs of a device, flat, keyed by id — what `KoTreeNode.ko_ids` refer to. */
const kosById = (d: DeviceNode): Map<string, Ko> => {
  const m = new Map<string, Ko>();
  for (const ko of [...d.channels.flatMap(c => c.kos), ...d.kos]) if (ko.id) m.set(ko.id, ko);
  return m;
};

const treeKoIds = (nodes: KoTreeNode[], into = new Set<string>()): Set<string> => {
  for (const n of nodes) {
    n.ko_ids.forEach(id => into.add(id));
    treeKoIds(n.nodes, into);
  }
  return into;
};

/** The node's own KOs, matching the search query when there is one. */
const nodeKos = (node: KoTreeNode, byId: Map<string, Ko>, query: string): Ko[] =>
  node.ko_ids.map(id => byId.get(id)).filter((k): k is Ko => !!k && (!searchActive(query) || koMatches(k, query)));

/** KOs shown in the node and below it — 0 hides the node. */
const nodeKoCount = (node: KoTreeNode, byId: Map<string, Ko>, query: string): number =>
  nodeKos(node, byId, query).length + node.nodes.reduce((s, c) => s + nodeKoCount(c, byId, query), 0);

const nodeGAs = (node: KoTreeNode, byId: Map<string, Ko>): string[] => [
  ...new Set([
    ...node.ko_ids.flatMap(id => (byId.get(id) ? koGAs(byId.get(id)!) : [])),
    ...node.nodes.flatMap(c => nodeGAs(c, byId)),
  ]),
];

const sortKos = (kos: Ko[]): Ko[] =>
  [...kos].sort((a, b) => {
    if (a.number === null && b.number === null) return 0;
    if (a.number === null) return 1;
    if (b.number === null) return -1;
    return a.number - b.number;
  });

const sortSpaces = (spaces: SpaceNode[]): SpaceNode[] =>
  [...spaces].sort((a, b) => {
    const nameA = a.name || a.type || '';
    const nameB = b.name || b.type || '';
    return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
  });

function koTreeDescendantKeys(path: string, node: KoTreeNode, byId: Map<string, Ko>): string[] {
  const keys: string[] = [];
  node.nodes.forEach((child, i) => {
    const childPath = `${path}/${child.id}#${i}`;
    keys.push(`tree:${childPath}`, ...koTreeDescendantKeys(childPath, child, byId));
  });
  sortKos(node.ko_ids.map(id => byId.get(id)).filter((k): k is Ko => !!k))
    .forEach((ko, i) => keys.push(`ko:${path}:${ko.id ?? ko.number}-${i}`));
  return keys;
}

function deviceDescendantKeys(device: DeviceNode): string[] {
  if (device.tree && device.tree.length > 0) {
    const byId = kosById(device);
    const keys: string[] = [];
    device.tree.forEach((node, i) => {
      const path = `${device.address}:${node.id}#${i}`;
      keys.push(`tree:${path}`, ...koTreeDescendantKeys(path, node, byId));
    });
    const inTree = treeKoIds(device.tree);
    const loose = sortKos([...device.channels.flatMap(c => c.kos), ...device.kos]
      .filter(k => !k.id || !inTree.has(k.id)));
    loose.forEach((ko, i) => keys.push(`ko:${device.address}:${ko.id ?? ko.number}-${i}`));
    return keys;
  }
  const keys: string[] = [];
  for (const ch of device.channels) {
    keys.push(`ch:${device.address}:${ch.id}`);
    sortKos(ch.kos).forEach((ko, i) => keys.push(`ko:${device.address}:${ch.id}:${ko.number}-${i}`));
  }
  sortKos(device.kos).forEach((ko, i) => keys.push(`ko:${device.address}:${ko.number}-${i}`));
  return keys;
}

function spaceDescendantKeys(space: SpaceNode, path: string): string[] {
  const keys: string[] = [];
  sortSpaces(space.spaces).forEach((sub, i) => {
    const subPath = `${path}/${sub.type}:${sub.name}#${i}`;
    keys.push(`space:${subPath}`, ...spaceDescendantKeys(sub, subPath));
  });
  for (const func of space.functions ?? []) keys.push(`func:${func.id}`);
  for (const device of space.devices) keys.push(`dev:${device.address}`, ...deviceDescendantKeys(device));
  return keys;
}

function tradeDescendantKeys(trade: TradeNode, path: string, byAddress: Map<string, DeviceNode>): string[] {
  const keys: string[] = [];
  trade.trades.forEach((sub, i) => {
    const subPath = `${path}/${sub.id}#${i}`;
    keys.push(`trade:${subPath}`, ...tradeDescendantKeys(sub, subPath, byAddress));
  });
  for (const addr of trade.devices) {
    keys.push(`dev:${addr}`);
    const device = byAddress.get(addr);
    if (device) keys.push(...deviceDescendantKeys(device));
  }
  return keys;
}

// ── Search matching helpers ─────────────────────────────────────────────────────

const gaMatches = (ga: GaRef, query: string) => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(ga.address, ga.name);
};

const koMatches = (ko: Ko, query: string) => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(ko.name, ko.text, ko.function_text, ko.number)
    || ko.group_addresses.some(g => gaMatches(g, query));
};

const deviceMatches = (d: DeviceNode, query: string): boolean => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(d.address, d.name, d.manufacturer)
    || d.channels.some(c => match(c.name) || c.kos.some(k => koMatches(k, query)))
    || d.kos.some(k => koMatches(k, query));
};

const functionMatches = (func: FunctionNode, query: string): boolean => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(func.name, func.type)
    || func.group_addresses.some(g => gaMatches(g, query));
};

// Widest GA name across the whole project, so every GaValuesTable instance in
// the tree (comm objects and functions alike) aligns its DPT/TIME/VALUE
// columns at the same x position (#306).
const collectMaxGaNameLength = (data: BuildingData): number => {
  let maxLen = 0;
  const consider = (name: string | null | undefined) => {
    if (name && name.length > maxLen) maxLen = name.length;
  };
  const walkKo = (ko: Ko) => ko.group_addresses.forEach(g => consider(g.name));
  const walkDevice = (d: DeviceNode) => {
    d.channels.forEach(c => c.kos.forEach(walkKo));
    d.kos.forEach(walkKo);
  };
  const walkFunc = (f: FunctionNode) => f.group_addresses.forEach(g => consider(g.name));
  const walkSpace = (s: SpaceNode) => {
    s.spaces.forEach(walkSpace);
    s.devices.forEach(walkDevice);
    (s.functions ?? []).forEach(walkFunc);
  };
  data.tree.forEach(walkSpace);
  data.unassigned_devices.forEach(walkDevice);
  return maxLen;
};

/** Whether a ticked device sits anywhere below this space (#505). */
const spaceHasSelected = (s: SpaceNode, selected: ReadonlySet<string>): boolean =>
  s.devices.some(d => selected.has(d.address)) || s.spaces.some(sub => spaceHasSelected(sub, selected));

const spaceMatches = (s: SpaceNode, query: string): boolean => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(s.name, s.type)
    || s.spaces.some(sub => spaceMatches(sub, query))
    || s.devices.some(d => deviceMatches(d, query))
    || (s.functions ? s.functions.some(f => functionMatches(f, query)) : false);
};

const formatDpt = (
  dpts: { main: number; sub: number | null; name?: string | null }[]
): { label: string; name: string | null } | null => {
  if (!dpts || dpts.length === 0) return null;
  const d = dpts[0];
  const label = d.sub != null ? `DPT ${d.main}.${String(d.sub).padStart(3, '0')}` : `DPT ${d.main}`;
  // Backend names read like "5.001 - Percent"; keep only the descriptive part
  // since the numeric label is already shown alongside it.
  let name: string | null = null;
  if (d.name) {
    const sep = d.name.indexOf(' - ');
    name = sep >= 0 ? d.name.slice(sep + 3) : null;
  }
  return { label, name };
};

// ── Row primitives ──────────────────────────────────────────────────────────────

const rowStyle = (depth: number): React.CSSProperties => ({
  display: 'flex', alignItems: 'center', gap: '0.4rem',
  padding: '0.3rem 0.75rem', paddingLeft: `${0.75 + depth * 1.1}rem`,
  userSelect: 'none',
});

const iconBtnStyle: React.CSSProperties = {
  background: 'transparent', border: 'none', cursor: 'pointer',
  color: 'var(--text-dim)', padding: '0.15rem', borderRadius: '3px',
  display: 'flex', alignItems: 'center', flexShrink: 0,
};

const Caret: React.FC<{ open: boolean; hasChildren: boolean }> = ({ open, hasChildren }) => (
  <span style={{ width: 12, flexShrink: 0, color: 'var(--text-dim)', display: 'flex' }}>
    {hasChildren ? (open ? <ChevronDown size={12} /> : <ChevronRight size={12} />) : null}
  </span>
);

// ── KO row ──────────────────────────────────────────────────────────────────────

const KoRow: React.FC<{
  ko: Ko;
  koKey: string;
  depth: number;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ ko, koKey, depth, onFilterGAs, onLastSeen, onVisualizeGAs, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram, siblingKeys = [] }) => {
  const [open, toggle] = useExpanded(`ko:${koKey}`, false);
  registerDescendants(`ko:${koKey}`, []);
  const dpt = formatDpt(ko.dpts);
  const gaAddresses = useMemo(() => ko.group_addresses.map(g => g.address), [ko.group_addresses]);
  const hasGAs = gaAddresses.length > 0;
  // ETS lists the sending GA first among a transmitting object's links.
  const sendingGA = ko.flags?.transmit && hasGAs ? ko.group_addresses[0].address : null;
  const nameText = ko.text || ko.name;
  const label = (nameText && ko.function_text && nameText !== ko.function_text)
    ? `${nameText} (${ko.function_text})`
    : (nameText || ko.function_text || `Object ${ko.number ?? ''}`);

  // Newest telegram across the KO's linked GAs, and whether any linked GA's own
  // DPT main category differs from the KO's own declared DPT — both shown in the
  // header, aligned with the GA table's TIME/VALUE/DPT columns beneath it (#307).
  const valuesByGA = useLastSeenValues(gaAddresses, latestTelegram);
  const newest = useMemo(() => {
    let latest: Telegram | null = null;
    for (const addr of gaAddresses) {
      const t = valuesByGA[addr];
      if (t && (!latest || new Date(t.timestamp) > new Date(latest.timestamp))) latest = t;
    }
    return latest;
  }, [gaAddresses, valuesByGA]);
  const mismatchMain = useMemo(() => {
    const ownMain = ko.dpts[0]?.main;
    if (ownMain == null) return null;
    const other = ko.group_addresses.find(ga => ga.dpt?.main != null && ga.dpt.main !== ownMain);
    return other?.dpt?.main ?? null;
  }, [ko.dpts, ko.group_addresses]);
  const framed = !!newest && newest.target_address === sendingGA;

  return (
    <div>
    <div
      style={{ ...rowStyle(depth), cursor: hasGAs ? 'pointer' : 'default' }}
      onClick={e => hasGAs && toggle(e, siblingKeys)}
      onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
      onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
    >
      <Caret open={open} hasChildren={hasGAs} />
      {ko.number != null && (
        <span style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: '0.65rem', fontWeight: 600,
          minWidth: '1.6rem', textAlign: 'center', padding: '0.1rem 0.35rem', borderRadius: '4px',
          background: 'var(--bg-tag)', color: 'var(--text-dim)', border: '1px solid var(--border-subtle)',
          flexShrink: 0,
        }}>{ko.number}</span>
      )}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div title={label} style={{
          fontSize: '0.8rem', color: 'var(--text-main)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{label}</div>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.25rem', marginTop: '0.15rem' }}>
          {ko.group_addresses.map(ga => {
            const sending = ga.address === sendingGA;
            const showSend = writeEnabled && gaAddresses.length === 1;
            return (
              <span
                key={ga.address}
                data-ga-row=""
                style={{ display: 'inline-flex', alignItems: 'center', gap: '0.15rem' }}
              >
                <span
                  className={ttAddrClass('target')}
                  title={`${ga.name || ga.address}${sending ? ' — sending group address' : ''}`}
                  style={{
                    fontSize: '0.7rem',
                    ...(sending ? SENDING_GA_FRAME : null),
                  }}
                >{ga.address}</span>
                {showSend && (
                  <span onClick={e => e.stopPropagation()}>
                    <SendToGaPopover
                      address={ga.address}
                      name={ga.name}
                      dptMain={ko.dpts[0]?.main}
                      dptSub={ko.dpts[0]?.sub}
                      panelMatched={!!sendPanelAddresses?.has(ga.address)}
                      jobActive={!!activeSendJobAddresses?.has(ga.address)}
                      onGotoTelegram={onGotoTelegram}
                      latestTelegram={latestTelegram}
                    />
                  </span>
                )}
              </span>
            );
          })}
        </div>
      </div>
      {dpt && (
        <div
          title={dpt.name ? `${dpt.label} – ${dpt.name}` : dpt.label}
          style={{
            display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
            flexShrink: 0, minWidth: 0, maxWidth: '35%',
          }}
        >
          <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', whiteSpace: 'nowrap' }}>
            {dpt.label}
          </span>
          {dpt.name && (
            <span style={{
              fontSize: '0.65rem', color: 'var(--text-dim)', opacity: 0.75,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '100%',
            }}>
              {dpt.name}
            </span>
          )}
          {mismatchMain != null && (
            <span
              title={`A connected group address has a different DPT main category (${mismatchMain}.*) than this communication object's own DPT`}
              style={{ fontSize: '0.65rem', color: 'var(--warning-text)', whiteSpace: 'nowrap' }}
            >
              {mismatchMain}.*
            </span>
          )}
        </div>
      )}
      {newest && (
        <div style={{
          display: 'flex', flexDirection: 'column', alignItems: 'flex-end',
          flexShrink: 0, minWidth: 0, maxWidth: '25%',
        }}>
          <span
            title={`by ${newest.source_address}${newest.source_name ? ` (${newest.source_name})` : ''}`}
          >
            <TelegramWhenJump
              timestamp={newest.timestamp}
              eventType={telegramEventType(newest)}
              onJump={onGotoTelegram ? () => onGotoTelegram(newest) : undefined}
              style={{ fontSize: '0.65rem' }}
            />
          </span>
          <span
            style={{
              whiteSpace: 'nowrap',
              ...(framed
                ? { border: '1px solid var(--accent-primary)', borderRadius: '4px', padding: '0.02rem 0.3rem' }
                : {}),
            }}
          >
            <BusValueText
              value={newest}
              dpt={formatDptKey(ko.dpts[0]?.main, ko.dpts[0]?.sub)}
              as="span"
            />
          </span>
        </div>
      )}
      {gaAddresses.length > 0 && (
        <>
          <button
            style={iconBtnStyle}
            title={`Visualize connected group address${gaAddresses.length > 1 ? 'es' : ''}`}
            onClick={e => { e.stopPropagation(); onVisualizeGAs(gaAddresses); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <LineChart size={12} />
          </button>
          <button
            style={iconBtnStyle}
            title={`Filter by connected group address${gaAddresses.length > 1 ? 'es' : ''}`}
            onClick={e => { e.stopPropagation(); onFilterGAs(gaAddresses, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <ListFilter size={12} />
          </button>
          <button
            style={iconBtnStyle}
            title={`Toggle target${gaAddresses.length > 1 ? ` (${gaAddresses.length} GAs)` : ''}`}
            onClick={e => { e.stopPropagation(); onLastSeen(gaAddresses, 'ga'); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <Crosshair size={12} />
          </button>
        </>
      )}
    </div>
      {open && hasGAs && (
        <GaValuesTable
          entries={ko.group_addresses.map(ga => ({
            address: ga.address,
            name: ga.name || '',
            dpt: ga.dpt ?? ko.dpts?.[0],
            sending: ga.address === sendingGA,
          }))}
          depth={depth + 1}
          latestTelegram={latestTelegram}
          writeEnabled={writeEnabled}
          sendPanelAddresses={sendPanelAddresses}
          activeSendJobAddresses={activeSendJobAddresses}
          onFilterGAs={onFilterGAs}
          onLastSeen={onLastSeen}
          onVisualizeGAs={onVisualizeGAs}
          onGotoTelegram={onGotoTelegram}
        />
      )}
    </div>
  );
};

// ── Device node ─────────────────────────────────────────────────────────────────

const DeviceRow: React.FC<{
  device: DeviceNode;
  depth: number;
  query: string;
  onFilterDevice: (pa: string, exclusive?: boolean) => void;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onDeviceStatus: (device: DeviceNode) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ device, depth, query, onFilterDevice, onFilterGAs, onLastSeen, onVisualizeGAs, onDeviceStatus, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram, siblingKeys = [] }) => {
  const [open, toggle] = useExpanded(`dev:${device.address}`, false);
  registerDescendants(`dev:${device.address}`, deviceDescendantKeys(device));
  const koCount = device.channels.reduce((s, c) => s + c.kos.length, 0) + device.kos.length;
  const hasChildren = koCount > 0;
  const effectiveOpen = open || searchActive(query);
  const allGAs = useMemo(() => deviceGAs(device), [device]);
  const [ticked, toggleTicked] = useDeviceSelected(device.address);
  const hasTree = !!(device.tree && device.tree.length > 0);
  const channelRows = hasTree ? [] : device.channels
    .map(ch => ({ ch, visibleKos: sortKos(searchActive(query) ? ch.kos.filter(k => koMatches(k, query)) : ch.kos) }))
    .filter(row => row.visibleKos.length > 0);
  const channelSiblingKeys = channelRows.map(row => `ch:${device.address}:${row.ch.id}`);
  const looseKos = hasTree ? [] : sortKos(searchActive(query) ? device.kos.filter(k => koMatches(k, query)) : device.kos);
  const looseKoKeys = looseKos.map((ko, i) => `ko:${device.address}:${ko.number}-${i}`);

  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: hasChildren ? 'pointer' : 'default' }}
        onClick={e => hasChildren && toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={hasChildren} />
        {/* Tick devices to look at them together; the header can then hide the rest (#505). */}
        <TriCheckbox
          state={ticked ? 'on' : 'off'}
          label={`Select device ${device.address}`}
          title="Tick to keep this device when hiding the others"
          onChange={(target) => { if ((target === 'on') !== ticked) toggleTicked(); }}
        />
        <Cpu size={13} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
        <span style={{
          fontFamily: "'JetBrains Mono', monospace", fontSize: '0.78rem', fontWeight: 600,
          color: 'var(--text-main)', flexShrink: 0,
        }}>{device.address}</span>
        <span title={device.name} style={{
          flex: 1, minWidth: 0, fontSize: '0.78rem', color: 'var(--text-dim)',
          overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>{device.name}</span>
        {hasChildren && (
          <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
            {koCount} KO{koCount !== 1 ? 's' : ''}
          </span>
        )}
        <button
          style={iconBtnStyle}
          title="Filter by this device (source)"
          onClick={e => { e.stopPropagation(); onFilterDevice(device.address, !(e.ctrlKey || e.metaKey)); }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
        >
          <Filter size={12} />
        </button>
        {allGAs.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Filter all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this device (targets)`}
            onClick={e => { e.stopPropagation(); onFilterGAs(allGAs, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <ListFilter size={12} />
          </button>
        )}
        {allGAs.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Visualize all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this device`}
            onClick={e => { e.stopPropagation(); onVisualizeGAs(allGAs); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <LineChart size={12} />
          </button>
        )}
        <button
          style={iconBtnStyle}
          title="Toggle target"
          onClick={e => { e.stopPropagation(); onLastSeen(device.address, 'pa'); }}
          onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
          onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
        >
          <Crosshair size={12} />
        </button>
        {hasChildren && (
          <button
            style={iconBtnStyle}
            title="Live status of all communication objects"
            onClick={e => { e.stopPropagation(); onDeviceStatus(device); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <Activity size={12} />
          </button>
        )}
      </div>
      {effectiveOpen && hasChildren && device.tree && device.tree.length > 0 && (
        <DeviceKoTree
          device={device} depth={depth + 1} query={query}
          onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
          onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} latestTelegram={latestTelegram}
        />
      )}
      {effectiveOpen && hasChildren && !hasTree && (
        <div>
          {channelRows.map(({ ch, visibleKos }) => (
            <ChannelRow
              key={ch.id} channel={ch} deviceAddress={device.address} visibleKos={visibleKos} depth={depth + 1}
              siblingKeys={channelSiblingKeys}
              query={query} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}
          {looseKos.map((ko, i) => (
            <KoRow
              key={`${ko.number}-${i}`} ko={ko} koKey={`${device.address}:${ko.number}-${i}`}
              siblingKeys={looseKoKeys}
              depth={depth + 1} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}
        </div>
      )}
    </div>
  );
};

type KoRowHandlers = {
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  latestTelegram?: Telegram | null;
};

/** A device's KOs in the channels and folders ETS shows (#296), then the KOs outside any. */
const DeviceKoTree: React.FC<{ device: DeviceNode; depth: number; query: string } & KoRowHandlers> = ({
  device, depth, query, ...handlers
}) => {
  const byId = useMemo(() => kosById(device), [device]);
  const loose = useMemo(() => {
    const inTree = treeKoIds(device.tree ?? []);
    return [...device.channels.flatMap(c => c.kos), ...device.kos].filter(k => !k.id || !inTree.has(k.id));
  }, [device]);
  const tree = device.tree ?? [];
  const treeKeys = tree.map((node, i) => `tree:${device.address}:${node.id}#${i}`);
  const looseShown = sortKos(searchActive(query) ? loose.filter(k => koMatches(k, query)) : loose);
  const looseKeys = looseShown.map((ko, i) => `ko:${device.address}:${ko.id ?? ko.number}-${i}`);
  return (
    <div>
      {tree.map((node, i) => (
        <KoTreeRow
          key={`${node.id}-${i}`} node={node} byId={byId} path={`${device.address}:${node.id}#${i}`}
          siblingKeys={treeKeys}
          depth={depth} query={query} {...handlers}
        />
      ))}
      {looseShown.map((ko, i) => (
        <KoRow key={`${ko.id ?? ko.number}-${i}`} ko={ko} koKey={`${device.address}:${ko.id ?? ko.number}-${i}`} siblingKeys={looseKeys} depth={depth} {...handlers} />
      ))}
    </div>
  );
};

const KoTreeRow: React.FC<{
  node: KoTreeNode;
  byId: Map<string, Ko>;
  path: string;
  depth: number;
  query: string;
} & KoRowHandlers & { siblingKeys?: readonly string[] }> = ({ node, byId, path, depth, query, siblingKeys = [], ...handlers }) => {
  const [open, toggle] = useExpanded(`tree:${path}`, false);
  registerDescendants(`tree:${path}`, koTreeDescendantKeys(path, node, byId));
  const count = useMemo(() => nodeKoCount(node, byId, query), [node, byId, query]);
  const allGAs = useMemo(() => nodeGAs(node, byId), [node, byId]);
  if (count === 0) return null;
  const effectiveOpen = open || searchActive(query);
  const Icon = node.type === 'Channel' ? Layers : Folder;
  const kos = sortKos(nodeKos(node, byId, query));
  const childKeys = node.nodes.map((child, i) => `tree:${path}/${child.id}#${i}`);
  const koKeys = kos.map((ko, i) => `ko:${path}:${ko.id ?? ko.number}-${i}`);
  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: 'pointer' }}
        onClick={e => toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={true} />
        <Icon size={12} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
        <span style={{
          flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: node.type === 'Channel' ? 500 : 400,
          color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        }}>
          {node.name || (node.type === 'Channel' ? 'Channel' : 'Folder')}
        </span>
        <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
          {count} KO{count !== 1 ? 's' : ''}
        </span>
        {allGAs.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Filter all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} in this ${node.type === 'Channel' ? 'channel' : 'folder'} (targets)`}
            onClick={e => { e.stopPropagation(); handlers.onFilterGAs(allGAs, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <ListFilter size={12} />
          </button>
        )}
      </div>
      {effectiveOpen && (
        <div>
          {node.nodes.map((child, i) => (
            <KoTreeRow
              key={`${child.id}-${i}`} node={child} byId={byId} path={`${path}/${child.id}#${i}`}
              siblingKeys={childKeys}
              depth={depth + 1} query={query} {...handlers}
            />
          ))}
          {kos.map((ko, i) => (
            <KoRow key={`${ko.id ?? ko.number}-${i}`} ko={ko} koKey={`${path}:${ko.id ?? ko.number}-${i}`} siblingKeys={koKeys} depth={depth + 1} {...handlers} />
          ))}
        </div>
      )}
    </div>
  );
};

const ChannelRow: React.FC<{
  channel: Channel;
  deviceAddress: string;
  visibleKos: Ko[];
  depth: number;
  query: string;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ channel, deviceAddress, visibleKos, depth, query, onFilterGAs, onLastSeen, onVisualizeGAs, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram, siblingKeys = [] }) => {
  const [open, toggle] = useExpanded(`ch:${deviceAddress}:${channel.id}`, false);
  registerDescendants(
    `ch:${deviceAddress}:${channel.id}`,
    visibleKos.map((ko, i) => `ko:${deviceAddress}:${channel.id}:${ko.number}-${i}`),
  );
  const effectiveOpen = open || searchActive(query);
  const allGAs = useMemo(() => channelGAs(channel), [channel]);
  const koKeys = visibleKos.map((ko, i) => `ko:${deviceAddress}:${channel.id}:${ko.number}-${i}`);
  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: 'pointer' }}
        onClick={e => toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={true} />
        <Layers size={12} style={{ color: 'var(--text-dim)', flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: '0.76rem', fontWeight: 500, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {channel.name || 'Channel'}
        </span>
        <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
          {visibleKos.length} KO{visibleKos.length !== 1 ? 's' : ''}
        </span>
        {allGAs.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Filter all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} in this channel (targets)`}
            onClick={e => { e.stopPropagation(); onFilterGAs(allGAs, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <ListFilter size={12} />
          </button>
        )}
      </div>
      {effectiveOpen && visibleKos.map((ko, i) => (
        <KoRow
          key={`${ko.number}-${i}`} ko={ko} koKey={`${deviceAddress}:${channel.id}:${ko.number}-${i}`}
          siblingKeys={koKeys}
          depth={depth + 1} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
          onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
        />
      ))}
    </div>
  );
};

// ── Function nodes ──────────────────────────────────────────────────────────────

const FunctionRow: React.FC<{
  func: FunctionNode;
  depth: number;
  query: string;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ func, depth, query, onFilterGAs, onLastSeen, onVisualizeGAs, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram, siblingKeys = [] }) => {
  const [open, toggle] = useExpanded(`func:${func.id}`, false);
  registerDescendants(`func:${func.id}`, []);
  const effectiveOpen = open || searchActive(query);
  const allGAs = useMemo(() => func.group_addresses.map(g => g.address), [func]);

  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: 'pointer' }}
        onClick={e => toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={true} />
        <Sparkles size={12} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: '0.78rem', fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {func.name || 'Function'}
        </span>
        {func.type_name && (
          // ETS function-type name resolved from project master data (e.g. FT-1 -> "Licht schalten") (#307).
          <span style={{
            fontSize: '0.72rem', color: 'var(--text-dim)', flexShrink: 0, maxWidth: '30%',
            overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', marginRight: '0.4rem',
          }}>
            {func.type_name}
          </span>
        )}
        {func.type && (
          <span
            title={func.type_name || undefined}
            style={{
              fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0,
              background: 'var(--bg-tag)', padding: '0.1rem 0.3rem', borderRadius: 4, marginRight: '0.3rem'
            }}
          >
            {func.type}
          </span>
        )}
        <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
          {func.group_addresses.length} GA{func.group_addresses.length !== 1 ? 's' : ''}
        </span>
        {allGAs.length > 0 && (
          <>
            <button
              style={iconBtnStyle}
              title={`Visualize all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this function`}
              onClick={e => { e.stopPropagation(); onVisualizeGAs(allGAs); }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
            >
              <LineChart size={12} />
            </button>
            <button
              style={iconBtnStyle}
              title={`Filter all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this function`}
              onClick={e => { e.stopPropagation(); onFilterGAs(allGAs, !(e.ctrlKey || e.metaKey)); }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
            >
              <ListFilter size={12} />
            </button>
            <button
              style={iconBtnStyle}
              title={`Toggle target for all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this function`}
              onClick={e => { e.stopPropagation(); onLastSeen(allGAs, 'ga'); }}
              onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
              onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
            >
              <Crosshair size={12} />
            </button>
          </>
        )}
      </div>
      {effectiveOpen && func.group_addresses.length > 0 && (
        <GaValuesTable
          entries={func.group_addresses.map(ga => ({
            address: ga.address,
            name: ga.name || '',
            dpt: ga.dpts?.[0],
          }))}
          depth={depth + 1}
          latestTelegram={latestTelegram}
          writeEnabled={writeEnabled}
          sendPanelAddresses={sendPanelAddresses}
          activeSendJobAddresses={activeSendJobAddresses}
          onFilterGAs={onFilterGAs}
          onLastSeen={onLastSeen}
          onVisualizeGAs={onVisualizeGAs}
          onGotoTelegram={onGotoTelegram}
        />
      )}
    </div>
  );
};

// ── Space node ──────────────────────────────────────────────────────────────────

const SpaceRow: React.FC<{
  space: SpaceNode;
  path: string;
  depth: number;
  query: string;
  onFilterDevice: (pa: string, exclusive?: boolean) => void;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onDeviceStatus: (device: DeviceNode) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  sendPanelAddresses?: ReadonlySet<string>;
  activeSendJobAddresses?: ReadonlySet<string>;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ space, path, depth, query, onFilterDevice, onFilterGAs, onLastSeen, onVisualizeGAs, onDeviceStatus, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram, siblingKeys = [] }) => {
  const [open, toggle] = useExpanded(`space:${path}`, depth < 2);
  registerDescendants(`space:${path}`, spaceDescendantKeys(space, path));
  const { selected, hideOthers } = useBuildingSelection();
  if (searchActive(query) && !spaceMatches(space, query)) return null;
  // Only ticked devices (#505): spaces without one disappear, the rest open
  // up so the devices end up directly under each other.
  if (hideOthers && !spaceHasSelected(space, selected)) return null;
  const effectiveOpen = open || searchActive(query) || hideOthers;
  const hasChildren = space.spaces.length > 0 || space.devices.length > 0 || !!(space.functions && space.functions.length > 0);
  const visibleDevices = space.devices
    .filter(d => !searchActive(query) || deviceMatches(d, query))
    .filter(d => !hideOthers || selected.has(d.address));
  const visibleFunctions = !space.functions || hideOthers
    ? []
    : (searchActive(query) ? space.functions.filter(f => functionMatches(f, query)) : space.functions);
  const subSpaces = sortSpaces(space.spaces);
  const spaceKeys = subSpaces.map((sub, i) => `space:${path}/${sub.type}:${sub.name}#${i}`);
  const funcKeys = visibleFunctions.map(func => `func:${func.id}`);
  const deviceKeys = visibleDevices.map(d => `dev:${d.address}`);

  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: hasChildren ? 'pointer' : 'default' }}
        onClick={e => hasChildren && toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={hasChildren} />
        <Building2 size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
        <span style={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {space.name || space.type}
        </span>
        {space.type && (
          <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
            {space.type}
          </span>
        )}
      </div>
      {effectiveOpen && (
        <div>
          {subSpaces.map((sub, i) => (
            <SpaceRow
              key={`${sub.name}-${i}`} space={sub} path={`${path}/${sub.type}:${sub.name}#${i}`} depth={depth + 1} query={query}
              siblingKeys={spaceKeys}
              onFilterDevice={onFilterDevice} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}
          {visibleFunctions.map((func, i) => (
            <FunctionRow
              key={`${func.id}-${i}`} func={func} depth={depth + 1} query={query}
              siblingKeys={funcKeys}
              onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}
          {visibleDevices.map(device => (
            <DeviceRow
              key={device.address} device={device} depth={depth + 1} query={query}
              siblingKeys={deviceKeys}
              onFilterDevice={onFilterDevice} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}
        </div>
      )}
    </div>
  );
};

// ── Trade node (#420) ───────────────────────────────────────────────────────────

/** Device addresses of the trade and its sub-trades. */
const tradeDevices = (t: TradeNode): string[] => [...new Set([...t.devices, ...t.trades.flatMap(tradeDevices)])];

const tradeMatches = (t: TradeNode, query: string, byAddress: Map<string, DeviceNode>): boolean => {
  if (!searchActive(query)) return true;
  const match = searchMatchFor(query);
  return match(t.name, t.number)
    || t.devices.some(a => { const d = byAddress.get(a); return d ? deviceMatches(d, query) : match(a); })
    || t.trades.some(sub => tradeMatches(sub, query, byAddress));
};

const TradeRow: React.FC<{
  trade: TradeNode;
  path: string;
  depth: number;
  query: string;
  byAddress: Map<string, DeviceNode>;
  onFilterDevice: (pa: string, exclusive?: boolean) => void;
  onFilterDevices?: (pas: string[], exclusive?: boolean) => void;
  onFilterGAs: (addresses: string[], exclusive?: boolean) => void;
  onLastSeen: (address: string | string[], mode: 'ga' | 'pa') => void;
  onVisualizeGAs: (addresses: string[]) => void;
  onDeviceStatus: (device: DeviceNode) => void;
  onGotoTelegram?: (telegram: Telegram) => void;
  writeEnabled?: boolean;
  latestTelegram?: Telegram | null;
  siblingKeys?: readonly string[];
}> = ({ trade, path, depth, query, byAddress, onFilterDevices, siblingKeys = [], ...rest }) => {
  const [open, toggle] = useExpanded(`trade:${path}`, depth < 1);
  registerDescendants(`trade:${path}`, tradeDescendantKeys(trade, path, byAddress));
  const { selected, hideOthers } = useBuildingSelection();
  const addresses = useMemo(() => tradeDevices(trade), [trade]);
  const allGAs = useMemo(
    () => [...new Set(addresses.flatMap(a => { const d = byAddress.get(a); return d ? deviceGAs(d) : []; }))],
    [addresses, byAddress],
  );
  if (searchActive(query) && !tradeMatches(trade, query, byAddress)) return null;
  if (hideOthers && !addresses.some(a => selected.has(a))) return null;
  const effectiveOpen = open || searchActive(query) || hideOthers;
  const hasChildren = trade.trades.length > 0 || trade.devices.length > 0;
  const devices = trade.devices
    .map(a => byAddress.get(a))
    .filter((d): d is DeviceNode => !!d)
    .filter(d => !searchActive(query) || deviceMatches(d, query))
    .filter(d => !hideOthers || selected.has(d.address));
  const tradeKeys = trade.trades.map((sub, i) => `trade:${path}/${sub.id}#${i}`);
  const deviceKeys = devices.map(device => `dev:${device.address}`);

  return (
    <div>
      <div
        style={{ ...rowStyle(depth), cursor: hasChildren ? 'pointer' : 'default' }}
        onClick={e => hasChildren && toggle(e, siblingKeys)}
        onMouseEnter={e => (e.currentTarget.style.background = 'var(--bg-hover)')}
        onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
      >
        <Caret open={effectiveOpen} hasChildren={hasChildren} />
        <Briefcase size={13} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} />
        {trade.number && (
          <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.72rem', color: 'var(--text-dim)', flexShrink: 0 }}>
            {trade.number}
          </span>
        )}
        <span style={{ flex: 1, minWidth: 0, fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {trade.name || 'Trade'}
        </span>
        {addresses.length > 0 && (
          <span style={{ fontSize: '0.65rem', color: 'var(--text-dim)', flexShrink: 0 }}>
            {addresses.length} device{addresses.length !== 1 ? 's' : ''}
          </span>
        )}
        {/* Trades list devices, not group addresses: filtering a trade filters its devices as sources. */}
        {onFilterDevices && addresses.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Filter by the ${addresses.length} device${addresses.length > 1 ? 's' : ''} of this trade (sources)`}
            onClick={e => { e.stopPropagation(); onFilterDevices(addresses, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <Filter size={12} />
          </button>
        )}
        {allGAs.length > 0 && (
          <button
            style={iconBtnStyle}
            title={`Filter all ${allGAs.length} group address${allGAs.length > 1 ? 'es' : ''} of this trade's devices (targets)`}
            onClick={e => { e.stopPropagation(); rest.onFilterGAs(allGAs, !(e.ctrlKey || e.metaKey)); }}
            onMouseEnter={e => (e.currentTarget.style.color = 'var(--accent-primary)')}
            onMouseLeave={e => (e.currentTarget.style.color = 'var(--text-dim)')}
          >
            <ListFilter size={12} />
          </button>
        )}
      </div>
      {effectiveOpen && (
        <div>
          {trade.trades.map((sub, i) => (
            <TradeRow
              key={`${sub.id}-${i}`} trade={sub} path={`${path}/${sub.id}#${i}`} depth={depth + 1} query={query}
              siblingKeys={tradeKeys}
              byAddress={byAddress} onFilterDevices={onFilterDevices} {...rest}
            />
          ))}
          {devices.map(device => (
            <DeviceRow key={device.address} device={device} depth={depth + 1} query={query} siblingKeys={deviceKeys} {...rest} />
          ))}
        </div>
      )}
    </div>
  );
};

/** Every device of the project by address, from the locations tree and the unassigned list. */
const devicesByAddress = (data: BuildingData): Map<string, DeviceNode> => {
  const m = new Map<string, DeviceNode>();
  const walk = (s: SpaceNode) => {
    s.devices.forEach(d => { if (!m.has(d.address)) m.set(d.address, d); });
    s.spaces.forEach(walk);
  };
  data.tree.forEach(walk);
  data.unassigned_devices.forEach(d => { if (!m.has(d.address)) m.set(d.address, d); });
  return m;
};

// ── Main overlay ────────────────────────────────────────────────────────────────

export const BuildingOverlay: React.FC<BuildingOverlayProps> = ({
  onFilterDevice, onFilterDevices, onFilterGAs, onLastSeen, onVisualizeGAs, onDeviceStatus, onGotoTelegram, writeEnabled,
  sendPanelAddresses, activeSendJobAddresses, latestTelegram,
  searchQuery: searchQueryProp, onSearchQueryChange,
}) => {
  const [data, setData] = useState<BuildingData | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [internalSearchQuery, setInternalSearchQuery] = useState('');
  const searchQuery = searchQueryProp !== undefined ? searchQueryProp : internalSearchQuery;
  const setSearchQuery = (val: string | ((prev: string) => string)) => {
    const next = typeof val === 'function' ? val(searchQuery) : val;
    setInternalSearchQuery(next);
    onSearchQueryChange?.(next);
  };

  const fetchBuilding = useCallback(() => {
    setIsLoading(true);
    fetch(apiUrl('/api/building'))
      .then(r => r.json())
      .then((d: BuildingData) => setData(d))
      .catch(console.error)
      .finally(() => setIsLoading(false));
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchBuilding();
  }, [fetchBuilding]);

  const query = searchQuery;

  const { selected, hideOthers, onlySelected } = useBuildingSelection();
  const visibleUnassigned = useMemo(() => {
    if (!data) return [];
    return data.unassigned_devices
      .filter(d => !searchActive(query) || deviceMatches(d, query))
      .filter(d => !hideOthers || selected.has(d.address));
  }, [data, query, hideOthers, selected]);

  const isEmpty = data
    && data.tree.length === 0
    && data.unassigned_devices.length === 0
    && !(data.trades?.length);

  // Locations or trades (#420); the switch only shows when the project has trades.
  const [view, setView] = useState<'locations' | 'trades'>('locations');
  const trades = useMemo(() => data?.trades ?? [], [data]);
  const showTrades = view === 'trades' && trades.length > 0;
  const byAddress = useMemo(() => (data ? devicesByAddress(data) : new Map<string, DeviceNode>()), [data]);
  const withoutTrade = useMemo(() => {
    if (!showTrades) return [];
    const inTrade = new Set(trades.flatMap(tradeDevices));
    return [...byAddress.values()]
      .filter(d => !inTrade.has(d.address))
      .filter(d => !searchActive(query) || deviceMatches(d, query))
      .filter(d => !hideOthers || selected.has(d.address));
  }, [showTrades, trades, byAddress, query, hideOthers, selected]);

  const gaNameWidthCh = useMemo(() => {
    if (!data) return null;
    const maxLen = collectMaxGaNameLength(data);
    if (maxLen === 0) return null;
    return Math.min(Math.max(maxLen, MIN_GA_NAME_WIDTH_CH), MAX_GA_NAME_WIDTH_CH) + 1;
  }, [data]);

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
      {/* Header */}
      <div style={{
        display: 'flex', alignItems: 'center', gap: '0.75rem',
        boxSizing: 'border-box', height: 39,
        padding: '0.45rem 0 0.35rem',
        flexShrink: 0, minWidth: 0,
        background: 'linear-gradient(var(--bg-panel), var(--bg-panel)), var(--bg-dark)',
      }}>
        <span style={{
          display: 'flex', alignItems: 'center', gap: '0.45rem',
          fontSize: '0.82rem', fontWeight: 600, color: 'var(--text-main)',
          whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', minWidth: 0,
        }}>
          <Building2 size={16} style={{ color: 'var(--accent-primary)', flexShrink: 0 }} aria-hidden />
          Building Structure
        </span>
        {trades.length > 0 && (
          <div role="group" aria-label="Organise by" style={{ display: 'flex', border: '1px solid var(--border-color)', borderRadius: 6, overflow: 'hidden' }}>
            {(['locations', 'trades'] as const).map(v => (
              <button
                key={v}
                onClick={() => setView(v)}
                aria-pressed={view === v}
                title={v === 'locations' ? 'Organise by buildings and rooms' : 'Organise by ETS trades (Gewerke)'}
                style={{
                  cursor: 'pointer', border: 'none', padding: '0.2rem 0.55rem', fontSize: '0.72rem',
                  background: view === v ? 'rgba(99,102,241,0.15)' : 'transparent',
                  color: view === v ? 'var(--accent-primary)' : 'var(--text-dim)',
                }}
              >
                {v === 'locations' ? 'Locations' : 'Trades'}
              </button>
            ))}
          </div>
        )}
        <div style={{ flex: 1 }} />
        {/* Ticked devices (#505): hide everything else, or untick them all. */}
        {selected.size > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: '0.35rem' }}>
            <button
              onClick={() => setOnlySelected(!onlySelected)}
              aria-pressed={hideOthers}
              title={hideOthers ? 'Show the whole building again' : 'Hide every device that is not ticked'}
              style={{
                display: 'flex', alignItems: 'center', gap: '0.3rem', cursor: 'pointer',
                padding: '0.25rem 0.55rem', borderRadius: 6, fontSize: '0.75rem',
                border: `1px solid ${hideOthers ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                background: hideOthers ? 'rgba(99,102,241,0.15)' : 'var(--bg-subtle)',
                color: hideOthers ? 'var(--accent-primary)' : 'var(--text-dim)',
              }}
            >
              <ListChecks size={13} />
              Only ticked ({selected.size})
            </button>
            <button
              onClick={clearDeviceSelection}
              title="Untick all devices"
              style={{ background: 'transparent', border: 'none', cursor: 'pointer', color: 'var(--text-dim)', padding: '0.2rem', display: 'flex' }}
            >
              <ListX size={14} />
            </button>
          </div>
        )}
        <ClearableFieldFrame
          value={searchQuery}
          onClear={() => setSearchQuery('')}
          style={{ width: 180 }}
        >
          <input
            value={searchQuery}
            onChange={e => setSearchQuery(e.target.value)}
            placeholder="filter..."
            className="glass-input"
            style={{ padding: '0.3rem 0.6rem', paddingRight: FIELD_CLEAR_PAD_RIGHT, fontSize: '0.78rem', borderRadius: 6, width: '100%', boxSizing: 'border-box' }}
          />
        </ClearableFieldFrame>
        <button
          onClick={fetchBuilding}
          disabled={isLoading}
          title="Refresh"
          style={{ background: 'transparent', border: 'none', cursor: isLoading ? 'not-allowed' : 'pointer', color: 'var(--text-dim)', padding: '0.2rem', display: 'flex' }}
        >
          <RefreshCw size={14} style={isLoading ? { animation: 'spin 1s linear infinite' } : undefined} />
        </button>
      </div>

      {/* Content */}
      {isLoading && !data ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)' }}>
          Loading…
        </div>
      ) : !data || data.status === 'no_project_loaded' || isEmpty ? (
        <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-dim)', fontSize: '0.85rem', textAlign: 'center', padding: '2rem' }}>
          No building structure available. Upload an ETS project file with building/location data.
        </div>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', padding: '0.5rem 0' }}>
          <GaNameWidthContext.Provider value={gaNameWidthCh}>
          {showTrades && (
            <>
              {trades.map((trade, i) => (
                <TradeRow
                  key={`${trade.id}-${i}`} trade={trade} path={`${trade.id}#${i}`} depth={0} query={query} byAddress={byAddress}
                  siblingKeys={trades.map((row, n) => `trade:${row.id}#${n}`)}
                  onFilterDevice={onFilterDevice} onFilterDevices={onFilterDevices} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen}
                  onVisualizeGAs={onVisualizeGAs} onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram}
                  writeEnabled={writeEnabled} latestTelegram={latestTelegram}
                />
              ))}
              {withoutTrade.length > 0 && (
                <div style={{ marginTop: '0.5rem' }}>
                  <div style={{ ...rowStyle(0), color: 'var(--text-dim)', fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                    Devices Without Trade
                  </div>
                  {withoutTrade.map(device => (
                    <DeviceRow
                      key={device.address} device={device} depth={1} query={query}
                      siblingKeys={withoutTrade.map(row => `dev:${row.address}`)}
                      onFilterDevice={onFilterDevice} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
                      onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} latestTelegram={latestTelegram}
                    />
                  ))}
                </div>
              )}
            </>
          )}
          {!showTrades && sortSpaces(data.tree).map((space, i, spaces) => (
            <SpaceRow
              key={`${space.name}-${i}`} space={space} path={`${space.type}:${space.name}#${i}`} depth={0} query={query}
              siblingKeys={spaces.map((row, n) => `space:${row.type}:${row.name}#${n}`)}
              onFilterDevice={onFilterDevice} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
              onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
            />
          ))}

          {!showTrades && visibleUnassigned.length > 0 && (
            <div style={{ marginTop: data.tree.length > 0 ? '0.5rem' : 0 }}>
              <div style={{ ...rowStyle(0), color: 'var(--text-dim)', fontSize: '0.75rem', fontWeight: 600, textTransform: 'uppercase', letterSpacing: '0.04em' }}>
                Unassigned Devices
              </div>
              {visibleUnassigned.map(device => (
                <DeviceRow
                  key={device.address} device={device} depth={1} query={query}
                  siblingKeys={visibleUnassigned.map(row => `dev:${row.address}`)}
                  onFilterDevice={onFilterDevice} onFilterGAs={onFilterGAs} onLastSeen={onLastSeen} onVisualizeGAs={onVisualizeGAs}
                  onDeviceStatus={onDeviceStatus} onGotoTelegram={onGotoTelegram} writeEnabled={writeEnabled} sendPanelAddresses={sendPanelAddresses} activeSendJobAddresses={activeSendJobAddresses} latestTelegram={latestTelegram}
                />
              ))}
            </div>
          )}
          </GaNameWidthContext.Provider>
        </div>
      )}

      <style>{`@keyframes spin { from { transform: rotate(0deg); } to { transform: rotate(360deg); } }`}</style>
    </div>
  );
};
