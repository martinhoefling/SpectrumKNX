/**
 * Derive filter-panel trees from the existing /api/building payload
 * (locations → device PAs, locations → functions → GAs,
 *  locations → devices → KO-linked GAs) and optionally merge buffer-observed
 * source↔target pairs into Association maps.
 * Frontend-only; no API changes.
 */
import type { BuildingData, DeviceNode, FunctionNode, SpaceNode, TradeNode } from '../components/BuildingOverlay';
import type { FilterOption } from '../types/filters';
import { compareKnxAddress } from './knxAddress';
import { createListMemo } from './listMemo';

/** Nested group used by FilterNestedTree (location or function views). */
export interface NestedFilterNode {
  id: string;
  label: string;
  sublabel?: string;
  children?: NestedFilterNode[];
  leaves?: FilterOption[];
  /**
   * Buffer-observed highlight on this association branch address.
   * Target Assoc device branches / Source Assoc GA branches.
   */
  observed?: boolean;
  /** Paint observed as PA sender (dimmed) vs GA destination (weaker). */
  observedRole?: 'source' | 'target';
  /**
   * When set, this node is an association address (GA under Source Assoc,
   * PA under Target Assoc) rather than a grouping branch (line, function, …).
   */
  branchOption?: FilterOption;
  /** TT role for `branchOption`: target = GA, source = PA. */
  branchRole?: 'source' | 'target';
}

function deviceLeaf(address: string, name: string): FilterOption {
  return { address, name };
}

function gaLeaf(address: string, name: string, main?: number | null, sub?: number | null): FilterOption {
  return {
    address,
    name,
    ...(main != null ? { main } : {}),
    ...(sub != null ? { sub } : {}),
  };
}

function spaceToNode(space: SpaceNode, path: string): NestedFilterNode {
  const children = space.spaces.map((sub, i) => spaceToNode(sub, `${path}/${i}`));
  const leaves = [...space.devices]
    .map(d => deviceLeaf(d.address, d.name))
    .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  return {
    id: `loc:${path}`,
    label: space.name || space.type || path,
    sublabel: space.type && space.name ? space.type : undefined,
    ...(children.length > 0 ? { children } : {}),
    ...(leaves.length > 0 ? { leaves } : {}),
  };
}

/** Building spaces → nested PA tree, plus an Unassigned bucket when needed. */
export function buildLocationTree(data: BuildingData): NestedFilterNode[] {
  const roots = data.tree.map((space, i) => spaceToNode(space, String(i)));
  if (data.unassigned_devices.length > 0) {
    roots.push({
      id: 'loc:unassigned',
      label: 'Unassigned',
      leaves: [...data.unassigned_devices]
        .map(d => deviceLeaf(d.address, d.name))
        .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? '')),
    });
  }
  return roots.filter(n => (n.children?.length ?? 0) > 0 || (n.leaves?.length ?? 0) > 0);
}

/** Every device of the project by address, from the locations tree and unassigned list. */
function buildingDevicesByAddress(data: BuildingData): Map<string, DeviceNode> {
  const m = new Map<string, DeviceNode>();
  const walk = (s: SpaceNode) => {
    s.devices.forEach(d => { if (!m.has(d.address)) m.set(d.address, d); });
    s.spaces.forEach(walk);
  };
  data.tree.forEach(walk);
  data.unassigned_devices.forEach(d => { if (!m.has(d.address)) m.set(d.address, d); });
  return m;
}

/** Addresses of the trade and its sub-trades. */
function tradeDeviceAddresses(t: TradeNode): string[] {
  return [...new Set([...t.devices, ...t.trades.flatMap(tradeDeviceAddresses)])];
}

function tradeToNode(
  trade: TradeNode,
  path: string,
  nameByAddr: Map<string, string>,
): NestedFilterNode {
  const children = trade.trades.map((sub, i) => tradeToNode(sub, `${path}/${i}`, nameByAddr));
  const leaves = [...trade.devices]
    .map(addr => deviceLeaf(addr, nameByAddr.get(addr) ?? ''))
    .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  return {
    id: `trade:${path}`,
    label: trade.name || 'Trade',
    sublabel: trade.number || undefined,
    ...(children.length > 0 ? { children } : {}),
    ...(leaves.length > 0 ? { leaves } : {}),
  };
}

