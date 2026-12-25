import { describe, it, expect, beforeEach } from 'vitest';
import {
  DEFAULT_WORKSPACE,
  WORKSPACE_STORAGE_KEY,
  saveWorkspace,
  loadWorkspace,
  MONITOR_URL_BUDGET,
  buildMonitorSearch,
  parseMonitorSearch,
  applyWorkspaceUrl,
  workspaceFromSearch,
  sameWorkspaceApartFromLayout,
  type WorkspaceState,
} from './workspaceState';
import { DEFAULT_FILTERS, createFilterSet, filterSetsFromFilters, timeDeltaFromFilters } from '../types/filters';
import { FIXED_LIST_ID, FIXED_VISU_ID, PROTECTED_LIST_ID } from './monitorViews';

const sampleWorkspace = (): WorkspaceState => {
  const filters = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3'],
    targets: ['0/1/2', '0/1/3'],
    types: ['Write'],
    directions: ['Incoming'],
    dpts: ['1.001', '9'],
    deltaBeforeMs: 500,
    deltaAfterMs: 1000,
    // Only AND round-trips now — `rel_st` is no longer written (#275).
    sourceTargetRelation: 'AND' as const,
  };
  const filterSets = filterSetsFromFilters(filters);
  return {
    tab: 'live',
    view: 'visualizer',
    activeViewId: FIXED_VISU_ID,
    filterOpen: false,
    filters,
    filterSets,
    activeFilterSetId: filterSets[0]!.id,
    timeDelta: timeDeltaFromFilters(filters),
    plot: ['0/1/2'],
    lastSeenAddresses: ['0/1/2'],
    lastSeenMode: 'pa',
  };
};

beforeEach(() => {
  localStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('workspace localStorage persistence', () => {
  it('round-trips a workspace', () => {
    const ws = sampleWorkspace();
    saveWorkspace(ws);
    expect(loadWorkspace()).toEqual(ws);
  });

  it('returns null when nothing is stored', () => {
    expect(loadWorkspace()).toBeNull();
  });

  it('returns null on malformed JSON', () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, '{broken');
    expect(loadWorkspace()).toBeNull();
  });

  it('returns null on an unknown version', () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ v: 99, tab: 'live' }));
    expect(loadWorkspace()).toBeNull();
  });

  it('sanitizes invalid fields back to defaults', () => {
    localStorage.setItem(
      WORKSPACE_STORAGE_KEY,
      JSON.stringify({
        v: 1,
        tab: 'bogus',
        view: 'bogus',
        filterOpen: 'yes',
        filters: { sources: ['1.2.3', 42], dpts: ['1.001', 'nope'], deltaBeforeMs: -5, sourceTargetRelation: 'XOR' },
        plot: 'not-an-array',
        lastSeenMode: 'xy',
      }),
    );
    const ws = loadWorkspace();
    const filters = { ...DEFAULT_FILTERS, sources: ['1.2.3'], dpts: ['1.001'] };
    const filterSets = filterSetsFromFilters(filters);
    expect(ws).toEqual({
      ...DEFAULT_WORKSPACE,
      filters,
      filterSets,
      activeFilterSetId: filterSets[0]!.id,
    });
  });
});

