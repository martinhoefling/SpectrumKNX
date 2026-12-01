import React, { type ReactNode } from 'react';

interface ChartLegendRowProps {
  address: string;
  name: string;
  /** The series' colour, shown as a dot before the name. */
  color: string;
  /** Value under the name (BusValueText / placeholder). Hover updates re-render it. */
  value: ReactNode;
  valueTitle?: string;
  rowRef?: (el: HTMLDivElement | null) => void;
  /** Given: the colour dot is a button that shows or hides the series. */
  onToggle?: (e: React.MouseEvent) => void;
  /** The series is hidden in the chart. */
  hidden?: boolean;
  /** Extra title hint (e.g. Ctrl-click for same-colour siblings). */
  toggleTitle?: string;
  /** Click on the GA name fills the Visualization set. Alt also opens the telegram list. */
  onGaClick?: (address: string, jump?: boolean) => void;
  /**
   * GA has a Focus/filter swatch colour: draw the dot at Focus size (14px).
   * Without a swatch the dot is smaller, still centered in the same slot so
   * rows do not shift when a colour is assigned or cleared.
   */
  focusColored?: boolean;
  /** Chart cursor / legend hover is on this series — full hover wash behind the row. */
  highlighted?: boolean;
  /** Permanently selected (click-pinned) — dimmer wash than hover, same accent. */
  selected?: boolean;
  /** Hovering this row should emphasize the matching series in the chart. */
  onHoverChange?: (hovering: boolean) => void;
  /** Click the row (not the dot / value) to pin or unpin line emphasis. */
  onSelectToggle?: () => void;
  style?: React.CSSProperties;
}

/** Matches the Focus panel colour swatch so painted GAs read the same. */
export const LEGEND_DOT_FOCUS = 14;
/** Unpainted series: slightly smaller than the previous 10px default. */
export const LEGEND_DOT_PLAIN = 8;
/** Grid column / centering slot — always Focus size so layout stays put. */
export const LEGEND_DOT_SLOT = LEGEND_DOT_FOCUS;

/** Fixed GA name line — must not reflow when the value below appears/clears. */
const NAME_LINE = 15;
/**
 * Fixed value line: fits BusValueText (0.7rem + facet padding + unit). Empty and
 * filled must share this height so hover scrubbing does not shift later rows.
 */
const VALUE_LINE = 19;

/** Same accent wash for every GA — hover is stronger, selection a dimmer echo. */
export const LEGEND_HOVER_BG = 'color-mix(in srgb, var(--accent-primary) 28%, transparent)';
export const LEGEND_SELECTED_BG = 'color-mix(in srgb, var(--accent-primary) 14%, transparent)';

/**
 * One GA in the legend left of a visualization chart: colour dot, name and,
 * below the name, the value at the hovered time. The legend ignores the mouse
 * so the chart under it stays hoverable; the dot, name and value opt back in.
 */
export const ChartLegendRow: React.FC<ChartLegendRowProps> = ({
  address, name, color, value, valueTitle, rowRef, onToggle, hidden = false, toggleTitle,
  onGaClick, focusColored = false, highlighted = false, selected = false,
  onHoverChange, onSelectToggle, style,
}) => {
  const size = focusColored ? LEGEND_DOT_FOCUS : LEGEND_DOT_PLAIN;
  const borderW = focusColored ? 1.5 : 1;
  const wash = highlighted ? LEGEND_HOVER_BG : selected ? LEGEND_SELECTED_BG : 'transparent';
  const dotStyle: React.CSSProperties = {
    width: size,
    height: size,
    boxSizing: 'border-box',
    borderRadius: '50%',
    border: `${borderW}px solid ${color}`,
    background: hidden ? 'transparent' : color,
    padding: 0,
    flexShrink: 0,
  };
  return (
    <div
      ref={rowRef}
      data-legend-highlight={highlighted ? '1' : undefined}
      data-legend-selected={selected ? '1' : undefined}
      aria-pressed={onSelectToggle ? selected : undefined}
      onMouseEnter={onHoverChange ? () => onHoverChange(true) : undefined}
      onMouseLeave={onHoverChange ? () => onHoverChange(false) : undefined}
      onClick={onSelectToggle ? (e) => {
        // Dot show/hide and value facet cycle own their clicks.
        if ((e.target as HTMLElement).closest('button, [role="button"]')) return;
        onSelectToggle();
      } : undefined}
      title={onSelectToggle
        ? (selected ? 'Deselect highlight' : 'Select to highlight this GA')
        : undefined}
      style={{
        display: 'grid',
        gridTemplateColumns: `${LEGEND_DOT_SLOT}px minmax(0, 1fr)`,
        columnGap: '0.4rem',
        alignItems: 'start',
        alignContent: 'start',
        fontSize: '0.75rem',
        fontWeight: 400,
        lineHeight: 1.2,
        opacity: hidden ? 0.5 : 1,
        // Flex parents default min-height:auto; lock to content slots / caller height.
        minHeight: 0,
        overflow: 'hidden',
        background: wash,
        cursor: onSelectToggle ? 'pointer' : undefined,
        // Whole row receives hover so the chart can emphasize this series; the
        // parent legend may still be pointer-events:none for pass-through.
        pointerEvents: (onHoverChange || onSelectToggle) ? 'auto' : undefined,
        ...style,
      }}
    >
      {onToggle ? (
        <button
          type="button"
          onClick={e => {
            e.stopPropagation();
            onToggle(e);
          }}
          aria-pressed={!hidden}
          aria-label={`${hidden ? 'Show' : 'Hide'} ${name}`}
          title={toggleTitle ?? (hidden ? 'Show this series in the chart' : 'Hide this series in the chart')}
          style={{
            width: LEGEND_DOT_SLOT,
            height: LEGEND_DOT_SLOT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 0,
            padding: 0,
            border: 'none',
            background: 'transparent',
            cursor: 'pointer',
            pointerEvents: 'auto',
          }}
        >
          <span aria-hidden style={dotStyle} />
        </button>
      ) : (
        <div
          style={{
            width: LEGEND_DOT_SLOT,
            height: LEGEND_DOT_SLOT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 0,
          }}
        >
          <span aria-hidden style={dotStyle} />
        </div>
      )}
      <div style={{ minWidth: 0, overflow: 'hidden' }}>
        <div
          style={{
            height: NAME_LINE,
            lineHeight: `${NAME_LINE}px`,
            color: 'var(--text-main)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            pointerEvents: 'auto',
            cursor: onGaClick ? 'pointer' : undefined,
          }}
          title={onGaClick ? `${name} (${address}) – Alt shows telegrams` : `${name} (${address})`}
          onClick={onGaClick ? (e) => { e.stopPropagation(); onGaClick(address, e.altKey); } : undefined}
        >
          {name}
        </div>
        <div
          style={{
            marginTop: 2,
            height: VALUE_LINE,
            lineHeight: `${VALUE_LINE}px`,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            pointerEvents: 'auto',
            width: 'max-content',
            maxWidth: '100%',
            display: 'flex',
            alignItems: 'center',
          }}
          title={valueTitle}
        >
          {value}
        </div>
      </div>
    </div>
  );
};
