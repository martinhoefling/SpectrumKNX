/**
 * Zebra parity for primary (non-context) list rows.
 *
 * Only non-context rows participate. Among those currently visible, parity
 * always alternates so an active filter still reads as a consistent zebra.
 * Phase is locked to the first still-known primary so ± context insert/remove
 * and live prepend keep existing washes (#266). Off-screen primaries keep a
 * retained parity for when they return; visibles are always re-packed.
 */
export function assignMatchStripeParity(
  keys: readonly string[],
  isContext: (key: string) => boolean,
  prev: ReadonlyMap<string, number>,
): { parityAt: Int32Array; next: Map<string, number> } {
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
