/* eslint-disable react-refresh/only-export-components -- count helpers and the width context live beside the badges that use them */
import React, { useContext } from 'react';

/**
 * Width of one right-hand badge column from the largest numeric count
 * (Focus and other single-number columns). `ch` uses the column's 0.65rem digits.
 */
export function badgeColumnWidth(maxValue: number): string {
  const digits = Math.max(1, String(Math.max(0, Math.trunc(maxValue))).length);
  return `max(1.8rem, ${digits}ch + 1rem)`;
}

/** Same column width from an explicit character count (filter `x/y` labels). */
export function badgeColumnWidthFromChars(chars: number): string {
  const n = Math.max(1, Math.trunc(chars));
  return `max(1.8rem, ${n}ch + 1rem)`;
}

/**
 * Plain-text badge label for width math, or null when the badge is hidden.
 * - No SP filter (`x` omitted): show y when y > 0.
 * - SP filter on: always `x / y` (including x === 0); hide only when y ≤ 0 and x ≤ 0.
 */
export function filterCountLabel(y: number, x?: number): string | null {
  if (x != null) {
    if (y <= 0 && x <= 0) return null;
    return `${x} / ${y}`;
  }
  if (y <= 0) return null;
  return String(y);
}

/** Sum of filtered-buffer tallies (x) for the marked keys of one category. */
export function sumMarkedFilterCounts(
  filteredBuffer: Record<string, number> | undefined,
  markedKeys: readonly string[],
): number {
  if (filteredBuffer == null) return 0;
  let sum = 0;
  for (const key of markedKeys) sum += filteredBuffer[key] ?? 0;
  return sum;
}

/**
 * Sum of telegram tallies for checked leaves in one filter category.
 * `undefined` while the counts payload is absent (no badge).
 * Type includes direction leaves from the directions map.
 */
export function sumCategoryMarkedTelegramCounts(
  filters: {
    sources: readonly string[];
    targets: readonly string[];
    types: readonly string[];
    directions: readonly string[];
    dpts: readonly string[];
  },
  section: 'sources' | 'targets' | 'types' | 'dpts',
  counts: {
    sources: Record<string, number>;
    targets: Record<string, number>;
    types: Record<string, number>;
    directions: Record<string, number>;
    dpts: Record<string, number>;
  } | undefined,
): number | undefined {
  if (counts == null) return undefined;
  if (section === 'sources') return sumMarkedFilterCounts(counts.sources, filters.sources);
  if (section === 'targets') return sumMarkedFilterCounts(counts.targets, filters.targets);
  if (section === 'dpts') return sumMarkedFilterCounts(counts.dpts, filters.dpts);
  return sumMarkedFilterCounts(counts.types, filters.types)
    + sumMarkedFilterCounts(counts.directions, filters.directions);
}

/** Widest badge label length across buffer (y) + filtered-buffer (x) count maps. */
export function widestFilterCount(
  /** y — unfiltered buffer tallies (incl. pause backlog). */
  bufferCounts: {
    sources: Record<string, number>;
    targets: Record<string, number>;
    types: Record<string, number>;
    directions: Record<string, number>;
    dpts: Record<string, number>;
  } | undefined,
  /** x — SP-filtered buffer tallies (incl. pause backlog). */
  filteredBufferCounts?: {
    sources: Record<string, number>;
    targets: Record<string, number>;
    types: Record<string, number>;
    directions: Record<string, number>;
    dpts: Record<string, number>;
  } | undefined,
): number {
  if (!bufferCounts) return 1;
  let max = 1;
  const bump = (y: number, x: number | undefined) => {
    const label = filterCountLabel(y, x);
    if (label && label.length > max) max = label.length;
  };
  const walk = (yMap: Record<string, number>, xMap: Record<string, number> | undefined) => {
    for (const [key, y] of Object.entries(yMap)) {
      bump(y, xMap ? (xMap[key] ?? 0) : undefined);
    }
  };
  walk(bufferCounts.sources, filteredBufferCounts?.sources);
  walk(bufferCounts.targets, filteredBufferCounts?.targets);
  walk(bufferCounts.types, filteredBufferCounts?.types);
  walk(bufferCounts.directions, filteredBufferCounts?.directions);
  // Includes bare DPT mains ("1") already aggregated by tally — group badges
  // read those keys directly, so no extra subtype re-sum.
  walk(bufferCounts.dpts, filteredBufferCounts?.dpts);
  return max;
}