/**
 * ETS trades → nested PA tree, plus a Without-trade bucket when needed (#420).
 * Device names come from the locations tree / unassigned list; optional
 * `sources` fills gaps for addresses not placed in any space.
 */
export function buildTradeTree(
  data: BuildingData,
  sources?: FilterOption[],
): NestedFilterNode[] {
  const byDevice = buildingDevicesByAddress(data);
  const nameByAddr = new Map<string, string>();
  for (const [addr, d] of byDevice) nameByAddr.set(addr, d.name);
  for (const s of sources ?? []) {
    if (s.address && !nameByAddr.has(s.address)) nameByAddr.set(s.address, s.name ?? '');
  }

  const trades = data.trades ?? [];
  // No trades in the project → empty tree (FilterPanel shows "No trades in project").
  // The Without-trade bucket only appears when the project uses trades, like BuildingOverlay.
  if (trades.length === 0) return [];

  const roots = trades.map((trade, i) => tradeToNode(trade, String(i), nameByAddr));

  const inTrade = new Set(trades.flatMap(tradeDeviceAddresses));
  const without = [...byDevice.values()]
    .filter(d => !inTrade.has(d.address))
    .map(d => deviceLeaf(d.address, d.name || nameByAddr.get(d.address) || ''))
    .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
  if (without.length > 0) {
    roots.push({
      id: 'trade:without',
      label: 'Without trade',
      leaves: without,
    });
  }

  return roots.filter(n => (n.children?.length ?? 0) > 0 || (n.leaves?.length ?? 0) > 0);
}

function functionGaLeaves(
  func: FunctionNode,
  targetByAddr: Map<string, FilterOption>,
): FilterOption[] {
  return func.group_addresses
    .map(ga => {
      const known = targetByAddr.get(ga.address);
      const dpt = ga.dpts?.[0];
      return gaLeaf(
        ga.address,
        known?.name || ga.name || '',
        known?.main ?? dpt?.main ?? null,
        known?.sub ?? dpt?.sub ?? null,
      );
    })
    .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
}

function functionToNode(
  func: FunctionNode,
  path: string,
  targetByAddr: Map<string, FilterOption>,
): NestedFilterNode | null {
  const leaves = functionGaLeaves(func, targetByAddr);
  if (leaves.length === 0) return null;
  return {
    id: `fnloc:${path}:${func.id}`,
    label: func.name || func.id,
    sublabel: func.type_name || func.type || undefined,
    leaves,
  };
}

function spaceToFunctionNode(
  space: SpaceNode,
  path: string,
  targetByAddr: Map<string, FilterOption>,
): NestedFilterNode | null {
  const childSpaces = space.spaces
    .map((sub, i) => spaceToFunctionNode(sub, `${path}/${i}`, targetByAddr))
    .filter((n): n is NestedFilterNode => n != null);
  const functionNodes = [...(space.functions ?? [])]
    .map(f => functionToNode(f, path, targetByAddr))
    .filter((n): n is NestedFilterNode => n != null)
    .sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const children = [...childSpaces, ...functionNodes];
  if (children.length === 0) return null;
  return {
    id: `fnloc:${path}`,
    label: space.name || space.type || path,
    sublabel: space.type && space.name ? space.type : undefined,
    children,
  };
}

/**
 * Building spaces → nested location tree with function group nodes and
 * GA leaves. Functions/spaces without GAs are omitted. The same function id
 * may appear under more than one space when ETS assigns it that way.
 */
export function buildFunctionTree(
  data: BuildingData,
  targets: FilterOption[],
): NestedFilterNode[] {
  const targetByAddr = new Map(targets.filter(t => t.address).map(t => [t.address!, t]));
  return data.tree
    .map((space, i) => spaceToFunctionNode(space, String(i), targetByAddr))
    .filter((n): n is NestedFilterNode => n != null);
}

