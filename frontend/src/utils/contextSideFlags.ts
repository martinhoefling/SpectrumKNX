// Helpers for the per-side (− before / + after) Time-Delta-Context flags and
// their header tristate. Same click map as SP TriCheckbox / resolveTristateClick:
// none → all, all → none, some → all (Ctrl/Cmd: some → none).

export type TriState = 'none' | 'some' | 'all';

/** Next state for a plain click or a Ctrl/Cmd-click. Alt is not a tristate transition. */
export function nextTriState(state: TriState, opts?: { ctrl?: boolean }): TriState {
  if (state === 'none') return 'all';
  if (state === 'all') return 'none';
  return opts?.ctrl ? 'none' : 'all';
}

export function triStateAriaChecked(state: TriState): boolean | 'mixed' {
  if (state === 'all') return true;
  if (state === 'some') return 'mixed';
  return false;
}

/**
 * Header tristate for one side, from the visible rows.
 * No row on → none. Every row on → all. Otherwise some. An empty list is none.
 */
export function sideFlagsTristate(on: readonly boolean[]): TriState {
  if (on.length === 0) return 'none';
  let n = 0;
  for (const value of on) if (value) n++;
  if (n === 0) return 'none';
  if (n === on.length) return 'all';
  return 'some';
}

/** Turn `keys` on or off inside a side's flag list. Other keys stay as they are. */
export function withSideKeys(current: readonly string[], keys: readonly string[], on: boolean): string[] {
  const drop = new Set(keys);
  const next = current.filter(k => !drop.has(k));
  if (!on) return next;
  const have = new Set(next);
  for (const k of keys) {
    if (have.has(k)) continue;
    have.add(k);
    next.push(k);
  }
  return next;
}

/** A selected telegram that may anchor a context window around itself. */
export interface ContextRailParent {
  /** Epoch ms of the anchor. */
  ts: number;
  /** The anchor's − (before) side is on. */
  before: boolean;
  /** The anchor's + (after) side is on. */
  after: boolean;
}

export interface ContextRailSigns {
  /** A selected anchor is later than this row and its before-window reaches it → rail ∧. */
  before: boolean;
  /** A selected anchor is earlier than this row and its after-window reaches it → rail ∨. */
  after: boolean;
}

/**
 * Rail ∧/∨ for a context row relative to the selected anchors whose window
 * contains it. ∧ points up at a later anchor (the row sits in its − window),
 * ∨ down at an earlier one (the row sits in its + window).
 */
export function contextRailSigns(
  rowTs: number,
  parents: readonly ContextRailParent[],
  beforeMs: number,
  afterMs: number,
): ContextRailSigns {
  let before = false;
  let after = false;
  for (const p of parents) {
    if (p.ts > rowTs && p.before && beforeMs > 0 && p.ts - rowTs <= beforeMs) before = true;
    else if (p.ts < rowTs && p.after && afterMs > 0 && rowTs - p.ts <= afterMs) after = true;
    if (before && after) break;
  }
  return { before, after };
}