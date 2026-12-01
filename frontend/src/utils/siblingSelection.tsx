/* eslint-disable react-hooks/refs, react-refresh/only-export-components -- selection state is shared with the leaf lists */
import {
  createContext,
  useContext,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { nextListSelection, selectionTargets } from './listSelectionKeys';

export const LIST_SELECTED_WASH = 'color-mix(in srgb, var(--accent-primary) 16%, transparent)';
export const LIST_LATEST_WASH = 'color-mix(in srgb, var(--accent-primary) 34%, transparent)';

type Modifiers = {
  ctrlKey: boolean;
  metaKey: boolean;
  shiftKey: boolean;
  preventDefault: () => void;
};

export type SiblingSelectionApi = {
  group: string | null;
  keys: readonly string[];
  last: string | null;
  select: (groupId: string, order: readonly string[], address: string, e: Modifiers) => void;
  clear: () => void;
  selectAll: (groupId: string, order: readonly string[]) => void;
  /** Whole mouse selection when `address` is in it, otherwise just that address. */
  targetsFor: (address: string) => readonly string[];
};

const Ctx = createContext<SiblingSelectionApi | null>(null);

export function useSiblingSelection(): SiblingSelectionApi | null {
  return useContext(Ctx);
}

export function SiblingSelectionProvider({
  apiRef,
  children,
}: {
  apiRef?: { current: SiblingSelectionApi | null };
  children: ReactNode;
}) {
  const [group, setGroup] = useState<string | null>(null);
  const [keys, setKeys] = useState<string[]>([]);
  const [last, setLast] = useState<string | null>(null);
  const groupRef = useRef(group);
  const keysRef = useRef(keys);
  const lastRef = useRef(last);
  groupRef.current = group;
  keysRef.current = keys;
  lastRef.current = last;

  const api: SiblingSelectionApi = {
    group,
    keys,
    last,
    select: (groupId, order, address, e) => {
      const additive = e.ctrlKey || e.metaKey;
      const range = e.shiftKey;
      if (additive || range) e.preventDefault();
      const same = groupRef.current === groupId;
      const next = nextListSelection(
        order,
        same ? keysRef.current : [],
        same ? lastRef.current : null,
        address,
        order.indexOf(address),
        { additive, range },
      );
      setGroup(groupId);
      setKeys(next);
      setLast(address);
    },
    clear: () => {
      setKeys([]);
      setLast(null);
    },
    selectAll: (groupId, order) => {
      setGroup(groupId);
      setKeys([...order]);
      setLast(order.length > 0 ? order[order.length - 1]! : null);
    },
    targetsFor: address => selectionTargets(keysRef.current, address),
  };
  if (apiRef) apiRef.current = api;
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
