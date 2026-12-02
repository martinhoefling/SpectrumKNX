import { createContext, useContext } from 'react';
import { toggleTitle } from '../utils/toggleClick';

/**
 * Name of the monitor ear that receives "send to target" actions (the active
 * target of the multi-view catalog). Provided by `App`; the target toggles
 * quote it in their tooltips ("Alt-click is exclusive and opens <name>").
 */
export const MonitorTargetNameContext = createContext<string>('Target');

export function useMonitorTargetName(): string {
  return useContext(MonitorTargetNameContext);
}

/** Aria label shared by every target toggle (Crosshair icon). */
export const TARGET_TOGGLE_LABEL = 'Toggle target';

/** Tooltip for a target toggle, naming the ear it sends to. */
export function targetToggleTitle(targetName: string): string {
  return toggleTitle(TARGET_TOGGLE_LABEL, targetName);
}
