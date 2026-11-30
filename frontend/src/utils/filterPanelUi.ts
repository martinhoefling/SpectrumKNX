/**
 * Filter side-panel UI that is not part of the filter selection itself:
 * per-category search/Compact/Verdichten, which sections are open,
 * and which tree / flat view is selected under Source and Target.
 */
import { getPref, setPref } from './prefs';

const PREF = 'filterPanelUi';

/** Sentinel under a tree id: category was closed → every level starts collapsed. */
export const TREE_ALL_COLLAPSED = '__all_collapsed';

export function treeAllCollapsedKey(treeId: string): string {
  return `${treeId}:${TREE_ALL_COLLAPSED}`;
}

/** Source views — Flat is the leaf list (not a separate chrome button). */
export type SourceTreeView = 'line' | 'location' | 'trades' | 'flat' | 'target-of';
/** Target views — Flat is the leaf list. Legacy `devices` maps to Destination of. */
export type TargetTreeView = 'groups' | 'functions' | 'flat' | 'destination-of';
/** Target-style subviews under Source → Association (no Devices / nested Association). */
export type SourceTargetOfSubView = 'flat' | 'groups' | 'functions';
/** Source-style subviews under Target → Destination of (no Target of). */
export type TargetDestinationOfSubView = 'flat' | 'line' | 'location' | 'trades';

/** Categories that own a search / Compact / Verdichten bar. */
export type FilterChromeCategory = 'source' | 'target' | 'dpt';
export const FILTER_CHROME_CATEGORIES: readonly FilterChromeCategory[] = [
  'source', 'target', 'dpt',
];

/** Autarkic chrome for one filter category (flat list is a Source/Target view). */
export interface CategoryFilterChrome {
  /**
   * Compact (Focus-panel parity): only marked leaves (and their branches).
   * Sticky — unchecking does not drop a leaf from the view while the mode is on.
   */
  checkedOnly: boolean;
  /** Hide leaves whose badge y (buffer hits) is 0 — ignores checkboxes / filtered x. */
  verdichten: boolean;
  search: string;
}

export function emptyCategoryChrome(): CategoryFilterChrome {
  return { checkedOnly: false, verdichten: false, search: '' };
}

export type CategoryChromeMap = Record<FilterChromeCategory, CategoryFilterChrome>;

export function emptyCategoryChromeMap(): CategoryChromeMap {
  return {
    source: emptyCategoryChrome(),
    target: emptyCategoryChrome(),
    dpt: emptyCategoryChrome(),
  };
}

export interface FilterPanelUi {
  /** Per-category list chrome (search / Compact / Verdichten). */
  categories: CategoryChromeMap;
  sections: Record<string, boolean>;
  /** Node ids such as `source-line:1.2` or `dpt:1`. */
  trees: Record<string, boolean>;
  /** Alternate tree / flat under Source. */
  sourceView: SourceTreeView;
  /** Alternate tree / flat under Target. */
  targetView: TargetTreeView;
  /** Subview inside Source → Target of. */
  sourceTargetOfSubView: SourceTargetOfSubView;
  /** Subview inside Target → Destination of. */
  targetDestinationOfSubView: TargetDestinationOfSubView;
}

const EMPTY = (): FilterPanelUi => ({
  categories: emptyCategoryChromeMap(),
  sections: {},
  trees: {},
  sourceView: 'flat',
  targetView: 'flat',
  sourceTargetOfSubView: 'flat',
  targetDestinationOfSubView: 'flat',
});

function asSourceView(value: unknown): SourceTreeView {
  if (value === 'location' || value === 'trades' || value === 'flat' || value === 'target-of' || value === 'compact') {
    // Legacy mistaken 'compact' view id → flat list view.
    return value === 'compact' ? 'flat' : value;
  }
  return 'line';
}

function asTargetView(value: unknown): TargetTreeView {
  // Former Target Devices view is replaced by Destination of.
  if (value === 'devices' || value === 'destination-of') return 'destination-of';
  if (value === 'functions' || value === 'flat' || value === 'compact') {
    return value === 'compact' ? 'flat' : value;
  }
  return 'groups';
}

