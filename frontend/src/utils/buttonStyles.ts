import type React from 'react';

/** Shared button styles for the bus-write controls, kept out of component
 * files so React Fast Refresh only sees component exports. */

/** Disabled send buttons stay readable. Irrelevant ones (not the live job) fade further. */
export const BTN_DISABLED_MIX = 45;
export const BTN_MUTED_MIX = 18;

function accentFill(disabled: boolean, muted: boolean): string {
  return fadeColor('var(--accent-primary)', disabled, muted);
}

/** Idle color, or the same wash used by a disabled / muted accent control. */
function fadeColor(color: string, disabled: boolean, muted: boolean): string {
  if (!disabled && !muted) return color;
  const mix = muted ? BTN_MUTED_MIX : BTN_DISABLED_MIX;
  return `color-mix(in srgb, ${color} ${mix}%, transparent)`;
}

/** Filled accent buttons dim the label with the fill, so a paler wash is not still bright white. */
function accentLabel(muted: boolean): string {
  return muted ? `color-mix(in srgb, white ${BTN_DISABLED_MIX}%, transparent)` : 'white';
}

/** DPT-1 On/Off send buttons. Styled as accent action buttons (like Write)
 * rather than passive toggles, so it is obvious they trigger a bus write (#218).
 * `muted` is the stronger fade for a button that is not the live job's action. */
export function boolBtn(disabled: boolean, muted = false): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.15rem',
    padding: '0.35rem 0.15rem', fontSize: '0.78rem', fontWeight: 600,
    background: accentFill(disabled, muted),
    color: accentLabel(muted),
    border: 'none', borderRadius: '6px',
    whiteSpace: 'nowrap',
    cursor: disabled ? 'default' : 'pointer',
  };
}

export function primaryBtn(disabled: boolean, muted = false): React.CSSProperties {
  return {
    display: 'flex', alignItems: 'center', gap: '0.15rem',
    padding: '0.35rem 0.15rem', fontSize: '0.78rem', fontWeight: 600,
    background: accentFill(disabled, muted),
    color: accentLabel(muted),
    border: 'none', borderRadius: '6px',
    whiteSpace: 'nowrap',
    cursor: disabled ? 'default' : 'pointer',
  };
}

/** Response mode: neutral panel gray (not accent blue). */
export const RESPONSE_BTN_BORDER = 'var(--border-color)';

export function secondaryBtn(
  disabled: boolean,
  muted = false,
  borderColor?: string,
): React.CSSProperties {
  const tone = accentFill(disabled, muted);
  const frame = borderColor
    ? fadeColor(borderColor, disabled, muted)
    : (disabled || muted ? tone : 'var(--accent-primary)');
  return {
    display: 'flex', alignItems: 'center', gap: '0.15rem',
    padding: '0.35rem 0.15rem', fontSize: '0.78rem', fontWeight: 600,
    background: 'transparent',
    color: disabled || muted ? tone : 'var(--accent-primary)',
    border: `1px solid ${frame}`,
    borderRadius: '6px',
    whiteSpace: 'nowrap',
    cursor: disabled ? 'default' : 'pointer',
  };
}

/** Read/Response mode toggle in the send panel and popover. */
export function readModeBtnStyle(disabled: boolean, muted: boolean, respond: boolean): React.CSSProperties {
  return secondaryBtn(disabled, muted, respond ? RESPONSE_BTN_BORDER : undefined);
}

/** Small inline per-row action icon (filter/last-seen/visualize/write), as used
 * on GA/device rows throughout the app (#214, #306, #341). */
export const rowIconBtnStyle: React.CSSProperties = {
  background: 'transparent', border: 'none', cursor: 'pointer',
  color: 'var(--text-dim)', padding: '0.15rem', borderRadius: '3px',
  display: 'inline-flex', alignItems: 'center', verticalAlign: 'middle',
};
