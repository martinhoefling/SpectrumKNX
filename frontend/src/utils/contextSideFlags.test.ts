import { describe, it, expect } from 'vitest';
import {
  contextRailSigns,
  nextTriState,
  sideFlagsTristate,
  withSideKeys,
} from './contextSideFlags';

describe('sideFlagsTristate', () => {
  it('is none for an empty list and for all-off', () => {
    expect(sideFlagsTristate([])).toBe('none');
    expect(sideFlagsTristate([false, false])).toBe('none');
  });
  it('is all when every row is on, some otherwise', () => {
    expect(sideFlagsTristate([true, true])).toBe('all');
    expect(sideFlagsTristate([true, false])).toBe('some');
  });
});

describe('nextTriState', () => {
  it('cycles none → all → none', () => {
    expect(nextTriState('none')).toBe('all');
    expect(nextTriState('all')).toBe('none');
  });
  it('mixed turns on on a plain click and off with ctrl (SP checkbox map)', () => {
    expect(nextTriState('some')).toBe('all');
    expect(nextTriState('some', { ctrl: true })).toBe('none');
  });
});

describe('withSideKeys', () => {
  it('adds without duplicating and removes only the given keys', () => {
    expect(withSideKeys(['a'], ['a', 'b'], true)).toEqual(['a', 'b']);
    expect(withSideKeys(['a', 'b', 'c'], ['b'], false)).toEqual(['a', 'c']);
  });
});

describe('contextRailSigns', () => {
  const parents = [
    { ts: 1000, before: true, after: true },
  ];
  it('∧ for a row inside the − window of a later anchor', () => {
    expect(contextRailSigns(900, parents, 200, 0)).toEqual({ before: true, after: false });
    expect(contextRailSigns(700, parents, 200, 0)).toEqual({ before: false, after: false });
  });
  it('∨ for a row inside the + window of an earlier anchor', () => {
    expect(contextRailSigns(1100, parents, 0, 200)).toEqual({ before: false, after: true });
  });
  it('ignores a side that is off or has no window', () => {
    expect(contextRailSigns(900, [{ ts: 1000, before: false, after: true }], 200, 200))
      .toEqual({ before: false, after: false });
    expect(contextRailSigns(1100, parents, 200, 0)).toEqual({ before: false, after: false });
  });
});