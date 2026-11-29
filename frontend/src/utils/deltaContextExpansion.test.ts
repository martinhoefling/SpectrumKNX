import { describe, it, expect } from 'vitest';
import { expandWithDeltaContext } from './deltaContextExpansion';

interface Item {
  key: string;
  timestamp: string;
}

const item = (key: string, isoTime: string): Item => ({ key, timestamp: isoTime });
const keyOf = (i: Item) => i.key;

describe('expandWithDeltaContext', () => {
  it('with no window, returns only the matching items and no context keys', () => {
    const items = [item('a', '2024-01-01T10:00:00Z'), item('b', '2024-01-01T10:00:01Z')];
    const out = expandWithDeltaContext(items, [true, false], keyOf, new Set(), 0, 0);
    expect(out.items.map(keyOf)).toEqual(['a']);
    expect(out.contextKeys).toEqual(new Set());
  });

  it('builds no identity key when nothing is flagged', () => {
    const items = [
      item('a', '2024-01-01T10:00:00.000Z'),
      item('b', '2024-01-01T10:00:00.500Z'),
      item('c', '2024-01-01T10:00:05.000Z'),
    ];
    let keysBuilt = 0;
    const countingKeyOf = (t: (typeof items)[number]) => {
      keysBuilt++;
      return keyOf(t);
    };

    // Plain filtering: a key per telegram of the buffer would be wasted work.
    const plain = expandWithDeltaContext(items, [true, false, true], countingKeyOf, new Set(), 0, 0);
    expect(plain.items.map(keyOf)).toEqual(['a', 'c']);
    expect(keysBuilt).toBe(0);

    // With a window, only the pulled-in context rows are keyed.
    const windowed = expandWithDeltaContext(items, [true, false, false], countingKeyOf, new Set(), 0, 1000);
    expect(windowed.items.map(keyOf)).toEqual(['a', 'b']);
    expect(windowed.contextKeys).toEqual(new Set(['b']));
    expect(keysBuilt).toBe(1);
  });

  it('pulls in non-matching items within the before/after window of a match, tagged as context (#343)', () => {
    const items = [
      item('a', '2024-01-01T10:00:00.000Z'),
      item('b', '2024-01-01T10:00:00.500Z'), // +500ms of a, not matching
      item('c', '2024-01-01T10:00:05.000Z'), // +5s of a, outside window
    ];
    const out = expandWithDeltaContext(items, [true, false, false], keyOf, new Set(), 0, 1000);
    expect(out.items.map(keyOf)).toEqual(['a', 'b']);
    expect(out.contextKeys).toEqual(new Set(['b']));
  });

  it('a flagged item anchors its own window even when it does not match the filter, and is not itself context', () => {
    const items = [
      item('a', '2024-01-01T10:00:00.000Z'), // flagged, doesn't match
      item('b', '2024-01-01T10:00:00.500Z'), // near the flagged item
      item('c', '2024-01-01T10:00:10.000Z'), // far from everything
    ];
    const out = expandWithDeltaContext(items, [false, false, false], keyOf, new Set(['a']), 0, 1000);
    expect(out.items.map(keyOf)).toEqual(['a', 'b']);
    expect(out.contextKeys).toEqual(new Set(['b'])); // 'a' is flagged, not context
  });

  it('a flagged item is shown even with no window at all (before=after=0)', () => {
    const items = [item('a', '2024-01-01T10:00:00Z'), item('b', '2024-01-01T10:00:01Z')];
    const out = expandWithDeltaContext(items, [false, false], keyOf, new Set(['a']), 0, 0);
    expect(out.items.map(keyOf)).toEqual(['a']);
    expect(out.contextKeys).toEqual(new Set());
  });

  it('returns nothing when there are no matches and no flags', () => {
    const items = [item('a', '2024-01-01T10:00:00Z')];
    const out = expandWithDeltaContext(items, [false], keyOf, new Set(), 100, 100);
    expect(out.items).toEqual([]);
    expect(out.contextKeys).toEqual(new Set());
  });

  it('respects asymmetric before/after windows', () => {
    const items = [
      item('before', '2024-01-01T09:59:59.500Z'), // -500ms
      item('anchor', '2024-01-01T10:00:00.000Z'),
      item('after', '2024-01-01T10:00:00.500Z'), // +500ms
    ];
    const onlyAfter = expandWithDeltaContext(items, [false, true, false], keyOf, new Set(), 0, 1000);
    expect(onlyAfter.items.map(keyOf)).toEqual(['anchor', 'after']);
    expect(onlyAfter.contextKeys).toEqual(new Set(['after']));

    const onlyBefore = expandWithDeltaContext(items, [false, true, false], keyOf, new Set(), 1000, 0);
    expect(onlyBefore.items.map(keyOf)).toEqual(['before', 'anchor']);
    expect(onlyBefore.contextKeys).toEqual(new Set(['before']));
  });

  it('with anchorMatches off, only flagged items pull in context; matches stay visible (#319)', () => {
    const items = [
      item('m1', '2024-01-01T10:00:00.000Z'), // match, not flagged
      item('x1', '2024-01-01T10:00:00.500Z'), // near m1 only
      item('m2', '2024-01-01T10:01:00.000Z'), // match, flagged
      item('x2', '2024-01-01T10:01:00.500Z'), // near m2
    ];
    const matches = [true, false, true, false];
    const out = expandWithDeltaContext(items, matches, keyOf, new Set(['m2']), 0, 1000, false);
    expect(out.items.map(keyOf)).toEqual(['m1', 'm2', 'x2']);
    expect(out.contextKeys).toEqual(new Set(['x2']));

    const unflagged = expandWithDeltaContext(items, matches, keyOf, new Set(), 0, 1000, false);
    expect(unflagged.items.map(keyOf)).toEqual(['m1', 'm2']);
    expect(unflagged.contextKeys).toEqual(new Set());
  });

  it('covers rows inside an anchor window when the list is not time-sorted', () => {
    const items = [
      item('c', '2024-01-01T10:00:05.000Z'), // far
      item('b', '2024-01-01T10:00:00.500Z'), // +500ms of a
      item('a', '2024-01-01T10:00:00.000Z'), // match
    ];
    const out = expandWithDeltaContext(items, [false, false, true], keyOf, new Set(), 0, 1000);
    expect(out.items.map(keyOf)).toEqual(['b', 'a']);
    expect(out.contextKeys).toEqual(new Set(['b']));
  });
});

