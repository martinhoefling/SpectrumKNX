/**
 * Per-chart series grouping into labeled sections (#349 follow-up).
 * Source: PA + name (from project KO links and/or telegrams).
 * Line: ancestor path of the source. Location and trades: direct parent only.
 * Hierarchy: GA main/middle path; function: function name (not type / path).
 */
import type { BuildingData } from '../components/BuildingOverlay';
import type { FilterOption } from '../types/filters';
import type { ChartBucket, ChartSeries } from '../hooks/useChartData';
import { compareKnxAddress } from './knxAddress';
import {
  buildFunctionTree,
  buildGaToDevicesMap,
  buildGaToDevicesMapFromTelegrams,
  buildLocationTree,
  buildTradeTree,
  mergeAssociationLeafMaps,
  type NestedFilterNode,
} from './filterProjectTrees';

export type ChartGroupBy =
  | 'none'
  | 'source'
  | 'line'
  | 'location'
  | 'trades'
  | 'hierarchy'
  | 'function';

export const CHART_GROUP_OPTIONS: { value: ChartGroupBy; label: string }[] = [
  { value: 'none', label: 'No grouping' },
  { value: 'source', label: 'Source' },
  { value: 'line', label: 'Line' },
  { value: 'location', label: 'Location' },
  { value: 'trades', label: 'Trade' },
  { value: 'hierarchy', label: 'Hierarchy' },
  { value: 'function', label: 'Function' },
];

export interface ChartSection {
  key: string;
  label: string;
  series: ChartSeries[];
}

export interface SectionRef {
  key: string;
  label: string;
}

/** Section key when a GA (or its source) has no resolvable group parent. */
export const UNKNOWN_SECTION_KEY = '__unknown__';
/** Placeholder attribute for most group modes (italic in the UI). */
export const UNKNOWN_SECTION_LABEL = 'unknown';
/** Placeholder attribute when grouping by function and the GA has none. */
export const NONE_FUNCTION_SECTION_LABEL = 'none';
const UNKNOWN: SectionRef = { key: UNKNOWN_SECTION_KEY, label: UNKNOWN_SECTION_LABEL };
const NONE_FUNCTION: SectionRef = { key: UNKNOWN_SECTION_KEY, label: NONE_FUNCTION_SECTION_LABEL };

/** Minimal telegram fields for source derivation. */
export interface GroupingTelegram {
  source_address?: string;
  target_address?: string;
}

export interface ChartGroupIndex {
  /** GA → preferred source PA (project sending KO, else any linked, else telegram majority). */
  gaToSource: Map<string, string>;
  sourceName: Map<string, string>;
  /** PA → Lines path (area / line). */
  lineParent: Map<string, SectionRef>;
  /** PA → direct parent space (not the path from the root). */
  locationParent: Map<string, SectionRef>;
  /** PA → direct parent trade. */
  tradeParent: Map<string, SectionRef>;
  /** GA → Hierarchy path (main / middle). */
  hierarchyParent: Map<string, SectionRef>;
  /** GA → function name (direct function node). */
  functionParent: Map<string, SectionRef>;
}

/** Index the none-paths never read. Shared so a closed grouping does not allocate. */
export const EMPTY_CHART_GROUP_INDEX: ChartGroupIndex = {
  gaToSource: new Map(),
  sourceName: new Map(),
  lineParent: new Map(),
  locationParent: new Map(),
  tradeParent: new Map(),
  hierarchyParent: new Map(),
  functionParent: new Map(),
};

/** Header or any per-chart choice other than "No grouping". */
export function anyChartGrouping(
  header: ChartGroupBy,
  perChart: Record<string, ChartGroupBy>,
): boolean {
  if (header !== 'none') return true;
  for (const value of Object.values(perChart)) {
    if (value !== 'none') return true;
  }
  return false;
}

