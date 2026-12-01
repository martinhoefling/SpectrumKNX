/**
 * What a toggle click does.
 * Plain: exclusive toggle, no navigation.
 * Ctrl/Cmd: additive toggle, no navigation.
 * Alt: navigate only.
 * Ctrl/Cmd+Alt: exclusive toggle and navigate.
 * Shift belongs to list selection (range), not to icons.
 *
 * On a list, plain and Ctrl apply to every selected entry when the clicked
 * row is part of that selection. Callers pass those ids as the toggle targets.
 */
export type ToggleGesture =
  | { kind: 'none' }
  | { kind: 'navigate' }
  | { kind: 'invert' }
  | { kind: 'toggle'; exclusive: boolean; navigate: boolean };

export const PLAIN_TOGGLE: ToggleGesture = { kind: 'toggle', exclusive: true, navigate: false };

export function toggleGesture(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): ToggleGesture {
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;
  if (shift) return { kind: 'none' };
  if (alt && ctrl) return { kind: 'toggle', exclusive: true, navigate: true };
  if (alt) return { kind: 'navigate' };
  if (ctrl) return { kind: 'toggle', exclusive: false, navigate: false };
  return PLAIN_TOGGLE;
}

/**
 * Same map as {@link toggleGesture}. Kept so Focus-panel call sites stay named.
 */
export function focusIconGesture(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): ToggleGesture {
  return toggleGesture(e);
}

/**
 * Checkbox modifier map. Same exclusive / additive split as icons.
 * Alt does not invert and does not navigate: a checkbox has no panel.
 * On a list, the click applies to the selection.
 */
export function checkboxGesture(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): ToggleGesture {
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;
  if (alt || shift) return { kind: 'none' };
  if (ctrl) return { kind: 'toggle', exclusive: false, navigate: false };
  return PLAIN_TOGGLE;
}

/** Replace the set with the id, or leave every other id as it is. Turning off exclusively clears the set. */
export function applyToggle(
  current: readonly string[],
  id: string,
  turnOn: boolean,
  exclusive: boolean,
): string[] {
  return applyToggleMany(current, [id], turnOn, exclusive);
}

/**
 * Same as {@link applyToggle} for one or many targets (Focus multi-select).
 * Exclusive on → the set becomes exactly `targets`; exclusive off → drop them.
 */
/**
 * Focus icon Ctrl/Cmd: exclusive on unless the targets are already the only
 * members of the set — then turn them off.
 */
export function soloExclusiveTurnOn(
  current: readonly string[],
  targets: readonly string[],
): boolean {
  if (targets.length === 0) return false;
  const targetSet = new Set(targets);
  const onlyTargets = current.length === targets.length
    && targets.every(t => current.includes(t))
    && current.every(id => targetSet.has(id));
  return !onlyTargets;
}

/**
 * Exclusive among `domain` only. Addresses outside the domain stay.
 * Exclusive on makes the domain exactly `targets`; exclusive off drops them.
 */
export function applyToggleInDomain(
  current: readonly string[],
  domain: readonly string[],
  targets: readonly string[],
  turnOn: boolean,
  exclusive: boolean,
): string[] {
  const domainSet = new Set(domain);
  const outside = current.filter(id => !domainSet.has(id));
  const inside = current.filter(id => domainSet.has(id));
  return [...outside, ...applyToggleMany(inside, targets, turnOn, exclusive)];
}

export function applyToggleMany(
  current: readonly string[],
  targets: readonly string[],
  turnOn: boolean,
  exclusive: boolean,
): string[] {
  if (targets.length === 0) return [...current];
  if (exclusive) {
    if (turnOn) return [...targets];
    const drop = new Set(targets);
    return current.filter(id => !drop.has(id));
  }
  if (turnOn) {
    const have = new Set(current);
    const next = [...current];
    for (const id of targets) if (!have.has(id)) next.push(id);
    return next;
  }
  const drop = new Set(targets);
  return current.filter(id => !drop.has(id));
}

/**
 * Keep `keepId`(s) membership; flip every other id in `domain` in/out of the
 * selection. Domain order is preserved in the result.
 */
export function invertOthers(
  current: readonly string[],
  domain: readonly string[],
  keepId: string | readonly string[],
): string[] {
  const keep = new Set(typeof keepId === 'string' ? [keepId] : keepId);
  const have = new Set(current);
  return domain.filter(id => (keep.has(id) ? have.has(id) : !have.has(id)));
}

/** True when Alt is held alone (invert-others on checkboxes). */
export function isAltInvertClick(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): boolean {
  return e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey;
}

/**
 * Direction follows the clicked id. A group button has no clicked id and turns
 * on unless every address in the group is already on.
 */
export function toggleTurnOn(current: readonly string[], addresses: readonly string[], clicked?: string): boolean {
  if (clicked !== undefined) return !current.includes(clicked);
  const have = new Set(current);
  return !(addresses.length > 0 && addresses.every(id => have.has(id)));
}

export function toggleTitle(action: string, panel: string): string {
  return `${action}. Ctrl-click keeps the others. On a list the click applies to the selection. Alt-click only opens ${panel}. Ctrl-Alt-click is exclusive and opens ${panel}.`;
}

export function focusIconTitle(action: string, panel: string): string {
  return toggleTitle(action, panel);
}

export function checkboxTitle(action: string): string {
  return `${action}. Ctrl-click keeps the others. On a list the click applies to the selection.`;
}

/** Read the gesture and pass it as the last argument. A useless combination calls nothing. */
export function invokeToggle<A extends unknown[]>(
  e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void },
  fn: ((...args: [...A, gesture: ToggleGesture]) => void) | undefined,
  ...args: A
): void {
  invokeToggleWith(e, toggleGesture, fn, ...args);
}

/** Like {@link invokeToggle} with an explicit gesture map (Focus icons, …). */
export function invokeToggleWith<A extends unknown[]>(
  e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean; preventDefault: () => void },
  readGesture: (e: {
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
  }) => ToggleGesture,
  fn: ((...args: [...A, gesture: ToggleGesture]) => void) | undefined,
  ...args: A
): void {
  if (!fn) return;
  if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) e.preventDefault();
  const gesture = readGesture(e);
  if (gesture.kind === 'none') return;
  fn(...args, gesture);
}

/** Plain flashes; Ctrl resets; Alt deletes. Ctrl+Alt and Shift do nothing. */
export type LossGesture = 'none' | 'flash' | 'reset' | 'delete';

export function lossGesture(
  e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey: boolean },
  mode: 'reset-or-delete' | 'delete-only' = 'reset-or-delete',
): LossGesture {
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  if (e.shiftKey || (alt && ctrl)) return 'none';
  if (mode === 'delete-only') {
    if (alt) return 'delete';
    if (ctrl) return 'none';
    return 'flash';
  }
  if (alt) return 'delete';
  if (ctrl) return 'reset';
  return 'flash';
}

/** One red inset flash so a plain click shows that the action would discard data. */
export function flashLoss(el: EventTarget | null): void {
  if (!(el instanceof HTMLElement)) return;
  el.classList.remove('loss-flash');
  void el.offsetWidth;
  el.classList.add('loss-flash');
}
