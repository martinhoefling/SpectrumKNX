import type { CSSProperties } from 'react';

/** Text colours for a shared chart. Light/dark recolours text only. */
export const TEXT_TONE = {
  light: { main: '#0f172a', dim: '#566176' },
  dark: { main: '#f8fafc', dim: '#94a3b8' },
} as const;

export type TextTone = keyof typeof TEXT_TONE;

/** CSS variables so legend names, values and axis-adjacent text follow `tone`. */
export function textToneVars(tone: TextTone): CSSProperties {
  const c = TEXT_TONE[tone];
  return {
    ['--text-main' as string]: c.main,
    ['--text' as string]: c.main,
    ['--text-dim' as string]: c.dim,
    ['--tt-value-color' as string]: c.main,
    ['--tt-value-unit-color' as string]: c.dim,
    ['--tt-time-color' as string]: c.main,
    color: c.main,
  };
}
