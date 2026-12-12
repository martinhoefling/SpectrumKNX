import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Send } from 'lucide-react';

import {
  isTextDptMain,
  payloadFromValue,
  textDptCharWidth,
  textDptWritePayload,
  type ScheduledSendStatus,
} from '../utils/knxSend';
import {
  discreteDptValues,
  formatDiscreteChoiceLabel,
  nextDiscreteLabelMode,
  type BusPayload,
  type DiscreteChoice,
  type DiscreteLabelMode,
} from '../utils/dptValues';
import { boolBtn, primaryBtn } from '../utils/buttonStyles';
import { focusVisible, useRetainFocusThroughDisabled } from '../hooks/useRetainFocusThroughDisabled';
import { KeepInWindow } from '../hooks/useFitInWindow';
import { PORTAL_MENU_Z, useValuehelpField } from '../hooks/useValuehelpField';
import { fitBoxInWindow } from '../utils/fitInWindow';
import { selectAllMouseDown, selectInputText } from '../utils/selectInputText';
import { FIELD_CLEAR_SLOT_PX, FieldClearButton, FieldClearSlot } from './FieldClearButton';
import { SuggestionList, type SuggestionRow } from './SuggestionList';
import { makeTextMatcher } from '../utils/quickFilter';
import { ThemedDatetimePicker } from './ThemedDatetimePicker';

/** Leftmost write/send button in the send column (DOM order; skip Read / sendEnd). */
function firstWriteButton(col: HTMLElement | null | undefined): HTMLButtonElement | null {
  if (!col) return null;
  const marked = [...col.querySelectorAll<HTMLButtonElement>('button.wtb-write-btn:not(:disabled)')];
  if (marked.length > 0) return marked[0];
  const buttons = [...col.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')]
    .filter(b => !/^\s*read\s*$/i.test((b.textContent || '').replace(/\s+/g, ' ').trim()));
  if (buttons.length === 0) return null;
  return buttons.find(b => /write/i.test(b.getAttribute('title') || '') || /write/i.test(b.textContent || ''))
    || buttons[0];
}

interface Props {
  /** DPT main number of the target GA, when known. */
  dptMain?: number | null;
  /** Full DPT key (e.g., "1.008"). A ≤4-bit subtype renders its own value names. */
  dptKey?: string | null;
  /** Target group address for scoping recent values. */
  address?: string | null;
  value: string;
  onValueChange: (value: string) => void;
  /** Fires with the payload to write: a boolean or named value for ≤4-bit DPTs, the coerced free value otherwise. */
  onWrite: (payload: BusPayload) => void;
  /** A free-value entry that cannot be sent (bad `0x`/`0b`, or outside a bare main's range). */
  onError?: (message: string) => void;
  /** Disables value inputs and send buttons (busy, invalid address). */
  disabled?: boolean;
  /** Disables send buttons while a scheduled job owns the row. Value inputs stay editable. */
  sendLocked?: boolean;
  /**
   * Live job while `sendLocked`. A write keeps the button for `payload` at the
   * normal disabled tone and fades the others. A read fades every write button.
   */
  activeJob?: Pick<ScheduledSendStatus, 'read' | 'payload'> | null;
  /** Unit for the free-value field (e.g. °C), shown once a value is entered. */
  unit?: string | null;
  /** Extra props for the value-column wrapper (e.g. grid `data-wtb-col`). */
  valueColProps?: HTMLAttributes<HTMLDivElement> & { 'data-wtb-col'?: string };
  /** Extra props for the send-column wrapper (e.g. grid `data-wtb-col`). */
  sendColProps?: HTMLAttributes<HTMLDivElement> & { 'data-wtb-col'?: string };
  /**
   * Keep an empty value cell when this DPT uses send buttons only, so sibling
   * rows in a shared grid stay aligned. False omits that cell (and its track).
   */
  reserveValueSlot?: boolean;
  /**
   * `fill` (default): buttons share leftover column width via 1fr (send panel).
   * `hug`: content-sized buttons in a wrapping flex row (send popover).
   */
  sendFit?: 'fill' | 'hug';
  /** Appended after the send buttons (e.g. popover Read). */
  sendEnd?: ReactNode;
  /**
   * Bump to programmatically focus: value input (recents may open) when
   * available, otherwise the first enabled write/send button.
   */
  focusToken?: number | null;
  /**
   * Place the value slot and the send slot in different parents (send panel).
   * Omitted: both are returned as siblings for one grid.
   */
  layout?: (value: ReactNode, send: ReactNode) => ReactNode;
}

const getRecentValues = (address?: string | null, dptKey?: string | null, dptMain?: number | null): string[] => {
  const list: string[] = [];
  const addFromKey = (storeKey: string) => {
    try {
      const raw = localStorage.getItem(storeKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          list.push(...parsed);
        }
      }
    } catch {
      // ignore
    }
  };

  if (address) {
    addFromKey(`recent_val_ga_${address}`);
  }
  if (dptKey) {
    addFromKey(`recent_val_dpt_${dptKey}`);
  } else if (dptMain != null) {
    addFromKey(`recent_val_dpt_${dptMain}`);
  }
  return [...new Set(list)].slice(0, 10);
};