function asSourceTargetOfSubView(value: unknown): SourceTargetOfSubView {
  // Former Association Devices subview → Groups (flat).
  if (value === 'devices' || value === 'flat') return 'flat';
  if (value === 'groups' || value === 'functions') return value;
  return 'flat';
}

function asTargetDestinationOfSubView(value: unknown): TargetDestinationOfSubView {
  if (value === 'line' || value === 'location' || value === 'trades' || value === 'flat') return value;
  return 'flat';
}

function boolRecord(value: unknown): Record<string, boolean> {
  if (!value || typeof value !== 'object') return {};
  const out: Record<string, boolean> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (typeof entry === 'boolean') out[key] = entry;
  }
  return out;
}

function asCategoryChrome(value: unknown): CategoryFilterChrome {
  const base = emptyCategoryChrome();
  if (!value || typeof value !== 'object') return base;
  const v = value as Partial<CategoryFilterChrome>;
  return {
    checkedOnly: typeof v.checkedOnly === 'boolean' ? v.checkedOnly : base.checkedOnly,
    verdichten: typeof v.verdichten === 'boolean' ? v.verdichten : base.verdichten,
    search: typeof v.search === 'string' ? v.search : base.search,
  };
}

function categoryHadFlat(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  return (raw as { compact?: boolean }).compact === true;
}

/** Prefer `categories`; migrate legacy top-level fields into every category. */
function readCategories(parsed: Record<string, unknown>): CategoryChromeMap {
  const raw = parsed.categories;
  if (raw && typeof raw === 'object') {
    const map = emptyCategoryChromeMap();
    for (const id of FILTER_CHROME_CATEGORIES) {
      map[id] = asCategoryChrome((raw as Record<string, unknown>)[id]);
    }
    return map;
  }
  const legacy = {
    checkedOnly: typeof parsed.checkedOnly === 'boolean' ? parsed.checkedOnly : false,
    verdichten: typeof parsed.verdichten === 'boolean' ? parsed.verdichten : false,
    search: typeof parsed.search === 'string' ? parsed.search : '',
  };
  return {
    source: { ...legacy },
    target: { ...legacy },
    dpt: { ...legacy },
  };
}

export function readFilterPanelUi(): FilterPanelUi {
  const raw = getPref(PREF);
  if (!raw) return EMPTY();
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const categories = readCategories(parsed);
    let sourceView = asSourceView(parsed.sourceView);
    let targetView = asTargetView(parsed.targetView);
    // Legacy flat-list chrome button → Flat view tab.
    const catRaw = parsed.categories;
    if (sourceView !== 'flat') {
      if (parsed.compact === true
        || (catRaw && typeof catRaw === 'object' && categoryHadFlat((catRaw as Record<string, unknown>).source))) {
        sourceView = 'flat';
      }
    }
    if (targetView !== 'flat') {
      if (parsed.compact === true
        || (catRaw && typeof catRaw === 'object' && categoryHadFlat((catRaw as Record<string, unknown>).target))) {
        targetView = 'flat';
      }
    }
    return {
      categories,
      sections: boolRecord(parsed.sections),
      trees: boolRecord(parsed.trees),
      sourceView,
      targetView,
      sourceTargetOfSubView: asSourceTargetOfSubView(parsed.sourceTargetOfSubView),
      targetDestinationOfSubView: asTargetDestinationOfSubView(parsed.targetDestinationOfSubView),
    };
  } catch {
    return EMPTY();
  }
}

export function writeFilterPanelUi(next: FilterPanelUi) {
  setPref(PREF, JSON.stringify(next));
}

/** Category section ids in the filter panel. */
export const FILTER_SECTION_IDS = ['delta', 'source', 'target', 'type', 'dpt'] as const;

/** Exclusive accordion categories (Time-Delta collapses independently, filter-set style). */
export const COLLAPSIBLE_FILTER_SECTION_IDS = ['source', 'target', 'type', 'dpt'] as const;
export type CollapsibleFilterSectionId = (typeof COLLAPSIBLE_FILTER_SECTION_IDS)[number];

