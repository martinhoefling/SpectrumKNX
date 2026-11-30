import { useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { ChevronDown, RotateCcw } from 'lucide-react';

import { useValuehelpField } from '../hooks/useValuehelpField';
import { COMMON_DPTS, dptDesignation, type DptChoice } from '../utils/dpt';
import { selectAllMouseDown, selectInputText } from '../utils/selectInputText';
import { SuggestionList, type SuggestionRow } from './SuggestionList';

export { COMMON_DPTS, type DptChoice };

/** Index of the draft / closest match in a suggestion list (for open jump). */
function indexForDraft(list: DptChoice[], draftText: string) {
  const q = draftText.trim().toLowerCase();
  if (!q || list.length === 0) return 0;
  const exact = list.findIndex(o => o.key.toLowerCase() === q);
  if (exact >= 0) return exact;
  const prefix = list.findIndex(o => o.key.toLowerCase().startsWith(q));
  if (prefix >= 0) return prefix;
  return 0;
}

/**
 * Draft that may replace the row DPT. A bare main ("5") is enough. A subtype
 * must be a known key (suggestion list or designation), canonicalised to
 * three subtype digits. Anything else is refused so blur can keep the old DPT.
 */
function resolveDptDraft(raw: string, options: DptChoice[]): string | null {
  const text = raw.trim();
  if (/^\d+$/.test(text)) {
    const main = Number(text);
    if (!Number.isSafeInteger(main)) return null;
    return String(main);
  }
  const parts = text.match(/^(\d+)\.(\d+)$/);
  if (!parts) return null;
  const canonical = `${Number(parts[1])}.${parts[2].padStart(3, '0')}`;
  const known = (key: string) => options.some(o => o.key === key) || dptDesignation(key) !== '';
  if (known(text)) return text;
  if (canonical !== text && known(canonical)) return canonical;
  return null;
}

/**
 * DPT entry for one row. Editable only once that row has a group address.
 * Suggestion list is portaled; arrows only move the highlight — commit on
 * Enter / pick / blur-adopt.
 */
export function DptField({
  value, options, disabled, overridden, title, onChange, onReset, resetValue, resetTitle,
}: {
  value: string;
  options: DptChoice[];
  disabled: boolean;
  overridden: boolean;
  title: string;
  onChange: (next: string) => void;
  onReset: () => void;
  /** Project DPT restored by the reset control — applied like a committed Eingabe. */
  resetValue: string;
  resetTitle: string;
}) {
  // The field shows a draft. The row DPT (and the write widget) changes only
  // when a valid draft is committed: blur, Enter, or a list pick.
  const [draft, setDraft] = useState(value);
  const draftRef = useRef(value);
  const [seenValue, setSeenValue] = useState(value);
  if (value !== seenValue) {
    setSeenValue(value);
    setDraft(value);
    // Keep the blur handler on the value this render just adopted.
    // eslint-disable-next-line react-hooks/refs -- mirror the committed DPT into the draft ref
    draftRef.current = value;
  }

  const shellRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  /** Filter only after the user types while the list is open. */
  const [typedWhileOpen, setTypedWhileOpen] = useState(false);

  const setDraftValue = (next: string) => {
    draftRef.current = next;
    setDraft(next);
  };

  const matches = useMemo(() => {
    if (!typedWhileOpen) return options;
    const q = draft.trim().toLowerCase();
    if (!q) return options;
    return options.filter(o => o.key.toLowerCase().includes(q) || o.name.toLowerCase().includes(q));
  }, [draft, options, typedWhileOpen]);

  const designation = useMemo(() => {
    const key = draft.trim();
    if (!key) return '';
    const fromOptions = options.find(o => o.key === key)?.name;
    return fromOptions || dptDesignation(key);
  }, [draft, options]);

  const {
    open, setOpen, activeIndex, box, keyboardNav: keyboardNavRef, skipOpenOnFocusRef,
    openList, closeList, onFocusOpen, handleEscape, handleBlurAdopt,
    markPicked, setHighlight, pickedRef,
  } = useValuehelpField({
    disabled,
    itemCount: matches.length,
    anchorRef: shellRef,
    menuRef,
    inputRef,
    minWidth: 240,
  });

  const closeDptList = () => {
    setTypedWhileOpen(false);
    closeList();
  };

  const multiMainOptions = useMemo(() => {
    const mains = new Set(options.map(o => o.key.split('.')[0]));
    return mains.size > 1;
  }, [options]);

  const wasOpen = useRef(false);
  const justOpenedRef = useRef(false);
  useLayoutEffect(() => {
    if (open && !wasOpen.current) justOpenedRef.current = true;
    wasOpen.current = open;
  }, [open]);

  useLayoutEffect(() => {
    if (!open || !menuRef.current) return;
    const menu = menuRef.current;
    const selected = menu.querySelector<HTMLElement>('[role="option"][aria-selected="true"]');
    if (!selected) return;
    if (justOpenedRef.current && multiMainOptions) {
      justOpenedRef.current = false;
      const pad = 8;
      menu.scrollTop = Math.max(0, selected.offsetTop - (menu.clientHeight - selected.offsetHeight - pad));
      return;
    }
    justOpenedRef.current = false;
    const m = menu.getBoundingClientRect();
    const o = selected.getBoundingClientRect();
    if (o.bottom > m.bottom) menu.scrollTop += o.bottom - m.bottom;
    else if (o.top < m.top) menu.scrollTop -= m.top - o.top;
  }, [open, activeIndex, matches, multiMainOptions]);

  const focusAfterCommit = () => {
    // Chevron is not focusable — keep the input focused without reopening the list.
    skipOpenOnFocusRef.current = true;
    queueMicrotask(() => {
      inputRef.current?.focus();
      selectInputText(inputRef.current);
    });
  };

  const commitDraft = () => {
    const next = resolveDptDraft(draftRef.current, options);
    if (next == null) {
      setDraftValue(value);
      return;
    }
    setDraftValue(next);
    if (next !== value) onChange(next);
  };

  const pick = (choice: DptChoice) => {
    markPicked();
    setTypedWhileOpen(false);
    setDraftValue(choice.key);
    if (choice.key !== value) onChange(choice.key);
    focusAfterCommit();
  };

  const applyReset = () => {
    if (!overridden || !resetValue) return;
    pickedRef.current = true;
    setDraftValue(resetValue);
    closeDptList();
    onReset();
    focusAfterCommit();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      handleEscape(e, snapshot => {
        setDraftValue(snapshot);
        setTypedWhileOpen(false);
      });
      return;
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      e.stopPropagation();
      const dir = e.key === 'ArrowDown' ? 1 : -1;
      const list = matches;
      if (list.length === 0) return;
      const cur = activeIndex >= 0 ? activeIndex : indexForDraft(list, draftRef.current);
      const next = Math.max(0, Math.min(list.length - 1, cur + dir));
      keyboardNavRef.current = true;
      if (!open) openList({ highlight: next });
      else setHighlight(next);
      // Keep focus on the input (option buttons are tabIndex=-1; still re-assert).
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && matches[activeIndex]) {
        pick(matches[activeIndex]);
        return;
      }
      commitDraft();
      closeDptList();
      focusAfterCommit();
    }
  };

  const suggestionItems: SuggestionRow[] = matches.map((o, i) => ({
    key: o.key,
    dataValue: o.key,
    active: i === activeIndex,
    onMouseDown: e => { e.preventDefault(); pick(o); },
    onMouseEnter: () => { if (!keyboardNavRef.current) setHighlight(i); },
    children: (
      <span style={{ display: 'flex', alignItems: 'baseline', gap: '0.55rem', width: '100%' }}>
        <span style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: '0.75rem', color: 'var(--text-main)' }}>{o.key}</span>
        {o.name && <span style={{ fontSize: '0.72rem', color: 'var(--text-dim)' }}>{o.name}</span>}
      </span>
    ),
  }));

  return (
    <>
      <div
        ref={shellRef}
        className="glass-input"
        data-dpt-field
        onMouseDown={e => {
          if (disabled) return;
          if ((e.target as HTMLElement).closest('[data-dpt-reset], [data-dpt-chevron]')) return;
          if (e.defaultPrevented) return;
          e.preventDefault();
          if (open) {
            closeDptList();
            return;
          }
          setTypedWhileOpen(false);
          openList({ highlight: indexForDraft(options, draftRef.current) });
          if (document.activeElement !== inputRef.current) inputRef.current?.focus();
        }}
        style={{
          position: 'relative',
          display: 'inline-flex',
          alignItems: 'center',
          width: '100%',
          minWidth: '5.75rem',
          maxWidth: '100%',
          boxSizing: 'border-box',
          padding: '0.2rem 0.3rem 0.2rem 0.35rem',
          gap: '0.25rem',
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <input
          ref={inputRef}
          aria-label="Datapoint type"
          value={draft}
          disabled={disabled}
          placeholder="—"
          title={title}
          onMouseDown={e => {
            if (document.activeElement === e.currentTarget) return;
            selectAllMouseDown(e);
          }}
          onChange={e => {
            if (disabled) return;
            setDraftValue(e.target.value);
            setTypedWhileOpen(true);
            setHighlight(-1);
            if (options.length > 0) setOpen(true);
          }}
          onFocus={e => {
            if (disabled) return;
            setTypedWhileOpen(false);
            // Opening jumps to the current draft; ignore re-focus while already open
            // so arrow navigation is not reset.
            if (!open) {
              onFocusOpen(draftRef.current, {
                highlight: indexForDraft(options, draftRef.current),
              });
            }
            selectInputText(e.currentTarget);
          }}
          onBlur={() => {
            handleBlurAdopt({
              adoptHighlighted: () => {
                const chosen = activeIndex >= 0 ? matches[activeIndex] : undefined;
                // Adopt only when the highlight differs from the draft (arrows /
                // hover). Typing clears highlight (−1) so resolveDptDraft runs.
                if (chosen && chosen.key !== draftRef.current.trim()) {
                  pick(chosen);
                  return true;
                }
                return false;
              },
              commitText: () => {
                commitDraft();
                setTypedWhileOpen(false);
              },
            });
          }}
          onKeyDown={onKeyDown}
          style={{
            width: `${Math.max(draft.length, 1)}ch`,
            flex: 'none',
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            padding: 0,
            color: 'var(--text-main)',
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: '0.72rem',
          }}
        />
        {designation ? (
          <span
            aria-hidden
            style={{
              fontSize: '0.72rem',
              color: 'var(--text-dim)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              minWidth: 0,
              flex: '1 1 auto',
              textAlign: 'left',
              marginLeft: '0.35rem',
              pointerEvents: 'none',
            }}
          >
            {designation}
          </span>
        ) : (
          <span aria-hidden style={{ flex: '1 1 auto', minWidth: 0 }} />
        )}
        <button
          type="button"
          className="icon-button"
          data-dpt-reset
          tabIndex={overridden && !disabled ? 0 : -1}
          aria-hidden={!overridden}
          disabled={disabled || !overridden}
          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onClick={applyReset}
          title={overridden ? resetTitle : undefined}
          style={{
            color: overridden ? 'var(--warning)' : 'var(--text-dim)',
            padding: '0.05rem',
            visibility: overridden ? 'visible' : 'hidden',
            pointerEvents: overridden ? 'auto' : 'none',
            flexShrink: 0,
          }}
        >
          <RotateCcw size={12} />
        </button>
        <button
          ref={chevronRef}
          type="button"
          className="icon-button"
          data-dpt-chevron
          aria-label="Toggle datapoint type list"
          tabIndex={-1}
          disabled={disabled}
          onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
          onClick={() => {
            if (disabled) return;
            if (open) {
              closeDptList();
              inputRef.current?.blur();
            } else {
              inputRef.current?.focus();
            }
          }}
          style={{
            color: 'var(--text-dim)',
            padding: '0.05rem',
            flexShrink: 0,
            pointerEvents: disabled ? 'none' : undefined,
          }}
        >
          <ChevronDown size={13} />
        </button>
      </div>
      {open && !disabled && matches.length > 0 && box && (
        <SuggestionList
          box={box}
          menuRef={menuRef}
          ariaLabel="Datapoint types"
          maxHeight={320}
          keyboardNav={keyboardNavRef}
          items={suggestionItems}
        />
      )}
    </>
  );
}
