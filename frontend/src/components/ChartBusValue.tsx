import { useMemo } from 'react';
import {
  buildValueDisplayModes,
  nextValueDisplayMode,
  type BusValueView,
  type ValueDisplayMode,
} from '../utils/dptValues';
import { enrichTelegramValueDisplay } from '../utils/telegramValueDisplay';
import { TT } from '../utils/telegramCellStyles';
import { BusValueText } from './BusValueText';

interface Props {
  value: BusValueView | null | undefined;
  dpt?: string | null;
  /** Colour override (e.g. white text on a filled timeline value-band pill). */
  color?: string;
  className?: string;
  /** Shared chart facet — keeps legend, y-guide and y-scale in sync. */
  mode?: ValueDisplayMode;
  onModeChange?: (mode: ValueDisplayMode) => void;
}

/**
 * Chart legend / current-value band: same click-cycle decoded → decimal →
 * hex → bin as the telegram list, enriched for the series DPT.
 */
export function ChartBusValue({ value, dpt, color, className, mode, onModeChange }: Props) {
  const enriched = useMemo(
    () => (value ? enrichTelegramValueDisplay(value, dpt) : null),
    [value, dpt],
  );

  // Chart gutters are narrow: beat `.tt-value { white-space: normal; word-break:
  // break-all }` so labels like "inactive" stay on one line. Colour follows the
  // telegram-table value column (`.tt-value` / `.tt-value-unit`) unless overridden.
  const valueStyle = {
    fontSize: '0.7rem',
    fontVariantNumeric: 'tabular-nums' as const,
    whiteSpace: 'nowrap' as const,
    wordBreak: 'normal' as const,
    ...(color ? { color } : null),
  };

  // Empty: same facet chrome as BusValueText so the value slot height matches.
  if (!enriched) {
    return (
      <span
        className={`${TT.valueToggle} ${TT.facetToggle}`}
        style={{ ...valueStyle, visibility: 'hidden', pointerEvents: 'none' }}
        aria-hidden
      >
        <span className={TT.value} style={valueStyle}>{'\u00a0'}</span>
      </span>
    );
  }

  const controlled = mode != null && onModeChange != null;

  return (
    <BusValueText
      value={enriched.value}
      dpt={enriched.dptKey}
      allowDecoded={enriched.allowDecoded}
      as="span"
      allowFocus={false}
      className={className}
      style={valueStyle}
      rawStyle={valueStyle}
      mode={controlled ? mode : undefined}
      onCycle={controlled ? () => {
        const modes = buildValueDisplayModes(enriched.value, enriched.dptKey, {
          allowDecoded: enriched.allowDecoded,
        });
        onModeChange(nextValueDisplayMode(modes, mode));
      } : undefined}
    />
  );
}

/** Last non-null view at or before column `idx` (events lanes; sparse columns). */
// eslint-disable-next-line react-refresh/only-export-components -- shared chart-legend helper
export function viewUpTo(
  views: readonly (BusValueView | null | undefined)[],
  idx: number,
): BusValueView | null {
  for (let i = Math.min(idx, views.length - 1); i >= 0; i--) {
    const v = views[i];
    if (v != null) return v;
  }
  return null;
}
