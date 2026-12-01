import type { ToggleGesture } from '../utils/toggleClick';

export type LegendActionKind = 'filter' | 'focus' | 'focusFilter' | 'visualize' | 'lastSeen';

/** Handlers and membership for the legend action strip. Shared by every chart. */
export interface LegendListActions {
  canSend?: boolean;
  /** Targets currently stored on the Visualization filter set. */
  filterTargets?: readonly string[];
  focusGas?: readonly string[];
  focusFilterGas?: readonly string[];
  visualizedGas?: readonly string[];
  /** Last-seen addresses. The icon lights only while `lastSeenGa` is set. */
  lastSeenGas?: readonly string[];
  lastSeenGa?: boolean;
  onFilter?: (addresses: readonly string[], gesture: ToggleGesture) => void;
  onFocus?: (addresses: readonly string[], gesture: ToggleGesture) => void;
  onFocusFilter?: (addresses: readonly string[], gesture: ToggleGesture) => void;
  onVisualize?: (addresses: readonly string[], gesture: ToggleGesture) => void;
  onLastSeen?: (addresses: readonly string[], gesture: ToggleGesture) => void;
}

export function legendRowFlags(actions: LegendListActions, address: string) {
  const has = (list: readonly string[] | undefined) => !!list?.includes(address);
  return {
    filterOn: has(actions.filterTargets),
    focusOn: has(actions.focusGas),
    focusFilterOn: has(actions.focusFilterGas),
    visualizeOn: has(actions.visualizedGas),
    lastSeenOn: !!actions.lastSeenGa && has(actions.lastSeenGas),
    canSend: !!actions.canSend,
  };
}

export function fireLegendAction(
  actions: LegendListActions | undefined,
  kind: LegendActionKind,
  targets: readonly string[],
  gesture: ToggleGesture,
): void {
  if (!actions || gesture.kind === 'none' || gesture.kind === 'invert') return;
  const fn = {
    filter: actions.onFilter,
    focus: actions.onFocus,
    focusFilter: actions.onFocusFilter,
    visualize: actions.onVisualize,
    lastSeen: actions.onLastSeen,
  }[kind];
  fn?.(targets, gesture);
}
