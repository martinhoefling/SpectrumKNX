import { expect, test, beforeEach, vi } from 'vitest';
import {
  addView,
  setActiveTarget,
  updateView,
  findView,
  FIXED_LIST_ID,
  PROTECTED_LIST_ID,
} from './monitorViews';
import {
  saveUiState,
  loadUiState,
  composeUiSessionState,
  DEFAULT_UI_STATE,
  UI_STORAGE_KEY,
  type UiSessionState,
} from './uiState';

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

test('round-trip save/load works correctly', () => {
  let catalog = addView(DEFAULT_UI_STATE.monitorCatalog, 'list');
  const added = catalog.activeViewId;
  catalog = setActiveTarget(catalog, added)!;
  const fixed = findView(catalog, FIXED_LIST_ID)!;
  catalog = updateView(catalog, FIXED_LIST_ID, {
    list: { ...fixed.list!, focusFilterGas: ['1/1/1'], targetFocusOn: true },
  });
  const state: UiSessionState = {
    monitorCatalog: catalog,
    quickFilter: {
      open: true,
      enabled: true,
      patterns: { source: { top: '1.1.1', bottom: '' } },
      columnEnabled: { ...DEFAULT_UI_STATE.quickFilter.columnEnabled, type: false },
    },
    listFollow: false,
    listAnchorKey: 'some-key',
    infoBarOpen: true,
    sendPanelOpen: true,
    zoomRange: [1000, 2000],
    statsSearch: 'stats',
    buildingSearch: 'building',
    lastSeenLimit: 50,
    lastSeenLive: false,
    filtersEnabled: false,
    focusOpen: true,
    focusTab: 'pa',
    focusGas: ['1/2/3'],
    focusDevices: ['1.1.1'],
    focusGaSearch: 'ga',
    focusDeviceSearch: 'pa',
    focusGaCompact: true,
    focusDeviceCompact: false,
    focusGaVerdichten: true,
    focusDeviceVerdichten: false,
    focusFilterGas: ['1/1/1'],
    focusFilterDevices: ['1.1.1'],
    sourceFocusOn: true,
    targetFocusOn: false,
    focusVisualizedGas: ['1/1/2'],
    visualizedDevices: ['1.1.2'],
    focusLastSeenGas: ['1/1/3'],
    focusLastSeenDevices: ['1.1.3'],
  };

  saveUiState(state);
  const loaded = loadUiState();
  expect(loaded).toEqual(state);
});

test('returns null when storage is empty', () => {
  expect(loadUiState()).toBeNull();
});

test('version mismatch returns null', () => {
  localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ v: 99, listFollow: false }));
  expect(loadUiState()).toBeNull();
});

test('malformed JSON returns null', () => {
  localStorage.setItem(UI_STORAGE_KEY, '{invalid json');
  expect(loadUiState()).toBeNull();
});

test('storage throws returns null/gracefully handles error', () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('Storage failed');
  });
  expect(loadUiState()).toBeNull();
});

test('sanitize drops invalid fields and fills defaults', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({
      v: 1,
      quickFilter: {
        open: 'not a boolean',
        enabled: true,
        patterns: ['invalid array instead of object'],
      },
      listFollow: 'not a boolean',
      zoomRange: [10, 'not a number'],
    })
  );

  const loaded = loadUiState();
  expect(loaded).toEqual({
    ...DEFAULT_UI_STATE,
    quickFilter: {
      open: false,
      enabled: true,
      patterns: {},
      columnEnabled: { ...DEFAULT_UI_STATE.quickFilter.columnEnabled },
    },
    listFollow: true,
    zoomRange: null,
    // The legacy quick filter seeds the fixed list.
    monitorCatalog: {
      ...DEFAULT_UI_STATE.monitorCatalog,
      views: DEFAULT_UI_STATE.monitorCatalog.views.map(v => (
        v.id === FIXED_LIST_ID
          ? { ...v, list: { ...v.list!, quickFilter: { ...v.list!.quickFilter, enabled: true } } }
          : v
      )),
    },
  });
});

test('round-trips a v3 catalog and writes version 3', () => {
  const catalog = addView(DEFAULT_UI_STATE.monitorCatalog, 'visualizer');
  saveUiState({ ...DEFAULT_UI_STATE, monitorCatalog: catalog });
  expect(JSON.parse(localStorage.getItem(UI_STORAGE_KEY)!).v).toBe(3);
  const loaded = loadUiState()!;
  expect(loaded.monitorCatalog).toEqual(catalog);
  expect(loaded.monitorCatalog.views.map(v => v.type)).toEqual(['list', 'visualizer', 'list', 'visualizer']);
});

