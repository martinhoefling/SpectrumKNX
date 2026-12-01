/**
 * Column focus power when the address-list length changes.
 * Zero turns it off. Turning the first address on does not arm the header;
 * Alt on the focus-filter toggle does that. Any other change leaves the switch.
 */
export function focusPowerAfterCount(_prev: number, next: number): boolean | null {
  if (next === 0) return false;
  return null;
}