describe('monitor URL encoding', () => {
  it('encodes a default workspace as an empty query', () => {
    expect(buildMonitorSearch(DEFAULT_WORKSPACE)).toBe('');
  });

  it('round-trips a workspace through the URL', () => {
    // `ls` / `lsm` are legacy inputs: never written, so they do not round-trip.
    const ws = { ...sampleWorkspace(), lastSeenAddresses: [], lastSeenMode: 'ga' as const };
    const search = buildMonitorSearch(ws);
    expect(search).toContain('view=monitor');
    expect(parseMonitorSearch('?' + search)).toEqual(ws);
  });

  it('no longer writes ls / lsm', () => {
    const search = buildMonitorSearch({ ...DEFAULT_WORKSPACE, lastSeenAddresses: ['0/1/2'], lastSeenMode: 'pa' });
    expect(search).toBe('');
    const withPlot = new URLSearchParams(buildMonitorSearch({
      ...DEFAULT_WORKSPACE, plot: ['1/1/1'], lastSeenAddresses: ['0/1/2'], lastSeenMode: 'pa',
    }));
    expect(withPlot.has('ls')).toBe(false);
    expect(withPlot.has('lsm')).toBe(false);
  });

  it('still reads legacy ls / lsm', () => {
    const ws = parseMonitorSearch('?view=monitor&panel=lastseen&ls=1.1.1,1.1.2&lsm=pa')!;
    expect(ws.lastSeenAddresses).toEqual(['1.1.1', '1.1.2']);
    expect(ws.lastSeenMode).toBe('pa');
    expect(ws.activeViewId).toBe(PROTECTED_LIST_ID);
  });

  describe('activeViewId / panel', () => {
    const panelOf = (ws: Partial<WorkspaceState>) =>
      new URLSearchParams(buildMonitorSearch({ ...DEFAULT_WORKSPACE, filterOpen: false, ...ws })).get('panel');

    it('omits panel for the fixed list', () => {
      expect(panelOf({ activeViewId: FIXED_LIST_ID })).toBeNull();
    });

    it('writes panel=visualizer for the fixed visualization (compat)', () => {
      expect(panelOf({ activeViewId: FIXED_VISU_ID })).toBe('visualizer');
      expect(panelOf({ view: 'visualizer' })).toBe('visualizer');
    });

    it('writes panel=last-seen-values for the protected list', () => {
      expect(panelOf({ activeViewId: PROTECTED_LIST_ID })).toBe('last-seen-values');
    });

    it('writes the raw id for custom views', () => {
      expect(panelOf({ activeViewId: 'my-view-1' })).toBe('my-view-1');
    });

    it('overlays win over the active view', () => {
      expect(panelOf({ view: 'statistics', activeViewId: PROTECTED_LIST_ID })).toBe('statistics');
      expect(panelOf({ view: 'building' })).toBe('building');
      expect(panelOf({ view: 'database' })).toBe('database');
    });

    it('parses panel values into activeViewId', () => {
      const parse = (panel: string) => parseMonitorSearch(`?view=monitor&panel=${panel}`)!;
      expect(parse('lastseen')).toMatchObject({ activeViewId: PROTECTED_LIST_ID, view: 'none' });
      expect(parse('last-seen-values')).toMatchObject({ activeViewId: PROTECTED_LIST_ID, view: 'none' });
      expect(parse('visualizer')).toMatchObject({ activeViewId: FIXED_VISU_ID, view: 'visualizer' });
      expect(parse('none')).toMatchObject({ activeViewId: FIXED_LIST_ID, view: 'none' });
      expect(parseMonitorSearch('?view=monitor')!).toMatchObject({ activeViewId: FIXED_LIST_ID, view: 'none' });
      for (const o of ['statistics', 'building', 'database']) {
        expect(parse(o)).toMatchObject({ activeViewId: FIXED_LIST_ID, view: o });
      }
      expect(parse('abc-123')).toMatchObject({ activeViewId: 'abc-123', view: 'none' });
    });

    it('round-trips a custom view id and the protected list', () => {
      for (const id of ['abc-123', PROTECTED_LIST_ID, FIXED_VISU_ID]) {
        const ws = { ...DEFAULT_WORKSPACE, activeViewId: id, view: id === FIXED_VISU_ID ? 'visualizer' as const : 'none' as const };
        expect(parseMonitorSearch('?' + buildMonitorSearch(ws))).toEqual(ws);
      }
    });

    it('round-trips activeViewId through localStorage and defaults it for old payloads', () => {
      const ws = { ...DEFAULT_WORKSPACE, activeViewId: 'custom-1' };
      saveWorkspace(ws);
      expect(loadWorkspace()).toEqual(ws);
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ v: 1, view: 'lastseen' }));
      expect(loadWorkspace()).toMatchObject({ activeViewId: PROTECTED_LIST_ID, view: 'none' });
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ v: 1, view: 'visualizer' }));
      expect(loadWorkspace()).toMatchObject({ activeViewId: FIXED_VISU_ID, view: 'visualizer' });
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ v: 1, tab: 'live' }));
      expect(loadWorkspace()!.activeViewId).toBe(FIXED_LIST_ID);
    });

    it('rejects hostile view ids', () => {
      expect(parseMonitorSearch('?view=monitor&panel=%3Cscript%3E')!.activeViewId).toBe(FIXED_LIST_ID);
    });
  });

  it('encodes only non-default fields', () => {
    const search = buildMonitorSearch({
      ...DEFAULT_WORKSPACE,
      filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] },
    });
    const p = new URLSearchParams(search);
    expect([...p.keys()].sort()).toEqual(['tgt', 'view']);
  });

  it('loads a flat filter URL into the Default set', () => {
    const ws = parseMonitorSearch('?view=monitor&src=1.1.1')!;
    expect(ws.filterSets).toHaveLength(1);
    expect(ws.filterSets[0]!.name).toBe('Default');
    expect(ws.filterSets[0]!.filters.sources).toEqual(['1.1.1']);
    const p = new URLSearchParams(buildMonitorSearch(ws));
    expect(p.get('src')).toBe('1.1.1');
    expect(p.has('f0_src')).toBe(false);
    expect(p.has('f0_name')).toBe(false);
  });

  it('writes Default as f0_name when it is one of several sets', () => {
    const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] })[0]!;
    const b = createFilterSet({
      id: 'fs-b',
      name: 'Set 1',
      filters: { ...DEFAULT_FILTERS, targets: ['0/1/2'] },
    });
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: a.filters,
      filterSets: [a, b],
      activeFilterSetId: a.id,
    };
    const search = buildMonitorSearch(ws);
    const p = new URLSearchParams(search);
    expect(p.get('f0_src')).toBe('1.1.1');
    expect(p.get('f0_name')).toBe('Default');
    expect(p.get('f1_tgt')).toBe('0/1/2');
    expect(p.get('f1_name')).toBe('Set 1');
    expect(p.has('src')).toBe(false);
    const parsed = parseMonitorSearch('?' + search)!;
    expect(parsed.filterSets[0]!.name).toBe('Default');
    expect(parsed.filterSets[1]!.name).toBe('Set 1');
    expect(parsed.filterSets[0]!.filters.sources).toEqual(['1.1.1']);
    expect(parsed.filterSets[1]!.filters.targets).toEqual(['0/1/2']);
  });

  it('returns null for non-monitor queries', () => {
    expect(parseMonitorSearch('')).toBeNull();
    expect(parseMonitorSearch('?view=viz&rel=1h')).toBeNull();
    expect(parseMonitorSearch('?tab=history')).toBeNull();
  });

  it('sanitizes hostile URL values', () => {
    const ws = parseMonitorSearch('?view=monitor&tab=evil&panel=%3Cevil%3E&dpt=1.001,drop&lsm=zz');
    const filters = { ...DEFAULT_FILTERS, dpts: ['1.001'] };
    const filterSets = filterSetsFromFilters(filters);
    expect(ws).toEqual({
      ...DEFAULT_WORKSPACE,
      filters,
      filterSets,
      activeFilterSetId: filterSets[0]!.id,
    });
  });

  it('round-trips an empty middle filter set (presence marker)', () => {
    const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
    const b = filterSetsFromFilters(DEFAULT_FILTERS, '2')[0]!;
    b.id = 'fs-empty';
    const c = filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!;
    c.id = 'fs-hvac';
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: a.filters,
      filterSets: [a, b, c],
      activeFilterSetId: a.id,
    };
    const search = buildMonitorSearch(ws);
    const p = new URLSearchParams(search);
    expect(p.get('f0_en')).toBe('1');
    expect(p.get('f1_en')).toBe('1');
    expect(p.get('f2_en')).toBe('1');
    const parsed = parseMonitorSearch('?' + search)!;
    expect(parsed.filterSets).toHaveLength(3);
    expect(parsed.filterSets[1]!.filters.sources).toEqual([]);
    expect(parsed.filterSets[2]!.filters.targets).toEqual(['0/1/2']);
  });

  it('round-trips a disabled empty second set', () => {
    const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
    const b = createFilterSet({ id: 'fs-off', name: '2', enabled: false });
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: a.filters,
      filterSets: [a, b],
      activeFilterSetId: a.id,
    };
    const search = buildMonitorSearch(ws);
    expect(new URLSearchParams(search).get('f1_en')).toBe('0');
    const parsed = parseMonitorSearch('?' + search)!;
    expect(parsed.filterSets).toHaveLength(2);
    expect(parsed.filterSets[1]!.enabled).toBe(false);
  });

  it('round-trips two OR filter sets through indexed URL params', () => {
    const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
    const b = filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!;
    b.id = 'fs-url-b';
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: b.filters,
      filterSets: [a, b],
      activeFilterSetId: b.id,
    };
    const search = buildMonitorSearch(ws);
    const p = new URLSearchParams(search);
    expect(p.get('f0_src')).toBe('1.1.1');
    expect(p.get('f1_tgt')).toBe('0/1/2');
    expect(p.get('factive')).toBe('1');
    const parsed = parseMonitorSearch('?' + search)!;
    expect(parsed.filterSets).toHaveLength(2);
    expect(parsed.filterSets[0]!.filters.sources).toEqual(['1.1.1']);
    expect(parsed.filterSets[1]!.filters.targets).toEqual(['0/1/2']);
    expect(parsed.activeFilterSetId).toBe(parsed.filterSets[1]!.id);
  });

  it('round-trips a disabled QF Time-Delta window, keeping the stored values (#318)', () => {
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: { ...DEFAULT_FILTERS, deltaBeforeMs: 500, qfDeltaContextEnabled: false },
    };
    const search = buildMonitorSearch(ws);
    expect(search).toContain('delta_off=1');
    expect(search).not.toContain('delta_max_off=');
    const parsed = parseMonitorSearch('?' + search);
    expect(parsed!.filters.qfDeltaContextEnabled).toBe(false);
    expect(parsed!.filters.deltaContextEnabled).toBe(true);
    expect(parsed!.filters.deltaBeforeMs).toBe(500);
  });

  it('round-trips a disabled sidepanel Time-Delta category Power independently', () => {
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: {
        ...DEFAULT_FILTERS,
        deltaBeforeMs: 500,
        deltaContextEnabled: false,
        qfDeltaContextEnabled: true,
      },
    };
    const search = buildMonitorSearch(ws);
    expect(search).toContain('delta_max_off=1');
    expect(search).not.toContain('delta_off=');
    const parsed = parseMonitorSearch('?' + search);
    expect(parsed!.filters.deltaContextEnabled).toBe(false);
    expect(parsed!.filters.qfDeltaContextEnabled).toBe(true);
  });

  const ga3 = (n: number) => `${(n >> 11) & 31}/${(n >> 8) & 7}/${n & 255}`;

  it('keeps a short plot list in the literal form', () => {
    const search = buildMonitorSearch({ ...DEFAULT_WORKSPACE, plot: ['1/2/3', '4/5/6'] });
    expect(new URLSearchParams(search).get('plot')).toBe('1/2/3,4/5/6');
    expect(parseMonitorSearch('?' + search)!.plot).toEqual(['1/2/3', '4/5/6']);
  });

  it('reads an existing literal plot link', () => {
    expect(parseMonitorSearch('?view=monitor&plot=1/2/3,4/5/6')!.plot).toEqual(['1/2/3', '4/5/6']);
  });

  it('packs a plot list that would exceed the header budget and reads it back', () => {
    const plot = Array.from({ length: 900 }, (_, n) => ga3(n));
    const search = buildMonitorSearch({ ...DEFAULT_WORKSPACE, plot });
    expect(search.length).toBeLessThanOrEqual(MONITOR_URL_BUDGET);
    expect(new URLSearchParams(search).get('plot')!.startsWith('.')).toBe(true);
    expect(parseMonitorSearch('?' + search)!.plot).toEqual(plot);
  });

  it('packs long source and target lists in the same query', () => {
    const sources = Array.from({ length: 800 }, (_, n) => `${(n >> 12) & 15}.${(n >> 8) & 15}.${n & 255}`);
    const targets = Array.from({ length: 800 }, (_, n) => ga3(n + 1000));
    const search = buildMonitorSearch({
      ...DEFAULT_WORKSPACE,
      filters: { ...DEFAULT_FILTERS, sources, targets },
    });
    const p = new URLSearchParams(search);
    expect(p.get('src')!.startsWith('.')).toBe(true);
    expect(p.get('tgt')!.startsWith('.')).toBe(true);
    const parsed = parseMonitorSearch('?' + search)!;
    expect(parsed.filters.sources).toEqual(sources);
    expect(parsed.filters.targets).toEqual(targets);
  });

  it('leaves a list of non-addresses literal when it cannot be packed', () => {
    const plot = Array.from({ length: 900 }, (_, n) => `room-${n}`);
    const search = buildMonitorSearch({ ...DEFAULT_WORKSPACE, plot });
    expect(new URLSearchParams(search).get('plot')!.startsWith('room-0')).toBe(true);
  });

  it('keeps the default workspace URL empty when Power is off without a window', () => {
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters: { ...DEFAULT_FILTERS, deltaContextEnabled: false },
    };
    expect(buildMonitorSearch(ws)).toBe('');
  });
});

