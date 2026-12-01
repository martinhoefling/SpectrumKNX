/**
 * Fold map shared by filter trees, chart folds, and building carets.
 * Direction follows the clicked branch (`open` is its state before the click).
 * Alt on a closed branch opens it down to the leaves and closes siblings.
 * Shift folds this branch and its siblings. With Alt the branches under them follow too.
 */
export type GroupFoldOpts = {
  /** Group-by dropdown: apply the choice to peer charts. Not a fold. */
  all?: boolean;
  /** Next open state of the clicked branch. */
  open?: boolean;
  /** none: only this branch. close: close siblings, keep their nested state. same: siblings follow `open`. */
  siblings?: 'none' | 'close' | 'same';
  /** Write `open` through every descendant. */
  deep?: boolean;
};

export function foldOptsFromEvent(
  e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean },
  open: boolean,
): GroupFoldOpts | undefined {
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const next = !open;
  if (e.shiftKey) return { open: next, siblings: 'same', deep: alt };
  if (alt && !ctrl && !open) return { open: true, siblings: 'close', deep: true };
  if (alt) return { open: next, siblings: 'none', deep: true };
  if (ctrl) return { open: next, siblings: 'none', deep: false };
  if (!open) return { open: true, siblings: 'close', deep: false };
  return { open: false, siblings: 'none', deep: false };
}

export type FoldNode = { id: string; childIds?: readonly string[] };

/** Next open-map after one chevron click. Keys absent from `prev` stay absent. */
export function nextOpenMap(
  prev: Record<string, boolean>,
  target: FoldNode,
  siblings: readonly FoldNode[],
  opts: GroupFoldOpts,
): Record<string, boolean> {
  if (opts.open === undefined) return prev;
  const updated = { ...prev };
  const write = (node: FoldNode, open: boolean, deep: boolean) => {
    updated[node.id] = open;
    if (!deep) return;
    for (const id of node.childIds ?? []) updated[id] = open;
  };
  write(target, opts.open, !!opts.deep);
  if (opts.siblings === 'close') {
    for (const node of siblings) {
      if (node.id !== target.id) updated[node.id] = false;
    }
  } else if (opts.siblings === 'same') {
    for (const node of siblings) {
      if (node.id !== target.id) write(node, opts.open, !!opts.deep);
    }
  }
  return updated;
}

export const FOLD_HINT = 'Ctrl: this branch · Shift: siblings · Alt: exclusive open, down to the leaves · Shift-Alt: siblings down to the leaves';

/** Apply one fold to a chart shell. `collapsed` is the inverse of `opts.open`. */
export function applyShellFold(
  opts: GroupFoldOpts | undefined,
  act: {
    setSelf: (collapsed: boolean) => void;
    foldPeers?: (collapsed: boolean, deep?: boolean) => void;
    setDeep?: (collapsed: boolean) => void;
  },
): void {
  if (!opts || opts.open === undefined) return;
  const collapsed = !opts.open;
  act.setSelf(collapsed);
  if (opts.siblings === 'close') act.foldPeers?.(true, false);
  else if (opts.siblings === 'same') act.foldPeers?.(collapsed, !!opts.deep);
  if (opts.deep) act.setDeep?.(collapsed);
}

let peerDeepNonce = 0;
let peerDeepCollapsed = false;

/** Peer charts should write their nested sections to `collapsed` on the next fold sync. */
export function notePeerDeep(collapsed: boolean): void {
  peerDeepNonce += 1;
  peerDeepCollapsed = collapsed;
}

export function peerDeepStamp(): { nonce: number; collapsed: boolean } {
  return { nonce: peerDeepNonce, collapsed: peerDeepCollapsed };
}
