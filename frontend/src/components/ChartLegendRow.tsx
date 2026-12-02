/* eslint-disable react-hooks/refs -- the hover callback stays current for the pointer tracker */
import React, { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { Crosshair, Filter, LineChart, List, Search } from 'lucide-react';
import { TARGET_TOGGLE_LABEL, targetToggleTitle, useMonitorTargetName } from './monitorTargetContext';
import { SendToGaPopover } from './SendToGaPopover';
import {
  fireLegendAction,
  legendRowFlags,
  type LegendActionKind,
  type LegendListActions,
} from './legendListActions';
import { toggleTitle as actionToggleTitle, invokeToggle } from '../utils/toggleClick';

interface ChartLegendRowProps {
  address: string;
  name: string;
  /** The series' colour, shown as a dot before the name. */
  color: string;
  /** The colour dot before the name. */
  showSwatch?: boolean;
  /** Cut the name and value with an ellipsis. Off when the row must show both in full. */
  clip?: boolean;
  /** Value under the name (BusValueText / placeholder). Hover updates re-render it. */
  value: ReactNode;
  valueTitle?: string;
  rowRef?: (el: HTMLDivElement | null) => void;
  /** Given: the colour dot is a button that shows or hides the series. */
  onToggle?: (e: React.MouseEvent) => void;
  /** The series is hidden in the chart. */
  hidden?: boolean;
  /** Title on the colour dot (paint, clear, Alt-click show or hide). */
  toggleTitle?: string;
  /** DPT for the send popover, parsed from the series. */
  dptMain?: number | null;
  dptSub?: number | null;
  /**
   * GA has a Focus/filter swatch colour: draw the dot at Focus size (14px).
   * Without a swatch the dot is smaller, still centered in the same slot so
   * rows do not shift when a colour is assigned or cleared.
   */
  focusColored?: boolean;
  /** Chart cursor / legend hover is on this series — full hover wash behind the row. */
  highlighted?: boolean;
  /** This row is in the legend's list selection. */
  selected?: boolean;
  /** Hovering this row should emphasize the matching series in the chart. */
  onHoverChange?: (hovering: boolean) => void;
  /** Click the row (not the dot, value, or action icons) to select it. */
  onSelect?: (e: React.MouseEvent) => void;
  /** Action strip. Absent: the row is only a name and a value. */
  actions?: LegendListActions;
  /** Addresses an icon click applies to (the legend selection when this row is in it). */
  actionTargets?: readonly string[];
  /**
   * Identity of the legend's address list. When it changes, a row that has
   * slid under the still pointer shows its icons without a new hover.
   */
  listKey?: string;
  /** Name and value sit on the trailing edge. Used when the legend is on the right. */
  alignEnd?: boolean;
  /** The row is only as wide as the GA name and its colour dot. */
  hug?: boolean;
  /** Value under the GA name. */
  showValue?: boolean;
  style?: React.CSSProperties;
}

/** Last pointer position, so a list change can hit-test a cursor that did not move. */
let legendPointer: { x: number; y: number; inside: boolean } | null = null;
let legendPointerListeners = 0;

function rememberLegendPointer(e: PointerEvent) {
  legendPointer = { x: e.clientX, y: e.clientY, inside: true };
}

function rememberLegendPointerLeave(e: PointerEvent) {
  if (e.relatedTarget == null && legendPointer) legendPointer.inside = false;
}

function legendRowAtPointer(): Element | null {
  if (!legendPointer?.inside || typeof document.elementFromPoint !== 'function') return null;
  const hit = document.elementFromPoint(legendPointer.x, legendPointer.y);
  return hit instanceof Element ? hit.closest('[data-legend-row]') : null;
}

function useLegendPointer() {
  useEffect(() => {
    legendPointerListeners += 1;
    if (legendPointerListeners === 1) {
      window.addEventListener('pointermove', rememberLegendPointer, { passive: true });
      window.addEventListener('pointerout', rememberLegendPointerLeave);
    }
    return () => {
      legendPointerListeners -= 1;
      if (legendPointerListeners === 0) {
        window.removeEventListener('pointermove', rememberLegendPointer);
        window.removeEventListener('pointerout', rememberLegendPointerLeave);
      }
    };
  }, []);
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
/** Gap between the name line and the value line. */
const VALUE_GAP = 2;
/**
 * Slack around the name+value stack so a binary bar matches the legend row
 * (40px with the value line: 15 + 2 + 19 + 4).
 */
const BAR_SLACK = 4;

/** Text stack of one legend row: name, plus the value line when it is shown. */
export function legendStackHeight(showValue: boolean): number {
  return NAME_LINE + (showValue ? VALUE_GAP + VALUE_LINE : 0);
}

/**
 * Bar / lane height that lines up with that stack. Hiding the value line
 * shortens binary bars and event lanes by the value block.
 */
export function legendBarHeight(showValue: boolean): number {
  return legendStackHeight(showValue) + BAR_SLACK;
}

/** Same accent wash for every GA — hover is stronger, selection a dimmer echo. */
export const LEGEND_HOVER_BG = 'color-mix(in srgb, var(--accent-primary) 28%, transparent)';
export const LEGEND_SELECTED_BG = 'color-mix(in srgb, var(--accent-primary) 14%, transparent)';
/** Opaque stand-in for the wash so the action strip hides the name under it. */
const STRIP_HOVER = 'color-mix(in srgb, var(--accent-primary) 28%, var(--bg-dark))';
const STRIP_SELECTED = 'color-mix(in srgb, var(--accent-primary) 14%, var(--bg-dark))';
const STRIP_IDLE = 'var(--bg-dark)';

/**
 * One GA in the legend left of a visualization chart: colour dot, name and,
 * below the name, the value at the hovered time. The legend ignores the mouse
 * so the chart under it stays hoverable; the dot, name and value opt back in.
 */
export const ChartLegendRow: React.FC<ChartLegendRowProps> = ({
  address, name, color, showSwatch = true, clip = true, value, valueTitle, rowRef, onToggle, hidden = false, toggleTitle,
  dptMain, dptSub, focusColored = false, highlighted = false, selected = false,
  onHoverChange, onSelect, actions, actionTargets, listKey, alignEnd = false, hug = false, showValue = true, style,
}) => {
  const targetName = useMonitorTargetName();
  const [hovered, setHovered] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const localRef = React.useRef<HTMLDivElement | null>(null);
  const hoverRef = React.useRef(false);
  const onHoverChangeRef = React.useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;
  useLegendPointer();
  const flags = actions ? legendRowFlags(actions, address) : null;
  const size = focusColored ? LEGEND_DOT_FOCUS : LEGEND_DOT_PLAIN;
  // A right-hand legend packs the dot against the name instead of leaving it
  // in a column at the far side of the row. A hugging legend uses the dot's
  // own width, so the row is no wider than the GA name.
  const packEnd = alignEnd && showSwatch;
  const slot = hug ? size : LEGEND_DOT_SLOT;
  const nameCol = hug ? 'max-content' : 'minmax(0, 1fr)';
  const borderW = focusColored ? 1.5 : 1;
  // Local hover paints the wash immediately. A row that slides under a still
  // pointer never receives mouseenter, so it must not wait for the chart.
  const hot = highlighted || hovered;
  const wash = hot ? LEGEND_HOVER_BG : selected ? LEGEND_SELECTED_BG : 'transparent';
  const stripBg = hot ? STRIP_HOVER : selected ? STRIP_SELECTED : STRIP_IDLE;
  const showActions = !!actions && (hovered || selected || sendOpen);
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

  useEffect(() => {
    const el = localRef.current;
    if (!el || !flags?.canSend) return;
    const sync = () => setSendOpen(!!el.querySelector('[data-send-popover-open]'));
    sync();
    const mo = new MutationObserver(sync);
    mo.observe(el, { subtree: true, attributes: true, attributeFilter: ['data-send-popover-open'] });
    return () => mo.disconnect();
  }, [flags?.canSend]);

  // A removed GA does not deliver mouseenter to whatever slid under the cursor.
  useLayoutEffect(() => {
    const el = localRef.current;
    const row = legendRowAtPointer();
    if (!el || !legendPointer?.inside) return;
    const hovering = row === el;
    const changed = hoverRef.current !== hovering;
    hoverRef.current = hovering;
    if (changed) setHovered(hovering);
    // Re-notify while still under the pointer so a shifted row index stays hot.
    if (changed || hovering) onHoverChangeRef.current?.(hovering);
  }, [listKey]);

  useEffect(() => () => {
    if (!hoverRef.current) return;
    hoverRef.current = false;
    // The row that slid under the pointer reports itself. A trailing leave
    // from this unmount would clear that highlight, because both share an index.
    if (legendRowAtPointer()) return;
    onHoverChangeRef.current?.(false);
  }, []);

  const setRow = (el: HTMLDivElement | null) => {
    localRef.current = el;
    rowRef?.(el);
  };

  const fire = (kind: LegendActionKind) => (e: React.MouseEvent) => {
    e.stopPropagation();
    invokeToggle(e, (targets, gesture) => {
      fireLegendAction(actions, kind, targets, gesture);
    }, actionTargets ?? [address]);
  };

  return (
    <div
      ref={setRow}
      data-legend-row={address}
      data-legend-highlight={hot ? '1' : undefined}
      data-legend-selected={selected ? '1' : undefined}
      aria-selected={onSelect ? selected : undefined}
      onMouseEnter={(e) => {
        legendPointer = { x: e.clientX, y: e.clientY, inside: true };
        hoverRef.current = true;
        setHovered(true);
        onHoverChange?.(true);
      }}
      onMouseLeave={() => {
        hoverRef.current = false;
        setHovered(false);
        onHoverChange?.(false);
      }}
      onClick={onSelect ? (e) => {
        // Dot show/hide, value facet cycle, and the action icons own their clicks.
        if ((e.target as HTMLElement).closest('button, [role="button"], .legend-ga-actions')) return;
        onSelect(e);
      } : undefined}
      style={{
        display: 'grid',
        gridTemplateColumns: packEnd
          ? `minmax(0, 1fr) ${slot}px max-content`
          : showSwatch ? `${slot}px ${nameCol}` : nameCol,
        columnGap: packEnd ? (hug ? 0 : 2) : '0.4rem',
        alignItems: 'start',
        alignContent: 'start',
        fontSize: '0.75rem',
        fontWeight: 400,
        lineHeight: 1.2,
        opacity: hidden ? 0.5 : 1,
        // Flex parents default min-height:auto; lock to content slots / caller height.
        minHeight: 0,
        overflow: clip ? 'hidden' : 'visible',
        background: wash,
        cursor: onSelect ? 'pointer' : undefined,
        userSelect: 'none',
        // Whole row receives hover so the chart can emphasize this series; the
        // parent legend may still be pointer-events:none for pass-through.
        pointerEvents: (onHoverChange || onSelect || actions) ? 'auto' : undefined,
        ...style,
      }}
    >
      {showSwatch && (onToggle ? (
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
            width: slot,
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
            ...(packEnd ? { gridColumn: 2, justifyContent: 'flex-end' as const, marginRight: hug ? 2 : undefined } : null),
          }}
        >
          <span aria-hidden style={dotStyle} />
        </button>
      ) : (
        <div
          style={{
            width: slot,
            height: LEGEND_DOT_SLOT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginTop: 0,
            ...(packEnd ? { gridColumn: 2, justifyContent: 'flex-end' as const, marginRight: hug ? 2 : undefined } : null),
          }}
        >
          <span aria-hidden style={dotStyle} />
        </div>
      ))}
      <div style={{ minWidth: 0, overflow: clip ? 'hidden' : 'visible', ...(packEnd ? { gridColumn: 3 } : null) }}>
        <div
          style={{
            position: 'relative',
            height: NAME_LINE,
            lineHeight: `${NAME_LINE}px`,
            color: 'var(--text-main)',
          }}
        >
          <div
            style={{
              overflow: clip ? 'hidden' : 'visible',
              textOverflow: clip ? 'ellipsis' : undefined,
              whiteSpace: 'nowrap',
              textAlign: alignEnd ? 'right' : undefined,
              pointerEvents: 'auto',
            }}
            title={`${name} (${address})`}
          >
            {name}
          </div>
          {actions && (
            <div
              className="legend-ga-actions"
              data-legend-actions={showActions ? '1' : '0'}
              style={{
                position: 'absolute',
                right: 0,
                top: 0,
                height: NAME_LINE,
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                paddingLeft: 4,
                background: stripBg,
                visibility: showActions ? 'visible' : 'hidden',
                pointerEvents: showActions ? 'auto' : 'none',
              }}
            >
              {flags?.canSend && (
                <SendToGaPopover
                  address={address}
                  name={name}
                  dptMain={dptMain}
                  dptSub={dptSub}
                  triggerId={address}
                  suppressTriggerFocus
                />
              )}
              <ActionButton
                className={`quick-filter-btn ${flags?.filterOn ? 'active' : ''}`}
                label="Toggle target filter (Visualization)"
                title={actionToggleTitle('Toggle target filter (Visualization)', 'the filter panel')}
                pressed={!!flags?.filterOn}
                onClick={fire('filter')}
              >
                <Filter className="filter-icon" size={12} />
              </ActionButton>
              <ActionButton
                className={`quick-focus-btn ${flags?.focusOn ? 'active' : ''}`}
                label="Focus this group address"
                title={actionToggleTitle('Focus this group address', 'Focus')}
                pressed={!!flags?.focusOn}
                onClick={fire('focus')}
              >
                <Search size={12} />
              </ActionButton>
              <ActionButton
                className={`quick-filter-btn focus-filter-btn ${flags?.focusFilterOn ? 'active' : ''}`}
                label="Focus filter this GA"
                title={actionToggleTitle('Focus filter this GA', 'the telegram list')}
                pressed={!!flags?.focusFilterOn}
                onClick={fire('focusFilter')}
              >
                <List size={12} />
              </ActionButton>
              <ActionButton
                className={`quick-visualize-btn ${flags?.visualizeOn ? 'active' : ''}`}
                label="Visualize this GA"
                title={actionToggleTitle('Visualize this GA', 'Visualization')}
                pressed={!!flags?.visualizeOn}
                onClick={fire('visualize')}
              >
                <LineChart size={12} />
              </ActionButton>
              <ActionButton
                className={`quick-target-btn ${flags?.targetOn ? 'active' : ''}`}
                label={TARGET_TOGGLE_LABEL}
                title={targetToggleTitle(targetName)}
                pressed={!!flags?.targetOn}
                onClick={fire('target')}
              >
                <Crosshair size={12} />
              </ActionButton>
            </div>
          )}
        </div>
        {showValue && <div
          style={{
            marginTop: VALUE_GAP,
            height: VALUE_LINE,
            lineHeight: `${VALUE_LINE}px`,
            overflow: clip ? 'hidden' : 'visible',
            textOverflow: clip ? 'ellipsis' : undefined,
            whiteSpace: 'nowrap',
            pointerEvents: 'auto',
            width: alignEnd ? '100%' : 'max-content',
            maxWidth: clip ? '100%' : undefined,
            display: 'flex',
            justifyContent: alignEnd ? 'flex-end' : undefined,
            alignItems: 'center',
          }}
          title={valueTitle}
        >
          {value}
        </div>}
      </div>
    </div>
  );
};

function ActionButton({
  className, label, title, pressed, onClick, children,
}: {
  className: string;
  label: string;
  title: string;
  pressed: boolean;
  onClick: (e: React.MouseEvent) => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={className}
      aria-label={label}
      aria-pressed={pressed}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
