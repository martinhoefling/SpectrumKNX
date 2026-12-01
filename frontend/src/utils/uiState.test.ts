import { expect, test, beforeEach, vi } from 'vitest';
import {
  saveUiState,
  loadUiState,
  DEFAULT_UI_STATE,
  UI_STORAGE_KEY,
  type UiSessionState,
} from './uiState';

beforeEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

test('round-trip save/load works correctly', () => {
  const state: UiSessionState = {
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
  });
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
