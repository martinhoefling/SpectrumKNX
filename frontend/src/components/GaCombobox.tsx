import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';

import type { FilterOption } from '../types/filters';
import { useValuehelpField } from '../hooks/useValuehelpField';
import { selectAllMouseDown, selectInputText } from '../utils/selectInputText';
import { FieldClearSlot } from './FieldClearButton';
import { SuggestionList, type SuggestionRow } from './SuggestionList';
import { makeTextMatcher } from '../utils/quickFilter';

interface Props {
  value: string;
  /** Called on every change. `option` is set only when picked from the list. */
  onChange: (text: string, option?: FilterOption) => void;
  /**
   * Called when editing finishes without a list pick: Enter with the list
   * closed, or focus leaving the field. A pick reports through `onChange`
   * instead, so a following blur does not commit the pre-pick text.
   */
  onCommit?: (text: string) => void;
  /** Called when the input gains focus (e.g. to snapshot pre-edit values). */
  onFocus?: () => void;
  options: FilterOption[];
  /** Recently used addresses, newest first — shown above Werthilfe when present. */
  recentAddresses?: string[];
  /** Remove one address from the MRU list (X on a recent row). */
  onRemoveRecent?: (address: string) => void;
  placeholder?: string;
  width?: number | string;
  /**
   * Which property the input and the suggestion's first line show.
   * `name` swaps the two lines (name, then address).
   */
  display?: 'address' | 'name';
  /** While set, the field cannot be edited and the suggestion list stays closed. */
  disabled?: boolean;
  title?: string;
}

function matchesQuery(o: FilterOption, q: string) {
  if (!q.trim()) return true;
  const match = makeTextMatcher(q);
  return match(o.address ?? '') || match(o.name ?? '');
}

function rankOption(o: FilterOption, q: string) {
  if (!q) return 2;
  const addr = (o.address ?? '').toLowerCase();
  const name = (o.name ?? '').toLowerCase();
  if (addr === q || name === q) return 0;
  if (addr.startsWith(q) || name.startsWith(q)) return 1;
  return 2;
}

/**
 * Themed searchable group-address picker. Filters by address or name and still
 * allows typing an arbitrary address (free entry). Recents (when present) appear
 * above the project Werthilfe, separated by a divider; both sections filter by
 * the current input.
 */
