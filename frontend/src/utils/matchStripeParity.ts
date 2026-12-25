/**
 * Zebra parity for primary (non-context) list rows.
 *
 * Only non-context rows participate. Among those currently visible, parity
 * always alternates so an active filter still reads as a consistent zebra.
 * Phase is locked to the first still-known primary so ± context insert/remove
 * and live prepend keep existing washes (#266). Off-screen primaries keep a
 * retained parity for when they return; visibles are always re-packed.
 */

/** Typed so a fresh `new Int32Array` assigns into the list cache. */
type ParityAt = Int32Array<ArrayBuffer>;

export function assignMatchStripeParity(
  keys: readonly string[],
  isContext: (key: string) => boolean,
  prev: ReadonlyMap<string, number>,
): { parityAt: ParityAt; next: Map<string, number> } {
  const parityAt = new Int32Array(keys.length);
  const matchPos: number[] = [];
  for (let i = 0; i < keys.length; i++) {
    if (isContext(keys[i]!)) {
      parityAt[i] = -1;
    } else {
      matchPos.push(i);
    }
  }

  if (matchPos.length === 0) {
    // Only context on screen — do not wipe stored primary parities.
    return { parityAt, next: new Map(prev) };
  }

  // Phase such that match m gets (m + phase) % 2. Lock to the first known.
  let phase = 0;
  for (let m = 0; m < matchPos.length; m++) {
    const p = prev.get(keys[matchPos[m]!]!);
    if (p === 0 || p === 1) {
      phase = (p - (m % 2) + 2) % 2;
      break;
    }
  }

  const next = new Map(prev);
  for (let m = 0; m < matchPos.length; m++) {
    const i = matchPos[m]!;
    const p = (m + phase) % 2;
    parityAt[i] = p;
    next.set(keys[i]!, p);
  }
  return { parityAt, next };
}

/**
 * Live prepend / tail drop of the previous key list: kept primary washes stay
 * put (phase-locked), only the new indices are assigned. Returns null when the
 * edit does not line up — caller rebuilds with {@link assignMatchStripeParity}.
 *
 * Cost is O(added + removed + keep-copy), not a full re-pack of every visible
 * primary into a new Map.
 */
export function patchMatchStripeParity(
  keys: readonly string[],
  isContext: (key: string) => boolean,
  prev: Map<string, number>,
  prevParityAt: ParityAt,
  edge: { prevFrom: number; dest: number; keep: number },
  prevKeys: readonly string[],
): { parityAt: ParityAt; next: Map<string, number> } | null {
  if (prevKeys.length !== prevParityAt.length) return null;
  const { prevFrom, dest, keep } = edge;
  if (prevFrom < 0 || dest < 0 || keep < 0) return null;
  if (prevFrom + keep > prevKeys.length || dest + keep > keys.length) return null;

  for (let i = 0; i < keep; i++) {
    if (keys[dest + i] !== prevKeys[prevFrom + i]) return null;
    const wasCtx = prevParityAt[prevFrom + i]! < 0;
    if (wasCtx !== isContext(keys[dest + i]!)) return null;
  }

  const parityAt = new Int32Array(keys.length);
  if (keep > 0) {
    parityAt.set(prevParityAt.subarray(prevFrom, prevFrom + keep), dest);
  }

  // Match-index of the first dirty slot among visibles (= primaries before dest).
  let matchAtDest = 0;
  for (let i = 0; i < dest; i++) {
    if (!isContext(keys[i]!)) matchAtDest++;
  }

  // Phase from the first kept primary (same lock as a full assign).
  let phase: number | null = null;
  let m = matchAtDest;
  for (let i = 0; i < keep; i++) {
    const p = parityAt[dest + i]!;
    if (p === 0 || p === 1) {
      phase = (p - (m % 2) + 2) % 2;
      break;
    }
    if (p >= 0) m++;
  }
  if (phase === null) {
    // No kept primary — lock from the first dirty key that was already known.
    let dm = 0;
    for (let i = 0; i < keys.length; i++) {
      if (i >= dest && i < dest + keep) continue;
      const key = keys[i]!;
      if (isContext(key)) continue;
      const p = prev.get(key);
      if (p === 0 || p === 1) {
        phase = (p - (dm % 2) + 2) % 2;
        break;
      }
      dm++;
    }
  }
  if (phase === null) phase = 0;

  // Retained map stays (same as a full assign): off-screen primaries keep a
  // parity for when they return. Only dirty indices are written.
  const assignRange = (from: number, to: number, matchStart: number) => {
    let mm = matchStart;
    for (let i = from; i < to; i++) {
      const key = keys[i]!;
      if (isContext(key)) {
        parityAt[i] = -1;
        continue;
      }
      const p = (mm + phase!) % 2;
      parityAt[i] = p;
      prev.set(key, p);
      mm++;
    }
  };

  assignRange(0, dest, 0);
  assignRange(dest + keep, keys.length, matchAtDest + countPrimaries(parityAt, dest, dest + keep));

  // Kept primaries stay in the map with their previous parity.
  return { parityAt, next: prev };
}

function countPrimaries(parityAt: ParityAt, from: number, to: number): number {
  let n = 0;
  for (let i = from; i < to; i++) if (parityAt[i]! >= 0) n++;
  return n;
}

/** Anchor keys for `rows`, patched across a list edge when possible. */
export function buildStripeKeys<T>(
  rows: readonly T[],
  keyOf: (row: T) => string,
): string[] {
  const keys = new Array<string>(rows.length);
  for (let i = 0; i < rows.length; i++) keys[i] = keyOf(rows[i]!);
  return keys;
}

export function patchStripeKeys<T>(
  rows: readonly T[],
  prevKeys: readonly string[],
  edge: { prevFrom: number; dest: number; keep: number },
  keyOf: (row: T) => string,
): string[] | null {
  const { prevFrom, dest, keep } = edge;
  if (prevFrom < 0 || dest < 0 || keep < 0) return null;
  if (prevFrom + keep > prevKeys.length || dest + keep > rows.length) return null;
  if (keep > 0 && keyOf(rows[dest]!) !== prevKeys[prevFrom]) return null;
  const keys = new Array<string>(rows.length);
  for (let i = 0; i < dest; i++) keys[i] = keyOf(rows[i]!);
  for (let i = 0; i < keep; i++) keys[dest + i] = prevKeys[prevFrom + i]!;
  for (let i = dest + keep; i < rows.length; i++) keys[i] = keyOf(rows[i]!);
  return keys;
}
