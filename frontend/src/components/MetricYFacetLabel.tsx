import { useMemo, type CSSProperties } from 'react';
import type { BusValueView, ValueDisplayMode } from '../utils/dptValues';
import { enrichTelegramValueDisplay } from '../utils/telegramValueDisplay';
import { BusValueText } from './BusValueText';

interface Props {
  value: BusValueView | null | undefined;
  dpt?: string | null;
  /** Locked BusValue facet — same as the metrics legend. */
  mode: ValueDisplayMode;
  className?: string;
  style?: CSSProperties;
}

/**
 * BusValue facet for the metrics y-scale ticks and the right-band y-guide —
 * same enrichment / facet rendering as legend `ChartBusValue`.
 * Clicks are handled by the parent (scale ticks cycle the shared facet).
 */
export function MetricYFacetLabel({ value, dpt, mode, className, style }: Props) {
  const enriched = useMemo(
    () => (value ? enrichTelegramValueDisplay(value, dpt) : null),
    [value, dpt],
  );
  if (!enriched) return null;

  const valueStyle: CSSProperties = {
    fontSize: '0.7rem',
    fontVariantNumeric: 'tabular-nums',
    whiteSpace: 'nowrap',
    wordBreak: 'normal',
    pointerEvents: 'none',
    ...style,
  };

  return (
    <BusValueText
      value={enriched.value}
      dpt={enriched.dptKey}
      allowDecoded={enriched.allowDecoded}
      mode={mode}
      as="span"
      allowFocus={false}
      className={className}
      style={valueStyle}
      rawStyle={valueStyle}
    />
  );
}
