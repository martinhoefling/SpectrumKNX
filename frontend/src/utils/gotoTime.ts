/**
 * Row to land on for "go to time": the telegram next to `targetMs` against the
 * time sort. Descending (newest first) steps toward newer times, so the row is
 * the latest one at or after the time. Ascending steps toward older times, so
 * the row is the latest one at or before the time. -1 when that side is empty.
 * Equal timestamps resolve to the row of that group nearest the time.
 */
export function indexAgainstTimeSort(
  timesMs: readonly number[],
  targetMs: number,
  direction: 'asc' | 'desc',
): number {
  if (direction === 'desc') {
    let idx = -1;
    for (let i = 0; i < timesMs.length; i++) {
      const ts = timesMs[i];
      if (ts >= targetMs) idx = i;
    }
    return idx;
  }
  let idx = -1;
  for (let i = 0; i < timesMs.length; i++) {
    const ts = timesMs[i];
    if (ts <= targetMs) idx = i;
  }
  return idx;
}