describe('applyWorkspaceUrl', () => {
  it('reflects a non-default workspace into the address bar', () => {
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, tab: 'history' });
    expect(window.location.search).toContain('view=monitor');
    expect(window.location.search).toContain('tab=history');
  });

  it('clears the query again for a default workspace', () => {
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, tab: 'history' });
    applyWorkspaceUrl(DEFAULT_WORKSPACE);
    expect(window.location.search).toBe('');
  });

  it('leaves the address bar alone when the packed query is still too long', () => {
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, tab: 'history' });
    const before = window.location.search;
    const plot = Array.from({ length: 20000 }, (_, n) => `${(n >> 11) & 31}/${(n >> 8) & 7}/${n & 255}`);
    expect(applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, plot })).toBe(false);
    expect(window.location.search).toBe(before);
  });
});

describe('browser history', () => {
  it('replace (the default) rewrites the current entry', () => {
    const before = window.history.length;
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, tab: 'history' });
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, view: 'statistics' }, 'replace');
    expect(window.history.length).toBe(before);
    expect(window.location.search).toContain('panel=statistics');
  });

  it('push adds an entry per workspace', () => {
    const before = window.history.length;
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, tab: 'history' }, 'push');
    applyWorkspaceUrl({ ...DEFAULT_WORKSPACE, view: 'statistics' }, 'push');
    expect(window.history.length).toBe(before + 2);
    expect(window.location.search).toContain('panel=statistics');
  });

  it('reads a workspace back from the address bar, defaulting for a bare URL', () => {
    const ws = { ...sampleWorkspace(), lastSeenAddresses: [], lastSeenMode: 'ga' as const };
    expect(workspaceFromSearch('?' + buildMonitorSearch(ws))).toEqual(ws);
    expect(workspaceFromSearch('')).toEqual(DEFAULT_WORKSPACE);
    // Another view's query (a shared link) is not a monitor workspace.
    expect(workspaceFromSearch('?view=viz&plot=1/2/3')).toEqual(DEFAULT_WORKSPACE);
  });

  it('treats a filter-pane toggle as layout, not as a place to go back to', () => {
    const open = sampleWorkspace();
    const closed = { ...open, filterOpen: !open.filterOpen };
    expect(sameWorkspaceApartFromLayout(buildMonitorSearch(open), buildMonitorSearch(closed))).toBe(true);
    // …including when everything else is default and one side is the bare URL.
    expect(sameWorkspaceApartFromLayout(buildMonitorSearch({ ...DEFAULT_WORKSPACE, filterOpen: false }), '')).toBe(true);

    const otherPanel = { ...open, view: 'statistics' as const };
    expect(sameWorkspaceApartFromLayout(buildMonitorSearch(open), buildMonitorSearch(otherPanel))).toBe(false);
    const otherFilter = { ...open, filters: { ...open.filters, targets: ['9/9/9'] } };
    expect(sameWorkspaceApartFromLayout(buildMonitorSearch(open), buildMonitorSearch(otherFilter))).toBe(false);
  });
});