/** Collect GA leaves linked via any KO on the device (dedupe by address). */
function deviceGaLeaves(
  device: DeviceNode,
  targetByAddr: Map<string, FilterOption>,
): FilterOption[] {
  const byAddr = new Map<string, FilterOption>();
  const sending = new Set<string>();
  const consider = (address: string, name: string, main?: number | null, sub?: number | null) => {
    if (byAddr.has(address)) return;
    const known = targetByAddr.get(address);
    byAddr.set(
      address,
      gaLeaf(
        address,
        known?.name || name || '',
        known?.main ?? main ?? null,
        known?.sub ?? sub ?? null,
      ),
    );
  };
  const walkKos = (kos: DeviceNode['kos']) => {
    for (const ko of kos) {
      // ETS lists the sending GA first among a transmitting object's links.
      if (ko.flags?.transmit && ko.group_addresses[0]) {
        sending.add(ko.group_addresses[0].address);
      }
      for (const ga of ko.group_addresses) {
        const dpt = ga.dpt;
        consider(ga.address, ga.name, dpt?.main ?? null, dpt?.sub ?? null);
      }
    }
  };
  for (const channel of device.channels) walkKos(channel.kos);
  walkKos(device.kos);
  return [...byAddr.values()]
    .map(leaf => (leaf.address && sending.has(leaf.address) ? { ...leaf, sending: true } : leaf))
    .sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? ''));
}

function deviceToGaNode(
  device: DeviceNode,
  path: string,
  targetByAddr: Map<string, FilterOption>,
): NestedFilterNode | null {
  const leaves = deviceGaLeaves(device, targetByAddr);
  if (leaves.length === 0) return null;
  return {
    id: `dev:${path}:${device.address}`,
    label: device.name || device.address,
    sublabel: device.name ? device.address : undefined,
    leaves,
  };
}

function spaceToDeviceGaNode(
  space: SpaceNode,
  path: string,
  targetByAddr: Map<string, FilterOption>,
): NestedFilterNode | null {
  const childSpaces = space.spaces
    .map((sub, i) => spaceToDeviceGaNode(sub, `${path}/${i}`, targetByAddr))
    .filter((n): n is NestedFilterNode => n != null);
  const deviceNodes = [...space.devices]
    .map(d => deviceToGaNode(d, path, targetByAddr))
    .filter((n): n is NestedFilterNode => n != null)
    .sort((a, b) => compareKnxAddress(a.sublabel ?? a.label, b.sublabel ?? b.label));
  const children = [...childSpaces, ...deviceNodes];
  if (children.length === 0) return null;
  return {
    id: `devloc:${path}`,
    label: space.name || space.type || path,
    sublabel: space.type && space.name ? space.type : undefined,
    children,
  };
}

/**
 * Building spaces → nested location tree with device group nodes and
 * KO-linked GA leaves. Devices/spaces without linked GAs are omitted.
 */
export function buildDeviceGaTree(
  data: BuildingData,
  targets: FilterOption[],
): NestedFilterNode[] {
  const targetByAddr = new Map(targets.filter(t => t.address).map(t => [t.address!, t]));
  const roots = data.tree
    .map((space, i) => spaceToDeviceGaNode(space, String(i), targetByAddr))
    .filter((n): n is NestedFilterNode => n != null);

  const unassignedDevices = [...data.unassigned_devices]
    .map(d => deviceToGaNode(d, 'unassigned', targetByAddr))
    .filter((n): n is NestedFilterNode => n != null)
    .sort((a, b) => compareKnxAddress(a.sublabel ?? a.label, b.sublabel ?? b.label));
  if (unassignedDevices.length > 0) {
    roots.push({
      id: 'dev:unassigned',
      label: 'Unassigned',
      children: unassignedDevices,
    });
  }
  return roots;
}