/** Widest live count across a filter-panel counts payload (incl. DPT main aggregates). */
export const FilterBadgeMaxContext = React.createContext<number | null>(null);

/** Raises the badge-column size to `max` without shrinking a wider parent scope. */
export const BadgeColumnScope: React.FC<{ max: number; children: React.ReactNode }> = ({ max, children }) => {
  const parent = useContext(FilterBadgeMaxContext) ?? 0;
  return (
    <FilterBadgeMaxContext.Provider value={Math.max(parent, max)}>
      {children}
    </FilterBadgeMaxContext.Provider>
  );
};

/** Fixed column for a telegram or database badge. Empty columns stay reserved. */
export const BadgeColumn: React.FC<{ children?: React.ReactNode }> = ({ children }) => {
  const max = useContext(FilterBadgeMaxContext) ?? 0;
  return (
    <span
      data-badge-slot=""
      style={{
        width: badgeColumnWidthFromChars(max),
        flexShrink: 0,
        display: 'inline-flex',
        justifyContent: 'flex-end',
        alignItems: 'center',
        fontSize: '0.65rem',
        fontWeight: 600,
      }}
    >
      {children}
    </span>
  );
};

/** Look of one count pill. Shared by the filter-panel and focus-panel leaves. */
export const COUNT_PILL_STYLE: React.CSSProperties = {
  fontSize: '0.65rem', fontWeight: 600, minWidth: '1.8rem', textAlign: 'center',
  padding: '0.1rem 0.4rem', borderRadius: '999px', flexShrink: 0,
  background: 'rgba(99,102,241,0.15)',
  color: 'var(--accent-primary)',
  border: '1px solid rgba(99,102,241,0.3)',
};

/** Text color of the x half in dual `x / y` badges. */
export const FILTER_COUNT_X_COLOR = 'var(--text-dim)';

/**
 * Filter-panel count pill.
 * - **y** — hits in the unfiltered buffer (incl. pause) for this leaf/group
 * - **x** — hits in the SP-filtered buffer (omit when no SP filter)
 * - With SP filter: always `x / y` (including x === 0)
 * - Without SP filter: show y when y > 0
 * - `showZero`: leaf rows also show a loaded 0. Group and header totals stay blank at 0.
 * Branch badges pass summed leaf y/x; {@link BadgeColumn} still reserves width.
 */
export const FilterCountBadge: React.FC<{
  y: number;
  x?: number;
  /** Leaf rows keep a visible 0. Group and header badges omit a zero total. */
  showZero?: boolean;
}> = ({ y, x, showZero = false }) => {
  const blank = x != null ? (y <= 0 && x <= 0) : y <= 0;
  if (blank && !showZero) return null;
  // Fill the reserved column. A shorter tally then stays on the same right
  // edge instead of recentering a shrink-wrapped pill.
  const pillStyle: React.CSSProperties = {
    ...COUNT_PILL_STYLE,
    width: '100%',
    boxSizing: 'border-box',
    textAlign: 'right',
    fontVariantNumeric: 'tabular-nums',
  };
  if (x != null) {
    return (
      <span style={pillStyle}>
        <span style={{ color: FILTER_COUNT_X_COLOR }}>{x}</span>
        <span style={{ color: '#fff' }}>{' / '}</span>
        <span>{y}</span>
      </span>
    );
  }
  return <span style={pillStyle}>{y}</span>;
};

/** Sum of leaf counts under a tree group. `undefined` while counts are absent. */
export function sumLeafCounts(
  addresses: readonly string[],
  counts: Record<string, number> | undefined,
): number | undefined {
  if (counts == null) return undefined;
  let sum = 0;
  const seen = new Set<string>();
  for (const address of addresses) {
    if (seen.has(address)) continue;
    seen.add(address);
    sum += counts[address] ?? 0;
  }
  return sum;
}
