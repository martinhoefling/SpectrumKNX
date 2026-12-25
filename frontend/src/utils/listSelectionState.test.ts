import { describe, expect, test } from 'vitest';
import {
  DEFAULT_LIST_SELECTION,
  EMPTY_LIST_SELECTION_MAP,
  LIST_SELECTION_ACCESSORS,
  dropListSelection,
  listSelectionOf,
  patchListSelection,
} from './listSelectionState';

describe('per-list selection (M5)', () => {
  test('a list that never selected anything reads the shared default', () => {
    expect(listSelectionOf(EMPTY_LIST_SELECTION_MAP, 'a')).toBe(DEFAULT_LIST_SELECTION);
    expect(DEFAULT_LIST_SELECTION.contextForAllMatches).toBe(true);
  });

  test('selection and flags of one list do not show in another', () => {
    const acc = LIST_SELECTION_ACCESSORS;
    let map = patchListSelection(EMPTY_LIST_SELECTION_MAP, 'a', s => acc.mouseSelectedKeys.set(s, ['k1', 'k2']));
    map = patchListSelection(map, 'a', s => acc.lastSelectedKey.set(s, 'k2'));
    map = patchListSelection(map, 'a', s => acc.flaggedBeforeKeys.set(s, ['k1']));
    map = patchListSelection(map, 'a', s => acc.flaggedAfterKeys.set(s, ['k2']));
    map = patchListSelection(map, 'a', s => acc.contextForAllMatches.set(s, false));

    expect(listSelectionOf(map, 'a')).toEqual({
      mouseSelectedKeys: ['k1', 'k2'],
      lastSelectedKey: 'k2',
      flaggedBeforeKeys: ['k1'],
      flaggedAfterKeys: ['k2'],
      contextForAllMatches: false,
    });
    expect(listSelectionOf(map, 'b')).toBe(DEFAULT_LIST_SELECTION);
  });

  test('switching lists and back restores each list\'s own state', () => {
    const acc = LIST_SELECTION_ACCESSORS;
    let map = patchListSelection(EMPTY_LIST_SELECTION_MAP, 'a', s => acc.mouseSelectedKeys.set(s, ['a-key']));
    map = patchListSelection(map, 'b', s => acc.mouseSelectedKeys.set(s, ['b-key']));
    expect(listSelectionOf(map, 'a').mouseSelectedKeys).toEqual(['a-key']);
    expect(listSelectionOf(map, 'b').mouseSelectedKeys).toEqual(['b-key']);
  });

  test('an unchanged patch keeps the map identity', () => {
    const acc = LIST_SELECTION_ACCESSORS;
    const map = patchListSelection(EMPTY_LIST_SELECTION_MAP, 'a', s => acc.lastSelectedKey.set(s, 'x'));
    expect(patchListSelection(map, 'a', s => acc.lastSelectedKey.set(s, 'x'))).toBe(map);
    expect(patchListSelection(EMPTY_LIST_SELECTION_MAP, 'z', s => s)).toBe(EMPTY_LIST_SELECTION_MAP);
  });

  test('a deleted list\'s entry is dropped', () => {
    const acc = LIST_SELECTION_ACCESSORS;
    const map = patchListSelection(EMPTY_LIST_SELECTION_MAP, 'a', s => acc.lastSelectedKey.set(s, 'x'));
    expect(dropListSelection(map, 'a')).toEqual({});
    expect(dropListSelection(map, 'other')).toBe(map);
  });
});