/**
 * Keep only leaves whose address is in `allowed`; drop empty branches.
 * Empty `allowed` means no restriction (same as filter matching: no marks ⇒ all).
 * Used by Source/Target Association cross views.
 */
export function filterNestedTreeByAddresses(
  nodes: NestedFilterNode[],
  allowed: ReadonlySet<string>,
): NestedFilterNode[] {
  if (allowed.size === 0) return nodes;
  const prune = (n: NestedFilterNode): NestedFilterNode | null => {
    const leaves = (n.leaves ?? []).filter(l => l.address && allowed.has(l.address));
    const children = (n.children ?? [])
      .map(prune)
      .filter((c): c is NestedFilterNode => c != null);
    if (leaves.length === 0 && children.length === 0) return null;
    return {
      ...n,
      ...(children.length > 0 ? { children } : { children: undefined }),
      ...(leaves.length > 0 ? { leaves } : { leaves: undefined }),
    };
  };
  return nodes.map(prune).filter((n): n is NestedFilterNode => n != null);
}

/** Walk building devices (spaces + unassigned). */
function forEachDevice(data: BuildingData, visit: (device: DeviceNode) => void) {
  const walk = (space: SpaceNode) => {
    for (const d of space.devices) visit(d);
    for (const sub of space.spaces) walk(sub);
  };
  for (const space of data.tree) walk(space);
  for (const d of data.unassigned_devices) visit(d);
}

/** True when a transmitting KO on the device lists `gaAddr` as its sending GA (first link). */
function deviceSendsOnGa(device: DeviceNode, gaAddr: string): boolean {
  const walkKos = (kos: DeviceNode['kos']) => {
    for (const ko of kos) {
      if (ko.flags?.transmit && ko.group_addresses[0]?.address === gaAddr) return true;
    }
    return false;
  };
  for (const channel of device.channels) {
    if (walkKos(channel.kos)) return true;
  }
  return walkKos(device.kos);
}

/**
 * GA address → KO-linked device leaves (deduped).
 * Used by Source Association (GA branch → device leaves).
 * Devices whose KO transmits on that GA get `sending: true` (yellow frame on the PA).
 */
export function buildGaToDevicesMap(
  data: BuildingData,
  sources: FilterOption[],
): Map<string, FilterOption[]> {
  const sourceByAddr = new Map(sources.filter(s => s.address).map(s => [s.address!, s]));
  const byGa = new Map<string, Map<string, FilterOption>>();
  forEachDevice(data, device => {
    const gas = deviceGaLeaves(device, new Map());
    if (gas.length === 0) return;
    const known = sourceByAddr.get(device.address);
    const base = deviceLeaf(device.address, known?.name || device.name || '');
    for (const ga of gas) {
      const addr = ga.address!;
      let devices = byGa.get(addr);
      if (!devices) {
        devices = new Map();
        byGa.set(addr, devices);
      }
      const leaf = deviceSendsOnGa(device, addr) ? { ...base, sending: true } : base;
      // Prefer keeping sending if the same PA was already recorded as sending.
      const prev = devices.get(device.address);
      if (prev?.sending && !leaf.sending) continue;
      devices.set(device.address, leaf);
    }
  });
  const out = new Map<string, FilterOption[]>();
  for (const [ga, devices] of byGa) {
    out.set(
      ga,
      [...devices.values()].sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? '')),
    );
  }
  return out;
}

/**
 * Device PA → KO-linked GA leaves (deduped).
 * Used by Target Association (device branch → GA leaves).
 */
export function buildDeviceToGasMap(
  data: BuildingData,
  targets: FilterOption[],
): Map<string, FilterOption[]> {
  const targetByAddr = new Map(targets.filter(t => t.address).map(t => [t.address!, t]));
  const out = new Map<string, FilterOption[]>();
  forEachDevice(data, device => {
    const leaves = deviceGaLeaves(device, targetByAddr);
    if (leaves.length === 0) return;
    out.set(device.address, leaves);
  });
  return out;
}

