import { useState } from 'react';
import {
  resolveFilterCounts,
  type FilterCounts,
  type FilterableTelegram,
} from '../types/filters';

/**
 * Option counts for a loaded list, tallied only while a pane reads them.
 *
 * With `need` false a list that has not been counted yet stays uncounted; the
 * count runs when the pane opens. Counts already made for the current list are
 * kept after the pane closes, so its badges do not blank while it slides out.
 * An empty list has no counts.
 */
export function useOptionCounts(
  list: readonly FilterableTelegram[],
  need: boolean,
): FilterCounts | undefined {
  const [counted, setCounted] = useState<{
    list: readonly FilterableTelegram[];
    counts: FilterCounts;
  } | null>(null);

  if (list.length === 0) return undefined;
  if (counted?.list === list) return counted.counts;
  if (!need) return undefined;

  // A new list while a pane is open: count it in this render and keep the
  // result, so later renders of the same list read it back.
  const counts = resolveFilterCounts(null, list, true);
  setCounted({ list, counts });
  return counts;
}