/** Prefer the first open collapsible section; first-run prefs → source. */
export function resolveExclusiveOpenSection(
  sections: Record<string, boolean>,
): CollapsibleFilterSectionId | null {
  const opens = COLLAPSIBLE_FILTER_SECTION_IDS.filter(id => sections[id] === true);
  if (opens.length >= 1) return opens[0]!;
  const anyKey = COLLAPSIBLE_FILTER_SECTION_IDS.some(id => id in sections);
  if (!anyKey) return 'source';
  return null;
}

export function exclusiveSectionsMap(
  openId: CollapsibleFilterSectionId | null,
): Record<string, boolean> {
  const sections: Record<string, boolean> = {};
  for (const id of COLLAPSIBLE_FILTER_SECTION_IDS) sections[id] = id === openId;
  return sections;
}

/** Tree persist prefixes under those categories. */
export const FILTER_TREE_IDS = [
  'source-line', 'source-location', 'source-trades',
  'source-target-of-groups', 'source-target-of-hierarchy', 'source-target-of-functions',
  'target-groups', 'target-functions',
  'target-destination-of-devices', 'target-destination-of-line',
  'target-destination-of-location', 'target-destination-of-trades',
  'dpt',
] as const;

export function patchFilterPanelUi(patch: {
  category?: { id: FilterChromeCategory; patch: Partial<CategoryFilterChrome> };
  /** Replace every category chrome (e.g. master Ctrl+clear). */
  categories?: CategoryChromeMap;
  section?: { id: string; open: boolean };
  /** Batch section open/closed (e.g. master Ctrl+clear collapses every category). */
  sections?: Record<string, boolean>;
  tree?: { id: string; open: boolean };
  /** Batch expand/collapse updates (e.g. collapsing a parent closes its children). */
  trees?: Record<string, boolean>;
  /**
   * When a category section closes, collapse every stored node under these
   * tree ids (`source-line` / `source-location` / `target-groups` / …) so
   * reopening does not restore nested branches that were open before.
   */
  collapseTreePrefix?: string | string[];
  sourceView?: SourceTreeView;
  targetView?: TargetTreeView;
  sourceTargetOfSubView?: SourceTargetOfSubView;
  targetDestinationOfSubView?: TargetDestinationOfSubView;
}) {
  const current = readFilterPanelUi();
  let trees = current.trees;
  if (patch.trees) trees = { ...trees, ...patch.trees };
  if (patch.tree) trees = { ...trees, [patch.tree.id]: patch.tree.open };
  if (patch.collapseTreePrefix) {
    const prefixes = (Array.isArray(patch.collapseTreePrefix)
      ? patch.collapseTreePrefix
      : [patch.collapseTreePrefix]
    ).map(p => `${p}:`);
    const nextTrees: Record<string, boolean> = {};
    for (const [key, open] of Object.entries(trees)) {
      nextTrees[key] = prefixes.some(prefix => key.startsWith(prefix)) ? false : open;
    }
    for (const id of Array.isArray(patch.collapseTreePrefix)
      ? patch.collapseTreePrefix
      : [patch.collapseTreePrefix]) {
      nextTrees[treeAllCollapsedKey(id)] = true;
    }
    trees = nextTrees;
  }
  let sections = current.sections;
  if (patch.sections) sections = { ...sections, ...patch.sections };
  if (patch.section) sections = { ...sections, [patch.section.id]: patch.section.open };

  let categories = current.categories;
  if (patch.categories) categories = patch.categories;
  if (patch.category) {
    const { id, patch: catPatch } = patch.category;
    categories = {
      ...categories,
      [id]: { ...categories[id], ...catPatch },
    };
  }

  const next: FilterPanelUi = {
    categories,
    sections,
    trees,
    sourceView: patch.sourceView ?? current.sourceView,
    targetView: patch.targetView ?? current.targetView,
    sourceTargetOfSubView: patch.sourceTargetOfSubView ?? current.sourceTargetOfSubView,
    targetDestinationOfSubView: patch.targetDestinationOfSubView ?? current.targetDestinationOfSubView,
  };
  writeFilterPanelUi(next);
}
