import type { CSSProperties } from 'react';

/** On-state shared with the other toggles: accent glyph on a light accent wash. */
export function toggleButtonColors(on: boolean): CSSProperties {
  return {
    background: on ? 'color-mix(in srgb, var(--accent-primary) 15%, transparent)' : 'transparent',
    color: on ? 'var(--accent-primary)' : 'var(--text-dim)',
    border: `1px solid ${on ? 'color-mix(in srgb, var(--accent-primary) 45%, var(--border-color))' : 'var(--border-color)'}`,
  };
}
