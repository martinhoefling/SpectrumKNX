import { describe, it, expect } from 'vitest';
import {
  chartLockKey,
  splitLockedBuckets,
  toggleSegmentLock,
  normalizeSegments,
  mergeUnlockedNeighbors,
} from './chartLock';
import type { ChartBucket, ChartSeries } from '../hooks/useChartData';

const series = (address: string): ChartSeries => ({
  address, name: address, data: [1], real: [true], keys: ['k'], views: [{ value_numeric: 1 }],
});

const bucket = (unit: string, addresses: string[]): ChartBucket => ({
  unit, isBinary: false, isEvents: false, isScenes: false, timestamps: [1000], series: addresses.map(series),
});

describe('normalizeSegments', () => {
  it('treats empty state as one unlocked chart', () => {
    expect(normalizeSegments(undefined, 3)).toEqual([{ end: 3, locked: false }]);
  });

  it('appends an unlocked open tail when the last segment is locked', () => {
    expect(normalizeSegments([{ end: 2, locked: true }], 4)).toEqual([
      { end: 2, locked: true },
      { end: 4, locked: false },
    ]);
  });

  it('extends an unlocked last segment when new GAs arrive', () => {
    expect(normalizeSegments([{ end: 2, locked: false }], 4)).toEqual([
      { end: 4, locked: false },
    ]);
  });
});

describe('mergeUnlockedNeighbors', () => {
  it('merges adjacent unlocked segments only', () => {
    expect(mergeUnlockedNeighbors([
      { end: 1, locked: false },
      { end: 2, locked: false },
      { end: 4, locked: true },
    ])).toEqual([
      { end: 2, locked: false },
      { end: 4, locked: true },
    ]);
  });

  it('does not merge across a locked segment', () => {
    expect(mergeUnlockedNeighbors([
      { end: 1, locked: false },
      { end: 3, locked: true },
      { end: 4, locked: false },
    ])).toEqual([
      { end: 1, locked: false },
      { end: 3, locked: true },
      { end: 4, locked: false },
    ]);
  });
});

describe('toggleSegmentLock', () => {
  it('locks the open chart at lockEnd', () => {
    expect(toggleSegmentLock([], 2, false, 2)).toEqual([{ end: 2, locked: true }]);
  });

  it('unlocking a sole locked chart clears locks', () => {
    expect(toggleSegmentLock([{ end: 2, locked: true }], 2, true, 2)).toEqual([]);
  });

  it('unlocking an earlier chart does not absorb GAs from a still-locked later chart', () => {
    const next = toggleSegmentLock(
      [{ end: 1, locked: true }, { end: 3, locked: true }],
      1,
      true,
      3,
    );
    expect(next).toEqual([
      { end: 1, locked: false },
      { end: 3, locked: true },
    ]);
    const out = splitLockedBuckets(
      [bucket('lx', ['1/1/1', '1/1/2', '1/1/3'])],
      ['1/1/1', '1/1/2', '1/1/3'],
      { '1/1/1': 'lx', '1/1/2': 'lx', '1/1/3': 'lx' },
      { lx: next },
    );
    expect(out).toHaveLength(2);
    expect(out[0].bucket.series.map(s => s.address)).toEqual(['1/1/1']);
    expect(out[0]).toMatchObject({ locked: false, lockEnd: 1 });
    expect(out[1].bucket.series.map(s => s.address)).toEqual(['1/1/2', '1/1/3']);
    expect(out[1]).toMatchObject({ locked: true, lockEnd: 3 });
  });

  it('unlocking merges only with neighboring unlocked charts of the same metric', () => {
    const next = toggleSegmentLock(
      [{ end: 1, locked: false }, { end: 2, locked: true }, { end: 4, locked: false }],
      2,
      true,
      4,
    );
    // Unlock middle → merge with both unlocked neighbors into one open chart.
    expect(next).toEqual([]);
  });
});

