import { findListEdge, readListEdge, type ListEdge } from './listEdge';

/**
 * What was derived from a list, kept per list.
 *
 * A live buffer is published as a new array for every few telegrams, and what
 * is derived from it (tallies, read outcomes, address pairs) is asked for by
 * several readers of the same array. Kept here, the readers share one result,
 * and the result for the next array can be made from the last one and the few
 * telegrams between them instead of from all of the buffer again.
 *
 * A list is a new array whenever its members change. Its length and both ends
 * are compared as well, so an array edited in place is not taken for known.
 */
export interface ListMemo<T, V> {
  /** The value kept for exactly this list. */
  get(list: readonly T[]): V | undefined;
  set(list: readonly T[], value: V): V;
  /**
   * The value kept for a list that `list` was edited from, and that edit.
   * Either the list it is tagged with, or the list a value was kept for last.
   */
  before(list: readonly T[]): { value: V; edge: ListEdge<T> } | null;
}

export function createListMemo<T, V>(): ListMemo<T, V> {
  interface Kept {
    length: number;
    first: T | undefined;
    last: T | undefined;
    value: V;
  }
  const kept = new WeakMap<readonly T[], Kept>();
  let latest: WeakRef<readonly T[]> | null = null;

  const get = (list: readonly T[]): V | undefined => {
    const known = kept.get(list);
    if (!known) return undefined;
    if (known.length !== list.length || known.first !== list[0] || known.last !== list[list.length - 1]) {
      return undefined;
    }
    return known.value;
  };

  return {
    get,
    set(list, value) {
      kept.set(list, { length: list.length, first: list[0], last: list[list.length - 1], value });
      latest = new WeakRef(list);
      return value;
    },
    before(list) {
      const tagged = readListEdge(list);
      if (tagged) {
        const value = get(tagged.prev);
        if (value !== undefined) return { value, edge: tagged };
      }
      // A reader that skipped lists (a throttled pane) has no tagged way back.
      const last = latest?.deref();
      if (!last || last === list || last === tagged?.prev) return null;
      const value = get(last);
      if (value === undefined) return null;
      const edge = findListEdge(list, last);
      return edge ? { value, edge } : null;
    },
  };
}
