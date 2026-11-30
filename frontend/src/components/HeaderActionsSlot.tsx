import { createContext, useContext } from 'react';

/** Right-hand header ear, immediately before the Focus chrome. */
export const HeaderActionsSlotContext = createContext<HTMLElement | null>(null);

export function useHeaderActionsSlot(): HTMLElement | null {
  return useContext(HeaderActionsSlotContext);
}
