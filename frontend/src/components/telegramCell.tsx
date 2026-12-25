import React, { createContext, useContext } from 'react';
import { Crosshair, LineChart, List, Search } from 'lucide-react';
import { TARGET_TOGGLE_LABEL, targetToggleTitle, useMonitorTargetName } from './monitorTargetContext';
import {
  focusIconGesture,
  focusIconTitle,
  invokeToggle,
  invokeToggleWith,
  toggleTitle,
  type ToggleGesture,
} from '../utils/toggleClick';

export type AddressHandler = (
  address: string,
  mode: 'ga' | 'pa',
  gesture: ToggleGesture,
) => void;

export interface AddressActionState {
  focusFilterGas?: readonly string[];
  focusFilterDevices?: readonly string[];
  lastSeenGas?: readonly string[];
  lastSeenDevices?: readonly string[];
  visualizedGas?: readonly string[];
  visualizedDevices?: readonly string[];
  onFilter?: AddressHandler;
  onVisualize?: AddressHandler;
  onLastSeen?: AddressHandler;
  canSend?: boolean;
}

const AddressActionContext = createContext<AddressActionState | null>(null);

function listed(list: readonly string[] | undefined, address: string): boolean {
  return !!list?.includes(address);
}

/**
 * Filter / visualize / target cluster used by FocusList rows.
 * Focusing a row is the checkbox. Send-to-GA sits next to the GA via
 * SendToGaPopover (FocusList / TT / Filter).
 */
export function AddressActions(opts: {
  mode: 'ga' | 'pa';
  address: string;
  name?: string | null;
  dptMain?: number | null;
  dptSub?: number | null;
  /**
   * Focus-panel strip: icons stay visible whenever the row shows actions
   * (`.address-actions-inline` beats TelegramTable's hover-only opacity).
   */
  inline?: boolean;
  filterOn?: boolean;
  visualizeOn?: boolean;
  lastSeenOn?: boolean;
  onFilter?: AddressHandler;
  onVisualize?: AddressHandler;
  onLastSeen?: AddressHandler;
  canSend?: boolean;
}): React.ReactNode {
  const shared = useContext(AddressActionContext);
  const targetName = useMonitorTargetName();
  const { mode, address, inline = false } = opts;
  const mine = (gas?: readonly string[], devices?: readonly string[]) => (
    mode === 'ga' ? listed(gas, address) : listed(devices, address)
  );
  const filterOn = opts.filterOn ?? mine(shared?.focusFilterGas, shared?.focusFilterDevices);
  const visualizeOn = opts.visualizeOn ?? mine(shared?.visualizedGas, shared?.visualizedDevices);
  const lastSeenOn = opts.lastSeenOn ?? mine(shared?.lastSeenGas, shared?.lastSeenDevices);
  const onFilter = opts.onFilter ?? shared?.onFilter;
  const onVisualize = opts.onVisualize ?? shared?.onVisualize;
  const onLastSeen = opts.onLastSeen ?? shared?.onLastSeen;
  const visualizeLabel = mode === 'ga' ? 'Visualize this GA' : 'Visualize this device';
  const tip = inline ? focusIconTitle : toggleTitle;
  const fire = (
    e: React.MouseEvent,
    fn: AddressHandler | undefined,
  ) => {
    e.stopPropagation();
    if (inline) invokeToggleWith(e, focusIconGesture, fn, address, mode);
    else invokeToggle(e, fn, address, mode);
  };
  return (
    <span className={inline ? 'address-actions-inline' : undefined} style={{ display: 'inline-flex', alignItems: 'center' }}>
      <button
        type="button"
        className={`quick-filter-btn focus-filter-btn ${filterOn ? 'active' : ''}`}
        aria-pressed={filterOn}
        aria-label="Focus filter"
        onClick={e => fire(e, onFilter)}
        title={tip('Focus filter', 'the telegram list')}
      >
        <List size={12} />
      </button>
      <button
        type="button"
        className={`quick-visualize-btn ${visualizeOn ? 'active' : ''}`}
        aria-pressed={visualizeOn}
        aria-label={visualizeLabel}
        onClick={e => fire(e, onVisualize)}
        title={tip(visualizeLabel, 'Visualization')}
      >
        <LineChart size={12} />
      </button>
      <button
        type="button"
        className={`quick-target-btn ${lastSeenOn ? 'active' : ''}`}
        aria-pressed={lastSeenOn}
        aria-label={TARGET_TOGGLE_LABEL}
        onClick={e => fire(e, onLastSeen)}
        title={tip(TARGET_TOGGLE_LABEL, targetName)}
      >
        <Crosshair size={12} />
      </button>
    </span>
  );
}

/**
 * Focus / focus-filter / visualize / target toggles and the colour swatch on a
 * side-panel source (device) or target (GA) leaf, or on a branch over many leaves.
 * Each button is omitted when its handler is absent. The colour swatch cycles
 * the shared palette; Ctrl/Cmd-click clears it.
 */
