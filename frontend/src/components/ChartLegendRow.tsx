/* eslint-disable react-hooks/refs -- the hover callback stays current for the pointer tracker */
import React, { memo, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
import { KeepInWindow } from '../hooks/useFitInWindow';
import { LEGEND_BUTTON_STRIP } from '../utils/chartGutter';
import { applyScrollY, canScrollY, wheelDeltaYPx } from '../utils/vizWheelChain';
import { useClearHoverOnBlur } from '../utils/clearHoverOnBlur';
import { useViewportSync } from '../hooks/useViewportSync';
import { ChartBusValue } from './ChartBusValue';
import type { BusValueView, ValueDisplayMode } from '../utils/dptValues';

interface ChartLegendRowProps {
  address: string;
  name: string;
  /** The series' colour, shown as a dot before the name. */
  color: string;
  /** The colour dot before the name. */
  showSwatch?: boolean;
  /** Cut the name and value with an ellipsis. Off when the row must show both in full. */
  clip?: boolean;
  /** Value under the name when {@link busDpt} is not passed. */
  value?: ReactNode;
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
  /** Renders {@link ChartBusValue} inside the row (stable props for memo). */
  busValue?: BusValueView | null;
  busDpt?: string | null;
  busFacetMode?: ValueDisplayMode;
  onBusFacetModeChange?: (mode: ValueDisplayMode) => void;
  seriesIdx?: number;
  onRowHover?: (seriesIdx: number, hovering: boolean) => void;
  /** Stable selection targets key for memo (avoids fresh `actionTargets` arrays). */
  actionTargetsKey?: string;
  /**
   * Selected icons sit with their right edge this far in from the row's right
   * edge, then stick out to the left over the GA name. 0 on a metric chart,
   * whose legend already ends at the y-scale. On binary, scenes, and events
   * this is the placeholder between the names and the plot.
   */
  actionSeamPx?: number;
}

/** Last pointer position, so a list change can hit-test a cursor that did not move. */
let legendPointer: { x: number; y: number; inside: boolean } | null = null;
let legendPointerListeners = 0;

function rememberLegendPointer(e: PointerEvent) {
  legendPointer = { x: e.clientX, y: e.clientY, inside: true };
}

function rememberLegendPointerLeave(e: PointerEvent) {
  // Leaving the document: row hover clears via useClearHoverOnBlur.
  if (e.relatedTarget == null && legendPointer) legendPointer.inside = false;
}

/** Nearest ancestor that can actually move on a vertical wheel. */
function scrollableAncestor(from: HTMLElement): HTMLElement | null {
  let node = from.parentElement;
  while (node) {
    const oy = getComputedStyle(node).overflowY;
    if ((oy === 'auto' || oy === 'scroll') && node.scrollHeight > node.clientHeight + 1) return node;
    node = node.parentElement;
  }
  return null;
}

function legendRowAtPointer(): Element | null {
  if (!legendPointer?.inside || typeof document.elementFromPoint !== 'function') return null;
  const hit = document.elementFromPoint(legendPointer.x, legendPointer.y);
  if (!(hit instanceof Element)) return null;
  const row = hit.closest('[data-legend-row]');
  if (row) return row;
  // The full name is portaled out of the clipped row, so a hit there still belongs to that GA.
  const address = hit.closest('[data-legend-flyout], [data-legend-cover]')
    ?.getAttribute('data-legend-flyout')
    ?? hit.closest('[data-legend-cover]')?.getAttribute('data-legend-cover');
  if (!address) return null;
  return document.querySelector(`[data-legend-row="${CSS.escape(address)}"]`);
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

/** Unselected hover icons sit this far in from the legend edge. Selected icons stay on the seam. */
const HOVER_ICON_INSET = 8;

/**
 * Opaque stand-in for the chart card under a selected icon strip: the row
 * wash, the card, the sheet, and the glass panel, over the solid page color.
 */
function legendIconCover(wash: string): string {
  return `linear-gradient(${wash}, ${wash}), linear-gradient(var(--bg-inset), var(--bg-inset)), linear-gradient(var(--bg-tag), var(--bg-tag)), linear-gradient(var(--bg-panel), var(--bg-panel)), var(--bg-dark)`;
}

/** Same accent wash for every GA — hover is stronger, selection a dimmer echo. */
export const LEGEND_HOVER_BG = 'color-mix(in srgb, var(--accent-primary) 28%, transparent)';
export const LEGEND_SELECTED_BG = 'color-mix(in srgb, var(--accent-primary) 14%, transparent)';

type RailReport = {
  rowWidth: number;
  neededPx: number;
  active: boolean;
};

type LegendRail = {
  /** Shared width of selected and hovered GAs when the divider cannot hold icons. */
  overlayWidth: number | null;
  report: (id: string, report: RailReport | null) => void;
};

const LegendRailContext = React.createContext<LegendRail | null>(null);

/**
 * One icon column for every GA in a chart legend. Selected icons are
 * right-aligned on the seam — the y-scale, or the placeholder between the
 * names and the plot — and drawn leftward over the GA name. When the divider
 * is too tight, an unselected hover shares one wider strip drawn over the plot.
 */
export function LegendActionRail({ children }: { children: ReactNode }) {
  const reports = useRef(new Map<string, RailReport>());
  const overlayRaf = useRef(0);
  const [overlayWidth, setOverlayWidth] = useState<number | null>(null);
  const flushOverlay = useCallback(() => {
    overlayRaf.current = 0;
    const map = reports.current;
    let needed = 0;
    let width = 0;
    let any = false;
    for (const item of map.values()) {
      if (item.rowWidth > width) width = item.rowWidth;
      if (!item.active || item.rowWidth <= 0 || item.neededPx <= 0) continue;
      any = true;
      needed = Math.max(needed, item.neededPx);
    }
    const overlay = any && width > 0 && needed > width + 1 ? Math.ceil(needed) : null;
    setOverlayWidth(prev => (prev === overlay ? prev : overlay));
  }, []);
  const report = useCallback((id: string, next: RailReport | null) => {
    const map = reports.current;
    if (next == null) map.delete(id);
    else map.set(id, next);
    if (!overlayRaf.current) {
      overlayRaf.current = requestAnimationFrame(flushOverlay);
    }
  }, [flushOverlay]);
  const value = useMemo(() => ({ overlayWidth, report }), [overlayWidth, report]);
  return <LegendRailContext.Provider value={value}>{children}</LegendRailContext.Provider>;
}

/**
 * One GA in the legend left of a visualization chart: colour dot, name and,
 * below the name, the value at the hovered time. The legend ignores the mouse
 * so the chart under it stays hoverable; the dot, name and value opt back in.
 */
const ChartLegendRowInner: React.FC<ChartLegendRowProps> = ({
  address, name, color, showSwatch = true, clip = true, value, valueTitle, rowRef, onToggle, hidden = false, toggleTitle,
  dptMain, dptSub, focusColored = false, highlighted = false, selected = false,
  onHoverChange, onSelect, actions, actionTargets, listKey, alignEnd = false, hug = false, showValue = true, style,
  busValue, busDpt, busFacetMode, onBusFacetModeChange, seriesIdx, onRowHover,
  actionSeamPx = 0,
}) => {
  const targetName = useMonitorTargetName();
  const [hovered, setHovered] = useState(false);
  const [nameHot, setNameHot] = useState(false);
  const [tipAt, setTipAt] = useState<{ left: number; top: number } | null>(null);
  const [coverAt, setCoverAt] = useState<{ left: number; top: number; nameLeft: number } | null>(null);
  const [nameOverAt, setNameOverAt] = useState<{ left: number; top: number } | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const nameOverRef = useRef<HTMLDivElement>(null);
  const [sendOpen, setSendOpen] = useState(false);
  const localRef = React.useRef<HTMLDivElement | null>(null);
  const hoverRef = React.useRef(false);
  const sendOpenRef = React.useRef(false);
  sendOpenRef.current = sendOpen;
  const selectedRef = React.useRef(selected);
  selectedRef.current = selected;
  const onHoverChangeRef = React.useRef(onHoverChange);
  onHoverChangeRef.current = onHoverChange;
  const onRowHoverRef = React.useRef(onRowHover);
  onRowHoverRef.current = onRowHover;
  const seriesIdxRef = React.useRef(seriesIdx);
  seriesIdxRef.current = seriesIdx;
  const emitRowHover = (hovering: boolean) => {
    const idx = seriesIdxRef.current;
    if (idx != null && onRowHoverRef.current) onRowHoverRef.current(idx, hovering);
    else onHoverChangeRef.current?.(hovering);
  };
  const busValueInside = busDpt !== undefined;
  useLegendPointer();
  // Alt-Tab / pointer leaving the window skips mouseleave — drop the wash.
  useClearHoverOnBlur(() => {
    if (legendPointer) legendPointer.inside = false;
    if (!hoverRef.current) return;
    hoverRef.current = false;
    setHovered(false);
    setNameHot(false);
    if (!selectedRef.current && !sendOpenRef.current) setTipAt(null);
    emitRowHover(false);
  });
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
  // Selected: full row wash. Unselected hover: legend column only (name + value stack).
  const rowWash = selected ? wash : 'transparent';
  const textColumnWash = !selected && hot ? LEGEND_HOVER_BG : 'transparent';
  const stackH = legendStackHeight(showValue);
  // Selected GAs keep their icons on the legend's right edge. Hovering the
  // visible piece of any GA name draws that name in full across the icons
  // and the plot. An unselected GA that does not fit, hovered off its name,
  // opens the shared strip instead.
  const rail = useContext(LegendRailContext);
  const reportRail = rail?.report;
  const [nameRoom, setNameRoom] = useState<'open' | 'icons-hidden' | 'truncated'>('icons-hidden');
  const [neededPx, setNeededPx] = useState(0);
  const [rowWidth, setRowWidth] = useState(0);
  const dockable = !!actions && !hug && !alignEnd;
  const seamPx = dockable ? Math.max(0, actionSeamPx) : 0;
  const iconsPinned = selected || sendOpen;
  const active = hovered || iconsPinned;
  const tight = dockable && rowWidth > 0 && neededPx > rowWidth + 1;
  const coverWidth = rail?.overlayWidth ?? (tight ? neededPx : null);
  const measured = rowWidth > 0;
  // Plot-line highlight must show a truncated GA in full (same overlay as
  // hovering the name). Local row hover keeps nameHot / cover ownership.
  const showNameOver = (
    nameHot
    || (highlighted && !hovered && nameRoom === 'truncated')
  ) && measured && nameRoom !== 'open';
  const cover = dockable && hovered && !nameHot && !iconsPinned && coverWidth != null && (rail?.overlayWidth != null || tight);
  const showDock = dockable && !cover && measured && (iconsPinned || hovered);
  const showFlyout = !!actions && !cover && !showDock && !showNameOver && active && (!dockable || nameRoom !== 'open');
  const hoverIconInset = dockable && hovered && !iconsPinned ? HOVER_ICON_INSET : 0;

  useLayoutEffect(() => {
    const row = localRef.current;
    if (!row || !dockable) {
      setNameRoom('icons-hidden');
      return;
    }
    const measure = () => {
      const text = row.querySelector('[data-legend-name-text]');
      if (!(text instanceof HTMLElement) || row.clientWidth === 0) {
        setNameRoom('icons-hidden');
        return;
      }
      const box = text.getBoundingClientRect();
      const nameLeft = box.left - row.getBoundingClientRect().left;
      // Icons live in the plot column past the seam, so the name may use the
      // full legend width once that placeholder is reserved.
      const room = row.clientWidth - nameLeft - seamPx;
      // An inline span reports scrollWidth 0; its box is the real text width.
      const textWidth = Math.max(text.scrollWidth, Math.ceil(box.width));
      const next: 'open' | 'icons-hidden' | 'truncated' = textWidth <= room - LEGEND_BUTTON_STRIP + 1
        ? 'open'
        : textWidth <= room + 1
          ? 'icons-hidden'
          : 'truncated';
      setNameRoom(prev => (prev === next ? prev : next));
      const width = row.clientWidth;
      const needed = Math.ceil(nameLeft + textWidth + LEGEND_BUTTON_STRIP);
      setRowWidth(prev => (prev === width ? prev : width));
      setNeededPx(prev => (prev === needed ? prev : needed));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(row);
    return () => ro.disconnect();
  }, [dockable, name, seamPx]);

  useLayoutEffect(() => {
    if (!reportRail || !dockable) return;
    reportRail(address, rowWidth > 0 ? {
      rowWidth,
      neededPx,
      active: hovered && !iconsPinned,
    } : null);
    return () => reportRail(address, null);
  }, [reportRail, dockable, address, rowWidth, neededPx, active]);

  // The hover strip is portaled out of the clipped name, so the wheel never
  // reaches the legend scrollport (or the visu capture listener). Forward it
  // from the tip: legend first, then the visualization page scrollport.
  useEffect(() => {
    const el = tipRef.current;
    const row = localRef.current;
    if (!el || !row) return;
    const onWheel = (e: WheelEvent) => {
      if (e.deltaY === 0) return;
      const port = scrollableAncestor(row);
      if (port && canScrollY(port, e.deltaY)) {
        if (applyScrollY(port, wheelDeltaYPx(e, port.clientHeight)) !== 0) {
          e.preventDefault();
          return;
        }
      }
      const page = document.querySelector<HTMLElement>('[data-testid="visualization-chart-area"]');
      if (!page || !canScrollY(page, e.deltaY)) return;
      if (applyScrollY(page, wheelDeltaYPx(e, page.clientHeight)) !== 0) e.preventDefault();
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [showFlyout, tipAt, cover, coverAt]);

  const placeCover = useCallback(() => {
    const row = localRef.current;
    if (!row) return;
    const text = row.querySelector('[data-legend-name-text]');
    const rect = (text instanceof HTMLElement ? text : row).getBoundingClientRect();
    const rowRect = row.getBoundingClientRect();
    const next = { left: rect.left, top: rect.top, nameLeft: rect.left - rowRect.left };
    setCoverAt(prev => (
      prev && prev.left === next.left && prev.top === next.top && prev.nameLeft === next.nameLeft
        ? prev
        : next
    ));
  }, []);

  const placeNameOver = useCallback(() => {
    const row = localRef.current;
    if (!row) return;
    const text = row.querySelector('[data-legend-name-text]');
    const rect = (text instanceof HTMLElement ? text : row).getBoundingClientRect();
    const next = { left: rect.left, top: rect.top };
    setNameOverAt(prev => (prev && prev.left === next.left && prev.top === next.top ? prev : next));
  }, []);

  const placeSelectedTip = useCallback(() => {
    const el = localRef.current;
    if (!el) return;
    const nameEl = el.querySelector('[data-legend-name-text]') ?? el.querySelector('[data-legend-name]');
    const rect = (nameEl instanceof HTMLElement ? nameEl : el).getBoundingClientRect();
    const next = { left: rect.left, top: rect.top };
    setTipAt(prev => (prev && prev.left === next.left && prev.top === next.top ? prev : next));
  }, []);

  useLayoutEffect(() => {
    if (!cover) setCoverAt(null);
  }, [cover]);

  useLayoutEffect(() => {
    if (!showNameOver) setNameOverAt(null);
  }, [showNameOver]);

  useViewportSync(!!cover && coverWidth != null, placeCover);
  useViewportSync(showNameOver, placeNameOver);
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
    if (hovering) {
      const nameEl = el.querySelector('[data-legend-name-text]') ?? el.querySelector('[data-legend-name]');
      const rect = (nameEl instanceof HTMLElement ? nameEl : el).getBoundingClientRect();
      setTipAt({ left: rect.left, top: rect.top });
    } else if (changed && !sendOpenRef.current && !selectedRef.current) {
      setTipAt(null);
    }
    // Re-notify while still under the pointer so a shifted row index stays hot.
    if (changed || hovering) emitRowHover(hovering);
  }, [listKey]);

  useLayoutEffect(() => {
    if (!selected || !actions) {
      if (!hoverRef.current && !sendOpenRef.current) setTipAt(null);
    }
  }, [selected, actions]);

  useViewportSync(!!selected && !!actions, placeSelectedTip);

  useEffect(() => () => {
    if (!hoverRef.current) return;
    hoverRef.current = false;
    // The row that slid under the pointer reports itself. A trailing leave
    // from this unmount would clear that highlight, because both share an index.
    if (legendRowAtPointer()) return;
    emitRowHover(false);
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
        const nameEl = e.currentTarget.querySelector('[data-legend-name-text]') ?? e.currentTarget.querySelector('[data-legend-name]');
        const rect = (nameEl instanceof HTMLElement ? nameEl : e.currentTarget).getBoundingClientRect();
        setTipAt({ left: rect.left, top: rect.top });
        setHovered(true);
        emitRowHover(true);
      }}
      onMouseLeave={(e) => {
        const next = e.relatedTarget;
        if (next instanceof Node && (e.currentTarget.contains(next) || tipRef.current?.contains(next))) return;
        if (sendOpenRef.current) return;
        hoverRef.current = false;
        setHovered(false);
        if (!selected) setTipAt(null);
        emitRowHover(false);
      }}
      onClick={onSelect ? (e) => {
        // The colour dot, the value facet, and the hover buttons own their clicks.
        // The name under the hover strip still selects the row.
        if ((e.target as HTMLElement).closest('button, [role="button"]')) return;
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
        overflow: clip ? 'clip' : 'visible',
        background: rowWash,
        cursor: onSelect ? 'pointer' : undefined,
        userSelect: 'none',
        // Whole row receives hover so the chart can emphasize this series; the
        // parent legend may still be pointer-events:none for pass-through.
        pointerEvents: (onRowHover || onHoverChange || onSelect || actions) ? 'auto' : undefined,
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
      <div
        data-legend-text=""
        style={{
          minWidth: 0,
          width: hug ? undefined : '100%',
          overflow: clip ? 'clip' : 'visible',
          ...(packEnd ? { gridColumn: 3 } : null),
          position: 'relative',
          minHeight: stackH,
          boxSizing: 'border-box',
          background: textColumnWash,
        }}
      >
        <div
          data-legend-name-band=""
          style={{
            position: 'relative',
            height: NAME_LINE,
            lineHeight: `${NAME_LINE}px`,
            color: 'var(--text-main)',
            boxSizing: 'border-box',
          }}
        >
          <div
            data-legend-name=""
            onMouseEnter={() => setNameHot(true)}
            onMouseLeave={(e) => {
              const next = e.relatedTarget;
              if (next instanceof Node && nameOverRef.current?.contains(next)) return;
              setNameHot(false);
            }}
            style={{
              overflow: clip ? 'clip' : 'visible',
              textOverflow: clip ? 'ellipsis' : undefined,
              whiteSpace: 'nowrap',
              textAlign: alignEnd ? 'right' : undefined,
              pointerEvents: 'auto',
              height: NAME_LINE,
              lineHeight: `${NAME_LINE}px`,
              boxSizing: 'border-box',
              // Reserve icon strip only when icons are actually docked — a
              // plot-line highlight must not shrink the name into an ellipsis.
              paddingRight: iconsPinned
                ? (seamPx > 0 ? seamPx : undefined)
                : showDock
                  ? LEGEND_BUTTON_STRIP + hoverIconInset
                  : undefined,
            }}
          >
            <span data-legend-name-text="">{name}</span>
          </div>
          {showDock && (
            <div
              className="legend-ga-actions"
              data-legend-actions="1"
              data-legend-actions-dock=""
              data-legend-actions-cover={iconsPinned ? '' : undefined}
              style={{
                position: 'absolute',
                right: iconsPinned ? seamPx : hoverIconInset,
                top: 0,
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'flex-end',
                gap: 4,
                height: NAME_LINE,
                width: LEGEND_BUTTON_STRIP,
                pointerEvents: 'auto',
                // Same washes as the chart card, on an opaque base, so the
                // strip hides the GA name it overlaps.
                background: iconsPinned ? legendIconCover(wash) : undefined,
              }}
            >
              <LegendActionButtons
                address={address}
                name={name}
                dptMain={dptMain}
                dptSub={dptSub}
                flags={flags}
                fire={fire}
                targetName={targetName}
              />
            </div>
          )}
          {actions && !showDock && !showFlyout && !cover && <div data-legend-actions="0" hidden />}
          {cover && coverAt && coverWidth != null && createPortal(
            <div
              ref={tipRef}
              className="legend-ga-actions"
              data-legend-actions="1"
              data-legend-cover={address}
              onMouseLeave={(e) => {
                const next = e.relatedTarget;
                const row = localRef.current;
                if (next instanceof Node && row?.contains(next)) return;
                if (sendOpenRef.current) return;
                hoverRef.current = false;
                setHovered(false);
                if (!selectedRef.current) setTipAt(null);
                emitRowHover(false);
              }}
              style={{
                position: 'fixed',
                left: coverAt.left,
                top: coverAt.top,
                width: Math.max(LEGEND_BUTTON_STRIP, coverWidth - coverAt.nameLeft),
                zIndex: 80,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                height: NAME_LINE,
                paddingRight: 2 + HOVER_ICON_INSET,
                boxSizing: 'border-box',
                background: `linear-gradient(${wash}, ${wash}), var(--bg-panel)`,
                pointerEvents: 'auto',
                whiteSpace: 'nowrap',
              }}
            >
              <KeepInWindow boxRef={tipRef} />
              <span style={{
                flex: '1 1 auto',
                minWidth: 0,
                overflow: 'hidden',
                color: 'var(--text-main)',
                fontSize: '0.75rem',
                lineHeight: `${NAME_LINE}px`,
              }}
              >
                {name}
              </span>
              <LegendActionButtons
                address={address}
                name={name}
                dptMain={dptMain}
                dptSub={dptSub}
                flags={flags}
                fire={fire}
                targetName={targetName}
              />
            </div>,
            document.body,
          )}
          {showNameOver && nameOverAt && createPortal(
            <div
              ref={nameOverRef}
              data-legend-name-over={address}
              style={{
                position: 'fixed',
                left: nameOverAt.left,
                top: nameOverAt.top,
                zIndex: 90,
                height: NAME_LINE,
                width: 'max-content',
                paddingRight: 6,
                boxSizing: 'border-box',
                color: 'var(--text-main)',
                fontSize: '0.75rem',
                lineHeight: `${NAME_LINE}px`,
                whiteSpace: 'nowrap',
                background: `linear-gradient(${wash}, ${wash}), var(--bg-panel)`,
                // The visible name sliver keeps the hover. This copy must not take it.
                pointerEvents: 'none',
              }}
            >
              <KeepInWindow boxRef={nameOverRef} />
              {name}
            </div>,
            document.body,
          )}
          {showFlyout && tipAt && createPortal(
            <div
              ref={tipRef}
              className="legend-ga-actions"
              data-legend-actions="1"
              data-legend-flyout={address}
              onMouseLeave={(e) => {
                const next = e.relatedTarget;
                const row = localRef.current;
                if (next instanceof Node && row?.contains(next)) return;
                if (sendOpenRef.current) return;
                hoverRef.current = false;
                setHovered(false);
                if (!selectedRef.current) setTipAt(null);
                emitRowHover(false);
              }}
              style={{
                position: 'fixed',
                left: tipAt.left,
                top: tipAt.top,
                zIndex: 80,
                display: 'flex',
                alignItems: 'center',
                gap: 4,
                height: NAME_LINE,
                width: 'max-content',
                paddingRight: 2,
                background: 'linear-gradient(var(--bg-panel), var(--bg-panel)), var(--bg-dark)',
                border: '1px solid var(--border-color)',
                borderRadius: 4,
                boxShadow: 'var(--shadow-lg)',
                pointerEvents: 'auto',
                whiteSpace: 'nowrap',
              }}
            >
              <KeepInWindow boxRef={tipRef} />
              <span style={{ color: 'var(--text-main)', fontSize: '0.75rem', lineHeight: `${NAME_LINE}px` }}>
                {name}
              </span>
              <LegendActionButtons
                address={address}
                name={name}
                dptMain={dptMain}
                dptSub={dptSub}
                flags={flags}
                fire={fire}
                targetName={targetName}
              />
            </div>,
            document.body,
          )}
        </div>
        {showValue && <div
          style={{
            marginTop: VALUE_GAP,
            height: VALUE_LINE,
            lineHeight: `${VALUE_LINE}px`,
            overflow: clip ? 'clip' : 'visible',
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
          {busValueInside ? (
            <ChartBusValue
              value={busValue}
              dpt={busDpt}
              mode={busFacetMode}
              onModeChange={onBusFacetModeChange}
            />
          ) : value}
        </div>}
      </div>
    </div>
  );
};

function legendRowPropsEqual(a: ChartLegendRowProps, b: ChartLegendRowProps): boolean {
  return (
    a.address === b.address
    && a.name === b.name
    && a.color === b.color
    && a.showSwatch === b.showSwatch
    && a.clip === b.clip
    && a.valueTitle === b.valueTitle
    && a.hidden === b.hidden
    && a.toggleTitle === b.toggleTitle
    && a.dptMain === b.dptMain
    && a.dptSub === b.dptSub
    && a.focusColored === b.focusColored
    && a.highlighted === b.highlighted
    && a.selected === b.selected
    && a.listKey === b.listKey
    && a.alignEnd === b.alignEnd
    && a.hug === b.hug
    && a.showValue === b.showValue
    && a.busValue === b.busValue
    && a.busDpt === b.busDpt
    && a.busFacetMode === b.busFacetMode
    && a.onBusFacetModeChange === b.onBusFacetModeChange
    && a.seriesIdx === b.seriesIdx
    && a.onRowHover === b.onRowHover
    && a.actions === b.actions
    && (a.actionTargetsKey ?? '') === (b.actionTargetsKey ?? '')
    && (a.actionSeamPx ?? 0) === (b.actionSeamPx ?? 0)
  );
}

export const ChartLegendRow = memo(ChartLegendRowInner, legendRowPropsEqual);

function LegendActionButtons({
  address, name, dptMain, dptSub, flags, fire, targetName,
}: {
  address: string;
  name: string;
  dptMain?: number | null;
  dptSub?: number | null;
  flags: ReturnType<typeof legendRowFlags> | null;
  fire: (kind: LegendActionKind) => (e: React.MouseEvent) => void;
  targetName: string;
}) {
  return (
    <>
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
    </>
  );
}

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