/** Separator between branch labels in a section attribute (`Area / Line`). */
export const SECTION_PATH_SEP = ' / ';
const PATH_SEP = SECTION_PATH_SEP;

function joinPathLabels(labels: string[]): string {
  const out: string[] = [];
  for (const label of labels) {
    if (!label) continue;
    if (out[out.length - 1] === label) continue;
    out.push(label);
  }
  return out.join(PATH_SEP);
}

/** Direct parent only (node that holds the leaf). First parent wins. */
export function leafDirectParents(roots: NestedFilterNode[]): Map<string, SectionRef> {
  const out = new Map<string, SectionRef>();
  const walk = (node: NestedFilterNode) => {
    for (const leaf of node.leaves ?? []) {
      if (!leaf.address || out.has(leaf.address)) continue;
      out.set(leaf.address, {
        key: node.id,
        label: node.label || node.id,
      });
    }
    for (const child of node.children ?? []) walk(child);
  };
  for (const root of roots) walk(root);
  return out;
}

/** PA `1.2.3` → Lines path `Area / Line` (all prefixes up to area.line). */
export function paLineParent(pa: string, names: Record<string, string>): SectionRef {
  const parts = pa.split('.');
  if (parts.length === 0 || !parts[0]) {
    return { key: pa, label: names[pa] || pa };
  }
  const area = parts[0];
  const areaLabel = names[area] || area;
  if (parts.length < 2) {
    return { key: area, label: areaLabel };
  }
  const line = `${parts[0]}.${parts[1]}`;
  return {
    key: line,
    label: joinPathLabels([areaLabel, names[line] || line]),
  };
}

/** GA `0/1/2` → Hierarchy path `Main / Middle` (all prefixes up to main/middle). */
export function gaHierarchyParent(ga: string, names: Record<string, string>): SectionRef {
  const parts = ga.split('/');
  if (parts.length === 0 || parts[0] === '') {
    return { key: ga, label: names[ga] || ga };
  }
  const main = parts[0];
  const mainLabel = names[main] || main;
  if (parts.length < 2) {
    return { key: main, label: mainLabel };
  }
  const mid = `${parts[0]}/${parts[1]}`;
  return {
    key: mid,
    label: joinPathLabels([mainLabel, names[mid] || mid]),
  };
}

/** Most frequent source PA per target GA in buffer order (ties → first seen). */
export function majoritySourceByGa(telegrams: readonly GroupingTelegram[]): Map<string, string> {
  const counts = new Map<string, Map<string, number>>();
  const first = new Map<string, string>();
  for (const t of telegrams) {
    const ga = t.target_address;
    const src = t.source_address;
    if (!ga || !src) continue;
    let bySrc = counts.get(ga);
    if (!bySrc) {
      bySrc = new Map();
      counts.set(ga, bySrc);
      first.set(ga, src);
    }
    bySrc.set(src, (bySrc.get(src) ?? 0) + 1);
  }
  const out = new Map<string, string>();
  for (const [ga, bySrc] of counts) {
    let best = first.get(ga)!;
    let bestN = -1;
    for (const [src, n] of bySrc) {
      if (n > bestN) {
        best = src;
        bestN = n;
      }
    }
    out.set(ga, best);
  }
  return out;
}

function pickProjectSource(devices: FilterOption[] | undefined): string | null {
  if (!devices || devices.length === 0) return null;
  const sending = devices.find(d => d.sending && d.address);
  if (sending?.address) return sending.address;
  return devices.find(d => d.address)?.address ?? null;
}

/**
 * Build lookup tables from project building data, filter option names, and
 * telegrams (source fallback + observed associations).
 */
