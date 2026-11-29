/** Character width for a shared key column (min 2). */
export function keyColCh(keys: string[]): number {
  let max = 2;
  for (const key of keys) {
    if (key.length > max) max = key.length;
  }
  return max;
}
