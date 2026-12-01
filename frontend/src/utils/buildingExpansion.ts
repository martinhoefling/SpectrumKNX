import { useCallback, useReducer, useSyncExternalStore } from 'react';
import { foldOptsFromEvent } from './branchFold';

// Persisted expand/collapse state for the Building Structure tree.
//
// The state lives at module scope (and mirrors to sessionStorage) so it
// survives the BuildingOverlay being unmounted when the user navigates away
// and back — and across reloads within the same tab. Only nodes the user has
// explicitly toggled are stored; everything else falls back to its default,
// which keeps "default open for top-level spaces" working without having to
// enumerate the whole tree up front.

const STORAGE_KEY = 'buildingExpansion';

const load = (): Record<string, boolean> => {
  try {
    const raw = sessionStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    // Ignore unavailable/malformed storage
  }
  return {};
};

let overrides: Record<string, boolean> = load();
let version = 0;
const listeners = new Set<() => void>();

const persist = () => {
  try {
    sessionStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
  } catch {
    // Ignore storage write failures (e.g. private mode quota)
  }
};

const subscribe = (cb: () => void) => {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
};

const getSnapshot = () => version;

const setOverrides = (patch: Record<string, boolean>) => {
  overrides = { ...overrides, ...patch };
  version += 1;
  persist();
  listeners.forEach(l => l());
};

const descendants = new Map<string, readonly string[]>();

/** Descendant expansion keys of one caret, used when a fold goes down to the leaves. */
export function registerDescendants(key: string, keys: readonly string[]): void {
  descendants.set(key, keys);
}

function writeOpen(patch: Record<string, boolean>, key: string, open: boolean, deep: boolean) {
  patch[key] = open;
  if (!deep) return;
  for (const child of descendants.get(key) ?? []) patch[child] = open;
}

export type CaretClick = {
  altKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  shiftKey?: boolean;
};

/**
 * Subscribe a tree node to its persisted expand state.
 * The callback folds this caret. Pass sibling keys so plain-open and Alt-open
 * close them, and Shift folds them too. Alt writes this caret's descendants.
 * Shift with Alt also writes the siblings' descendants.
 */
export function useExpanded(
  key: string,
  defaultOpen: boolean,
): [boolean, (e?: CaretClick, siblings?: readonly string[]) => void] {
  useSyncExternalStore(subscribe, getSnapshot);
  // The store subscription is made in an effect. A toggle before it ran (right
  // after the tree mounted) would notify nobody, so re-render this node directly.
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const open = key in overrides ? overrides[key] : defaultOpen;
  const fold = useCallback((e?: CaretClick, siblings: readonly string[] = []) => {
    const current = key in overrides ? !!overrides[key] : defaultOpen;
    const opts = foldOptsFromEvent({
      altKey: !!e?.altKey,
      ctrlKey: !!e?.ctrlKey,
      metaKey: !!e?.metaKey,
      shiftKey: !!e?.shiftKey,
    }, current);
    if (!opts || opts.open === undefined) return;
    const patch: Record<string, boolean> = {};
    writeOpen(patch, key, opts.open, !!opts.deep);
    if (opts.siblings === 'close') {
      for (const sibling of siblings) {
        if (sibling !== key) patch[sibling] = false;
      }
    } else if (opts.siblings === 'same') {
      for (const sibling of siblings) {
        if (sibling !== key) writeOpen(patch, sibling, opts.open, !!opts.deep);
      }
    }
    setOverrides(patch);
    rerender();
  }, [key, defaultOpen]);
  return [open, fold];
}

/** Test helper: drop persisted carets and registered descendants. */
export function resetBuildingExpansion(): void {
  overrides = {};
  descendants.clear();
  version += 1;
  try { sessionStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
  listeners.forEach(l => l());
}