export function buildChartGroupIndex(
  building: BuildingData | null | undefined,
  sources: readonly FilterOption[],
  targets: readonly FilterOption[],
  paLineNames: Record<string, string>,
  gaGroupNames: Record<string, string>,
  telegrams: readonly GroupingTelegram[],
): ChartGroupIndex {
  const sourceName = new Map<string, string>();
  for (const s of sources) {
    if (s.address) sourceName.set(s.address, s.name || s.address);
  }

  const projectGaDevices = building
    ? buildGaToDevicesMap(building, [...sources])
    : new Map<string, FilterOption[]>();
  const telegramGaDevices = buildGaToDevicesMapFromTelegrams(telegrams, [...sources]);
  const gaDevices = mergeAssociationLeafMaps(projectGaDevices, telegramGaDevices);
  const telegramMajority = majoritySourceByGa(telegrams);

  const gaToSource = new Map<string, string>();
  const allGas = new Set<string>([
    ...gaDevices.keys(),
    ...telegramMajority.keys(),
    ...targets.map(t => t.address).filter((a): a is string => !!a),
  ]);
  for (const ga of allGas) {
    const fromProject = pickProjectSource(gaDevices.get(ga));
    const src = fromProject ?? telegramMajority.get(ga) ?? null;
    if (src) gaToSource.set(ga, src);
  }

  // Ensure every telegram-known source has a display name.
  for (const src of gaToSource.values()) {
    if (!sourceName.has(src)) sourceName.set(src, src);
  }

  const lineParent = new Map<string, SectionRef>();
  for (const pa of sourceName.keys()) {
    lineParent.set(pa, paLineParent(pa, paLineNames));
  }
  for (const pa of gaToSource.values()) {
    if (!lineParent.has(pa)) lineParent.set(pa, paLineParent(pa, paLineNames));
  }

  const locationParent = building
    ? leafDirectParents(buildLocationTree(building))
    : new Map<string, SectionRef>();
  // Trades: direct parent trade only (not the full path).
  const tradeParent = building
    ? leafDirectParents(buildTradeTree(building, [...sources]))
    : new Map<string, SectionRef>();
  // Function: function name (node label), not type / not space path.
  const functionParent = building
    ? leafDirectParents(buildFunctionTree(building, [...targets]))
    : new Map<string, SectionRef>();

  const hierarchyParent = new Map<string, SectionRef>();
  for (const ga of allGas) {
    hierarchyParent.set(ga, gaHierarchyParent(ga, gaGroupNames));
  }

  return {
    gaToSource,
    sourceName,
    lineParent,
    locationParent,
    tradeParent,
    hierarchyParent,
    functionParent,
  };
}

export function sectionForGa(
  ga: string,
  groupBy: ChartGroupBy,
  index: ChartGroupIndex,
): SectionRef {
  if (groupBy === 'none') return { key: '__all__', label: '' };

  if (groupBy === 'hierarchy') {
    return index.hierarchyParent.get(ga) ?? gaHierarchyParent(ga, {});
  }
  if (groupBy === 'function') {
    return index.functionParent.get(ga) ?? NONE_FUNCTION;
  }

  const source = index.gaToSource.get(ga);
  if (!source) return UNKNOWN;

  if (groupBy === 'source') {
    const name = index.sourceName.get(source) || '';
    return {
      key: source,
      label: name && name !== source ? `${source} ${name}` : source,
    };
  }
  if (groupBy === 'line') {
    return index.lineParent.get(source) ?? paLineParent(source, {});
  }
  if (groupBy === 'location') {
    return index.locationParent.get(source) ?? UNKNOWN;
  }
  if (groupBy === 'trades') {
    return index.tradeParent.get(source) ?? UNKNOWN;
  }
  return UNKNOWN;
}

const sectionLabelCollator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Source, line, and hierarchy keys are KNX addresses (`1.2.3` or `1/2`). */
function isKnxSectionKey(key: string): boolean {
  return /^\d+(?:[./]\d+)*$/.test(key);
}