/** Minimal telegram fields for buffer-derived association maps. */
export interface AssociationTelegram {
  source_address?: string;
  target_address?: string;
  dpt_main?: number | null;
  dpt_sub?: number | null;
}

/**
 * One source → target pair seen in a buffer: how many of its telegrams carry
 * it, and the DPT of the first of them in buffer order.
 */
interface ObservedPair {
  count: number;
  main: number | null;
  sub: number | null;
}

/** Source PA → target GA → pair. Not modified once it belongs to a buffer. */
type PairsBySource = Map<string, Map<string, ObservedPair>>;

interface ObservedPairs {
  bySource: PairsBySource;
  /**
   * Stands for which pairs there are and their DPTs. Two buffers with the
   * same pairs share it, so the maps built from it are shared as well.
   */
  shape: object;
}

// The pairs per buffer. A live buffer differs from the one before by a few
// telegrams and nearly always holds the same pairs: both association maps then
// stay the very same objects, and nothing built on them is redone.
const observedPairs = createListMemo<AssociationTelegram, ObservedPairs>();

function scanPairs(telegrams: readonly AssociationTelegram[]): PairsBySource {
  const bySource: PairsBySource = new Map();
  for (const t of telegrams) {
    const pa = t.source_address;
    const ga = t.target_address;
    if (!pa || !ga) continue;
    let gas = bySource.get(pa);
    if (!gas) {
      gas = new Map();
      bySource.set(pa, gas);
    }
    const pair = gas.get(ga);
    if (pair) pair.count += 1;
    else gas.set(ga, { count: 1, main: t.dpt_main ?? null, sub: t.dpt_sub ?? null });
  }
  return bySource;
}

/**
 * The pairs of the buffer `telegrams` was edited from, adjusted by the edit.
 * Null when that buffer's pairs are not known, or when it lost telegrams at
 * its front (one of them may have been the first of its pair).
 */
function pairsFromPredecessor(telegrams: readonly AssociationTelegram[]): ObservedPairs | null {
  const known = observedPairs.before(telegrams);
  if (!known || known.edge.prevFrom !== 0) return null;
  const { value: before, edge } = known;

  const headEnd = edge.dest;
  const tailStart = edge.dest + edge.keep;
  const droppedFrom = edge.keep;

  const bySource: PairsBySource = new Map(before.bySource);
  const copied = new Set<string>();
  let reshaped = false;
  const writable = (pa: string): Map<string, ObservedPair> => {
    let gas = bySource.get(pa);
    if (!gas || !copied.has(pa)) {
      gas = new Map(gas);
      bySource.set(pa, gas);
      copied.add(pa);
    }
    return gas;
  };

  // In front of the copied run, last to first: the first telegram of a pair
  // ends up as the one its DPT is taken from.
  for (let i = headEnd - 1; i >= 0; i--) {
    const t = telegrams[i];
    const pa = t.source_address;
    const ga = t.target_address;
    if (!pa || !ga) continue;
    const gas = writable(pa);
    const pair = gas.get(ga);
    const main = t.dpt_main ?? null;
    const sub = t.dpt_sub ?? null;
    if (!pair || pair.main !== main || pair.sub !== sub) reshaped = true;
    gas.set(ga, { count: (pair?.count ?? 0) + 1, main, sub });
  }
  // Behind it: older telegrams, which only name the DPT of a pair that is new.
  for (let i = tailStart; i < telegrams.length; i++) {
    const t = telegrams[i];
    const pa = t.source_address;
    const ga = t.target_address;
    if (!pa || !ga) continue;
    const gas = writable(pa);
    const pair = gas.get(ga);
    if (pair) {
      gas.set(ga, { ...pair, count: pair.count + 1 });
    } else {
      reshaped = true;
      gas.set(ga, { count: 1, main: t.dpt_main ?? null, sub: t.dpt_sub ?? null });
    }
  }
  for (let i = droppedFrom; i < edge.prev.length; i++) {
    const t = edge.prev[i];
    const pa = t.source_address;
    const ga = t.target_address;
    if (!pa || !ga) continue;
    const gas = writable(pa);
    const pair = gas.get(ga);
    if (!pair) return null;
    if (pair.count > 1) {
      gas.set(ga, { ...pair, count: pair.count - 1 });
      continue;
    }
    reshaped = true;
    gas.delete(ga);
    if (gas.size === 0) bySource.delete(pa);
  }
  return { bySource, shape: reshaped ? {} : before.shape };
}

