import { beforeEach, describe, expect, test } from 'vitest';
import {
  HISTORY_LIST_ID,
  listPrefKey,
  migrateGlobalColumnPrefsToNamespaces,
  readListColumnConfig,
  writeListColumnConfig,
} from './listColumnPrefs';
import { FIXED_LIST_ID, HISTORY_LIST_PREF_NS, PROTECTED_LIST_ID, defaultVisibleColumns } from './monitorViews';
import { getPref, setPref } from './prefs';

const DEFAULT_ORDER = ['time', 'delta', 'source', 'target', 'type', 'dpt', 'value'] as const;

beforeEach(() => {
  localStorage.clear();
});

describe('listPrefKey', () => {
  test('namespaces by view id', () => {
    expect(listPrefKey('abc', 'visibleColumns')).toBe('list.abc.visibleColumns');
    expect(listPrefKey(FIXED_LIST_ID, 'repeatBlank')).toBe('list.fixed-list.repeatBlank');
    expect(HISTORY_LIST_ID).toBe(HISTORY_LIST_PREF_NS);
  });
});

describe('read/write', () => {
  test('defaults when nothing stored', () => {
    const c = readListColumnConfig('x', DEFAULT_ORDER);
    expect(c.visible).toEqual(defaultVisibleColumns());
    expect(c.order).toEqual([...DEFAULT_ORDER]);
    expect(c.widths).toEqual({});
    expect(c.lineOrder).toBeNull();
    expect(c.repeatBlank).toEqual([]);
    expect(c.fixColumn).toBeNull();
    expect(c.columnSeparators).toBe(true);
    expect(c.contentPadding).toBe(true);
  });

  test('round-trips and keeps namespaces separate', () => {
    writeListColumnConfig('a', {
      visible: { ...defaultVisibleColumns(), dpt: false },
      order: ['value', 'time'],
      widths: { time: 123 },
      lineOrder: { type: 'swapped' },
      repeatBlank: ['source'],
      fixColumn: 'target',
      columnSeparators: false,
      contentPadding: false,
    });
    const a = readListColumnConfig('a', DEFAULT_ORDER);
    expect(a.visible.dpt).toBe(false);
    expect(a.order.slice(0, 2)).toEqual(['value', 'time']);
    expect([...a.order].sort()).toEqual([...DEFAULT_ORDER].sort());
    expect(a.widths).toEqual({ time: 123 });
    expect(a.lineOrder).toEqual({ type: 'swapped' });
    expect(a.repeatBlank).toEqual(['source']);
    expect(a.fixColumn).toBe('target');
    expect(a.columnSeparators).toBe(false);
    expect(a.contentPadding).toBe(false);

    const b = readListColumnConfig('b', DEFAULT_ORDER);
    expect(b.visible.dpt).toBe(true);
    expect(b.widths).toEqual({});
    expect(b.fixColumn).toBeNull();
    expect(b.columnSeparators).toBe(true);
    expect(b.contentPadding).toBe(true);
  });

  test('tolerates malformed stored values', () => {
    setPref(listPrefKey('m', 'visibleColumns'), '{not json');
    setPref(listPrefKey('m', 'columnOrder'), '"nope"');
    setPref(listPrefKey('m', 'columnWidths'), '[1,2]');
    setPref(listPrefKey('m', 'repeatBlank'), '{"a":1}');
    const c = readListColumnConfig('m', DEFAULT_ORDER);
    expect(c.visible).toEqual(defaultVisibleColumns());
    expect(c.order).toEqual([...DEFAULT_ORDER]);
    expect(c.widths).toEqual({});
    expect(c.repeatBlank).toEqual([]);
  });
});

describe('migrateGlobalColumnPrefsToNamespaces', () => {
  const seedGlobals = () => {
    setPref('visibleColumns', JSON.stringify({ ...defaultVisibleColumns(), delta: false }));
    setPref('columnOrder', JSON.stringify(['value', 'time']));
    setPref('columnWidths', JSON.stringify({ time: 99 }));
    setPref('telegramTable.columnLineOrder', JSON.stringify({ source: 'swapped' }));
    setPref('telegramTable.repeatBlank', JSON.stringify(['time']));
  };

  test('copies globals into each view namespace and history', () => {
    seedGlobals();
    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID, PROTECTED_LIST_ID]);
    for (const id of [FIXED_LIST_ID, PROTECTED_LIST_ID, HISTORY_LIST_ID]) {
      const c = readListColumnConfig(id, DEFAULT_ORDER);
      expect(c.visible.delta).toBe(false);
      expect(c.order.slice(0, 2)).toEqual(['value', 'time']);
      expect(c.widths).toEqual({ time: 99 });
      expect(c.lineOrder).toEqual({ source: 'swapped' });
      expect(c.repeatBlank).toEqual(['time']);
    }
    // Globals stay untouched.
    expect(getPref('columnWidths')).toBe(JSON.stringify({ time: 99 }));
  });

  test('is idempotent: second call never overwrites later changes', () => {
    seedGlobals();
    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID, 'other']);
    const edited = { ...readListColumnConfig(FIXED_LIST_ID, DEFAULT_ORDER), widths: { time: 500 } };
    writeListColumnConfig(FIXED_LIST_ID, edited);
    setPref('columnWidths', JSON.stringify({ time: 1 }));

    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID, 'other', 'brand-new']);
    expect(readListColumnConfig(FIXED_LIST_ID, DEFAULT_ORDER).widths).toEqual({ time: 500 });
    // No-op: a view id introduced only on the second call is not populated.
    expect(getPref(listPrefKey('brand-new', 'visibleColumns'))).toBeNull();
  });

  test('without globals writes defaults marker and does not fail', () => {
    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID]);
    expect(getPref(listPrefKey(FIXED_LIST_ID, 'visibleColumns'))).not.toBeNull();
    expect(getPref(listPrefKey(HISTORY_LIST_ID, 'visibleColumns'))).not.toBeNull();
    const c = readListColumnConfig(FIXED_LIST_ID, DEFAULT_ORDER);
    expect(c.visible).toEqual(defaultVisibleColumns());
    expect(c.order).toEqual([...DEFAULT_ORDER]);
    // Second call stays a no-op.
    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID]);
  });

  test('does not overwrite an existing history namespace', () => {
    seedGlobals();
    setPref(listPrefKey(HISTORY_LIST_ID, 'columnWidths'), JSON.stringify({ time: 7 }));
    migrateGlobalColumnPrefsToNamespaces([FIXED_LIST_ID]);
    expect(readListColumnConfig(HISTORY_LIST_ID, DEFAULT_ORDER).widths).toEqual({ time: 7 });
  });
});