test('composeUiSessionState keeps Focus chrome and drops catalog mirrors (A2)', () => {
  const fixed = findView(DEFAULT_UI_STATE.monitorCatalog, FIXED_LIST_ID)!;
  const catalog = updateView(DEFAULT_UI_STATE.monitorCatalog, FIXED_LIST_ID, {
    list: {
      ...fixed.list!,
      quickFilter: { ...fixed.list!.quickFilter, open: true, enabled: true },
      focusFilterGas: ['9/9/9'],
      listFollow: false,
      listAnchorKey: 'live-anchor',
      sourceFocusOn: true,
      targetFocusOn: true,
    },
  });
  const composed = composeUiSessionState({
    infoBarOpen: true,
    sendPanelOpen: true,
    statsSearch: 's',
    buildingSearch: 'b',
    lastSeenLimit: 50,
    lastSeenLive: false,
    filtersEnabled: false,
    focusOpen: true,
    focusTab: 'pa',
    focusGas: ['1/2/3'],
    focusDevices: ['1.1.1'],
    focusGaSearch: 'ga',
    focusDeviceSearch: 'pa',
    focusGaCompact: true,
    focusDeviceCompact: true,
    focusGaVerdichten: true,
    focusDeviceVerdichten: true,
    monitorCatalog: catalog,
  });

  expect(composed.monitorCatalog).toEqual(catalog);
  expect(composed.focusOpen).toBe(true);
  expect(composed.focusGas).toEqual(['1/2/3']);
  expect(composed.infoBarOpen).toBe(true);
  expect(composed.sendPanelOpen).toBe(true);
  expect(composed.statsSearch).toBe('s');
  expect(composed.buildingSearch).toBe('b');
  expect(composed.lastSeenLimit).toBe(50);
  expect(composed.lastSeenLive).toBe(false);
  expect(composed.filtersEnabled).toBe(false);
  // Catalog-owned top-level slots stay at defaults — not mirrored from catalog.
  expect(composed.quickFilter).toEqual(DEFAULT_UI_STATE.quickFilter);
  expect(composed.listFollow).toBe(DEFAULT_UI_STATE.listFollow);
  expect(composed.listAnchorKey).toBe(DEFAULT_UI_STATE.listAnchorKey);
  expect(composed.zoomRange).toBe(DEFAULT_UI_STATE.zoomRange);
  expect(composed.focusFilterGas).toEqual([]);
  expect(composed.focusFilterDevices).toEqual([]);
  expect(composed.sourceFocusOn).toBe(false);
  expect(composed.targetFocusOn).toBe(false);
  expect(composed.focusVisualizedGas).toEqual([]);
  expect(composed.visualizedDevices).toEqual([]);
  expect(composed.focusLastSeenGas).toEqual([]);
  expect(composed.focusLastSeenDevices).toEqual([]);

  saveUiState(composed);
  const loaded = loadUiState()!;
  expect(findView(loaded.monitorCatalog, FIXED_LIST_ID)!.list!.focusFilterGas).toEqual(['9/9/9']);
  expect(findView(loaded.monitorCatalog, FIXED_LIST_ID)!.list!.quickFilter.enabled).toBe(true);
  expect(loaded.quickFilter).toEqual(DEFAULT_UI_STATE.quickFilter);
  expect(loaded.focusFilterGas).toEqual([]);
});

test('a v3 payload without a catalog is seeded from the legacy fields', () => {
  localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ v: 3, focusFilterGas: ['1/1/1'] }));
  const catalog = loadUiState()!.monitorCatalog;
  expect(findView(catalog, FIXED_LIST_ID)!.list!.focusFilterGas).toEqual(['1/1/1']);
});

