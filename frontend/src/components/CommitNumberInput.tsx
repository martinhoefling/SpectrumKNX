import React, { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';

import { useValuehelpField } from '../hooks/useValuehelpField';
import { loadRecentList, pushRecentList, removeRecentList } from '../utils/recentList';
import { selectAllMouseDown, selectInputText } from '../utils/selectInputText';
import { FIELD_CLEAR_SLOT_PX, FieldClearButton, FieldClearSlot } from './FieldClearButton';
import { SuggestionList, type SuggestionRow } from './SuggestionList';

type Props = Omit<
  React.InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onChange' | 'type' | 'onBlur' | 'onKeyDown' | 'onFocus'
> & {
  /** Committed numeric value (0 renders as empty). */
  value: number;
  /** Fired on Enter or blur with the sanitized number. */
  onCommit: (value: number) => void;
  min?: number;
  max?: number;
  /** When set, shows an MRU suggestion list for this field. */
  recentKey?: string;
};

function filterRecents(recents: string[], query: string): string[] {
  const q = query.trim().toLowerCase();
  if (!q) return recents;
  return recents.filter(v => v.toLowerCase().includes(q));
}

/**
 * Number input that keeps a local draft while typing and only commits on
 * Enter or blur — avoids live filter/window updates on every keystroke.
 * Optional `recentKey` adds the shared value-help recents dropdown.
 */
export const CommitNumberInput: React.FC<Props> = ({
  value,
  onCommit,
  min = 0,
  max,
  recentKey,
  className,
  style,
  disabled,
  ...rest
}) => {
  const format = (n: number) => (n === 0 ? '' : String(n));
  const [draft, setDraft] = useState(() => format(value));
  const focusedRef = useRef(false);
  const lastSentRef = useRef(value);
  const [tick, setTick] = useState(0);
  const [typedWhileOpen, setTypedWhileOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusHighlightRef = useRef(0);

  useEffect(() => {
    lastSentRef.current = value;
    if (!focusedRef.current) setDraft(format(value));
  }, [value]);

  const recents = useMemo(
    () => (recentKey ? loadRecentList(recentKey) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [recentKey, tick],
  );
  const filtered = useMemo(
    () => (typedWhileOpen ? filterRecents(recents, draft) : recents),
    [recents, draft, typedWhileOpen],
  );
  const hasRecents = Boolean(recentKey) && recents.length > 0;
  // Blanks count as content — Clear stays available until the draft is truly ''.
  const canClear = !disabled && draft !== '';
  const trailPad = `${FIELD_CLEAR_SLOT_PX + 4}px`;

  const {
    open, activeIndex, box, keyboardNav, skipOpenOnFocusRef,
    openList, closeList, onFocusOpen, onTyped, handleArrowKey, handleEscape,
    handleBlurAdopt, markPicked, setHighlight,
  } = useValuehelpField({
    disabled: Boolean(disabled),
    itemCount: filtered.length,
    anchorRef: shellRef,
    menuRef,
    inputRef,
    minWidth: 100,
  });

  useLayoutEffect(() => {
    if (!open || activeIndex < 0 || !menuRef.current) return;
    const menu = menuRef.current;
    const opt = optionRefs.current[activeIndex];
    if (!opt) return;
    const m = menu.getBoundingClientRect();
    const o = opt.getBoundingClientRect();
    if (o.bottom > m.bottom) menu.scrollTop += o.bottom - m.bottom;
    else if (o.top < m.top) menu.scrollTop -= m.top - o.top;
  }, [open, activeIndex]);

  const sanitize = (raw: string) => {
    let next = Math.max(min, Number(raw) || 0);
    if (max != null && Number.isFinite(max)) next = Math.min(next, max);
    return next;
  };

  const remember = (n: number) => {
    if (!recentKey || n === 0) return;
    pushRecentList(recentKey, String(n));
    setTick(t => t + 1);
  };

  const commit = (raw: string = draft) => {
    const next = sanitize(raw);
    setDraft(format(next));
    if (next !== lastSentRef.current) {
      lastSentRef.current = next;
      onCommit(next);
    }
    remember(next);
  };

  const clear = () => {
    setDraft('');
    if (lastSentRef.current !== 0) {
      lastSentRef.current = 0;
      onCommit(0);
    }
    closeList();
    // Keep focus without reopening the recents dropdown.
    skipOpenOnFocusRef.current = true;
    inputRef.current?.focus();
  };

  const pick = (val: string) => {
    markPicked();
    setTypedWhileOpen(false);
    setDraft(val);
    commit(val);
    skipOpenOnFocusRef.current = true;
    queueMicrotask(() => inputRef.current?.focus());
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (recentKey && e.key === 'Escape') {
      if (handleEscape(e, snapshot => setDraft(snapshot))) {
        setTypedWhileOpen(false);
      }
      return;
    }
    if (hasRecents && handleArrowKey(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && filtered[activeIndex] != null) {
        pick(filtered[activeIndex]);
        return;
      }
      setTypedWhileOpen(false);
      closeList();
      commit();
      (e.target as HTMLInputElement).blur();
    }
  };

  const items: SuggestionRow[] = filtered.map((val, i) => ({
    key: val,
    active: i === activeIndex,
    recent: true,
    onRemoveRecent: recentKey
      ? () => { removeRecentList(recentKey, val); setTick(t => t + 1); }
      : undefined,
    optionRef: el => { optionRefs.current[i] = el; },
    onMouseDown: e => { e.preventDefault(); pick(val); },
    onMouseEnter: () => { keyboardNav.current = false; setHighlight(i); },
    children: <span style={{ fontSize: '0.78rem', color: 'var(--text-main)' }}>{val}</span>,
  }));

  return (
    <div
      ref={shellRef}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onMouseDown={e => {
        if (disabled || !hasRecents) return;
        if ((e.target as HTMLElement).closest('[data-field-clear], [data-field-clear-slot]')) return;
        if (e.defaultPrevented) return;
        // Click toggles recents when focused (same as WTB value / GaCombobox).
        e.preventDefault();
        if (open) {
          setTypedWhileOpen(false);
          closeList();
          return;
        }
        setTypedWhileOpen(false);
        openList({ highlight: 0 });
        if (document.activeElement !== inputRef.current) inputRef.current?.focus();
      }}
      style={{ position: 'relative', width: '100%', minWidth: 0, display: 'flex', alignItems: 'center' }}
    >
      <input
        {...rest}
        ref={inputRef}
        className={className}
        type="text"
        inputMode="numeric"
        disabled={disabled}
        value={draft}
        style={{ ...style, flex: '1 1 auto', minWidth: 0, paddingRight: trailPad }}
        onMouseDown={e => {
          // Focused click toggles the list (handled on the shell). First press selects all.
          if (document.activeElement === e.currentTarget) return;
          selectAllMouseDown(e);
        }}
        onChange={e => {
          setDraft(e.target.value);
          if (hasRecents) {
            setTypedWhileOpen(true);
            onTyped();
          }
        }}
        onFocus={e => {
          focusedRef.current = true;
          if (hasRecents) {
            setTypedWhileOpen(false);
            const idx = recents.indexOf(draft);
            const highlight = idx >= 0 ? idx : 0;
            focusHighlightRef.current = highlight;
            onFocusOpen(draft, { highlight });
          }
          selectInputText(e.currentTarget);
        }}
        onBlur={() => {
          focusedRef.current = false;
          if (recentKey) {
            handleBlurAdopt({
              adoptHighlighted: () => {
                const chosen = activeIndex >= 0 ? filtered[activeIndex] : undefined;
                if (chosen == null || chosen === draft) return false;
                const moved = activeIndex !== focusHighlightRef.current;
                if (!moved && draft.trim() === '') return false;
                pick(chosen);
                return true;
              },
              commitText: () => {
                setTypedWhileOpen(false);
                commit();
              },
            });
            return;
          }
          commit();
        }}
        onKeyDown={onKeyDown}
      />
      <span
        style={{
          position: 'absolute',
          right: 2,
          top: '50%',
          transform: 'translateY(-50%)',
          pointerEvents: disabled ? 'none' : undefined,
        }}
      >
        {hasRecents ? (
          <FieldClearSlot
            showClear={canClear && hovered}
            onClear={clear}
            disabled={disabled}
            size={12}
          >
            <button
              type="button"
              className="icon-button"
              aria-label="Toggle recent values"
              tabIndex={-1}
              disabled={disabled}
              onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
              onClick={() => {
                if (disabled) return;
                if (open) {
                  skipOpenOnFocusRef.current = true;
                  setTypedWhileOpen(false);
                  closeList();
                  inputRef.current?.blur();
                } else {
                  openList({ highlight: 0 });
                  inputRef.current?.focus();
                }
              }}
              style={{ color: 'var(--text-dim)', padding: '0.05rem' }}
            >
              <ChevronDown size={12} />
            </button>
          </FieldClearSlot>
        ) : (
          canClear && (
            <FieldClearButton onClear={clear} disabled={disabled} size={12} />
          )
        )}
      </span>
      {open && !disabled && filtered.length > 0 && box && (
        <SuggestionList
          box={box}
          menuRef={menuRef}
          ariaLabel="Recent values"
          maxHeight={180}
          keyboardNav={keyboardNav}
          items={items}
          recentCount={filtered.length}
        />
      )}
    </div>
  );
};