export function LeafQuickActions(opts: {
  mode: 'ga' | 'pa';
  address: string;
  /** Branch over several leaves: titles talk about the group. */
  group?: boolean;
  focusOn?: boolean;
  focusFilterOn?: boolean;
  visualizeOn?: boolean;
  lastSeenOn?: boolean;
  color?: string | null;
  onFocus?: AddressHandler;
  onFocusFilter?: AddressHandler;
  onVisualize?: AddressHandler;
  onLastSeen?: AddressHandler;
  onColor?: (address: string) => void;
  onClearColor?: (address: string) => void;
}): React.ReactNode {
  const { mode, address, group = false } = opts;
  const targetName = useMonitorTargetName();
  const focusOn = opts.focusOn ?? false;
  const focusFilterOn = opts.focusFilterOn ?? false;
  const visualizeOn = opts.visualizeOn ?? false;
  const lastSeenOn = opts.lastSeenOn ?? false;
  const color = opts.color ?? null;
  const focusFilterLabel = mode === 'ga'
    ? (group ? 'Focus filter these GAs' : 'Focus filter this GA')
    : (group ? 'Focus filter these devices' : 'Focus filter this device');
  const visualizeLabel = mode === 'ga'
    ? (group ? 'Visualize these GAs' : 'Visualize this GA')
    : (group ? 'Visualize these devices' : 'Visualize this device');
  const focusAction = mode === 'ga'
    ? (group ? 'Focus these group addresses' : 'Focus this group address')
    : (group ? 'Focus these devices' : 'Focus this device');
  const colorTitle = color
    ? (mode === 'ga'
      ? (group
        ? 'Telegrams to these addresses are marked in this colour - click for the next colour, ctrl-click clears it'
        : 'Telegrams to this address are marked in this colour - click for the next colour, ctrl-click clears it')
      : (group
        ? 'Telegrams from these devices are marked in this colour - click for the next colour, ctrl-click clears it'
        : 'Telegrams from this device are marked in this colour - click for the next colour, ctrl-click clears it'))
    : (mode === 'ga'
      ? (group ? 'Mark telegrams to these addresses with a colour' : 'Mark telegrams to this address with a colour')
      : (group ? 'Mark telegrams from these devices with a colour' : 'Mark telegrams from this device with a colour'));
  if (!opts.onFocus && !opts.onFocusFilter && !opts.onVisualize && !opts.onLastSeen && !opts.onColor) return null;
  return (
    <span className="address-actions-inline" style={{ display: 'inline-flex', alignItems: 'center' }}>
      {opts.onFocus && (
        <button
          type="button"
          className={`quick-focus-btn ${focusOn ? 'active' : ''}`}
          aria-pressed={focusOn}
          aria-label="Toggle focus"
          onClick={e => { e.stopPropagation(); invokeToggle(e, opts.onFocus, address, mode); }}
          title={toggleTitle(focusAction, 'Focus')}
        >
          <Search size={12} />
        </button>
      )}
      {opts.onFocusFilter && (
        <button
          type="button"
          className={`quick-filter-btn focus-filter-btn ${focusFilterOn ? 'active' : ''}`}
          aria-pressed={focusFilterOn}
          aria-label={focusFilterLabel}
          onClick={e => { e.stopPropagation(); invokeToggle(e, opts.onFocusFilter, address, mode); }}
          title={toggleTitle(focusFilterLabel, 'the telegram list')}
        >
          <List size={12} />
        </button>
      )}
      {opts.onVisualize && (
        <button
          type="button"
          className={`quick-visualize-btn ${visualizeOn ? 'active' : ''}`}
          aria-pressed={visualizeOn}
          aria-label={visualizeLabel}
          onClick={e => { e.stopPropagation(); invokeToggle(e, opts.onVisualize, address, mode); }}
          title={toggleTitle(visualizeLabel, 'Visualization')}
        >
          <LineChart size={12} />
        </button>
      )}
      {opts.onLastSeen && (
        <button
          type="button"
          className={`quick-target-btn ${lastSeenOn ? 'active' : ''}`}
          aria-pressed={lastSeenOn}
          aria-label={TARGET_TOGGLE_LABEL}
          onClick={e => { e.stopPropagation(); invokeToggle(e, opts.onLastSeen, address, mode); }}
          title={targetToggleTitle(targetName)}
        >
          <Crosshair size={12} />
        </button>
      )}
      {opts.onColor && (
        <button
          type="button"
          aria-label={group
            ? (mode === 'ga' ? 'Colour of these group addresses' : 'Colour of these devices')
            : `Colour of ${address}`}
          title={colorTitle}
          onClick={e => {
            e.stopPropagation();
            if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
              e.preventDefault();
              opts.onClearColor?.(address);
              return;
            }
            if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
            opts.onColor?.(address);
          }}
          style={{
            width: 14, height: 14, flexShrink: 0, padding: 0, borderRadius: '50%', cursor: 'pointer',
            background: color ?? 'transparent',
            border: color ? `1.5px solid ${color}` : '1.5px dashed var(--text-dim)',
          }}
        />
      )}
    </span>
  );
}
