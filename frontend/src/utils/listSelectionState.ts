// Per-list selection / Δt-flag state (M5). Rail marks (`markedTelegramKeys`),
// their colours and the force-include they cause stay global in App; what the
// mouse selected and which telegrams are flagged for Δt context belongs to the
// list view it was done in, so switching lists shows that list's own state.
// Session-only, like the state it replaces. Pure helpers — no React.

export interface ListSelectionState {
  mouseSelectedKeys: string[];
  lastSelectedKey: string | null;
  flaggedBeforeKeys: string[];
  flaggedAfterKeys: string[];
  contextForAllMatches: boolean;
}

/** Selection state by list view id; a missing entry is the default. */
export type ListSelectionMap = Readonly<Record<string, ListSelectionState>>;

const NO_KEYS: string[] = [];

/** One shared default, so reading a list that never selected anything keeps identity. */
export const DEFAULT_LIST_SELECTION: ListSelectionState = Object.freeze({
  mouseSelectedKeys: NO_KEYS,
  lastSelectedKey: null,
  flaggedBeforeKeys: NO_KEYS,
  flaggedAfterKeys: NO_KEYS,
  contextForAllMatches: true,
});

export const EMPTY_LIST_SELECTION_MAP: ListSelectionMap = Object.freeze({});

export function listSelectionOf(map: ListSelectionMap, listId: string): ListSelectionState {
  return map[listId] ?? DEFAULT_LIST_SELECTION;
}

/** Applies `fn` to one list's selection; same map when nothing changed. */
export function patchListSelection(
  map: ListSelectionMap,
  listId: string,
  fn: (s: ListSelectionState) => ListSelectionState,
): ListSelectionMap {
  const prev = listSelectionOf(map, listId);
  const next = fn(prev);
  if (next === prev) return map;
  return { ...map, [listId]: next };
}

/** Forget a deleted list's selection. */
export function dropListSelection(map: ListSelectionMap, listId: string): ListSelectionMap {
  if (!(listId in map)) return map;
  const rest = { ...map };
  delete rest[listId];
  return rest;
}

const field = <T,>(
  get: (s: ListSelectionState) => T,
  set: (s: ListSelectionState, v: T) => ListSelectionState,
) => ({ get, set });

/** Value reader + immutable patcher per field (same shape as App's view accessors). */
export const LIST_SELECTION_ACCESSORS = {
  mouseSelectedKeys: field<string[]>(
    s => s.mouseSelectedKeys,
    (s, v) => (s.mouseSelectedKeys === v ? s : { ...s, mouseSelectedKeys: v }),
  ),
  lastSelectedKey: field<string | null>(
    s => s.lastSelectedKey,
    (s, v) => (s.lastSelectedKey === v ? s : { ...s, lastSelectedKey: v }),
  ),
  flaggedBeforeKeys: field<string[]>(
    s => s.flaggedBeforeKeys,
    (s, v) => (s.flaggedBeforeKeys === v ? s : { ...s, flaggedBeforeKeys: v }),
  ),
  flaggedAfterKeys: field<string[]>(
    s => s.flaggedAfterKeys,
    (s, v) => (s.flaggedAfterKeys === v ? s : { ...s, flaggedAfterKeys: v }),
  ),
  contextForAllMatches: field<boolean>(
    s => s.contextForAllMatches,
    (s, v) => (s.contextForAllMatches === v ? s : { ...s, contextForAllMatches: v }),
  ),
};
