/* eslint-disable react-hooks/refs -- key bindings read the latest sibling order */
import { useEffect, useRef, type ReactNode } from 'react';
import { bindListSelectionKeys } from '../utils/listSelectionKeys';
import { useSiblingSelection } from '../utils/siblingSelection';

/**
 * One sibling leaf list: focus ring, Ctrl/Cmd+A, Escape.
 * Shift-mousedown does not start a text selection and does not clear one.
 */
export function SiblingLeafList({
  groupId,
  order,
  children,
}: {
  groupId: string;
  order: readonly string[];
  children: ReactNode;
}) {
  const sel = useSiblingSelection();
  const ref = useRef<HTMLDivElement>(null);
  const orderRef = useRef(order);
  orderRef.current = order;
  const selRef = useRef(sel);
  selRef.current = sel;

  useEffect(() => bindListSelectionKeys(
    () => ref.current,
    () => {
      const api = selRef.current;
      const keys = orderRef.current;
      if (!api) {
        return { selectionEmpty: () => true, clear: () => {}, selectAll: () => {} };
      }
      return {
        selectionEmpty: () => api.group !== groupId || (api.keys.length === 0 && api.last == null),
        clear: () => {
          if (api.group === groupId) api.clear();
        },
        selectAll: () => api.selectAll(groupId, keys),
      };
    },
  ), [groupId]);

  return (
    <div
      ref={ref}
      className="list-focus"
      tabIndex={-1}
      data-sibling-list={groupId}
      onMouseDownCapture={e => {
        if (e.button !== 0) return;
        const t = e.target;
        if (!(t instanceof Element)) return;
        if (t.closest('input, textarea, select, [contenteditable="true"]')) return;
        if (e.shiftKey) e.preventDefault();
        ref.current?.focus({ preventScroll: true });
      }}
    >
      {children}
    </div>
  );
}
