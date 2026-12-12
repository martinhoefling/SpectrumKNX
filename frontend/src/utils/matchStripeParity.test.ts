import { expect, test } from 'vitest';
import {
  assignMatchStripeParity,
  patchMatchStripeParity,
  patchStripeKeys,
} from './matchStripeParity';

test('assigns alternating parity on a fresh primary list', () => {
  const { parityAt, next } = assignMatchStripeParity(
    ['a', 'b', 'c'],
    () => false,
    new Map(),
  );
  expect([...parityAt]).toEqual([0, 1, 0]);
  expect(next.get('a')).toBe(0);
  expect(next.get('b')).toBe(1);
  expect(next.get('c')).toBe(0);
});

test('skips context keys and keeps primary parity when context is inserted', () => {
  const prev = assignMatchStripeParity(['a', 'b', 'c'], () => false, new Map()).next;
  const ctx = new Set(['x', 'y']);
  const { parityAt, next } = assignMatchStripeParity(
    ['a', 'x', 'b', 'y', 'c'],
    k => ctx.has(k),
    prev,
  );
  expect(parityAt[0]).toBe(0); // a
  expect(parityAt[1]).toBe(-1); // x context
  expect(parityAt[2]).toBe(1); // b
  expect(parityAt[3]).toBe(-1); // y context
  expect(parityAt[4]).toBe(0); // c
  expect(next.get('a')).toBe(0);
  expect(next.get('b')).toBe(1);
  expect(next.get('c')).toBe(0);
});

test('removing context rows does not flip primary parity', () => {
  const ctx = new Set(['x']);
  const withCtx = assignMatchStripeParity(
    ['a', 'x', 'b', 'c'],
    k => ctx.has(k),
    new Map(),
  );
  const without = assignMatchStripeParity(
    ['a', 'b', 'c'],
    () => false,
    withCtx.next,
  );
  expect(without.next.get('a')).toBe(withCtx.next.get('a'));
  expect(without.next.get('b')).toBe(withCtx.next.get('b'));
  expect(without.next.get('c')).toBe(withCtx.next.get('c'));
});

test('live prepend of a new primary row takes the opposite of the former edge', () => {
  const prev = assignMatchStripeParity(['a', 'b'], () => false, new Map()).next;
  expect(prev.get('a')).toBe(0);
  const { next, parityAt } = assignMatchStripeParity(
    ['n', 'a', 'b'],
    () => false,
    prev,
  );
  expect(next.get('a')).toBe(0);
  expect(next.get('b')).toBe(1);
  expect(next.get('n')).toBe(1); // opposite of a
  expect([...parityAt]).toEqual([1, 0, 1]);
});

test('visible SP primaries always alternate when a primary is temporarily hidden', () => {
  const full = assignMatchStripeParity(['a', 'b', 'c'], () => false, new Map());
  expect([...full.parityAt]).toEqual([0, 1, 0]);
  // SP/QF hides b — remaining visibles must still zebra.
  const filtered = assignMatchStripeParity(['a', 'c'], () => false, full.next);
  expect([...filtered.parityAt]).toEqual([0, 1]);
  expect(filtered.next.get('a')).toBe(0);
  expect(filtered.next.get('c')).toBe(1);
  expect(filtered.next.get('b')).toBe(1); // retained while off-screen
  // b returns — phase from a restores the original pack.
  const restored = assignMatchStripeParity(['a', 'b', 'c'], () => false, filtered.next);
  expect([...restored.parityAt]).toEqual([0, 1, 0]);
});

test('QF visual-context SP row is skipped so neighbouring primaries still zebra', () => {
  const prev = assignMatchStripeParity(['a', 'b', 'c'], () => false, new Map()).next;
  const ctx = new Set(['b']); // b still an SP match, only QF-hidden → visual context
  const { parityAt, next } = assignMatchStripeParity(
    ['a', 'b', 'c'],
    k => ctx.has(k),
    prev,
  );
  expect(parityAt[0]).toBe(0);
  expect(parityAt[1]).toBe(-1); // context wash, not a zebra slot
  expect(parityAt[2]).toBe(1); // c opposite of a among visibles
  expect(next.get('b')).toBe(1); // retained for when b is primary again
});

test('only-context screen does not wipe stored primary parities', () => {
  const prev = assignMatchStripeParity(['a', 'b'], () => false, new Map()).next;
  const ctx = new Set(['x', 'y']);
  const { next } = assignMatchStripeParity(['x', 'y'], k => ctx.has(k), prev);
  expect(next.get('a')).toBe(0);
  expect(next.get('b')).toBe(1);
});

test('patchMatchStripeParity matches a full assign on live prepend', () => {
  const first = assignMatchStripeParity(['a', 'b', 'c'], () => false, new Map());
  const keys = ['n', 'a', 'b', 'c'];
  const edge = { prevFrom: 0, dest: 1, keep: 3 };
  const patched = patchMatchStripeParity(
    keys,
    () => false,
    first.next,
    first.parityAt,
    edge,
    ['a', 'b', 'c'],
  );
  expect(patched).not.toBeNull();
  const full = assignMatchStripeParity(keys, () => false, new Map(first.next));
  expect([...patched!.parityAt]).toEqual([...full.parityAt]);
  expect(patched!.next.get('n')).toBe(full.next.get('n'));
  expect(patched!.next.get('a')).toBe(0);
});

test('patchMatchStripeParity keeps primary washes when context is prepended', () => {
  const first = assignMatchStripeParity(['a', 'b'], () => false, new Map());
  const ctx = new Set(['x']);
  const keys = ['x', 'a', 'b'];
  const patched = patchMatchStripeParity(
    keys,
    k => ctx.has(k),
    first.next,
    first.parityAt,
    { prevFrom: 0, dest: 1, keep: 2 },
    ['a', 'b'],
  );
  expect(patched).not.toBeNull();
  expect([...patched!.parityAt]).toEqual([-1, 0, 1]);
  expect(patched!.next.get('a')).toBe(0);
  expect(patched!.next.get('b')).toBe(1);
});

test('patchMatchStripeParity returns null when a kept context bit flips', () => {
  const first = assignMatchStripeParity(['a', 'b'], () => false, new Map());
  const ctx = new Set(['a']);
  const patched = patchMatchStripeParity(
    ['a', 'b'],
    k => ctx.has(k),
    first.next,
    first.parityAt,
    { prevFrom: 0, dest: 0, keep: 2 },
    ['a', 'b'],
  );
  expect(patched).toBeNull();
});

test('patchStripeKeys copies the kept run and rebuilds only the dirty ends', () => {
  const prevKeys = ['a', 'b', 'c'];
  const rows = [{ id: 'n' }, { id: 'a' }, { id: 'b' }, { id: 'c' }];
  const keys = patchStripeKeys(rows, prevKeys, { prevFrom: 0, dest: 1, keep: 3 }, r => r.id);
  expect(keys).toEqual(['n', 'a', 'b', 'c']);
});
