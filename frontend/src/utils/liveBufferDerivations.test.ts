// What the panes derive from the live buffer is stepped from the buffer before
// (see listMemo). These tests walk a buffer through the edits a live session
// makes and hold every stepped result against one made from scratch.
import { describe, expect, test } from 'vitest';
import {
  addressesFromSpMatchingTelegrams,
  countFacetFilterOptions,
  countFilterOptions,
  DEFAULT_FILTERS,
  focusAddressesFromAppliedFilters,
  type ActiveFilters,
  type FilterOption,
} from '../types/filters';
import type { Telegram } from '../hooks/useWebSocket';
import {
  buildDeviceToGasMapFromTelegrams,
  buildGaToDevicesMapFromTelegrams,
} from './filterProjectTrees';
import { classifyReadsInBuffer } from './groupValueEvents';
import { tagListEdge } from './listEdge';

/** Deterministic pseudo-random numbers in [0, 1). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const T0 = Date.parse('2026-07-16T10:00:00.000Z');

function telegramSource(seed: number, opts: { reads: number; gas: number; pas: number }) {
  const r = rng(seed);
  let clock = T0;
  const next = (): Telegram => {
    // Mostly forward in time; now and then the same instant or a step back.
    clock += r() < 0.15 ? 0 : r() < 0.05 ? -500 : Math.floor(r() * 2000);
    const ga = r() < 0.02 ? '' : `1/${Math.floor(r() * 3)}/${Math.floor(r() * opts.gas)}`;
    const pa = r() < 0.02 ? '' : `1.1.${Math.floor(r() * opts.pas)}`;
    const roll = r();
    const simplified = roll < opts.reads ? 'Read' : roll < opts.reads * 2 ? 'Response' : 'Write';
    const t: Telegram = {
      timestamp: new Date(clock).toISOString(),
      source_address: pa,
      target_address: ga,
      direction: r() < 0.5 ? 'Incoming' : 'Outgoing',
      telegram_type: `GroupValue${simplified}`,
      simplified_type: simplified,
      dpt: null, dpt_main: null, dpt_sub: null, dpt_name: null,
      value_numeric: null, value_json: null, raw_data: null,
    };
    if (simplified !== 'Read') {
      const kind = Math.floor(r() * 4);
      if (kind === 0) Object.assign(t, { dpt_main: 9, dpt_sub: 1, value_numeric: 21 });
      else if (kind === 1) Object.assign(t, { dpt_main: 1, dpt_sub: 1, value_numeric: 1 });
      else if (kind === 2) Object.assign(t, { dpt_main: 9, dpt_sub: 4, value_numeric: 500 });
    }
    return t;
  };
  return { r, next };
}

/** The next buffer of a live session: tagged like the cache tags it, or not at all. */
function editBuffer(buffer: Telegram[], src: ReturnType<typeof telegramSource>, cap: number): Telegram[] {
  const head: Telegram[] = [];
  const arrivals = Math.floor(src.r() * 4);
  for (let i = 0; i < arrivals; i++) head.unshift(src.next());
  const roll = src.r();
  if (roll < 0.04) {
    // History loaded behind the buffer.
    const older = [src.next(), src.next()];
    return tagListEdge([...head, ...buffer, ...older], buffer, 0, head.length, buffer.length);
  }
  if (roll < 0.08) {
    // The front of the buffer dropped.
    const from = Math.min(2, buffer.length);
    return tagListEdge([...head, ...buffer.slice(from)], buffer, from, head.length, buffer.length - from);
  }
  if (roll < 0.12) return [...head, ...buffer];
  const keep = Math.min(buffer.length, Math.max(0, cap - head.length - Math.floor(src.r() * 3)));
  return tagListEdge([...head, ...buffer.slice(0, keep)], buffer, 0, head.length, keep);
}

/** The same telegrams as new objects in a new array: nothing is known about it. */
const fresh = (buffer: readonly Telegram[]): Telegram[] => buffer.map(t => ({ ...t }));