function observedPairsOf(telegrams: readonly AssociationTelegram[]): ObservedPairs {
  return observedPairs.get(telegrams)
    ?? observedPairs.set(
      telegrams,
      pairsFromPredecessor(telegrams) ?? { bySource: scanPairs(telegrams), shape: {} },
    );
}

/** The maps last built per set of pairs, each for one list of known addresses. */
interface BuiltAssociations {
  deviceToGas?: { targets: FilterOption[]; map: Map<string, FilterOption[]> };
  gaToDevices?: { sources: FilterOption[]; map: Map<string, FilterOption[]> };
}
const builtAssociations = new WeakMap<object, BuiltAssociations>();

function builtFor(shape: object): BuiltAssociations {
  let built = builtAssociations.get(shape);
  if (!built) {
    built = {};
    builtAssociations.set(shape, built);
  }
  return built;
}

const byLeafAddress = (a: FilterOption, b: FilterOption) => compareKnxAddress(a.address ?? '', b.address ?? '');

/**
 * Device PA → GAs observed as `target_address` on telegrams from that source.
 * Buffer links get `observed: true` (dimmed frame; distinct from ETS `sending`).
 * The result is shared between callers and must not be modified.
 */
export function buildDeviceToGasMapFromTelegrams(
  telegrams: readonly AssociationTelegram[],
  targets: FilterOption[],
): Map<string, FilterOption[]> {
  const { bySource, shape } = observedPairsOf(telegrams);
  const built = builtFor(shape);
  if (built.deviceToGas?.targets === targets) return built.deviceToGas.map;

  const targetByAddr = new Map(targets.filter(t => t.address).map(t => [t.address!, t]));
  const out = new Map<string, FilterOption[]>();
  for (const [pa, gas] of bySource) {
    const leaves: FilterOption[] = [];
    for (const [ga, pair] of gas) {
      const known = targetByAddr.get(ga);
      leaves.push({
        ...gaLeaf(ga, known?.name || '', known?.main ?? pair.main, known?.sub ?? pair.sub),
        observed: true,
      });
    }
    out.set(pa, leaves.sort(byLeafAddress));
  }
  built.deviceToGas = { targets, map: out };
  return out;
}

/**
 * GA → devices observed as `source_address` on telegrams to that target.
 * Buffer links get `observed: true` on the PA leaf.
 * The result is shared between callers and must not be modified.
 */
export function buildGaToDevicesMapFromTelegrams(
  telegrams: readonly AssociationTelegram[],
  sources: FilterOption[],
): Map<string, FilterOption[]> {
  const { bySource, shape } = observedPairsOf(telegrams);
  const built = builtFor(shape);
  if (built.gaToDevices?.sources === sources) return built.gaToDevices.map;

  const sourceByAddr = new Map(sources.filter(s => s.address).map(s => [s.address!, s]));
  const out = new Map<string, FilterOption[]>();
  for (const [pa, gas] of bySource) {
    const known = sourceByAddr.get(pa);
    for (const ga of gas.keys()) {
      const leaf: FilterOption = { ...deviceLeaf(pa, known?.name || ''), observed: true };
      const devices = out.get(ga);
      if (devices) devices.push(leaf);
      else out.set(ga, [leaf]);
    }
  }
  for (const devices of out.values()) devices.sort(byLeafAddress);
  built.gaToDevices = { sources, map: out };
  return out;
}

/**
 * Union association maps by key; leave addresses dedupe. OR `sending` /
 * `observed` independently and fill missing name/DPT from the other side.
 */
