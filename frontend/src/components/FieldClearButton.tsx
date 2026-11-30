import type { CSSProperties, MouseEvent, ReactNode } from 'react';
import { X } from 'lucide-react';

export const FIELD_CLEAR_SLOT_PX = 18;
/** Typical `padding-right` so C-pattern clear does not shift text. */
export const FIELD_CLEAR_PAD_RIGHT = `${FIELD_CLEAR_SLOT_PX + 4}px`;

type ClearBtnProps = {
  onClear: () => void;
  visible?: boolean;
  disabled?: boolean;
  size?: number;
  style?: CSSProperties;
  'aria-label'?: string;
};

/**
 * Non-focusable clear control for text/number/datetime fields.
 * `mousedown` is cancelled so the input keeps focus.
 */
export function FieldClearButton({
  onClear,
  visible = true,
  disabled = false,
  size = 12,
  style,
  'aria-label': ariaLabel = 'Clear',
}: ClearBtnProps) {
  if (!visible) return null;
  return (
    <button
      type="button"
      className="icon-button"
      data-field-clear
      aria-label={ariaLabel}
      tabIndex={-1}
      disabled={disabled}
      onMouseDown={e => {
        e.preventDefault();
        e.stopPropagation();
      }}
      onClick={e => {
        e.preventDefault();
        e.stopPropagation();
        if (!disabled) onClear();
      }}
      style={{
        color: 'var(--text-dim)',
        padding: '0.05rem',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        ...style,
      }}
    >
      <X size={size} />
    </button>
  );
}

type SlotProps = {
  /** When true, show the clear control instead of `children`. */
  showClear: boolean;
  onClear: () => void;
  disabled?: boolean;
  size?: number;
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
  'data-field-clear-slot'?: string;
};

/**
 * Fixed adornment slot: either a clear X or the usual trailing control
 * (chevron / unit). Same box so swapping does not shift the input text.
 */
export function FieldClearSlot({
  showClear,
  onClear,
  disabled = false,
  size = 12,
  children,
  style,
  className,
}: SlotProps) {
  return (
    <span
      data-field-clear-slot
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
        width: FIELD_CLEAR_SLOT_PX,
        height: FIELD_CLEAR_SLOT_PX,
        ...style,
      }}
      onMouseDown={showClear ? (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
      } : undefined}
      onClick={showClear ? (e: MouseEvent) => {
        e.preventDefault();
        e.stopPropagation();
      } : undefined}
    >
      {showClear ? (
        <FieldClearButton onClear={onClear} disabled={disabled} size={size} />
      ) : (
        children
      )}
    </span>
  );
}

type FrameProps = {
  value: string | number;
  onClear: () => void;
  disabled?: boolean;
  size?: number;
  children: ReactNode;
  style?: CSSProperties;
  className?: string;
};

/**
 * C-pattern: wraps a plain input with a fixed right-edge clear slot
 * (empty when blank) so clearing/filling does not shift the text.
 * Give the input `paddingRight: FIELD_CLEAR_PAD_RIGHT`.
 */
export function ClearableFieldFrame({
  value,
  onClear,
  disabled = false,
  size = 12,
  children,
  style,
  className,
}: FrameProps) {
  const show = !disabled && String(value).trim() !== '';
  return (
    <div
      className={className}
      style={{ position: 'relative', display: 'flex', alignItems: 'center', minWidth: 0, ...style }}
    >
      {children}
      <span
        style={{
          position: 'absolute',
          right: 4,
          top: '50%',
          transform: 'translateY(-50%)',
          width: FIELD_CLEAR_SLOT_PX,
          height: FIELD_CLEAR_SLOT_PX,
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          pointerEvents: show ? 'auto' : 'none',
        }}
      >
        {show && <FieldClearButton onClear={onClear} disabled={disabled} size={size} />}
      </span>
    </div>
  );
}

/** Fixed-width trailing slot for flex search rows (always reserves width). */
export function FieldClearReserve({
  visible,
  onClear,
  disabled = false,
  size = 12,
}: {
  visible: boolean;
  onClear: () => void;
  disabled?: boolean;
  size?: number;
}) {
  return (
    <span
      style={{
        width: FIELD_CLEAR_SLOT_PX,
        height: FIELD_CLEAR_SLOT_PX,
        flexShrink: 0,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      {visible && <FieldClearButton onClear={onClear} disabled={disabled} size={size} />}
    </span>
  );
}