const byKey = <V,>(m: Map<string, V>) => Object.fromEntries(
  [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
);
const sorted = (xs: readonly string[]) => [...xs].sort();

const filters = (o: Partial<ActiveFilters>): ActiveFilters => ({ ...DEFAULT_FILTERS, ...o });
const APPLIED: ActiveFilters[][] = [
  [filters({ targets: ['1/0/1', '1/1/2', '1/2/0'] })],
  [filters({ sources: ['1.1.1'], types: ['Write'] }), filters({ types: ['Read:unanswered', 'Response'], dpts: ['9'] })],
  [filters({ types: ['Read:answered:one', 'Read:unanswered'] })],
  [filters({ directions: ['Incoming'], dpts: ['1.001', '9'] })],
];
const sources: FilterOption[] = [{ address: '1.1.1', name: 'Dev 1' }, { address: '1.1.3', name: 'Dev 3' }];
const targets: FilterOption[] = [{ address: '1/1/1', name: 'GA 1', main: 9, sub: 1 }, { address: '1/2/2', name: 'GA 2' }];

describe.each([
  { name: 'without Reads', reads: 0, gas: 6, pas: 4 },
  { name: 'few Reads', reads: 0.02, gas: 6, pas: 4 },
  { name: 'many Reads', reads: 0.25, gas: 3, pas: 3 },
  { name: 'many addresses', reads: 0.01, gas: 40, pas: 25 },
])('a live buffer $name', ({ reads, gas, pas }) => {
  test.each([1, 2, 3, 4])('seed %i: every step equals a pass over the whole buffer', seed => {
    const src = telegramSource(seed * 97, { reads, gas, pas });
    const applied = APPLIED[seed % APPLIED.length];
    let buffer: Telegram[] = [];
    for (let i = 0; i < 60; i++) buffer.unshift(src.next());

    for (let step = 0; step < 200; step++) {
      buffer = editBuffer(buffer, src, 80);
      // A throttled reader does not see every buffer.
      if (src.r() < 0.2) continue;
      const whole = fresh(buffer);

      expect(byKey(classifyReadsInBuffer(buffer))).toEqual(byKey(classifyReadsInBuffer(whole)));
      expect(countFilterOptions(buffer)).toEqual(countFilterOptions(whole));
      expect(countFacetFilterOptions(buffer, applied)).toEqual(countFacetFilterOptions(whole, applied));

      const matched = addressesFromSpMatchingTelegrams(buffer, applied);
      const matchedWhole = addressesFromSpMatchingTelegrams(whole, applied);
      expect(sorted(matched.sources)).toEqual(sorted(matchedWhole.sources));
      expect(sorted(matched.targets)).toEqual(sorted(matchedWhole.targets));

      expect(byKey(buildDeviceToGasMapFromTelegrams(buffer, targets)))
        .toEqual(byKey(buildDeviceToGasMapFromTelegrams(whole, targets)));
      expect(byKey(buildGaToDevicesMapFromTelegrams(buffer, sources)))
        .toEqual(byKey(buildGaToDevicesMapFromTelegrams(whole, sources)));
    }
  });
});

describe('results that stay the same object', () => {
  const write = (s: number, pa: string, ga: string): Telegram => ({
    timestamp: new Date(T0 + s * 1000).toISOString(),
    source_address: pa,
    target_address: ga,
    telegram_type: 'GroupValueWrite',
    simplified_type: 'Write',
    dpt: null, dpt_main: 9, dpt_sub: 1, dpt_name: null,
    value_numeric: 20, value_json: null, raw_data: null,
  });
  const read = (s: number, ga: string): Telegram => ({
    ...write(s, '1.1.9', ga), telegram_type: 'GroupValueRead', simplified_type: 'Read', value_numeric: null,
  });
  const prepend = (buffer: Telegram[], ...head: Telegram[]) => (
    tagListEdge([...head, ...buffer], buffer, 0, head.length, buffer.length)
  );

  test('one buffer asked twice is tallied and classified once', () => {
    const buffer = [write(2, '1.1.1', '1/1/1'), read(1, '1/1/1')];
    expect(countFilterOptions(buffer)).toBe(countFilterOptions(buffer));
    expect(classifyReadsInBuffer(buffer)).toBe(classifyReadsInBuffer(buffer));
  });

  test('read outcomes stay until a Read or Response arrives', () => {
    const buffer = [write(2, '1.1.1', '1/1/1'), read(1, '1/1/1')];
    const outcomes = classifyReadsInBuffer(buffer);
    const withWrite = prepend(buffer, write(3, '1.1.1', '1/1/2'));
    expect(classifyReadsInBuffer(withWrite)).toBe(outcomes);

    const response: Telegram = { ...write(4, '1.1.2', '1/1/1'), telegram_type: 'GroupValueResponse', simplified_type: 'Response' };
    const withResponse = prepend(withWrite, response);
    const answered = classifyReadsInBuffer(withResponse);
    expect(answered).not.toBe(outcomes);
    expect([...answered.values()]).toEqual(['answered-one']);
  });

  test('association maps stay while the same pairs are in the buffer', () => {
    const buffer = [write(2, '1.1.1', '1/1/1'), write(1, '1.1.2', '1/1/2')];
    const deviceToGas = buildDeviceToGasMapFromTelegrams(buffer, targets);
    const gaToDevices = buildGaToDevicesMapFromTelegrams(buffer, sources);

    const samePairs = prepend(buffer, write(3, '1.1.1', '1/1/1'));
    expect(buildDeviceToGasMapFromTelegrams(samePairs, targets)).toBe(deviceToGas);
    expect(buildGaToDevicesMapFromTelegrams(samePairs, sources)).toBe(gaToDevices);

    const newPair = prepend(samePairs, write(4, '1.1.1', '1/1/2'));
    const grown = buildDeviceToGasMapFromTelegrams(newPair, targets);
    expect(grown).not.toBe(deviceToGas);
    expect(grown.get('1.1.1')?.map(l => l.address)).toEqual(['1/1/1', '1/1/2']);

    // The pair's last telegram leaves the buffer: the link goes with it.
    const dropped = tagListEdge(newPair.slice(0, 3), newPair, 0, 0, 3);
    expect(buildDeviceToGasMapFromTelegrams(dropped, targets).has('1.1.2')).toBe(false);
  });

  test('association maps follow the list of known addresses', () => {
    const buffer = [write(1, '1.1.1', '1/1/1')];
    const first = buildGaToDevicesMapFromTelegrams(buffer, sources);
    const renamed: FilterOption[] = [{ address: '1.1.1', name: 'Renamed' }];
    const second = buildGaToDevicesMapFromTelegrams(buffer, renamed);
    expect(first.get('1/1/1')?.[0].name).toBe('Dev 1');
    expect(second.get('1/1/1')?.[0].name).toBe('Renamed');
  });

  test('focus limits stay while the same addresses match', () => {
    const applied = [filters({ targets: ['1/1/1'] })];
    const buffer = [write(2, '1.1.1', '1/1/1'), write(1, '1.1.2', '1/1/2')];
    const limits = focusAddressesFromAppliedFilters(applied, buffer);
    expect(limits).toEqual({ sources: ['1.1.1'], targets: ['1/1/1'] });

    const unmatched = prepend(buffer, write(3, '1.1.3', '1/1/2'));
    expect(focusAddressesFromAppliedFilters(applied, unmatched)).toBe(limits);
    const sameSender = prepend(unmatched, write(4, '1.1.1', '1/1/1'));
    expect(focusAddressesFromAppliedFilters(applied, sameSender)).toBe(limits);

    const newSender = prepend(sameSender, write(5, '1.1.4', '1/1/1'));
    const widened = focusAddressesFromAppliedFilters(applied, newSender);
    expect(sorted(widened.sources)).toEqual(['1.1.1', '1.1.4']);

    // Other filter sets over the same buffer are matched anew.
    const other = [filters({ targets: ['1/1/2'] })];
    expect(sorted(focusAddressesFromAppliedFilters(other, newSender).sources)).toEqual(['1.1.2', '1.1.3']);
  });
});
