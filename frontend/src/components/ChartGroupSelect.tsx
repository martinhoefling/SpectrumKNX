import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown } from 'lucide-react';
import type { ChartGroupBy } from '../utils/chartGrouping';
import { CHART_GROUP_OPTIONS } from '../utils/chartGrouping';
import { fitBoxInWindow } from '../utils/fitInWindow';
import { KeepInWindow } from '../hooks/useFitInWindow';
import type { GroupFoldOpts } from './ChartSectionLabel';

function placeMenu(anchor: DOMRect, measuredHeight = 0): { top: number; left: number; width: number } {
  const width = Math.max(anchor.width, 152);
  const est = CHART_GROUP_OPTIONS.length * 30 + 10;
  const height = measuredHeight > 0 ? measuredHeight : est;
  const fitted = fitBoxInWindow({ top: anchor.bottom + 4, left: anchor.left, width, height });
  return { top: fitted.top, left: fitted.left, width: Math.min(width, fitted.maxWidth) };
}

/** Grouping dropdown: one in the visualizer header, and one per chart header. */
export function ChartGroupSelect({
  value,
  onChange,
  placement = 'card',
}: {
  value: ChartGroupBy;
  /** Ctrl/Cmd while choosing applies to every chart in the same outer group. */
  onChange: (next: ChartGroupBy, opts?: GroupFoldOpts) => void;
  /** `toolbar` = parent sections in the chart area. `card` = series inside one chart. */
  placement?: 'toolbar' | 'card';
}) {
  const toolbar = placement === 'toolbar';
  const listId = useId();
  const rootRef = useRef<HTMLSpanElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  // Native `<select>` `change` dropped ctrl/meta. Latch Ctrl/Cmd for the whole
  // open gesture — sticky true until a choice (a plain option click must not clear it).
  const allPeersRef = useRef(false);
  const gestureRef = useRef(false);
  const latchAll = (e: { ctrlKey: boolean; metaKey: boolean }) => {
    if (e.ctrlKey || e.metaKey) allPeersRef.current = true;
  };
  // A click that dismisses the menu must not fold the row underneath.
  const shieldRef = useRef<(() => void) | null>(null);
  const clearShield = () => {
    shieldRef.current?.();
    shieldRef.current = null;
  };
  const armShield = () => {
    clearShield();
    const stop = (ev: MouseEvent) => {
      const target = ev.target as Node;
      if (rootRef.current?.contains(target) || listRef.current?.contains(target)) return;
      ev.preventDefault();
      ev.stopPropagation();
      clearShield();
      setOpen(false);
    };
    document.addEventListener('click', stop, true);
    shieldRef.current = () => document.removeEventListener('click', stop, true);
  };
  const releaseShieldSoon = () => {
    const pending = shieldRef.current;
    window.setTimeout(() => {
      if (shieldRef.current === pending) clearShield();
    }, 250);
  };

  const openMenu = () => {
    const anchor = rootRef.current?.getBoundingClientRect();
    if (anchor) setBox(placeMenu(anchor));
    setCursor(Math.max(0, CHART_GROUP_OPTIONS.findIndex(opt => opt.value === value)));
    setOpen(true);
    armShield();
  };

  const choose = (next: ChartGroupBy) => {
    const all = allPeersRef.current;
    allPeersRef.current = false;
    setOpen(false);
    onChange(next, all ? { all: true } : undefined);
    releaseShieldSoon();
  };

  useLayoutEffect(() => {
    if (!open) return;
    const anchor = rootRef.current?.getBoundingClientRect();
    if (!anchor) return;
    const measured = listRef.current?.offsetHeight ?? 0;
    if (measured <= 0) return;
    setBox(prev => {
      const next = placeMenu(anchor, measured);
      if (prev && prev.top === next.top && prev.left === next.left && prev.width === next.width) return prev;
      return next;
    });
  }, [open]);

  useEffect(() => () => {
    shieldRef.current?.();
    shieldRef.current = null;
  }, []);

  useEffect(() => {
    if (toolbar) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey) allPeersRef.current = true;
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [toolbar]);

  const chooseRef = useRef(choose);
  // eslint-disable-next-line react-hooks/refs -- the open-menu key handler calls the latest choose
  chooseRef.current = choose;
  const releaseShieldSoonRef = useRef(releaseShieldSoon);
  // eslint-disable-next-line react-hooks/refs -- the open-menu key handler calls the latest release
  releaseShieldSoonRef.current = releaseShieldSoon;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
        releaseShieldSoonRef.current();
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = CHART_GROUP_OPTIONS.length;
        setCursor(i => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n));
        return;
      }
      if (e.key === 'Enter') {
        e.preventDefault();
        const opt = CHART_GROUP_OPTIONS[cursor];
        if (opt) chooseRef.current(opt.value);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, cursor]);

  const label = CHART_GROUP_OPTIONS.find(opt => opt.value === value)?.label ?? value;
  const menu = open && box ? createPortal(
    <div
      ref={listRef}
      id={listId}
      role="listbox"
      aria-label={toolbar ? 'Group chart area' : 'Chart grouping'}
      className="chart-group-menu"
      style={{ top: box.top, left: box.left, width: box.width }}
    >
      <KeepInWindow boxRef={listRef} />
      {CHART_GROUP_OPTIONS.map((opt, i) => (
        <button
          key={opt.value}
          type="button"
          role="option"
          aria-selected={opt.value === value}
          data-active={i === cursor ? 'true' : undefined}
          onMouseEnter={() => setCursor(i)}
          onMouseDown={e => {
            e.preventDefault();
            e.stopPropagation();
            latchAll(e);
          }}
          onClick={e => {
            e.preventDefault();
            e.stopPropagation();
            latchAll(e);
            choose(opt.value);
          }}
        >
          {opt.label}
        </button>
      ))}
    </div>,
    document.body,
  ) : null;

  return (
    <span
      ref={rootRef}
      className={[
        'chart-group-select',
        toolbar ? 'chart-group-select-toolbar' : 'chart-group-select-card',
        open ? 'chart-group-select-open' : '',
      ].filter(Boolean).join(' ')}
      data-set={value !== 'none' ? '' : undefined}
    >
      <button
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={listId}
        className={toolbar ? 'tt-header-action tt-header-action-quiet' : undefined}
        aria-label={toolbar ? 'Group chart area' : 'Chart grouping'}
        title={toolbar
          ? 'Group the chart area into parent sections by attribute'
          : 'Group this chart’s series into sections (Ctrl-click: all charts in the outer group)'}
        onMouseDown={e => {
          if (!toolbar) e.stopPropagation();
          latchAll(e);
          if (open) return;
          gestureRef.current = true;
          openMenu();
        }}
        onClick={e => {
          if (!toolbar) e.stopPropagation();
          if (gestureRef.current) {
            gestureRef.current = false;
            return;
          }
          if (open) {
            setOpen(false);
            releaseShieldSoon();
            return;
          }
          openMenu();
        }}
        onKeyDown={e => {
          if (!toolbar) e.stopPropagation();
          latchAll(e);
          if (open) return;
          if (e.key === 'ArrowDown' || e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openMenu();
          }
        }}
      >
        {label}
      </button>
      <ChevronDown size={12} strokeWidth={2} aria-hidden className="chart-group-select-chevron" />
      {menu}
    </span>
  );
}
