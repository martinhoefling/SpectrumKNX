/**
 * Virtualizer item keys for the telegram list, kept next to the rows.
 *
 * The virtualizer asks for the key of every row whenever the list changes. As
 * a function of the row that is a string built per row per update — for a full
 * buffer, a hundred thousand concatenations for one new telegram. Held as an
 * array, a prepend / tail drop copies the keys of the rows that stayed and
 * builds only those of the new rows.
 */

interface Keyed {
  timestamp: string;
  source_address: string;
  target_address: string;
  raw_hex?: string | null;
}

export interface RowKeys {
  keys: string[];
  /**
   * A row without raw data is told apart by its position. Its key then changes
   * with every row inserted above it, so such a list is never patched.
   */
  positional: boolean;
}

/** Key of one row: the telegram's identity, its position only without raw data. */
export function rowKey(t: Keyed, index: number): string {
  return `${t.timestamp}-${t.source_address}-${t.target_address}-${t.raw_hex || index}`;
}

export function buildRowKeys(rows: readonly Keyed[]): RowKeys {
  const keys = new Array<string>(rows.length);
  let positional = false;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    if (!t.raw_hex) positional = true;
    keys[i] = rowKey(t, i);
  }
  return { keys, positional };
}

/**
 * Keys for `rows`, which is the previous list with the run
 * `[prevFrom, prevFrom + keep)` moved to `dest` and new rows only outside it
 * (the shape of a list edge). Returns null when the previous keys cannot be
 * carried over; the caller then builds them all.
 */
export function patchRowKeys(
  rows: readonly Keyed[],
  prev: RowKeys,
  edge: { prevFrom: number; dest: number; keep: number },
): RowKeys | null {
  if (prev.positional) return null;
  const { prevFrom, dest, keep } = edge;
  if (prevFrom < 0 || dest < 0 || keep < 0) return null;
  if (prevFrom + keep > prev.keys.length || dest + keep > rows.length) return null;
  const keys = new Array<string>(rows.length);
  for (let i = 0; i < dest; i++) {
    const t = rows[i];
    if (!t.raw_hex) return null;
    keys[i] = rowKey(t, i);
  }
  for (let i = 0; i < keep; i++) keys[dest + i] = prev.keys[prevFrom + i];
  for (let i = dest + keep; i < rows.length; i++) {
    const t = rows[i];
    if (!t.raw_hex) return null;
    keys[i] = rowKey(t, i);
  }
  return { keys, positional: false };
}