export function mergeAssociationLeafMaps(
  primary: Map<string, FilterOption[]>,
  secondary: Map<string, FilterOption[]>,
): Map<string, FilterOption[]> {
  if (secondary.size === 0) return primary;
  if (primary.size === 0) return secondary;
  const out = new Map(primary);
  for (const [key, leaves] of secondary) {
    const existing = out.get(key);
    if (!existing || existing.length === 0) {
      out.set(key, leaves);
      continue;
    }
    const byAddr = new Map(
      existing.filter(l => l.address).map(l => [l.address!, l] as const),
    );
    for (const leaf of leaves) {
      if (!leaf.address) continue;
      const prev = byAddr.get(leaf.address);
      if (!prev) {
        byAddr.set(leaf.address, leaf);
        continue;
      }
      byAddr.set(leaf.address, {
        ...prev,
        ...(!prev.name && leaf.name ? { name: leaf.name } : {}),
        ...(prev.main == null && leaf.main != null ? { main: leaf.main } : {}),
        ...(prev.sub == null && leaf.sub != null ? { sub: leaf.sub } : {}),
        ...(leaf.sending || prev.sending ? { sending: true } : {}),
        ...(leaf.observed || prev.observed ? { observed: true } : {}),
      });
    }
    out.set(
      key,
      [...byAddr.values()].sort((a, b) => compareKnxAddress(a.address ?? '', b.address ?? '')),
    );
  }
  return out;
}

/**
 * Focus PA/GA limits from applied filter selections. When only one side is
 * selected, expand the other via KO association so Focus shows the related
 * network — never the whole project for an empty category.
 */
export function relatedFocusAddresses(
  sources: readonly string[],
  targets: readonly string[],
  maps?: {
    deviceToGas?: Map<string, readonly FilterOption[]>;
    gaToDevices?: Map<string, readonly FilterOption[]>;
  },
): { sources: string[]; targets: string[] } {
  const src = [...new Set(sources)];
  const tgt = [...new Set(targets)];
  if (src.length > 0 && tgt.length === 0 && maps?.deviceToGas) {
    const gas = new Set<string>();
    for (const pa of src) {
      for (const leaf of maps.deviceToGas.get(pa) ?? []) {
        if (leaf.address) gas.add(leaf.address);
      }
    }
    return { sources: src, targets: [...gas] };
  }
  if (tgt.length > 0 && src.length === 0 && maps?.gaToDevices) {
    const pas = new Set<string>();
    for (const ga of tgt) {
      for (const leaf of maps.gaToDevices.get(ga) ?? []) {
        if (leaf.address) pas.add(leaf.address);
      }
    }
    return { sources: [...pas], targets: tgt };
  }
  return { sources: src, targets: tgt };
}

function associationBranchFromLeaf(
  leaf: FilterOption,
  linked: FilterOption[],
  idPrefix: string,
): NestedFilterNode {
  const addr = leaf.address!;
  // assoc-dev → device PA branch; assoc-ga → GA branch.
  const asDeviceBranch = idPrefix.includes('dev');
  const observed = !!(leaf.observed || linked.some(l => l.observed));
  const branchRole = asDeviceBranch ? 'source' as const : 'target' as const;
  return {
    id: `${idPrefix}:${addr}`,
    label: addr,
    sublabel: leaf.name || undefined,
    leaves: linked,
    branchOption: leaf,
    branchRole,
    ...(observed
      ? { observed: true, observedRole: branchRole }
      : {}),
  };
}

/**
 * Replace each leaf with an association branch (same address/name presentation)
 * whose leaves come from `resolveLinked`. Leaves without links are dropped;
 * empty branches are pruned.
 */
