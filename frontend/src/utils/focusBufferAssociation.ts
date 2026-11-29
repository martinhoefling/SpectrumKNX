/**
 * Focus Sources/Targets from the SP+QF-matched telegram buffer (no Δt-context
 * extras). A PA/GA is listed only when at least one of those telegrams uses it.
 *
 * Opposite side has no membership toggle → every PA/GA in that buffer.
 * Opposite side has at least one toggle (Focus, Visualize, Last Seen, Focus-Filter)
 * → counterparts in those telegrams. Own-side toggles stay listed only if they
 * still appear in the buffer.
 */
import type { FilterOption } from '../types/filters';
import { edgeMembers } from './listEdge';
import { createListMemo } from './listMemo';

export interface AssocTelegram {
  source_address?: string;
  target_address?: string;
}

export interface FocusBufferAssociation {
  sources: string[];
  targets: string[];
}

interface PairGraph {
  /** PA → GA → telegram count. */
  paToGas: Map<string, Map<string, number>>;
  gaToPas: Map<string, Map<string, number>>;
  sources: string[];
  targets: string[];
}

const graphs = createListMemo<AssocTelegram, PairGraph>();

function stepPair(
  outer: Map<string, Map<string, number>>,
  a: string,
  b: string,
  delta: number,
): boolean {
  let inner = outer.get(a);
  if (delta > 0) {
    if (!inner) {
      inner = new Map();
      outer.set(a, inner);
    }
    inner.set(b, (inner.get(b) ?? 0) + delta);
    return true;
  }
  if (!inner) return false;
  const next = (inner.get(b) ?? 0) + delta;
  if (next < 0) return false;
  if (next === 0) {
    inner.delete(b);
    if (inner.size === 0) outer.delete(a);
  } else {
    inner.set(b, next);
  }
  return true;
}

function keysOf(outer: Map<string, Map<string, number>>): string[] {
  return [...outer.keys()];
}

function applyPair(graph: PairGraph, t: AssocTelegram, delta: number): boolean {
  const pa = t.source_address;
  const ga = t.target_address;
  if (!pa || !ga) return true;
  return stepPair(graph.paToGas, pa, ga, delta) && stepPair(graph.gaToPas, ga, pa, delta);
}

function graphFromAll(telegrams: readonly AssocTelegram[]): PairGraph {
  const graph: PairGraph = {
    paToGas: new Map(),
    gaToPas: new Map(),
    sources: [],
    targets: [],
  };
  for (const t of telegrams) applyPair(graph, t, 1);
  graph.sources = keysOf(graph.paToGas);
  graph.targets = keysOf(graph.gaToPas);
  return graph;
}

function graphFromPredecessor(telegrams: readonly AssocTelegram[]): PairGraph | null {
  const before = graphs.before(telegrams);
  if (!before) return null;
  const { added, removed } = edgeMembers(telegrams, before.edge);
  const next: PairGraph = {
    paToGas: new Map(before.value.paToGas),
    gaToPas: new Map(before.value.gaToPas),
    sources: before.value.sources,
    targets: before.value.targets,
  };
  // Nested maps are shared until a PA/GA is touched; copy the inner map on write.
  const copyOnWrite = (outer: Map<string, Map<string, number>>, a: string) => {
    const inner = outer.get(a);
    if (inner) outer.set(a, new Map(inner));
  };
  const touchedPa = new Set<string>();
  const touchedGa = new Set<string>();
  const apply = (t: AssocTelegram, delta: number): boolean => {
    const pa = t.source_address;
    const ga = t.target_address;
    if (!pa || !ga) return true;
    if (!touchedPa.has(pa)) {
      copyOnWrite(next.paToGas, pa);
      touchedPa.add(pa);
    }
    if (!touchedGa.has(ga)) {
      copyOnWrite(next.gaToPas, ga);
      touchedGa.add(ga);
    }
    return applyPair(next, t, delta);
  };
  for (const t of added) if (!apply(t, 1)) return null;
  for (const t of removed) if (!apply(t, -1)) return null;
  let reshapeSources = false;
  let reshapeTargets = false;
  for (const pa of touchedPa) {
    if (!!next.paToGas.get(pa) !== before.value.paToGas.has(pa)) reshapeSources = true;
  }
  for (const ga of touchedGa) {
    if (!!next.gaToPas.get(ga) !== before.value.gaToPas.has(ga)) reshapeTargets = true;
  }
  if (reshapeSources) next.sources = keysOf(next.paToGas);
  if (reshapeTargets) next.targets = keysOf(next.gaToPas);
  return next;
}

export function bufferPairGraph(telegrams: readonly AssocTelegram[]): PairGraph {
  return graphs.get(telegrams)
    ?? graphs.set(telegrams, graphFromPredecessor(telegrams) ?? graphFromAll(telegrams));
}

export function unionActiveAddresses(
  ...lists: (readonly (string | undefined | null)[] | undefined | null)[]
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const list of lists) {
    if (!list) continue;
    for (const address of list) {
      if (!address || seen.has(address)) continue;
      seen.add(address);
      out.push(address);
    }
  }
  return out;
}

function counterparts(
  active: readonly string[],
  map: Map<string, Map<string, number>>,
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const a of active) {
    const inner = map.get(a);
    if (!inner) continue;
    for (const b of inner.keys()) {
      if (seen.has(b)) continue;
      seen.add(b);
      out.push(b);
    }
  }
  return out;
}

function pinInUniverse(
  base: readonly string[],
  extra: readonly string[],
  universe: readonly string[],
): string[] {
  if (extra.length === 0) return base as string[];
  const allowed = new Set(universe);
  const seen = new Set(base);
  const out = [...base];
  for (const address of extra) {
    if (!address || seen.has(address) || !allowed.has(address)) continue;
    seen.add(address);
    out.push(address);
  }
  return out;
}

function inUniverse(active: readonly string[], universe: readonly string[]): string[] {
  if (active.length === 0 || universe.length === 0) return [];
  const allowed = new Set(universe);
  return active.filter(address => allowed.has(address));
}

export function resolveFocusBufferAssociation(opts: {
  telegrams: readonly AssocTelegram[];
  activeSources: readonly string[];
  activeTargets: readonly string[];
}): FocusBufferAssociation {
  const graph = bufferPairGraph(opts.telegrams);
  const activeSources = inUniverse(opts.activeSources, graph.sources);
  const activeTargets = inUniverse(opts.activeTargets, graph.targets);
  const sources = pinInUniverse(
    activeTargets.length === 0 ? graph.sources : counterparts(activeTargets, graph.gaToPas),
    activeSources,
    graph.sources,
  );
  const targets = pinInUniverse(
    activeSources.length === 0 ? graph.targets : counterparts(activeSources, graph.paToGas),
    activeTargets,
    graph.targets,
  );
  return { sources, targets };
}

export function mergeFocusEntries(
  project: readonly FilterOption[],
  addresses: readonly string[],
): FilterOption[] {
  const byAddr = new Map<string, FilterOption>();
  for (const entry of project) {
    if (entry.address) byAddr.set(entry.address, entry);
  }
  return addresses.map(address => byAddr.get(address) ?? { address, name: '' });
}
