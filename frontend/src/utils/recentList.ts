const MAX_RECENT = 10;

/** Load an MRU string list from localStorage. */
export function loadRecentList(storageKey: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed)
      ? parsed.filter((v): v is string => typeof v === 'string' && v.trim() !== '').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

/** Prepend a value (deduped) and persist. Returns the updated list. */
export function pushRecentList(storageKey: string, value: string): string[] {
  const trimmed = value.trim();
  if (!trimmed) return loadRecentList(storageKey);
  const next = [trimmed, ...loadRecentList(storageKey).filter(v => v !== trimmed)].slice(0, MAX_RECENT);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // Storage unavailable — caller still gets the in-memory list.
  }
  return next;
}

/** Remove one value and persist. Returns the updated list. */
export function removeRecentList(storageKey: string, value: string): string[] {
  const next = loadRecentList(storageKey).filter(v => v !== value);
  try {
    localStorage.setItem(storageKey, JSON.stringify(next));
  } catch {
    // ignore
  }
  return next;
}

/** Storage key for a Quick Filter bar cell. */
export function qfRecentKey(column: string, row: 'top' | 'bottom'): string {
  return `spectrumknx-recent-qf-${column}-${row}`;
}

/** Storage key for the Go-to-time field in the telegram list. */
export const GOTO_TIME_RECENT_KEY = 'spectrumknx-recent-goto-time';

/** MRU for the Visualizer legend group-address search. */
export const LEGEND_SEARCH_RECENT_KEY = 'spectrumknx-recent-legend-search';