/** Address order for KNX keys, name order otherwise. Placeholder sections last. */
export function compareChartSections(a: SectionRef, b: SectionRef): number {
  const aUnknown = a.key === UNKNOWN_SECTION_KEY;
  const bUnknown = b.key === UNKNOWN_SECTION_KEY;
  if (aUnknown !== bUnknown) return aUnknown ? 1 : -1;
  if (isKnxSectionKey(a.key) && isKnxSectionKey(b.key)) {
    const byAddr = compareKnxAddress(a.key, b.key);
    if (byAddr !== 0) return byAddr;
  }
  const byLabel = sectionLabelCollator.compare(a.label, b.label);
  if (byLabel !== 0) return byLabel;
  return sectionLabelCollator.compare(a.key, b.key);
}

function byGa(a: ChartSeries, b: ChartSeries): number {
  return compareKnxAddress(a.address, b.address);
}

/** Reorder series into contiguous sections. GAs inside a section are in GA order. */
export function groupSeriesIntoSections(
  series: readonly ChartSeries[],
  groupBy: ChartGroupBy,
  index: ChartGroupIndex,
): ChartSection[] {
  if (groupBy === 'none' || series.length === 0) {
    return [{ key: '__all__', label: '', series: [...series].sort(byGa) }];
  }

  const order: string[] = [];
  const buckets = new Map<string, ChartSection>();
  for (const s of series) {
    const ref = sectionForGa(s.address, groupBy, index);
    let sec = buckets.get(ref.key);
    if (!sec) {
      sec = { key: ref.key, label: ref.label, series: [] };
      buckets.set(ref.key, sec);
      order.push(ref.key);
    }
    sec.series.push(s);
  }
  for (const sec of buckets.values()) sec.series.sort(byGa);
  return order.map(k => buckets.get(k)!).sort(compareChartSections);
}

/** Flat series list in section order (for uPlot data alignment). */
export function flattenSectionSeries(sections: ChartSection[]): ChartSeries[] {
  return sections.flatMap(s => s.series);
}

/** Series index (0-based in flattened list) where a new section starts after the first. */
export function sectionBoundaryIndices(sections: ChartSection[]): number[] {
  const out: number[] = [];
  let i = 0;
  for (let s = 0; s < sections.length; s++) {
    if (s > 0 && sections[s].series.length > 0) out.push(i);
    i += sections[s].series.length;
  }
  return out;
}

/** Parent layout section: one attribute bucket holding metric charts. */
export interface OuterChartSection<T extends { bucket: ChartBucket; key: string }> {
  key: string;
  label: string;
  items: T[];
}

/**
 * Split display charts into parent sections by GA attribute (header grouping).
 * Each metric chart is filtered to the series that belong to that section; a
 * chart whose series span several attributes appears in each of them.
 */
export function partitionChartsByOuterGroup<T extends { bucket: ChartBucket; key: string }>(
  items: readonly T[],
  groupBy: ChartGroupBy,
  index: ChartGroupIndex,
): OuterChartSection<T>[] {
  if (groupBy === 'none' || items.length === 0) {
    return [{ key: '__all__', label: '', items: [...items] }];
  }

  const order: string[] = [];
  const sections = new Map<string, OuterChartSection<T>>();

  for (const item of items) {
    const seriesBySec = new Map<string, ChartSeries[]>();
    for (const s of item.bucket.series) {
      const ref = sectionForGa(s.address, groupBy, index);
      let list = seriesBySec.get(ref.key);
      if (!list) {
        list = [];
        seriesBySec.set(ref.key, list);
        if (!sections.has(ref.key)) {
          sections.set(ref.key, { key: ref.key, label: ref.label, items: [] });
          order.push(ref.key);
        }
      }
      list.push(s);
    }
    for (const [secKey, series] of seriesBySec) {
      if (series.length === 0) continue;
      sections.get(secKey)!.items.push({
        ...item,
        key: `${secKey}::${item.key}`,
        bucket: { ...item.bucket, series },
      });
    }
  }

  return order.map(k => sections.get(k)!).filter(s => s.items.length > 0).sort(compareChartSections);
}
