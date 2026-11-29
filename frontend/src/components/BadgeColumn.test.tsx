import { render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import {
  FILTER_COUNT_X_COLOR,
  FilterCountBadge,
  filterCountLabel,
  sumCategoryMarkedTelegramCounts,
  sumLeafCounts,
  sumMarkedFilterCounts,
  widestFilterCount,
} from './BadgeColumn';
import { DEFAULT_FILTERS, emptyCounts } from '../types/filters';

test('filterCountLabel: y alone, or always x/y when SP filter on', () => {
  expect(filterCountLabel(0)).toBeNull();
  expect(filterCountLabel(0, 0)).toBeNull();
  expect(filterCountLabel(5)).toBe('5');
  expect(filterCountLabel(5, 5)).toBe('5 / 5');
  expect(filterCountLabel(5, 2)).toBe('2 / 5');
  expect(filterCountLabel(5, 0)).toBe('0 / 5');
});

test('FilterCountBadge always shows x/y when SP filter supplies x', () => {
  const { rerender, container } = render(<FilterCountBadge y={5} />);
  expect(screen.getByText('5')).toBeInTheDocument();
  rerender(<FilterCountBadge y={5} x={5} />);
  expect(screen.getByText((_, el) => el?.textContent === ' / ')).toBeInTheDocument();
  expect(container.querySelector(`[style*="${FILTER_COUNT_X_COLOR}"]`)?.textContent).toBe('5');
  rerender(<FilterCountBadge y={5} x={2} />);
  expect(screen.getByText('2')).toBeInTheDocument();
  expect(screen.getByText((_, el) => el?.textContent === ' / ')).toBeInTheDocument();
  expect(screen.getByText('5')).toBeInTheDocument();
  rerender(<FilterCountBadge y={5} x={0} />);
  expect(screen.getByText('0')).toBeInTheDocument();
  expect(screen.getByText((_, el) => el?.textContent === ' / ')).toBeInTheDocument();
  expect(screen.getByText('5')).toBeInTheDocument();
  rerender(<FilterCountBadge y={0} x={0} />);
  expect(screen.queryByText('0')).not.toBeInTheDocument();
  rerender(<FilterCountBadge y={0} showZero />);
  expect(screen.getByText('0')).toBeInTheDocument();
  rerender(<FilterCountBadge y={0} x={0} showZero />);
  expect(container.textContent).toBe('0 / 0');
});

test('sumLeafCounts counts each address once when duplicates appear under a branch', () => {
  expect(sumLeafCounts(['0/1/2', '0/1/3', '0/1/2'], { '0/1/2': 4, '0/1/3': 1 })).toBe(5);
  expect(sumLeafCounts(['0/1/2', '0/1/2'], undefined)).toBeUndefined();
  expect(sumMarkedFilterCounts({ A: 4, B: 0 }, ['A'])).toBe(4);
});

test('sumCategoryMarkedTelegramCounts sums checked leaf tallies per section', () => {
  const counts = {
    ...emptyCounts(),
    sources: { '1.2.3': 10, '1.2.4': 5, '9.9.9': 100 },
    targets: { '0/1/2': 7 },
    types: { Write: 41, Read: 3 },
    directions: { Incoming: 2 },
    dpts: { '1.001': 8, '5.001': 1 },
  };
  const filters = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3', '1.2.4'],
    targets: ['0/1/2'],
    types: ['Write'],
    directions: ['Incoming'],
    dpts: ['1.001'],
  };
  expect(sumCategoryMarkedTelegramCounts(filters, 'sources', counts)).toBe(15);
  expect(sumCategoryMarkedTelegramCounts(filters, 'targets', counts)).toBe(7);
  expect(sumCategoryMarkedTelegramCounts(filters, 'types', counts)).toBe(43);
  expect(sumCategoryMarkedTelegramCounts(filters, 'dpts', counts)).toBe(8);
  expect(sumCategoryMarkedTelegramCounts(filters, 'sources', undefined)).toBeUndefined();
});

test('widestFilterCount accounts for always-dual x/y label width', () => {
  const counts = {
    ...emptyCounts(),
    sources: { '1.1.1': 12 },
    targets: { '0/1/2': 3 },
  };
  expect(widestFilterCount(counts)).toBe(2); // "12"
  const filtered = {
    ...emptyCounts(),
    sources: { '1.1.1': 4 },
    targets: { '0/1/2': 3 },
  };
  // Always dual while SP filter is on: "4 / 12" and "3 / 3".
  expect(widestFilterCount(counts, filtered)).toBe(6);
  // x === 0 still dual: "0 / 12".
  expect(widestFilterCount(counts, {
    ...emptyCounts(),
    sources: { '1.1.1': 0 },
    targets: { '0/1/2': 0 },
  })).toBe(6);
});