describe('splitLockedBuckets', () => {
  it('passes through a bucket with no lock segments unchanged, as a single group', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2'])];
    const out = splitLockedBuckets(buckets, ['1/1/1', '1/1/2'], { '1/1/1': 'lx', '1/1/2': 'lx' }, {});
    expect(out).toHaveLength(1);
    expect(out[0].bucket.series.map(s => s.address)).toEqual(['1/1/1', '1/1/2']);
    expect(out[0]).toMatchObject({
      groupIndex: 1, groupCount: 1, isLatest: true, locked: false, lockEnd: 2,
    });
  });

  it('reorders an unlocked bucket to selection order too, not arrival order', () => {
    const buckets = [bucket('lx', ['1/1/3', '1/1/1', '1/1/2'])];
    const addressToUnit = { '1/1/1': 'lx', '1/1/2': 'lx', '1/1/3': 'lx' };
    const out = splitLockedBuckets(buckets, ['1/1/2', '1/1/1', '1/1/3'], addressToUnit, {});
    expect(out[0].bucket.series.map(s => s.address)).toEqual(['1/1/2', '1/1/1', '1/1/3']);
  });

  it('splits a locked unit into two charts by selection order', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2', '1/1/3'])];
    const addressToUnit = { '1/1/1': 'lx', '1/1/2': 'lx', '1/1/3': 'lx' };
    const out = splitLockedBuckets(
      buckets, ['1/1/1', '1/1/2', '1/1/3'], addressToUnit,
      { lx: [{ end: 2, locked: true }] },
    );

    expect(out).toHaveLength(2);
    expect(out[0].bucket.series.map(s => s.address)).toEqual(['1/1/1', '1/1/2']);
    expect(out[0]).toMatchObject({ groupIndex: 1, groupCount: 2, isLatest: false, locked: true, lockEnd: 2 });
    expect(out[1].bucket.series.map(s => s.address)).toEqual(['1/1/3']);
    expect(out[1]).toMatchObject({ groupIndex: 2, groupCount: 2, isLatest: true, locked: false, lockEnd: 3 });
  });

  it('marks the latest chart locked when its segment closes the selection', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2'])];
    const addressToUnit = { '1/1/1': 'lx', '1/1/2': 'lx' };
    const out = splitLockedBuckets(
      buckets, ['1/1/1', '1/1/2'], addressToUnit,
      { lx: [{ end: 2, locked: true }] },
    );
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ isLatest: true, locked: true, lockEnd: 2 });
  });

  it('respects selection order, not the bucket series array order', () => {
    const buckets = [bucket('lx', ['1/1/3', '1/1/1', '1/1/2'])];
    const addressToUnit = { '1/1/1': 'lx', '1/1/2': 'lx', '1/1/3': 'lx' };
    const out = splitLockedBuckets(
      buckets, ['1/1/2', '1/1/1', '1/1/3'], addressToUnit,
      { lx: [{ end: 2, locked: true }] },
    );

    expect(out[0].bucket.series.map(s => s.address)).toEqual(['1/1/2', '1/1/1']);
    expect(out[1].bucket.series.map(s => s.address)).toEqual(['1/1/3']);
  });

  it('supports multiple locks, producing three charts', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2', '1/1/3', '1/1/4'])];
    const addressToUnit = Object.fromEntries(['1/1/1', '1/1/2', '1/1/3', '1/1/4'].map(a => [a, 'lx']));
    const out = splitLockedBuckets(
      buckets, ['1/1/1', '1/1/2', '1/1/3', '1/1/4'], addressToUnit,
      { lx: [{ end: 1, locked: true }, { end: 3, locked: true }] },
    );

    expect(out).toHaveLength(3);
    expect(out.map(g => g.bucket.series.map(s => s.address))).toEqual([
      ['1/1/1'], ['1/1/2', '1/1/3'], ['1/1/4'],
    ]);
    expect(out.map(g => g.isLatest)).toEqual([false, false, true]);
    expect(out.map(g => g.locked)).toEqual([true, true, false]);
  });

  it('leaves other units alone', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2']), bucket('°C', ['1/1/3'])];
    const addressToUnit = { '1/1/1': 'lx', '1/1/2': 'lx', '1/1/3': '°C' };
    const out = splitLockedBuckets(
      buckets, ['1/1/1', '1/1/2', '1/1/3'], addressToUnit,
      { lx: [{ end: 1, locked: true }] },
    );

    expect(out).toHaveLength(3);
    expect(out.find(g => g.bucket.unit === '°C')).toMatchObject({ groupIndex: 1, groupCount: 1 });
  });

  it('produces unique keys across split groups', () => {
    const buckets = [bucket('lx', ['1/1/1', '1/1/2'])];
    const out = splitLockedBuckets(
      buckets, ['1/1/1', '1/1/2'], { '1/1/1': 'lx', '1/1/2': 'lx' },
      { lx: [{ end: 1, locked: true }] },
    );
    expect(new Set(out.map(g => g.key)).size).toBe(out.length);
  });

  it('scopes lock segments to an Obergruppe so unlock cannot merge across outer groups', () => {
    const living = bucket('lx', ['1/1/1', '1/1/2']);
    const kitchen = bucket('lx', ['1/1/3', '1/1/4']);
    const addressToUnit = Object.fromEntries(
      ['1/1/1', '1/1/2', '1/1/3', '1/1/4'].map(a => [a, 'lx']),
    );
    const locks = {
      [chartLockKey('lx', 'living')]: [{ end: 1, locked: true }],
      [chartLockKey('lx', 'kitchen')]: [{ end: 1, locked: true }],
    };
    const livingOut = splitLockedBuckets(
      [living], ['1/1/1', '1/1/2', '1/1/3', '1/1/4'], addressToUnit, locks, 'living',
    );
    const kitchenOut = splitLockedBuckets(
      [kitchen], ['1/1/1', '1/1/2', '1/1/3', '1/1/4'], addressToUnit, locks, 'kitchen',
    );

    expect(livingOut.map(g => g.bucket.series.map(s => s.address))).toEqual([
      ['1/1/1'], ['1/1/2'],
    ]);
    expect(kitchenOut.map(g => g.bucket.series.map(s => s.address))).toEqual([
      ['1/1/3'], ['1/1/4'],
    ]);
    expect(livingOut[0].lockKey).toBe('living::lx');
    expect(kitchenOut[0].lockKey).toBe('kitchen::lx');

    // Unlock living's first chart — kitchen stays split.
    const nextLiving = toggleSegmentLock(locks['living::lx'], 1, true, 2);
    const livingMerged = splitLockedBuckets(
      [living], ['1/1/1', '1/1/2', '1/1/3', '1/1/4'], addressToUnit,
      { ...locks, 'living::lx': nextLiving }, 'living',
    );
    expect(livingMerged).toHaveLength(1);
    expect(livingMerged[0].bucket.series.map(s => s.address)).toEqual(['1/1/1', '1/1/2']);
    const kitchenStill = splitLockedBuckets(
      [kitchen], ['1/1/1', '1/1/2', '1/1/3', '1/1/4'], addressToUnit,
      { ...locks, 'living::lx': nextLiving }, 'kitchen',
    );
    expect(kitchenStill).toHaveLength(2);
  });
});
