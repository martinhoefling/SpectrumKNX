import type { CSSProperties } from 'react';
import { Radio } from 'lucide-react';

import { BTN_DISABLED_MIX, BTN_MUTED_MIX } from '../utils/buttonStyles';
import {
  busEventKind,
  isReadKind,
  readOutcomeLabelSuffix,
  type GaReadPhase,
  type ReadOutcome,
} from '../utils/groupValueEvents';

/** How far a Read-button radio fades while the button is inactive. */
export type ReadIconDim = 'disabled' | 'muted';

/** Display color for an event-kind word (and its icon, when the icon is part of the label). */
// eslint-disable-next-line react-refresh/only-export-components -- shared event color helper
export function eventTypeColor(kind: string): string {
  switch (busEventKind(kind)) {
    case 'write': return 'var(--accent-primary)';
    case 'response': return 'var(--success)';
    // Read distinct from Write (blue) and Response (green); suffixes stay orange/green.
    case 'read': return 'var(--accent-secondary)';
    default: return 'var(--text-dim)';
  }
}

/** Color for a Read outcome suffix: unanswered orange, answered green. */
// eslint-disable-next-line react-refresh/only-export-components -- shared with EventTypeLabel
export function readOutcomeSuffixColor(answered: boolean): string {
  return answered ? 'var(--success)' : 'var(--warning-text)';
}

/**
 * Event kind (READ / WRITE / RESPONSE).
 * Display: word (and icon, if shown) in the type color.
 * Read displays: word purple (accent-secondary); pass `outcome`/`suffix` for −/+1/+x.
 * Read buttons: pass `phase` so only the radio phases; no outcome suffix on buttons.
 */
export function EventTypeLabel({
  kind,
  answered = false,
  showIcon = false,
  phase,
  iconDim,
  iconSize = 14,
  /** Classified Read outcome — drives suffix when `suffix` is omitted. */
  outcome,
  /** Appended after the kind word; overrides `outcome` when set. */
  suffix,
  className,
  style,
}: {
  kind: string;
  answered?: boolean;
  showIcon?: boolean;
  phase?: GaReadPhase;
  /** Fade the radio while the Read button is inactive. `muted` fades further. */
  iconDim?: ReadIconDim;
  iconSize?: number;
  outcome?: ReadOutcome | null;
  suffix?: string;
  className?: string;
  style?: CSSProperties;
}) {
  const label = kind.trim();
  if (!label) return null;
  const isRead = isReadKind(label);
  const effectiveOutcome = isRead && phase == null ? (outcome ?? null) : null;
  const effectiveSuffix = phase != null
    ? undefined
    : (suffix ?? (effectiveOutcome ? readOutcomeLabelSuffix(effectiveOutcome) : undefined));
  const suffixAnswered = answered
    || (effectiveOutcome != null && effectiveOutcome !== 'unanswered');
  const typeColor = eventTypeColor(label);
  const iconColor = phase != null ? readPhaseIconColor(phase, iconDim) : typeColor;
  const showSuffix = effectiveSuffix != null && effectiveSuffix !== '';
  // Phase buttons: leave the word uncolored (button chrome); displays get type color.
  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        ...(phase == null ? { color: typeColor } : null),
        minWidth: 0,
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {showIcon && isRead ? (
        <Radio aria-hidden size={iconSize} style={{ color: iconColor, flexShrink: 0 }} />
      ) : null}
      <span style={{ whiteSpace: 'nowrap' }}>
        {label}
        {showSuffix ? (
          <span style={{ color: isRead ? readOutcomeSuffixColor(suffixAnswered) : undefined }}>
            {effectiveSuffix}
          </span>
        ) : null}
      </span>
    </span>
  );
}

/** Radio color on a Read button: blue, then orange, then green.
 * An inactive button fades that color; `muted` is the stronger fade. */
// eslint-disable-next-line react-refresh/only-export-components -- shared read-phase color helper
export function readPhaseIconColor(phase: GaReadPhase, dim?: ReadIconDim): string {
  const base = phase === 'answered'
    ? 'var(--success)'
    : phase === 'request'
      ? 'var(--warning)'
      : 'var(--accent-primary)';
  if (!dim) return base;
  const mix = dim === 'muted' ? BTN_MUTED_MIX : BTN_DISABLED_MIX;
  return `color-mix(in srgb, ${base} ${mix}%, transparent)`;
}
