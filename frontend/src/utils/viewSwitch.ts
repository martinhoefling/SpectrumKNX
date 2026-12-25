// Switching between monitor ears (M4 / M8). The shown list's scroll anchor
// lives in App state while the list is mounted; it is written back into the
// catalog only for the list that is being left, so no other list's anchor can
// land in the fixed list. Pure helpers — no React.
import { patchListView } from './monitorCatalogState';
import {
  FIXED_LIST_ID,
  findView,
  type MonitorCatalog,
  type MonitorView,
} from './monitorViews';

/**
 * Writes `anchor` into the shown view, but only when that view is a list.
 * Leaving a visualization writes nothing: the App-level anchor then still
 * belongs to the last list shown, never to the fixed list. The persisted
 * catalog folds the live anchor in the same way.
 */
export function flushLeavingListAnchor(catalog: MonitorCatalog, anchor: string | null): MonitorCatalog {
  const leaving = findView(catalog, catalog.activeViewId);
  if (!leaving || leaving.type !== 'list') return catalog;
  return patchListView(catalog, leaving.id, l => (l.listAnchorKey === anchor ? l : { ...l, listAnchorKey: anchor }));
}

/** Flush the leaving list's anchor, then show `id`. Same catalog when nothing changes. */
export function switchActiveView(catalog: MonitorCatalog, id: string, anchor: string | null): MonitorCatalog {
  const flushed = flushLeavingListAnchor(catalog, anchor);
  return flushed.activeViewId === id ? flushed : { ...flushed, activeViewId: id };
}

/** Flush the leaving list's anchor, then append `added` and make it shown and targeted. */
export function addAndActivateView(
  catalog: MonitorCatalog,
  added: MonitorView,
  anchor: string | null,
): MonitorCatalog {
  const flushed = flushLeavingListAnchor(catalog, anchor);
  return {
    ...flushed,
    views: [...flushed.views, added],
    activeViewId: added.id,
    activeTargetId: added.id,
  };
}

/** The scroll anchor a list view restores, null for anything else. */
export function listAnchorOfView(catalog: MonitorCatalog, id: string): string | null {
  const view = findView(catalog, id);
  return view?.type === 'list' ? (view.list?.listAnchorKey ?? null) : null;
}

/**
 * Anchor the App state starts with: the one saved on the list that is shown.
 * Not the fixed-list mirror in the legacy top-level fields — that belongs to
 * the fixed list even when another list is the active ear.
 */
export function initialListAnchorKey(catalog: MonitorCatalog): string | null {
  return listAnchorOfView(catalog, catalog.activeViewId);
}

/**
 * Telegram-list jumps (chart click, go-to, Last value, …) land on the active
 * target when that is a list, otherwise on the fixed list (M8).
 */
export function gotoListViewId(catalog: MonitorCatalog): string {
  const target = findView(catalog, catalog.activeTargetId);
  return target?.type === 'list' ? target.id : FIXED_LIST_ID;
}