const saveRecentValue = (val: string, address?: string | null, dptKey?: string | null, dptMain?: number | null) => {
  if (!val || val.trim() === '') return;
  const trimmed = val.trim();
  const saveToKey = (storeKey: string) => {
    try {
      const raw = localStorage.getItem(storeKey);
      const cur: string[] = raw ? JSON.parse(raw) : [];
      const updated = [trimmed, ...cur.filter(v => v !== trimmed)].slice(0, 10);
      localStorage.setItem(storeKey, JSON.stringify(updated));
    } catch {
      // ignore
    }
  };

  if (address) {
    saveToKey(`recent_val_ga_${address}`);
  }
  if (dptKey) {
    saveToKey(`recent_val_dpt_${dptKey}`);
  } else if (dptMain != null) {
    saveToKey(`recent_val_dpt_${dptMain}`);
  }
};

/** Drop a value from every recent-value store key this field reads. */
const removeRecentValue = (val: string, address?: string | null, dptKey?: string | null, dptMain?: number | null) => {
  const trimmed = val.trim();
  if (!trimmed) return;
  const removeFromKey = (storeKey: string) => {
    try {
      const raw = localStorage.getItem(storeKey);
      if (!raw) return;
      const cur: string[] = JSON.parse(raw);
      if (!Array.isArray(cur)) return;
      localStorage.setItem(storeKey, JSON.stringify(cur.filter(v => v !== trimmed)));
    } catch {
      // ignore
    }
  };
  if (address) removeFromKey(`recent_val_ga_${address}`);
  if (dptKey) removeFromKey(`recent_val_dpt_${dptKey}`);
  else if (dptMain != null) removeFromKey(`recent_val_dpt_${dptMain}`);
};

/** Filter recents by the current input; exact/prefix before infix, MRU within a rank. */
function filterRecentValues(recents: string[], query: string): string[] {
  const q = query.trim();
  if (!q) return recents;
  const match = makeTextMatcher(query);
  const qLower = q.toLowerCase();
  const plainLiteral = !qLower.startsWith('regex:') && !q.startsWith('"');
  const rank = (v: string) => {
    if (!plainLiteral) return 2;
    const s = v.toLowerCase();
    if (s === qLower) return 0;
    if (s.startsWith(qLower)) return 1;
    return 2;
  };
  return recents
    .filter(v => match(v))
    .sort((a, b) => rank(a) - rank(b));
}

/** True when the key names a subtype ("1.001"), not a bare main ("1"). */
function dptHasSubtype(dptKey?: string | null): boolean {
  return Boolean(dptKey && /^\d+\.\d+$/.test(dptKey.trim()));
}

/**
 * True when this DPT renders a value field or choice list.
 * Button-only DPTs (on/off, short named lists) do not.
 * A bare main or empty key still uses the free value field.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared layout helper
export function needsValueColumn(dptKey?: string | null, dptMain?: number | null): boolean {
  const choices = discreteDptValues(dptKey);
  const subtype = dptHasSubtype(dptKey);
  if (subtype && choices && choices.length > 4) return true;
  if (subtype && choices && choices.length > 0) return false;
  if (subtype && dptMain === 1) return false;
  return true;
}

const valueCell: CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  minWidth: 0,
  width: '100%',
};

/**
 * Send slot fills the shared column. Each button keeps its content width first;
 * leftover column space is shared via 1fr. Tracks are not forced equal — short
 * labels stay narrower than long ones when that is what fits the content.
 */
const sendCellFill = (count: number): CSSProperties => ({
  display: 'grid',
  gridTemplateColumns: `repeat(${Math.max(count, 1)}, minmax(max-content, 1fr))`,
  gap: '0.15rem',
  alignItems: 'center',
  width: '100%',
});

/** Content-sized send buttons that wrap when the host is narrower than the row. */
const sendCellHug: CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '0.15rem',
  alignItems: 'center',
  width: 'max-content',
};

const sendCell = (fit: 'fill' | 'hug', count: number): CSSProperties => (
  fit === 'hug' ? sendCellHug : sendCellFill(count)
);

const fillBtn = (base: CSSProperties): CSSProperties => ({
  ...base,
  width: '100%',
  justifyContent: 'center',
  boxSizing: 'border-box',
});

const sendBtn = (fit: 'fill' | 'hug', base: CSSProperties): CSSProperties => (
  fit === 'hug' ? base : fillBtn(base)
);

/** Structural equality for discrete payloads (booleans, numbers, DPT 2/3 objects). */
function payloadsEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a == null || b == null || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
    return a.every((item, i) => payloadsEqual(item, b[i]));
  }
  const ak = Object.keys(a);
  const bk = Object.keys(b);
  if (ak.length !== bk.length) return false;
  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  return ak.every(key => payloadsEqual(left[key], right[key]));
}

/**
 * Stronger fade when this control is not the value the live job sends.
 * Omit `represented` for the single Write button and for Response: both stand
 * for that value, so a write/response job keeps the normal disabled tone and
 * a read fades them. A discrete button passes its payload and fades when it
 * is not the job's value.
 */
// eslint-disable-next-line react-refresh/only-export-components -- shared button-tone helper
export function valueSendMuted(
  locked: boolean,
  job: Pick<ScheduledSendStatus, 'read' | 'payload'> | null | undefined,
  represented?: BusPayload,
): boolean {
  if (!locked || !job) return false;
  if (job.read) return true;
  if (represented === undefined) return false;
  return !payloadsEqual(represented, job.payload);
}

