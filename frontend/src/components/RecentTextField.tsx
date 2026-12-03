import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react';
import { ChevronDown } from 'lucide-react';

import { useValuehelpField } from '../hooks/useValuehelpField';
import { makeTextMatcher } from '../utils/quickFilter';
import { loadRecentList, pushRecentList, removeRecentList } from '../utils/recentList';
import { selectAllMouseDown, selectInputText } from '../utils/selectInputText';
import { FIELD_CLEAR_SLOT_PX, FieldClearButton, FieldClearSlot } from './FieldClearButton';
import { SuggestionList, type SuggestionRow } from './SuggestionList';

type Props = {
  value: string;
  onChange: (value: string) => void;
  /** localStorage key for this field's MRU list. */
  recentKey: string;
  className?: string;
  placeholder?: string;
  'aria-label'?: string;
  style?: CSSProperties;
  disabled?: boolean;
  /** Remember non-empty value on blur / Enter (default true). */
  rememberOnCommit?: boolean;
};

function filterRecents(recents: string[], query: string): string[] {
  const match = makeTextMatcher(query);
  const q = query.trim().toLowerCase();
  const plainLiteral = q.length > 0
    && !q.startsWith('regex:')
    && !query.trim().startsWith('"');
  const rank = (v: string) => {
    if (!plainLiteral) return 2;
    const s = v.toLowerCase();
    if (s === q) return 0;
    if (s.startsWith(q)) return 1;
    return 2;
  };
  return recents
    .filter(v => match(v))
    .sort((a, b) => rank(a) - rank(b));
}

/**
 * Text input with portaled recents (value help). Chevron is not focusable.
 * Blur adopts a highlighted recent; Esc reverts to the focus-time value.
 */
export function RecentTextField({
  value,
  onChange,
  recentKey,
  className,
  placeholder,
  'aria-label': ariaLabel,
  style,
  disabled = false,
  rememberOnCommit = true,
}: Props) {
  const [tick, setTick] = useState(0);
  const [typedWhileOpen, setTypedWhileOpen] = useState(false);
  const [hovered, setHovered] = useState(false);
  const shellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const focusHighlightRef = useRef(0);
  // Blanks count as content — Clear stays available until the value is truly ''.
  const canClear = !disabled && value !== '';

  const recents = useMemo(
    () => loadRecentList(recentKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- tick re-reads storage after push/remove
    [recentKey, tick],
  );
  const filtered = useMemo(
    () => (typedWhileOpen ? filterRecents(recents, value) : recents),
    [recents, value, typedWhileOpen],
  );
  const hasRecents = recents.length > 0;

  const {
    open, activeIndex, box, keyboardNav, skipOpenOnFocusRef,
    openList, closeList, onFocusOpen, onTyped, handleArrowKey, handleEscape,
    handleBlurAdopt, markPicked, setHighlight,
  } = useValuehelpField({
    disabled,
    itemCount: filtered.length,
    anchorRef: shellRef,
    menuRef,
    inputRef,
    minWidth: 120,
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

  const remember = (val: string = value) => {
    if (!rememberOnCommit || !val.trim()) return;
    pushRecentList(recentKey, val);
    setTick(t => t + 1);
  };

  const close = () => {
    setTypedWhileOpen(false);
    closeList();
  };

  const pick = (val: string) => {
    markPicked();
    setTypedWhileOpen(false);
    onChange(val);
    remember(val);
    skipOpenOnFocusRef.current = true;
    queueMicrotask(() => inputRef.current?.focus());
  };

  const forget = (val: string) => {
    removeRecentList(recentKey, val);
    setTick(t => t + 1);
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      if (handleEscape(e, snapshot => onChange(snapshot))) setTypedWhileOpen(false);
      return;
    }
    if (hasRecents && handleArrowKey(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && filtered[activeIndex] != null) {
        pick(filtered[activeIndex]);
        return;
      }
      close();
      remember();
      (e.target as HTMLInputElement).blur();
    }
  };

  const items: SuggestionRow[] = filtered.map((val, i) => ({
    key: val,
    active: i === activeIndex,
    recent: true,
    onRemoveRecent: () => forget(val),
    optionRef: el => { optionRefs.current[i] = el; },
    onMouseDown: e => { e.preventDefault(); pick(val); },
    onMouseEnter: () => {
      keyboardNav.current = false;
      setHighlight(i);
    },
    children: (
      <span style={{ fontSize: '0.78rem', color: 'var(--text-main)', wordBreak: 'break-all' }}>{val}</span>
    ),
  }));

  const trailPad = `${FIELD_CLEAR_SLOT_PX + 4}px`;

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
          close();
          return;
        }
        setTypedWhileOpen(false);
        openList({ highlight: 0 });
        if (document.activeElement !== inputRef.current) inputRef.current?.focus();
      }}
      style={{ position: 'relative', width: '100%', minWidth: 0, display: 'flex', alignItems: 'center' }}
    >
      <input
        ref={inputRef}
        className={className}
        type="text"
        value={value}
        placeholder={placeholder}
        aria-label={ariaLabel}
        aria-expanded={hasRecents ? open : undefined}
        aria-haspopup={hasRecents ? 'listbox' : undefined}
        disabled={disabled}
        style={{ ...style, flex: '1 1 auto', minWidth: 0, paddingRight: trailPad }}
        onMouseDown={e => {
          // Focused click toggles the list (handled on the shell). First press selects all.
          if (document.activeElement === e.currentTarget) return;
          selectAllMouseDown(e);
        }}
        onChange={e => {
          if (disabled) return;
          onChange(e.target.value);
          if (hasRecents) {
            setTypedWhileOpen(true);
            onTyped();
          }
        }}
        onFocus={e => {
          if (hasRecents) {
            setTypedWhileOpen(false);
            const idx = recents.indexOf(value);
            const highlight = idx >= 0 ? idx : 0;
            focusHighlightRef.current = highlight;
            onFocusOpen(value, { highlight });
          } else if (skipOpenOnFocusRef.current) {
            skipOpenOnFocusRef.current = false;
          }
          selectInputText(e.currentTarget);
        }}
        onBlur={() => {
          handleBlurAdopt({
            adoptHighlighted: () => {
              const chosen = activeIndex >= 0 ? filtered[activeIndex] : undefined;
              if (chosen == null || chosen === value) return false;
              const moved = activeIndex !== focusHighlightRef.current;
              if (!moved && value.trim() === '') return false;
              pick(chosen);
              return true;
            },
            commitText: () => {
              setTypedWhileOpen(false);
              remember();
            },
          });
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
            onClear={() => {
              onChange('');
              close();
              skipOpenOnFocusRef.current = true;
              inputRef.current?.focus();
            }}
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
                  close();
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
            <FieldClearButton
              onClear={() => {
                onChange('');
                skipOpenOnFocusRef.current = true;
                inputRef.current?.focus();
              }}
              disabled={disabled}
              size={12}
            />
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
}