describe('expandWithDeltaContext per-side flags', () => {
  const items = [
    item('before', '2024-01-01T09:59:59.500Z'), // -500ms of the anchor
    item('anchor', '2024-01-01T10:00:00.000Z'), // flagged, no match
    item('after', '2024-01-01T10:00:00.500Z'), // +500ms of the anchor
  ];
  const none = [false, false, false];

  it('a before flag pulls in only the older rows', () => {
    const out = expandWithDeltaContext(
      items, none, keyOf, { before: new Set(['anchor']), after: new Set() }, 1000, 1000, false,
    );
    expect(out.items.map(keyOf)).toEqual(['before', 'anchor']);
    expect(out.contextKeys).toEqual(new Set(['before']));
  });

  it('an after flag pulls in only the newer rows', () => {
    const out = expandWithDeltaContext(
      items, none, keyOf, { before: new Set(), after: new Set(['anchor']) }, 1000, 1000, false,
    );
    expect(out.items.map(keyOf)).toEqual(['anchor', 'after']);
    expect(out.contextKeys).toEqual(new Set(['after']));
  });

  it('a side without a window pulls nothing, but the flagged row stays', () => {
    const out = expandWithDeltaContext(
      items, none, keyOf, { before: new Set(['anchor']), after: new Set() }, 0, 1000, false,
    );
    expect(out.items.map(keyOf)).toEqual(['anchor']);
  });

  it('both flags behave like the plain flag set', () => {
    const both = expandWithDeltaContext(
      items, none, keyOf, { before: new Set(['anchor']), after: new Set(['anchor']) }, 1000, 1000, false,
    );
    const plain = expandWithDeltaContext(items, none, keyOf, new Set(['anchor']), 1000, 1000, false);
    expect(both.items.map(keyOf)).toEqual(plain.items.map(keyOf));
    expect(both.items.map(keyOf)).toEqual(['before', 'anchor', 'after']);
  });

  it('matches anchor both sides when anchorMatches is on', () => {
    const out = expandWithDeltaContext(
      items, [false, true, false], keyOf, { before: new Set(), after: new Set() }, 1000, 1000, true,
    );
    expect(out.items.map(keyOf)).toEqual(['before', 'anchor', 'after']);
  });
});