export function liftLeavesToAssociationBranches(
  nodes: NestedFilterNode[],
  resolveLinked: (leaf: FilterOption) => FilterOption[] | undefined,
  idPrefix = 'assoc',
): NestedFilterNode[] {
  const prune = (n: NestedFilterNode): NestedFilterNode | null => {
    const childNodes = (n.children ?? [])
      .map(prune)
      .filter((c): c is NestedFilterNode => c != null);
    const assocBranches = (n.leaves ?? [])
      .flatMap(leaf => {
        if (!leaf.address) return [];
        const linked = resolveLinked(leaf);
        if (!linked || linked.length === 0) return [];
        return [associationBranchFromLeaf(leaf, linked, idPrefix)];
      })
      .sort((a, b) => compareKnxAddress(a.label, b.label));
    const children = [...childNodes, ...assocBranches];
    if (children.length === 0) return null;
    return {
      ...n,
      children,
      leaves: undefined,
    };
  };
  return nodes.map(prune).filter((n): n is NestedFilterNode => n != null);
}

/** Flat association branches from a leaf list (Groups / Devices flat views). */
export function buildFlatAssociationBranches(
  entries: FilterOption[],
  resolveLinked: (leaf: FilterOption) => FilterOption[] | undefined,
  idPrefix = 'assoc',
): NestedFilterNode[] {
  return entries
    .filter(e => !!e.address)
    .flatMap(leaf => {
      const linked = resolveLinked(leaf);
      if (!linked || linked.length === 0) return [];
      return [associationBranchFromLeaf(leaf, linked, idPrefix)];
    })
    .sort((a, b) => compareKnxAddress(a.label, b.label));
}

/**
 * Same l1 → l2 grouping as KnxAddressTree, but each address becomes an
 * association branch with linked leaves underneath.
 */
export function buildAddressGroupAssociationTree(
  entries: FilterOption[],
  groupNames: Record<string, string>,
  separator: '/' | '.',
  resolveLinked: (leaf: FilterOption) => FilterOption[] | undefined,
  idPrefix = 'assoc',
): NestedFilterNode[] {
  const map = new Map<string, Map<string, FilterOption[]>>();
  for (const entry of entries) {
    if (!entry.address) continue;
    const parts = entry.address.split(separator);
    const l1 = parts[0]!;
    const l2 = parts.length >= 2 ? `${parts[0]}${separator}${parts[1]}` : l1;
    if (!map.has(l1)) map.set(l1, new Map());
    const l1map = map.get(l1)!;
    if (!l1map.has(l2)) l1map.set(l2, []);
    l1map.get(l2)!.push(entry);
  }

  const roots: NestedFilterNode[] = [];
  for (const [l1Key, l2map] of map) {
    const l1Name = groupNames[l1Key] || undefined;
    const singleGroup = l2map.size === 1 && [...l2map.keys()][0] === l1Key;
    if (singleGroup) {
      const branches = buildFlatAssociationBranches([...l2map.values()][0]!, resolveLinked, idPrefix);
      if (branches.length === 0) continue;
      roots.push({
        id: `grp:${l1Key}`,
        label: l1Key,
        sublabel: l1Name,
        children: branches,
      });
      continue;
    }
    const l2Nodes: NestedFilterNode[] = [];
    for (const [l2Key, leafEntries] of l2map) {
      const branches = buildFlatAssociationBranches(leafEntries, resolveLinked, idPrefix);
      if (branches.length === 0) continue;
      const l2Name = groupNames[l2Key] || undefined;
      l2Nodes.push({
        id: `grp:${l2Key}`,
        label: l2Key,
        sublabel: l2Name,
        children: branches,
      });
    }
    if (l2Nodes.length === 0) continue;
    roots.push({
      id: `grp:${l1Key}`,
      label: l1Key,
      sublabel: l1Name,
      children: l2Nodes,
    });
  }
  return roots;
}

/**
 * All leaf addresses under a nested node (including descendants).
 * Dedupes by address so branch badges / tri-state stay correct when the same
 * GA appears under multiple devices in the Devices target tree.
 */
export function collectLeafAddresses(node: NestedFilterNode): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  const walk = (n: NestedFilterNode) => {
    for (const leaf of n.leaves ?? []) {
      const addr = leaf.address;
      if (!addr || seen.has(addr)) continue;
      seen.add(addr);
      out.push(addr);
    }
    for (const child of n.children ?? []) walk(child);
  };
  walk(node);
  return out;
}