/** Read fades during a write (it is not the value). Response fades with the
 * write button that sends the value. */
// eslint-disable-next-line react-refresh/only-export-components -- shared button-tone helper
export function readModeButtonMuted(
  respond: boolean,
  locked: boolean,
  job: Pick<ScheduledSendStatus, 'read' | 'payload'> | null | undefined,
): boolean {
  if (!locked || !job) return false;
  if (respond) return valueSendMuted(true, job);
  return !job.read;
}

/** Above the send popover (z-index 1000) so a portaled value list stays visible. */
const bareInput: CSSProperties = {
  border: 'none',
  outline: 'none',
  background: 'transparent',
  padding: 0,
  color: 'var(--text-main)',
  font: 'inherit',
  minWidth: 0,
};

/** Intrinsic text width so column measurement can size before the shell fills the track. */
function valueInputCh(value: string, placeholder: string): number {
  return Math.max(value.length, placeholder.length, 4) + 1;
}

/** Chevron that swaps to clear X on field hover when the free-value field is non-empty. */
function FreeValueClearChevron({
  disabled,
  canClear,
  showClear,
  onClear,
  onToggle,
  chevronRef,
}: {
  disabled?: boolean;
  canClear: boolean;
  showClear: boolean;
  onClear: () => void;
  onToggle: () => void;
  chevronRef: Ref<HTMLButtonElement>;
}) {
  return (
    <span style={{ marginLeft: 'auto', flexShrink: 0, display: 'inline-flex' }}>
      <FieldClearSlot
        showClear={canClear && showClear}
        onClear={onClear}
        disabled={disabled}
        size={13}
      >
        <button
          ref={chevronRef}
          type="button"
          className="icon-button"
          data-value-chevron
          aria-label="Toggle recent values"
          tabIndex={-1}
          disabled={disabled}
          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onClick={onToggle}
          style={{
            color: 'var(--text-dim)',
            padding: '0.05rem',
            flexShrink: 0,
            pointerEvents: disabled ? 'none' : undefined,
          }}
        >
          <ChevronDown size={13} />
        </button>
      </FieldClearSlot>
    </span>
  );
}

/** glass-input shell fills the value track; unit then optional trailing (e.g. chevron). */
function ValueFieldShell({
  unit,
  showUnit,
  trailing,
  children,
  style,
  onMouseDown,
  shellRef,
  onClear,
  clearable = false,
  clearDisabled = false,
}: {
  unit?: string | null;
  showUnit: boolean;
  /** Static node, or a function of shell hover (for A-pattern chevron ↔ Clear). */
  trailing?: ReactNode | ((hovered: boolean) => ReactNode);
  children: ReactNode;
  style?: CSSProperties;
  onMouseDown?: (e: MouseEvent) => void;
  shellRef?: Ref<HTMLDivElement>;
  /** When set with no trailing chevron, hover swaps unit ↔ clear X (pattern B). */
  onClear?: () => void;
  clearable?: boolean;
  clearDisabled?: boolean;
}) {
  const [hovered, setHovered] = useState(false);
  const unitVisible = Boolean(showUnit && unit);
  const trailingNode = typeof trailing === 'function' ? trailing(hovered) : trailing;
  // Precedence: chevron (trailing) → A handled by trailing; else unit → B.
  const unitClear = Boolean(onClear && clearable && unitVisible && !trailingNode);
  return (
    <div
      ref={shellRef}
      data-value-field
      className="glass-input"
      onMouseDown={onMouseDown}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        width: '100%',
        maxWidth: '100%',
        boxSizing: 'border-box',
        padding: trailingNode ? '0.2rem 0.3rem 0.2rem 0.35rem' : '0.2rem 0.35rem',
        gap: unitVisible || trailingNode ? '0.3rem' : undefined,
        ...style,
      }}
    >
      {children}
      {unitVisible && (
        unitClear ? (
          <FieldClearSlot
            showClear={hovered}
            onClear={onClear!}
            disabled={clearDisabled}
            size={12}
            style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}
          >
            <span
              style={{
                fontSize: '0.72rem',
                color: 'var(--text-dim)',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                pointerEvents: 'none',
              }}
            >
              {unit}
            </span>
          </FieldClearSlot>
        ) : (
          <span
            style={{
              fontSize: '0.72rem',
              color: 'var(--text-dim)',
              whiteSpace: 'nowrap',
              flexShrink: 0,
              pointerEvents: 'none',
            }}
          >
            {unit}
          </span>
        )
      )}
      {trailingNode}
    </div>
  );
}

/**
 * DPT-aware write controls, shared by every place that writes to the bus
 * (send bar, Last Seen Values) so the same GA renders identically everywhere
 * (#213): named value buttons for DPTs of at most 4 bits, time/date pickers
 * for DPT 10/11/19, and a recent values dropdown otherwise.
 *
 * Returns two siblings (value slot, send slot) so a parent CSS grid can place
 * them in separate columns. `layout` places those slots in different parents.
 */
