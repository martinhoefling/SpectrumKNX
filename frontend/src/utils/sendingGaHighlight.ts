import type { CSSProperties } from 'react';

/**
 * Subtle yellow frame tightly around sending-GA text.
 * box-shadow (not border/padding) so the text metrics stay unchanged.
 * Must sit on a wrapper without overflow:hidden — otherwise the shadow is clipped.
 */
export const SENDING_GA_FRAME: CSSProperties = {
  boxShadow: '0 0 0 1px color-mix(in srgb, var(--warning-text) 70%, transparent)',
  borderRadius: 2,
};

/** Dimmed yellow: PA / device observed as bus sender. */
export const OBSERVED_PA_FRAME: CSSProperties = {
  boxShadow: '0 0 0 1px color-mix(in srgb, var(--warning-text) 35%, transparent)',
  borderRadius: 2,
};

/**
 * Weaker yellow: GA observed as bus destination (under a device).
 * Distinct from {@link OBSERVED_PA_FRAME} so PA vs GA read differently.
 */
export const OBSERVED_GA_LINK_FRAME: CSSProperties = {
  boxShadow: '0 0 0 1px color-mix(in srgb, var(--warning-text) 18%, transparent)',
  borderRadius: 2,
};

/** @deprecated Use {@link OBSERVED_PA_FRAME}; kept for older call sites. */
export const OBSERVED_GA_FRAME = OBSERVED_PA_FRAME;

export type AssociationFrameRole = 'source' | 'target';

/**
 * Prefer ETS sending (full yellow). Else buffer-observed: PA dimmed, GA weaker.
 */
export function associationLeafFrameStyle(
  sending?: boolean,
  observed?: boolean,
  role: AssociationFrameRole = 'source',
): CSSProperties | undefined {
  if (sending) return SENDING_GA_FRAME;
  if (!observed) return undefined;
  return role === 'target' ? OBSERVED_GA_LINK_FRAME : OBSERVED_PA_FRAME;
}
