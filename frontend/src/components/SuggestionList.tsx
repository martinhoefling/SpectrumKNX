import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode, Ref, RefObject } from 'react';
import { X } from 'lucide-react';

import { KeepInWindow } from '../hooks/useFitInWindow';
import { PORTAL_MENU_Z, type ValuehelpBox } from '../hooks/useValuehelpField';

export type SuggestionRow = {
  key: string;
  id?: string;
  active: boolean;
  /** Recent row — shows a remove control when `onRemoveRecent` is set. */
  recent?: boolean;
  /** Drop this recent entry without picking it. */
  onRemoveRecent?: () => void;
  /** Optional machine value for tests / a11y (e.g. DPT key). */
  dataValue?: string;
  children: ReactNode;
  optionRef?: Ref<HTMLButtonElement | null>;
  onMouseDown: (e: React.MouseEvent) => void;
  onMouseEnter: () => void;
};

/**
 * Portaled Werthilfe / recents listbox. When `recentCount > 0` and there are
 * further rows, a divider separates recents from help. Recents show an X to
 * remove that entry from the MRU list.
 */
export function SuggestionList({
  box,
  menuRef,
  listId,
  ariaLabel,
  maxHeight = 280,
  keyboardNav: keyboardNavRef,
  items,
  recentCount = 0,
  className,
}: {
  box: ValuehelpBox;
  menuRef: RefObject<HTMLDivElement | null>;
  listId?: string;
  ariaLabel?: string;
  maxHeight?: number | string;
  keyboardNav: RefObject<boolean>;
  items: SuggestionRow[];
  /** First N rows are recents; a divider is rendered before the help section. */
  recentCount?: number;
  className?: string;
}) {
  if (items.length === 0) return null;
  const showDivider = recentCount > 0 && items.length > recentCount;

  return createPortal(
    <div
      ref={menuRef}
      id={listId}
      data-portaled-menu
      role="listbox"
      aria-label={ariaLabel}
      className={className}
      onMouseMove={() => { keyboardNavRef.current = false; }}
      style={{
        position: 'fixed',
        top: box.top,
        left: box.left,
        width: box.width,
        zIndex: PORTAL_MENU_Z,
        maxHeight,
        overflowY: 'auto',
        background: 'var(--bg-panel)',
        backdropFilter: 'var(--glass-blur)',
        border: '1px solid var(--border-color)',
        borderRadius: 8,
        boxShadow: 'var(--shadow-lg)',
        padding: '0.25rem',
      }}
    >
      <KeepInWindow boxRef={menuRef} />
      {items.map((item, i) => (
        <div key={item.key}>
          {showDivider && i === recentCount && (
            <div
              role="separator"
              aria-orientation="horizontal"
              data-suggestion-divider
              style={{
                height: 1,
                margin: '0.3rem 0.35rem',
                background: 'var(--border-color)',
              }}
            />
          )}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: '0.15rem',
              borderRadius: 6,
              background: item.active ? 'rgba(99,102,241,0.18)' : 'transparent',
              outline: item.active ? '1px solid var(--accent-primary)' : 'none',
            }}
          >
            <button
              type="button"
              id={item.id}
              role="option"
              tabIndex={-1}
              aria-selected={item.active}
              data-active={item.active ? 'true' : 'false'}
              data-value={item.dataValue}
              ref={item.optionRef}
              onMouseDown={item.onMouseDown}
              onMouseEnter={item.onMouseEnter}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '0.35rem',
                flex: '1 1 auto',
                minWidth: 0,
                textAlign: 'left',
                border: 'none',
                borderRadius: 6,
                cursor: 'pointer',
                padding: '0.35rem 0.5rem',
                background: 'transparent',
                outline: 'none',
              } satisfies CSSProperties}
            >
              <span style={{ flex: '1 1 auto', minWidth: 0, display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: '0.1rem' }}>
                {item.children}
              </span>
            </button>
            {item.recent && item.onRemoveRecent && (
              <button
                type="button"
                className="icon-button"
                aria-label="Remove from recents"
                title="Remove from recents"
                tabIndex={-1}
                onMouseDown={e => {
                  e.preventDefault();
                  e.stopPropagation();
                  item.onRemoveRecent?.();
                }}
                style={{
                  color: 'var(--text-dim)',
                  padding: '0.2rem',
                  flexShrink: 0,
                  marginRight: '0.2rem',
                }}
              >
                <X size={12} />
              </button>
            )}
          </div>
        </div>
      ))}
    </div>,
    document.body,
  );
}
