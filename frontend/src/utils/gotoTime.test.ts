import { expect, test } from 'vitest';
import { indexAgainstTimeSort } from './gotoTime';

// Newest-first, one second apart: 5_000 … 1_000.
const DESC = [5000, 4000, 3000, 2000, 1000];
const ASC = [...DESC].reverse();

test('descending sort picks the nearest newer row, including an exact time', () => {
  // 2_400 sits between 3_000 and 2_000; against newest-first is 3_000.
  expect(indexAgainstTimeSort(DESC, 2400, 'desc')).toBe(2);
  expect(indexAgainstTimeSort(DESC, 3000, 'desc')).toBe(2);
});

test('ascending sort picks the nearest older row', () => {
  expect(indexAgainstTimeSort(ASC, 2400, 'asc')).toBe(1);
  expect(indexAgainstTimeSort(ASC, 2000, 'asc')).toBe(1);
});

test('a time with no row on the against-sort side does not match', () => {
  expect(indexAgainstTimeSort(DESC, 6000, 'desc')).toBe(-1);
  expect(indexAgainstTimeSort(ASC, 500, 'asc')).toBe(-1);
});

test('a time beyond the sort side lands on the end row', () => {
  expect(indexAgainstTimeSort(DESC, 500, 'desc')).toBe(4);
  expect(indexAgainstTimeSort(ASC, 6000, 'asc')).toBe(4);
});

test('equal timestamps resolve to the row nearest the probe', () => {
  expect(indexAgainstTimeSort([3000, 2000, 2000, 1000], 2400, 'desc')).toBe(0);
  expect(indexAgainstTimeSort([3000, 2000, 2000, 1000], 2000, 'desc')).toBe(2);
});