describe('switched-off filters (#437)', () => {
  it('round-trip through the URL and storage', () => {
    const filters = { ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2', '0/1/3'], disabled: ['targets:0/1/3'] };
    const filterSets = filterSetsFromFilters(filters);
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters,
      filterSets,
      activeFilterSetId: filterSets[0]!.id,
    };
    const search = buildMonitorSearch(ws);
    expect(new URLSearchParams(search).get('off')).toBe('targets:0/1/3');
    expect(parseMonitorSearch(search)).toEqual(ws);
    saveWorkspace(ws);
    expect(loadWorkspace()).toEqual(ws);
  });

  it('ignores markers for entries that are not selected', () => {
    const parsed = parseMonitorSearch('view=monitor&tgt=0/1/2&off=targets:9/9/9,targets:0/1/2,bogus');
    expect(parsed?.filters.targets).toEqual(['0/1/2']);
    expect(parsed?.filters.disabled).toEqual(['targets:0/1/2']);
  });

  it('a workspace stored before this existed loads with nothing switched off', () => {
    localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({ v: 1, tab: 'live', view: 'none', filterOpen: true, filters: { sources: ['1.2.3'] }, plot: [] }));
    expect(loadWorkspace()?.filters.disabled).toEqual([]);
    expect(loadWorkspace()?.filters.sources).toEqual(['1.2.3']);
  });
});

describe('disabled filter categories', () => {
  it('round-trips cat_off through the URL and storage', () => {
    const filters = { ...DEFAULT_FILTERS, sources: ['1.2.3'], disabledCategories: ['sources', 'types'] };
    const filterSets = filterSetsFromFilters(filters);
    const ws: WorkspaceState = {
      ...DEFAULT_WORKSPACE,
      filters,
      filterSets,
      activeFilterSetId: filterSets[0]!.id,
    };
    const search = buildMonitorSearch(ws);
    expect(new URLSearchParams(search).get('cat_off')).toBe('sources,types');
    expect(parseMonitorSearch(search)).toEqual(ws);
    saveWorkspace(ws);
    expect(loadWorkspace()).toEqual(ws);
  });

  it('ignores unknown category ids in cat_off', () => {
    const parsed = parseMonitorSearch('view=monitor&src=1.2.3&cat_off=sources,bogus,dpts');
    expect(parsed?.filters.disabledCategories).toEqual(['sources', 'dpts']);
  });
});