export function WriteControls({
  dptMain, dptKey, address, value, onValueChange, onWrite, onError, disabled = false, sendLocked = false,
  activeJob = null, unit = null,
  valueColProps, sendColProps, reserveValueSlot = true, sendFit = 'fill', sendEnd,
  focusToken = null, layout,
}: Props) {
  const [recentsTick, setRecentsTick] = useState(0);
  const valueInputRef = useRef<HTMLInputElement>(null);
  const valueChevronRef = useRef<HTMLButtonElement>(null);
  const valueShellRef = useRef<HTMLDivElement>(null);
  const sendColRef = useRef<HTMLDivElement>(null);
  const recentsMenuRef = useRef<HTMLDivElement>(null);
  const recentsOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  /** Highlight index set on focus — blur adopts only after the user moves it (or when completing text). */
  const recentsFocusHighlightRef = useRef(0);
  const { retainFocusOn, retainClickFocus, setBeforeRestore } = useRetainFocusThroughDisabled(disabled);
  const appliedFocusToken = useRef<number | null>(null);
  // The select index belongs to one DPT. A different key reads as the first entry,
  // so changing the DPT does not need an effect to clear a stale pick.
  const [picked, setPicked] = useState({ key: dptKey, index: 0 });
  /** This control only. Another row, even with the same GA, keeps its own labels. */
  const [labelMode, setLabelMode] = useState<DiscreteLabelMode>('name');
  const cycleLabelMode = (e: MouseEvent) => {
    if (!(e.ctrlKey || e.metaKey)) return false;
    e.preventDefault();
    e.stopPropagation();
    setLabelMode(mode => nextDiscreteLabelMode(mode));
    return true;
  };
  const discreteButtonLabel = (choice: DiscreteChoice) => (
    formatDiscreteChoiceLabel(choice, dptKey, labelMode)
  );
  const recents = useMemo(
    () => getRecentValues(address, dptKey, dptMain),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- recentsTick re-reads storage after rememberValue saved
    [address, dptKey, dptMain, recentsTick],
  );
  /** Filter only after typing while open — focus shows the full MRU list. */
  const [recentsTypedWhileOpen, setRecentsTypedWhileOpen] = useState(false);
  const filteredRecents = useMemo(
    () => (recentsTypedWhileOpen ? filterRecentValues(recents, value) : recents),
    [recents, value, recentsTypedWhileOpen],
  );
  const choices = useMemo(() => discreteDptValues(dptKey), [dptKey]);

  const {
    open: recentsOpen,
    activeIndex: recentsActive,
    box: recentsBox,
    keyboardNav: recentsKeyboardNavRef,
    skipOpenOnFocusRef: skipRecentsFocusOpenRef,
    openList: openRecentsList,
    closeList: closeRecentsList,
    onFocusOpen: onRecentsFocusOpen,
    onTyped: onRecentsTyped,
    handleArrowKey: handleRecentsArrowKey,
    handleEscape: handleRecentsEscape,
    handleBlurAdopt: handleRecentsBlurAdopt,
    markPicked: markRecentsPicked,
    setHighlight: setRecentsHighlight,
  } = useValuehelpField({
    disabled,
    itemCount: filteredRecents.length,
    anchorRef: valueShellRef,
    menuRef: recentsMenuRef,
    inputRef: valueInputRef,
    minWidth: 120,
    continuousPlace: true,
  });

  // Scroll only inside the menu — never the popover/page (that would slide the
  // value field under a fixed list and look like the list opened above it).
  useEffect(() => {
    if (!recentsOpen || recentsActive < 0) return;
    const menu = recentsMenuRef.current;
    const opt = recentsOptionRefs.current[recentsActive];
    if (!menu || !opt) return;
    const m = menu.getBoundingClientRect();
    const o = opt.getBoundingClientRect();
    if (o.bottom > m.bottom) menu.scrollTop += o.bottom - m.bottom;
    else if (o.top < m.top) menu.scrollTop -= m.top - o.top;
  }, [recentsOpen, recentsActive]);

  useLayoutEffect(() => {
    if (focusToken == null || appliedFocusToken.current === focusToken) return;
    appliedFocusToken.current = focusToken;
    // Allow recents to open on this programmatic focus (panel insert / popover open).
    skipRecentsFocusOpenRef.current = false;

    const applyFocus = () => {
      // Only prefer the free-value input when this DPT actually shows one —
      // button-only DPTs must land on the leftmost write button.
      const input = valueInputRef.current;
      if (needsValueColumn(dptKey, dptMain) && input && !input.disabled) {
        focusVisible(input);
        return true;
      }
      const btn = firstWriteButton(sendColRef.current);
      if (btn) {
        focusVisible(btn);
        return true;
      }
      return false;
    };

    if (applyFocus()) return;
    // Refs / button branch may not be committed yet (popover open) — retry once.
    const raf = requestAnimationFrame(() => { applyFocus(); });
    return () => cancelAnimationFrame(raf);
  }, [focusToken, dptKey, dptMain, skipRecentsFocusOpenRef]);

  // Value Enter must not reopen the recents list when we re-focus after write.
  useLayoutEffect(() => {
    setBeforeRestore(el => {
      if (el === valueInputRef.current) skipRecentsFocusOpenRef.current = true;
    });
    return () => setBeforeRestore(null);
  }, [setBeforeRestore, skipRecentsFocusOpenRef]);

  const retainWriteButtonFocus = (e: MouseEvent<HTMLButtonElement>) => {
    retainClickFocus(e);
  };
  const sendDisabled = disabled || sendLocked;
  /**
   * Stronger fade for a send button that is not this job's action.
   * Omit `represented` for the single Write button: it is the value being sent.
   */
  const irrelevantSend = (represented?: BusPayload): boolean =>
    valueSendMuted(sendLocked, activeJob, represented);

  /** Capture Write/Read clicks in sendEnd so busy→disabled can restore focus. */
  const onSendColClickCapture = (e: MouseEvent<HTMLDivElement>) => {
    const btn = (e.target as HTMLElement).closest<HTMLButtonElement>(
      'button.wtb-write-btn, button.wtb-read-btn',
    );
    if (!btn || !sendColRef.current?.contains(btn)) return;
    retainClickFocus({ currentTarget: btn });
  };

  const sendCol = (columns: number): HTMLAttributes<HTMLDivElement> & { ref: typeof sendColRef } => ({
    ...sendColProps,
    // eslint-disable-next-line react-hooks/refs -- attach the send-column node for focus restore
    ref: sendColRef,
    onClickCapture: e => {
      // eslint-disable-next-line react-hooks/refs -- click handler reads the column node
      onSendColClickCapture(e);
      sendColProps?.onClickCapture?.(e);
    },
    style: { ...sendCell(sendFit, columns), ...sendColProps?.style },
  });

  const rememberValue = (val: string = value) => {
    if (!val.trim()) return;
    saveRecentValue(val, address, dptKey, dptMain);
    setRecentsTick(t => t + 1);
  };

  // Named buttons, lists, and time/date pickers belong to a full key.
  // A bare main ("1", "10") always gets the free value field and one Write.
  const subtype = dptHasSubtype(dptKey);
  // Button rows keep an empty cell only while some sibling still needs the column.
  const keepValueSlot = needsValueColumn(dptKey, dptMain) || reserveValueSlot;
  const valueSlot = keepValueSlot
    ? <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }} />
    : null;
  const placeSlots = (valueNode: ReactNode, sendNode: ReactNode) => (
    layout ? layout(valueNode, sendNode) : <>{valueNode}{sendNode}</>
  );

  if (subtype && choices && choices.length > 4) {
    const index = picked.key === dptKey && picked.index < choices.length ? picked.index : 0;
    return placeSlots(
        <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }}>
          <ValueChoiceSelect
            choices={choices.map(c => c.label)}
            index={index}
            disabled={disabled}
            onChange={i => setPicked({ key: dptKey, index: i })}
          />
        </div>,
        <div {...sendCol(1)}>
          <button
            type="button"
            className="wtb-write-btn"
            onClick={e => { onWrite(choices[index].payload); retainWriteButtonFocus(e); }}
            disabled={sendDisabled}
            style={sendBtn(sendFit, primaryBtn(sendDisabled, irrelevantSend()))}
          >
            <Send size={14} /> Write
          </button>
          {sendEnd}
        </div>
    );
  }

  if (subtype && choices && choices.length > 0) {
    return placeSlots(
        valueSlot,
        <div {...sendCol(choices.length)}>
          {choices.map(choice => {
            const shown = discreteButtonLabel(choice);
            return (
              <button
                key={choice.label}
                type="button"
                className="wtb-write-btn"
                disabled={sendDisabled}
                onClick={e => {
                  if (cycleLabelMode(e)) return;
                  onWrite(choice.payload);
                  retainWriteButtonFocus(e);
                }}
                style={sendBtn(sendFit, boolBtn(sendDisabled, irrelevantSend(choice.payload)))}
                title={`Write ${choice.label}${labelMode === 'name' ? '' : ` (${shown})`} · ctrl/cmd-click to cycle name / hex / bin`}
              >
                <Send size={13} /> {shown}
              </button>
            );
          })}
          {sendEnd}
        </div>
    );
  }

  if (subtype && dptMain === 1) {
    const onChoice: DiscreteChoice = { label: 'on', payload: true };
    const offChoice: DiscreteChoice = { label: 'off', payload: false };
    const onShown = discreteButtonLabel(onChoice);
    const offShown = discreteButtonLabel(offChoice);
    return placeSlots(
        valueSlot,
        <div {...sendCol(2)}>
          <button
            type="button"
            className="wtb-write-btn"
            disabled={sendDisabled}
            onClick={e => {
              if (cycleLabelMode(e)) return;
              onWrite(true);
              retainWriteButtonFocus(e);
            }}
            style={sendBtn(sendFit, boolBtn(sendDisabled, irrelevantSend(true)))}
            title={`Write on${labelMode === 'name' ? '' : ` (${onShown})`} · ctrl/cmd-click to cycle name / hex / bin`}
          >
            <Send size={13} /> {onShown}
          </button>
          <button
            type="button"
            className="wtb-write-btn"
            disabled={sendDisabled}
            onClick={e => {
              if (cycleLabelMode(e)) return;
              onWrite(false);
              retainWriteButtonFocus(e);
            }}
            style={sendBtn(sendFit, boolBtn(sendDisabled, irrelevantSend(false)))}
            title={`Write off${labelMode === 'name' ? '' : ` (${offShown})`} · ctrl/cmd-click to cycle name / hex / bin`}
          >
            <Send size={13} /> {offShown}
          </button>
          {sendEnd}
        </div>
    );
  }

  if (subtype && dptMain === 10) {
    return placeSlots(
        <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }}>
          <ValueFieldShell
            unit={unit}
            showUnit={Boolean(value.trim())}
            clearable={Boolean(value.trim())}
            clearDisabled={disabled}
            onClear={() => onValueChange('')}
          >
            <ThemedDatetimePicker
              variant="bare"
              mode="time"
              withSeconds
              inputRef={valueInputRef}
              aria-label="Value"
              value={value}
              onChange={onValueChange}
              onBlur={() => rememberValue()}
              disabled={disabled}
              style={{ ...bareInput, flex: '1 1 auto', width: 'auto', textAlign: 'left' }}
            />
          </ValueFieldShell>
        </div>,
        <div {...sendCol(1)}>
          <button
            type="button"
            className="wtb-write-btn"
            onClick={e => {
              rememberValue();
              onWrite(value);
              retainWriteButtonFocus(e);
            }}
            disabled={sendDisabled || value === ''}
            style={sendBtn(sendFit, primaryBtn(sendDisabled || value === '', irrelevantSend()))}
          >
            <Send size={14} /> Write
          </button>
          {sendEnd}
        </div>
    );
  }

  if (subtype && dptMain === 11) {
    return placeSlots(
        <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }}>
          <ValueFieldShell
            unit={unit}
            showUnit={Boolean(value.trim())}
            clearable={Boolean(value.trim())}
            clearDisabled={disabled}
            onClear={() => onValueChange('')}
          >
            <ThemedDatetimePicker
              variant="bare"
              mode="date"
              inputRef={valueInputRef}
              aria-label="Value"
              value={value}
              onChange={onValueChange}
              onBlur={() => rememberValue()}
              disabled={disabled}
              style={{ ...bareInput, flex: '1 1 auto', width: 'auto', textAlign: 'left' }}
            />
          </ValueFieldShell>
        </div>,
        <div {...sendCol(1)}>
          <button
            type="button"
            className="wtb-write-btn"
            onClick={e => {
              rememberValue();
              onWrite(value);
              retainWriteButtonFocus(e);
            }}
            disabled={sendDisabled || value === ''}
            style={sendBtn(sendFit, primaryBtn(sendDisabled || value === '', irrelevantSend()))}
          >
            <Send size={14} /> Write
          </button>
          {sendEnd}
        </div>
    );
  }

  if (subtype && dptMain === 19) {
    return placeSlots(
        <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }}>
          <ValueFieldShell
            unit={unit}
            showUnit={Boolean(value.trim())}
            clearable={Boolean(value.trim())}
            clearDisabled={disabled}
            onClear={() => onValueChange('')}
          >
            <ThemedDatetimePicker
              variant="bare"
              mode="datetime"
              withSeconds
              inputRef={valueInputRef}
              aria-label="Value"
              value={value}
              onChange={onValueChange}
              onBlur={() => rememberValue()}
              disabled={disabled}
              style={{ ...bareInput, flex: '1 1 auto', width: 'auto', textAlign: 'left' }}
            />
          </ValueFieldShell>
        </div>,
        <div {...sendCol(1)}>
          <button
            type="button"
            className="wtb-write-btn"
            onClick={e => {
              rememberValue();
              onWrite(value);
              retainWriteButtonFocus(e);
            }}
            disabled={sendDisabled || value === ''}
            style={sendBtn(sendFit, primaryBtn(sendDisabled || value === '', irrelevantSend()))}
          >
            <Send size={14} /> Write
          </button>
          {sendEnd}
        </div>
    );
  }

  const isTextDpt = isTextDptMain(dptMain);
  const textWidth = textDptCharWidth(dptMain);
  const textDptKey = dptKey?.trim() || (dptMain != null ? String(dptMain) : '');

  const commitFreeValue = () => {
    let payload: BusPayload;
    try {
      payload = isTextDpt
        ? textDptWritePayload(value, textDptKey)
        : payloadFromValue(value, dptKey);
    } catch (err) {
      onError?.(err instanceof Error ? err.message : 'Invalid value');
      return;
    }
    rememberValue(typeof payload === 'string' ? payload : value);
    onWrite(payload);
  };

  // Text DPTs (4/16/28) may send an empty field as space-padded / UTF-8 text
  // (#410). Other DPTs still require a non-empty value.
  const writeDisabled = sendDisabled || (!isTextDpt && value.trim() === '');
  // Short placeholder keeps the measured value track content-sized (like delay/every).
  const valuePlaceholder = 'Value';
  const inputCh = isTextDpt && textWidth != null
    ? textWidth
    : valueInputCh(value, valuePlaceholder);
  const hasRecents = recents.length > 0;
  const valueEmpty = !value.trim();

  const closeRecents = () => {
    setRecentsTypedWhileOpen(false);
    closeRecentsList();
  };

  const pickRecent = (val: string) => {
    markRecentsPicked();
    setRecentsTypedWhileOpen(false);
    onValueChange(val);
    // Chevron is not focusable — keep the input focused without reopening recents.
    skipRecentsFocusOpenRef.current = true;
    queueMicrotask(() => valueInputRef.current?.focus());
  };

  const onValueKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (handleRecentsEscape(e, snapshot => onValueChange(snapshot))) {
        setRecentsTypedWhileOpen(false);
      }
      return;
    }
    if (hasRecents && handleRecentsArrowKey(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (recentsOpen && recentsActive >= 0 && filteredRecents[recentsActive] != null) {
        pickRecent(filteredRecents[recentsActive]);
        return;
      }
      if (recentsOpen) closeRecents();
      if (!writeDisabled) {
        commitFreeValue();
        // Keep focus on the value field after Enter-to-write without reopening recents.
        retainFocusOn(valueInputRef.current);
      }
    }
  };

  const forgetRecent = (val: string) => {
    removeRecentValue(val, address, dptKey, dptMain);
    setRecentsTick(t => t + 1);
  };

  const recentSuggestionItems: SuggestionRow[] = filteredRecents.map((val, i) => ({
    key: val,
    active: i === recentsActive,
    recent: true,
    onRemoveRecent: () => forgetRecent(val),
    optionRef: el => { recentsOptionRefs.current[i] = el; },
    onMouseDown: e => { e.preventDefault(); pickRecent(val); },
    onMouseEnter: () => {
      recentsKeyboardNavRef.current = false;
      setRecentsHighlight(i);
    },
    children: (
      <span style={{ fontSize: '0.78rem', color: 'var(--text-main)' }}>{val}</span>
    ),
  }));

  return placeSlots(
      <div {...valueColProps} style={{ ...valueCell, ...valueColProps?.style }}>
        <ValueFieldShell
          shellRef={valueShellRef}
          unit={unit}
          showUnit={Boolean(value.trim())}
          clearable={value !== '' && !hasRecents}
          clearDisabled={disabled}
          onClear={() => {
            onValueChange('');
            skipRecentsFocusOpenRef.current = true;
            valueInputRef.current?.focus();
          }}
          onMouseDown={e => {
            if (disabled || !hasRecents) return;
            const target = e.target as HTMLElement;
            if (target.closest('[data-value-chevron], [data-field-clear], [data-field-clear-slot]')) return;
            if (e.defaultPrevented) return;
            const input = valueInputRef.current;
            // Click toggles: close when open, otherwise open + focus.
            e.preventDefault();
            if (recentsOpen) {
              skipRecentsFocusOpenRef.current = true;
              closeRecents();
              return;
            }
            openRecentsList({ highlight: 0 });
            if (document.activeElement !== input) input?.focus();
          }}
          trailing={hasRecents
            ? (shellHovered => (
              <FreeValueClearChevron
                disabled={disabled}
                canClear={value !== ''}
                showClear={shellHovered}
                onClear={() => {
                  onValueChange('');
                  closeRecents();
                  skipRecentsFocusOpenRef.current = true;
                  valueInputRef.current?.focus();
                }}
                chevronRef={valueChevronRef}
                onToggle={() => {
                  if (disabled) return;
                  if (recentsOpen) {
                    skipRecentsFocusOpenRef.current = true;
                    closeRecents();
                    valueInputRef.current?.blur();
                  } else {
                    openRecentsList({ highlight: 0 });
                    valueInputRef.current?.focus();
                  }
                }}
              />
            ))
            : !unit ? (
              <span
                style={{
                  marginLeft: 'auto',
                  width: FIELD_CLEAR_SLOT_PX,
                  height: FIELD_CLEAR_SLOT_PX,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {value !== '' && (
                  <FieldClearButton
                    onClear={() => {
                      onValueChange('');
                      skipRecentsFocusOpenRef.current = true;
                      valueInputRef.current?.focus();
                    }}
                    disabled={disabled}
                    size={13}
                  />
                )}
              </span>
            ) : undefined}
        >
          <input
            ref={valueInputRef}
            aria-label="Value"
            aria-expanded={hasRecents ? recentsOpen : undefined}
            aria-haspopup={hasRecents ? 'listbox' : undefined}
            placeholder={valuePlaceholder}
            value={value}
            maxLength={textWidth ?? undefined}
          onMouseDown={e => {
            if (document.activeElement === e.currentTarget) return;
            selectAllMouseDown(e);
          }}
            onChange={e => {
              if (disabled) return;
              onValueChange(e.target.value);
              if (hasRecents) {
                setRecentsTypedWhileOpen(true);
                onRecentsTyped();
              }
            }}
            onKeyDown={onValueKeyDown}
            onFocus={e => {
              const el = e.currentTarget;
              if (hasRecents) {
                setRecentsTypedWhileOpen(false);
                const idx = recents.indexOf(value);
                const highlight = idx >= 0 ? idx : 0;
                recentsFocusHighlightRef.current = highlight;
                onRecentsFocusOpen(value, { highlight });
              } else if (skipRecentsFocusOpenRef.current) {
                skipRecentsFocusOpenRef.current = false;
              }
              selectInputText(el);
            }}
            onBlur={() => {
              handleRecentsBlurAdopt({
                adoptHighlighted: () => {
                  const chosen = recentsActive >= 0 ? filteredRecents[recentsActive] : undefined;
                  if (chosen == null || chosen === value) return false;
                  // Empty field + default focus highlight: keep free text on blur.
                  // Arrows/hover move the highlight; non-empty text can complete.
                  const moved = recentsActive !== recentsFocusHighlightRef.current;
                  if (!moved && value.trim() === '') return false;
                  pickRecent(chosen);
                  return true;
                },
                commitText: () => {
                  setRecentsTypedWhileOpen(false);
                  rememberValue();
                },
              });
            }}
            disabled={disabled}
            style={{
              ...bareInput,
              flex: '1 1 auto',
              width: `${inputCh}ch`,
              minWidth: `${inputCh}ch`,
              // Empty placeholder and text DPTs stay left; filled numerics sit against the unit.
              textAlign: valueEmpty || isTextDpt ? 'left' : 'right',
              ...(isTextDpt ? {
                fontFamily: "'JetBrains Mono', monospace",
                whiteSpace: 'pre',
              } : null),
            }}
          />
        </ValueFieldShell>
        {recentsOpen && filteredRecents.length > 0 && recentsBox && (
          <SuggestionList
            box={recentsBox}
            menuRef={recentsMenuRef}
            ariaLabel="Recent values"
            maxHeight="150px"
            className="glass"
            keyboardNav={recentsKeyboardNavRef}
            items={recentSuggestionItems}
            recentCount={filteredRecents.length}
          />
        )}
      </div>,
      <div {...sendCol(1)}>
        <button
          type="button"
          className="wtb-write-btn"
          onClick={e => { commitFreeValue(); retainWriteButtonFocus(e); }}
          disabled={writeDisabled}
          style={sendBtn(sendFit, primaryBtn(writeDisabled, irrelevantSend()))}
        >
          <Send size={14} /> Write
        </button>
        {sendEnd}
      </div>,
  );
}

/** Portaled value list matching the DPT suggestion menu look. */
function ValueChoiceSelect({
  choices,
  index,
  disabled,
  onChange,
}: {
  choices: string[];
  index: number;
  disabled: boolean;
  onChange: (index: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(index);
  const [box, setBox] = useState<{ top: number; left: number; width: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = choices.length === 0 ? 0 : Math.min(highlight, choices.length - 1);
  const label = choices[index] ?? '';

  const place = () => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const width = Math.max(r.width, 200);
    const height = menuRef.current?.offsetHeight ?? 0;
    const fitted = fitBoxInWindow({ top: r.bottom + 4, left: r.left, width, height });
    setBox({
      top: fitted.top,
      left: fitted.left,
      width: Math.min(width, fitted.maxWidth),
    });
  };

  useLayoutEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    return () => {
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
    };
  }, [open, choices.length]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: globalThis.MouseEvent) => {
      const t = e.target as Node;
      if (triggerRef.current?.contains(t) || menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  const pick = (i: number) => {
    onChange(i);
    setOpen(false);
    // Trigger owns the chevron — keep focus there after a Werthilfe pick.
    queueMicrotask(() => triggerRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'Escape') {
      // Keep Escape from dismissing a parent popover while the value list is open.
      if (open) {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (choices.length === 0) return;
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      // Rolling select through the full list; commit on each step (trigger owns the chevron).
      const current = Math.max(0, Math.min(index, choices.length - 1));
      const next = (current + dir + choices.length) % choices.length;
      setHighlight(next);
      setOpen(true);
      onChange(next);
      return;
    }
    if (e.key === 'Enter' && open) {
      e.preventDefault();
      pick(active);
    }
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className="glass-input"
        aria-label="Value"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setHighlight(index);
          setOpen(o => !o);
        }}
        onKeyDown={onKeyDown}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: '0.35rem',
          width: '100%',
          boxSizing: 'border-box',
          padding: '0.2rem 0.35rem',
          fontFamily: "'JetBrains Mono', monospace",
          fontSize: '0.72rem',
          textAlign: 'left',
          cursor: disabled ? 'default' : 'pointer',
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {label}
        </span>
        <ChevronDown size={13} style={{ flexShrink: 0, marginLeft: 'auto', color: 'var(--text-dim)' }} />
      </button>
      {open && !disabled && box && createPortal(
        <div
          ref={menuRef}
          data-portaled-menu
          role="listbox"
          aria-label="Value"
          style={{
            position: 'fixed', top: box.top, left: box.left, width: box.width, zIndex: PORTAL_MENU_Z,
            maxHeight: 240, overflowY: 'auto',
            background: 'var(--bg-panel)', border: '1px solid var(--border-color)',
            borderRadius: 8, boxShadow: 'var(--shadow-lg)', padding: '0.25rem',
          }}
        >
          <KeepInWindow boxRef={menuRef} />
          {choices.map((choice, i) => (
            <button
              type="button"
              key={choice}
              role="option"
              aria-selected={i === active}
              onMouseDown={e => { e.preventDefault(); pick(i); }}
              onMouseEnter={() => setHighlight(i)}
              style={{
                display: 'block',
                width: '100%', textAlign: 'left', border: 'none', borderRadius: 6, cursor: 'pointer',
                padding: '0.3rem 0.45rem',
                fontFamily: "'JetBrains Mono', monospace",
                fontSize: '0.75rem',
                color: 'var(--text-main)',
                background: i === active ? 'rgba(99,102,241,0.18)' : 'transparent',
              }}
            >
              {choice}
            </button>
          ))}
        </div>,
        document.body,
      )}
    </>
  );
}