export function GaCombobox({
  value, onChange, onCommit, onFocus, options, recentAddresses, onRemoveRecent,
  placeholder, width = 220, display = 'address', disabled = false, title,
}: Props) {
  const listId = useId();
  const wrapRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const chevronRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const [hovered, setHovered] = useState(false);
  // Blanks count as content — Clear stays available until the value is truly ''.
  const canClear = !disabled && value !== '';

  const { matches, recentCount } = useMemo(() => {
    const q = value.trim().toLowerCase();
    const byAddress = new Map(options.filter(o => o.address).map(o => [o.address!, o]));
    const recentRaw = (recentAddresses ?? [])
      .map(a => byAddress.get(a) ?? ({ address: a } as FilterOption))
      .filter(o => matchesQuery(o, q));
    const recentAddrs = new Set(recentRaw.map(o => o.address).filter(Boolean) as string[]);
    const help = options
      .filter(o => matchesQuery(o, q) && !(o.address && recentAddrs.has(o.address)))
      .sort((a, b) => rankOption(a, q) - rankOption(b, q))
      .slice(0, 100);
    return { matches: [...recentRaw, ...help], recentCount: recentRaw.length };
  }, [value, options, recentAddresses]);

  const {
    open, activeIndex, box, keyboardNav, skipOpenOnFocusRef,
    openList, closeList,
    onFocusOpen, onTyped, handleArrowKey, handleEscape, handleBlurAdopt, markPicked,
    setHighlight,
  } = useValuehelpField({
    disabled,
    itemCount: matches.length,
    anchorRef: wrapRef,
    menuRef,
    inputRef,
    minWidth: 260,
  });

  // Scroll only inside the menu — scrollIntoView on the page clears input selection.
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

  // Idle: show the start of long names (left-aligned, clip on the right).
  useLayoutEffect(() => {
    const input = inputRef.current;
    if (!input || document.activeElement === input) return;
    input.scrollLeft = 0;
  }, [value, display]);

  const pick = (o: FilterOption) => {
    markPicked();
    const text = display === 'name' ? (o.name || o.address || '') : (o.address ?? '');
    onChange(text, o);
    // Chevron is not focusable — keep the input focused without reopening the list.
    skipOpenOnFocusRef.current = true;
    queueMicrotask(() => inputRef.current?.focus());
  };

  const commitText = () => {
    closeList();
    onCommit?.(value);
  };

  const isExact = (text: string) => {
    const q = text.trim().toLowerCase();
    if (!q) return false;
    return options.some(o => {
      const addr = (o.address ?? '').toLowerCase();
      const name = (o.name ?? '').toLowerCase();
      if (display === 'name') return name === q || addr === q;
      return addr === q;
    });
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      handleEscape(e, snapshot => {
        if (snapshot !== value) onChange(snapshot);
      });
      return;
    }
    if (handleArrowKey(e)) return;
    if (e.key === 'Enter') {
      e.preventDefault();
      if (open && activeIndex >= 0 && matches[activeIndex]) pick(matches[activeIndex]);
      else commitText();
    }
  };

  const size = Math.max(value.length, placeholder?.length ?? 0, 1);

  const suggestionItems: SuggestionRow[] = matches.map((o, i) => {
    const nameFirst = display === 'name';
    const primary = nameFirst ? (o.name || o.address) : o.address;
    const secondary = nameFirst ? (o.name ? o.address : undefined) : o.name;
    const primaryMono = !nameFirst || !o.name;
    return {
      key: o.address ?? o.name ?? String(i),
      id: `${listId}-opt-${i}`,
      active: i === activeIndex,
      recent: i < recentCount,
      onRemoveRecent: i < recentCount && o.address && onRemoveRecent
        ? () => onRemoveRecent(o.address!)
        : undefined,
      optionRef: el => { optionRefs.current[i] = el; },
      onMouseDown: e => { e.preventDefault(); pick(o); },
      onMouseEnter: () => { if (!keyboardNav.current) setHighlight(i); },
      children: (
        <>
          <span style={{
            fontFamily: primaryMono ? "'JetBrains Mono', monospace" : 'inherit',
            fontSize: '0.78rem',
            color: 'var(--text-main)',
          }}>
            {primary}
          </span>
          {secondary && (
            <span style={{
              fontSize: '0.7rem',
              color: 'var(--text-dim)',
              fontFamily: nameFirst ? "'JetBrains Mono', monospace" : 'inherit',
            }}>
              {secondary}
            </span>
          )}
        </>
      ),
    };
  });

  return (
    <div ref={wrapRef} style={{ position: 'relative', width }}>
      <div
        className="glass-input"
        onMouseDown={e => {
          if (disabled) return;
          if ((e.target as HTMLElement).closest('[data-ga-chevron], [data-field-clear], [data-field-clear-slot]')) return;
          if (e.defaultPrevented) return;
          // Click toggles when the list is open; otherwise open + focus.
          e.preventDefault();
          if (open) {
            closeList();
            return;
          }
          openList({ highlight: 0 });
          if (document.activeElement !== inputRef.current) inputRef.current?.focus();
        }}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          width: '100%',
          boxSizing: 'border-box',
          padding: '0.2rem 0.3rem 0.2rem 0.35rem',
          gap: '0.25rem',
          opacity: disabled ? 0.45 : 1,
        }}
      >
        <input
          ref={inputRef}
          value={value}
          placeholder={placeholder}
          title={title ?? (value || undefined)}
          size={size}
          disabled={disabled}
          onMouseDown={e => {
            // Focused click toggles the list (handled on the shell). First press selects all.
            if (document.activeElement === e.currentTarget) return;
            selectAllMouseDown(e);
          }}
          onChange={e => {
            if (disabled) return;
            onChange(e.target.value);
            onTyped();
          }}
          onFocus={e => {
            if (disabled) return;
            onFocusOpen(value);
            selectInputText(e.currentTarget);
            onFocus?.();
          }}
          onBlur={() => {
            handleBlurAdopt({
              adoptHighlighted: () => {
                // Incomplete text adopts a highlighted suggestion; typing clears
                // highlight (−1) so free text stays.
                const incomplete = value.trim() !== '' && !isExact(value);
                const chosen = activeIndex >= 0 ? matches[activeIndex] : undefined;
                if (incomplete && chosen) {
                  pick(chosen);
                  return true;
                }
                return false;
              },
              commitText: () => onCommit?.(value),
            });
            // After edit, snap back to the start so overflow clips on the right.
            queueMicrotask(() => {
              if (inputRef.current) inputRef.current.scrollLeft = 0;
            });
          }}
          role="combobox"
          aria-expanded={open}
          aria-controls={listId}
          aria-activedescendant={
            open && activeIndex >= 0 && matches[activeIndex]
              ? `${listId}-opt-${activeIndex}`
              : undefined
          }
          onKeyDown={onKeyDown}
          style={{
            // Fill the glass shell so long names stay visible when the column
            // has room (e.g. WTB name track `minmax(w, 1fr)`). `size` still
            // drives intrinsic width for max-content column measurement;
            // locking width to `Nch` clipped proportional fonts.
            flex: '1 1 auto',
            width: '100%',
            minWidth: 0,
            border: 'none',
            outline: 'none',
            background: 'transparent',
            padding: 0,
            color: 'inherit',
            font: 'inherit',
            fontFamily: display === 'name' ? 'inherit' : "'JetBrains Mono', monospace",
            textAlign: 'left',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        />
        <FieldClearSlot
          showClear={canClear && hovered}
          onClear={() => {
            onChange('');
            closeList();
            // Empty commit so parents can pair/clear the sibling field (WTB GA ↔ name).
            onCommit?.('');
            // Keep focus without reopening Werthilfe (focus would otherwise openList).
            skipOpenOnFocusRef.current = true;
            inputRef.current?.focus();
          }}
          disabled={disabled}
          size={13}
          style={{ marginLeft: 'auto' }}
        >
          <button
            ref={chevronRef}
            type="button"
            className="icon-button"
            data-ga-chevron
            aria-label="Toggle suggestions"
            tabIndex={-1}
            disabled={disabled}
            onMouseDown={e => { e.preventDefault(); e.stopPropagation(); }}
            onClick={() => {
              if (disabled) return;
              if (open) closeList();
              else {
                openList({ highlight: 0 });
                inputRef.current?.focus();
              }
            }}
            style={{ color: 'var(--text-dim)', padding: '0.05rem', flexShrink: 0 }}
          >
            <ChevronDown size={13} />
          </button>
        </FieldClearSlot>
      </div>
      {open && !disabled && matches.length > 0 && box && (
        <SuggestionList
          box={box}
          menuRef={menuRef}
          listId={listId}
          keyboardNav={keyboardNav}
          items={suggestionItems}
          recentCount={recentCount}
        />
      )}
    </div>
  );
}