test('legacy v2 state loads with a catalog seeded from the old fields', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({
      v: 2,
      listFollow: false,
      listAnchorKey: 'k',
      zoomRange: [1, 2],
      focusFilterGas: ['1/1/1'],
      focusFilterDevices: ['1.1.1'],
      sourceFocusOn: true,
      targetFocusOn: true,
      focusVisualizedGas: ['2/2/2'],
      visualizedDevices: ['1.1.2'],
      focusLastSeenGas: ['3/3/3'],
      focusLastSeenDevices: ['1.1.3'],
      quickFilter: { open: true, enabled: true, patterns: { source: { top: '1.1.1', bottom: '' } } },
    }),
  );
  const loaded = loadUiState()!;
  expect(loaded).not.toBeNull();
  const catalog = loaded.monitorCatalog;
  expect(catalog.views.map(v => v.id)).toEqual([FIXED_LIST_ID, 'fixed-visu', PROTECTED_LIST_ID]);
  expect(catalog.activeViewId).toBe(FIXED_LIST_ID);
  expect(catalog.activeTargetId).toBe(PROTECTED_LIST_ID);
  const fixed = findView(catalog, FIXED_LIST_ID)!.list!;
  expect(fixed.focusFilterGas).toEqual(['1/1/1']);
  expect(fixed.focusFilterDevices).toEqual(['1.1.1']);
  expect(fixed.sourceFocusOn).toBe(true);
  expect(fixed.listFollow).toBe(false);
  expect(fixed.listAnchorKey).toBe('k');
  expect(fixed.quickFilter.open).toBe(true);
  expect(fixed.quickFilter.patterns.source).toEqual({ top: '1.1.1', bottom: '' });
  const visu = findView(catalog, 'fixed-visu')!.visu!;
  expect(visu.plot).toEqual(['2/2/2']);
  expect(visu.visualizedDevices).toEqual(['1.1.2']);
  expect(visu.zoomRange).toEqual([1, 2]);
  // Last-seen addresses move into the protected list's Focus-Filter.
  const prot = findView(catalog, PROTECTED_LIST_ID)!.list!;
  expect(prot.focusFilterGas).toEqual(['3/3/3']);
  expect(prot.focusFilterDevices).toEqual(['1.1.3']);
  // The legacy fields stay readable during the transition.
  expect(loaded.focusLastSeenGas).toEqual(['3/3/3']);
});

test('a malformed catalog falls back to a valid one', () => {
  localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ v: 3, monitorCatalog: { views: 'nope', activeViewId: 5 } }));
  const catalog = loadUiState()!.monitorCatalog;
  expect(catalog.views.map(v => v.id)).toEqual([FIXED_LIST_ID, 'fixed-visu', PROTECTED_LIST_ID]);
  expect(catalog.activeViewId).toBe(FIXED_LIST_ID);
});

test('sendPanelOpen defaults to closed when absent from stored state', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({ v: 1, listFollow: false }),
  );
  expect(loadUiState()?.sendPanelOpen).toBe(false);
});

test('focus fields default when absent from stored state', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({ v: 1, listFollow: false }),
  );
  const loaded = loadUiState();
  expect(loaded?.focusOpen).toBe(false);
  expect(loaded?.focusTab).toBe('ga');
  expect(loaded?.focusGas).toEqual([]);
  expect(loaded?.focusDevices).toEqual([]);
  expect(loaded?.focusFilterGas).toEqual([]);
  expect(loaded?.sourceFocusOn).toBe(false);
  expect(loaded?.focusVisualizedGas).toEqual([]);
  expect(loaded?.visualizedDevices).toEqual([]);
  expect(loaded?.focusLastSeenGas).toEqual([]);
});

test('migrates stored bare-regex and TYPE comma-list quick filters', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({
      v: 1,
      quickFilter: {
        open: true,
        enabled: true,
        patterns: {
          target: { top: '', bottom: 'Licht|Lampe' },
          type: { top: 'write,read', bottom: '' },
        },
      },
    }),
  );
  const loaded = loadUiState();
  expect(loaded?.quickFilter.patterns.target?.bottom).toBe('regex:Licht|Lampe');
  expect(loaded?.quickFilter.patterns.type?.top).toBe('regex:^(write|read)$');
});

test('drops pre-#309 single-string pattern cells instead of guessing top/bottom', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({
      v: 1,
      quickFilter: {
        open: true,
        enabled: true,
        patterns: { source: '1.1.1', target: { top: '1/2/3', bottom: 'kitchen' } },
      },
    })
  );

  const loaded = loadUiState();
  expect(loaded?.quickFilter.patterns).toEqual({ target: { top: '1/2/3', bottom: 'kitchen' } });
});

test('migrates v1 quick filters only once; v2 literals survive reloads', () => {
  localStorage.setItem(
    UI_STORAGE_KEY,
    JSON.stringify({ v: 1, quickFilter: { open: true, enabled: true, patterns: { target: { top: '', bottom: 'Licht|Lampe' } } } }),
  );
  const migrated = loadUiState()!;
  expect(migrated.quickFilter.patterns.target?.bottom).toBe('regex:Licht|Lampe');

  // A literal typed after the upgrade, with regex metacharacters.
  migrated.quickFilter.patterns.source = { top: '', bottom: 'Licht (EG)' };
  saveUiState(migrated);
  saveUiState(loadUiState()!);
  const again = loadUiState()!;
  expect(again.quickFilter.patterns.source?.bottom).toBe('Licht (EG)');
  expect(again.quickFilter.patterns.target?.bottom).toBe('regex:Licht|Lampe');
});
