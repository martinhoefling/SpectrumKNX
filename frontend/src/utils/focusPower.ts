/**
 * Column focus power when the address-list length changes.
 * Zero turns it off. Crossing from zero to some addresses turns it on.
 * Any other change leaves the switch where the user put it.
 */
export function focusPowerAfterCount(prev: number, next: number): boolean | null {
  if (next === 0) return false;
  if (prev === 0) return true;
  return null;
}
