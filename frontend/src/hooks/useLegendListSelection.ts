/* eslint-disable react-hooks/refs -- key bindings read the latest selection */
import { useCallback, useEffect, useRef, useState, type MouseEvent } from 'react';
import { bindListSelectionKeys, nextListSelection, selectionTargets } from '../utils/listSelectionKeys';

export interface LegendSelectEvent {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
}

/**
 * One chart legend as a list. Plain replaces, Ctrl/Cmd toggles, Shift takes
 * the range from the anchor, Ctrl/Cmd+Shift unions that range. Escape clears
 * and Ctrl/Cmd+A selects every address, once the legend root holds focus.
 */
export function useLegendListSelection(order: readonly string[]) {
  const [selected, setSelected] = useState<string[]>([]);
  const [anchor, setAnchor] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const orderRef = useRef(order);
  const selectedRef = useRef(selected);
  const anchorRef = useRef(anchor);
  orderRef.current = order;
  selectedRef.current = selected;
  anchorRef.current = anchor;

  const orderKey = order.join('\u0000');
  useEffect(() => {
    const have = new Set(orderRef.current);
    setSelected(prev => {
      const next = prev.filter(id => have.has(id));
      return next.length === prev.length ? prev : next;
    });
    setAnchor(prev => (prev != null && have.has(prev) ? prev : null));
  }, [orderKey]);

  useEffect(() => bindListSelectionKeys(
    () => rootRef.current,
    () => ({
      selectionEmpty: () => selectedRef.current.length === 0 && anchorRef.current == null,
      clear: () => {
        setSelected([]);
        setAnchor(null);
      },
      selectAll: () => {
        const keys = [...orderRef.current];
        setSelected(keys);
        setAnchor(keys.length > 0 ? keys[keys.length - 1]! : null);
      },
    }),
  ), []);

  const selectRow = useCallback((address: string, e: LegendSelectEvent) => {
    const additive = e.ctrlKey || e.metaKey;
    const range = e.shiftKey;
    if (additive || range) e.preventDefault();
    const shown = orderRef.current;
    const index = shown.indexOf(address);
    const next = nextListSelection(
      shown,
      selectedRef.current,
      anchorRef.current,
      address,
      index,
      { additive, range },
    );
    setSelected(next);
    setAnchor(address);
  }, []);

  const targetsFor = useCallback(
    (address: string) => selectionTargets(selectedRef.current, address),
    [],
  );

  const onMouseDownCapture = useCallback((e: MouseEvent) => {
    if (e.button !== 0) return;
    const t = e.target;
    if (!(t instanceof Element)) return;
    if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
    if (e.shiftKey) e.preventDefault();
    rootRef.current?.focus({ preventScroll: true });
  }, []);

  return { selected, anchor, rootRef, selectRow, targetsFor, onMouseDownCapture };
}
