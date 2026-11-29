/**
 * What a toggle click does.
 * Plain: exclusive toggle, no navigation.
 * Ctrl/Cmd: additive toggle, no navigation.
 * Shift: exclusive toggle and navigate. Ctrl/Cmd+Shift: additive toggle and navigate.
 * Alt (icons / navigate controls): navigate only.
 * Alt (checkboxes via `checkboxGesture`): invert every other id in the domain.
 * Any other combination does nothing.
 *
 * Focus-panel icon strip uses {@link focusIconGesture} instead
 * (plain = additive; Ctrl/Cmd = solo for that action; Alt = navigate only).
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
  if (alt) return ctrl || shift ? { kind: 'none' } : { kind: 'navigate' };
  if (shift) return { kind: 'toggle', exclusive: !ctrl, navigate: true };
  if (ctrl) return { kind: 'toggle', exclusive: false, navigate: false };
  return PLAIN_TOGGLE;
}

/**
 * Focus-panel filter / visualize / last-seen icons.
 * Plain click: additive toggle.
 * Ctrl/Cmd: solo for that action ({@link soloExclusiveTurnOn} in FocusList).
 * Alt: navigate only.
 * Shift / Ctrl+Shift: toggle + navigate (Shift alone is exclusive).
 */
export function focusIconGesture(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
}): ToggleGesture {
  const ctrl = e.ctrlKey || e.metaKey;
  const alt = e.altKey;
  const shift = e.shiftKey;
  if (alt) return ctrl || shift ? { kind: 'none' } : { kind: 'navigate' };
  if (shift) return { kind: 'toggle', exclusive: !ctrl, navigate: true };
  if (ctrl) return { kind: 'toggle', exclusive: true, navigate: false };
  return { kind: 'toggle', exclusive: false, navigate: false };
}

/**
 * Checkbox modifier map: Alt inverts every other checkbox in the domain
 * (clicked id keeps its state). Icons keep `toggleGesture` (Alt = navigate).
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
  if (alt) return ctrl || shift ? { kind: 'none' } : { kind: 'invert' };
  if (shift) return { kind: 'toggle', exclusive: !ctrl, navigate: true };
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
  return `${action}. Ctrl-click keeps the others. Shift-click also opens ${panel}. Alt-click only opens ${panel}.`;
}

export function focusIconTitle(action: string, panel: string): string {
  return `${action}. Click keeps the others. Ctrl-click is exclusive for this action. Alt-click only opens ${panel}. Shift-click is exclusive and opens ${panel}.`;
}

export function checkboxTitle(action: string): string {
  return `${action}. Ctrl-click keeps the others. Alt-click inverts every other checkbox.`;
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
