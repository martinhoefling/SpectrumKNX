/** Visual / logical tristate used by TriCheckbox. */
export type Tristate = 'off' | 'partial' | 'on';

/** Target after a click — always a decisive on/off. */
export type TristateTarget = 'on' | 'off';

export type TristateClickMods = {
  ctrlKey?: boolean;
  metaKey?: boolean;
};

/**
 * Unified checkbox click semantics:
 * - plain: off→on, partial→on, on→off
 * - Ctrl/Cmd: off→on, partial→off, on→off
 */
export function resolveTristateClick(
  state: Tristate,
  e?: TristateClickMods | null,
): TristateTarget {
  const ctrl = Boolean(e?.ctrlKey || e?.metaKey);
  if (state === 'on') return 'off';
  if (state === 'partial') return ctrl ? 'off' : 'on';
  return 'on';
}

/** Map tree/filter check states onto the shared tristate vocabulary. */
export function checkStateToTristate(
  state: 'checked' | 'partial' | 'unchecked',
): Tristate {
  if (state === 'checked') return 'on';
  if (state === 'partial') return 'partial';
  return 'off';
}
