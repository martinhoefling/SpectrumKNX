import { describe, expect, test } from 'vitest';
import { findListEdge, tagListEdge } from './listEdge';
import { createListMemo } from './listMemo';

const row = (id: number) => ({ id });
const rows = (...ids: number[]) => ids.map(row);

describe('findListEdge', () => {
  test('rows put in front and rows dropped from the end', () => {
    const prev = rows(1, 2, 3, 4);
    const head = rows(8, 9);
    const next = [...head, prev[0], prev[1], prev[2]];
    expect(findListEdge(next, prev)).toEqual({ prev, prevFrom: 0, dest: 2, keep: 3 });
  });

  test('rows added behind', () => {
    const prev = rows(1, 2);
    const next = [...prev, ...rows(3, 4)];
    expect(findListEdge(next, prev)).toEqual({ prev, prevFrom: 0, dest: 0, keep: 2 });
  });

  test('the same members in a new array', () => {
    const prev = rows(1, 2, 3);
    expect(findListEdge([...prev], prev)).toEqual({ prev, prevFrom: 0, dest: 0, keep: 3 });
  });

  test('null when the front of the previous list is gone', () => {
    const prev = rows(1, 2, 3);
    expect(findListEdge([prev[1], prev[2]], prev)).toBeNull();
  });

  test('null when a row in the middle differs', () => {
    const prev = rows(1, 2, 3, 4);
    const next = [row(9), prev[0], row(2), prev[2], prev[3]];
    expect(findListEdge(next, prev)).toBeNull();
  });

  test('null when a row in the middle is missing', () => {
    const prev = rows(1, 2, 3, 4);
    expect(findListEdge([prev[0], prev[2], prev[3]], prev)).toBeNull();
  });

  test('null for an empty previous list', () => {
    expect(findListEdge(rows(1), [])).toBeNull();
  });
});

describe('createListMemo', () => {
  test('keeps a value per list', () => {
    const memo = createListMemo<{ id: number }, string>();
    const a = rows(1, 2);
    const b = rows(1, 2);
    expect(memo.get(a)).toBeUndefined();
    expect(memo.set(a, 'a')).toBe('a');
    expect(memo.get(a)).toBe('a');
    expect(memo.get(b)).toBeUndefined();
  });

  test('a list edited in place is not known any more', () => {
    const memo = createListMemo<{ id: number }, string>();
    const list = rows(1, 2, 3);
    memo.set(list, 'kept');
    list.push(row(4));
    expect(memo.get(list)).toBeUndefined();
    list.pop();
    expect(memo.get(list)).toBe('kept');
    list[0] = row(9);
    expect(memo.get(list)).toBeUndefined();
  });

  test('before: the list it is tagged with', () => {
    const memo = createListMemo<{ id: number }, string>();
    const prev = rows(1, 2, 3);
    memo.set(prev, 'prev');
    const next = tagListEdge([row(0), prev[0], prev[1]], prev, 0, 1, 2);
    const before = memo.before(next);
    expect(before?.value).toBe('prev');
    expect(before?.edge).toMatchObject({ prev, prevFrom: 0, dest: 1, keep: 2 });
  });

  test('before: the list a value was kept for last, when lists in between were skipped', () => {
    const memo = createListMemo<{ id: number }, string>();
    const first = rows(1, 2, 3);
    memo.set(first, 'first');
    const skipped = tagListEdge([row(4), ...first], first, 0, 1, 3);
    const next = tagListEdge([row(5), ...skipped.slice(0, 3)], skipped, 0, 1, 3);
    const before = memo.before(next);
    expect(before?.value).toBe('first');
    // Two rows in front, the last row of `first` dropped.
    expect(before?.edge).toMatchObject({ prev: first, prevFrom: 0, dest: 2, keep: 2 });
  });

  test('before: null for an unrelated list', () => {
    const memo = createListMemo<{ id: number }, string>();
    memo.set(rows(1, 2, 3), 'other');
    expect(memo.before(rows(1, 2, 3))).toBeNull();
    expect(memo.before([])).toBeNull();
  });

  test('before: null when nothing was kept', () => {
    const memo = createListMemo<{ id: number }, string>();
    const prev = rows(1);
    expect(memo.before(tagListEdge([row(2), prev[0]], prev, 0, 1, 1))).toBeNull();
  });
});
