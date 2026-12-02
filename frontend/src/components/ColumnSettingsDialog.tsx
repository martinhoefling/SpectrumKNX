import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { X } from 'lucide-react';
import { KeepInWindow } from '../hooks/useFitInWindow';
import { FIX_COLUMN_RAIL_ONLY } from '../utils/freezeBoundary';
import { COLUMN_SETTINGS_DIALOG_W, columnSettingLabel } from './columnSettings';

function SettingsCheckRow({
  pressed,
  label,
  onClick,
}: {
  pressed: boolean;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="setting-item"
      aria-pressed={pressed}
      onClick={onClick}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: '0.6rem',
        width: '100%',
        padding: '0.5rem',
        background: 'var(--bg-subtle)',
        border: 'none',
        borderRadius: 6,
        color: 'var(--text-main)',
        cursor: 'pointer',
        textAlign: 'left',
      }}
    >
      <div
        className={`checkbox${pressed ? ' checked' : ''}`}
        style={{
          width: 14,
          height: 14,
          border: `1px solid ${pressed ? 'var(--accent-primary)' : 'var(--border-color)'}`,
          borderRadius: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
          background: pressed ? 'var(--accent-primary)' : 'transparent',
        }}
      >
        {pressed && <div style={{ width: 8, height: 8, background: 'white', borderRadius: 2 }} />}
      </div>
      <span style={{ fontSize: '0.85rem' }}>{label}</span>
    </button>
  );
}

export function TableColumnSettings({
  visibleColumns,
  onToggle,
  freezeableColumns,
  fixColumn,
  onFixColumnChange,
  columnSeparators = true,
  onColumnSeparatorsChange,
  contentPadding = true,
  onContentPaddingChange,
}: {
  visibleColumns: { [key: string]: boolean };
  onToggle: (col: string) => void;
  /** Grid columns that can be the freeze boundary (not name-only flags). */
  freezeableColumns?: readonly string[];
  fixColumn?: string | null;
  onFixColumnChange?: (col: string | null) => void;
  columnSeparators?: boolean;
  onColumnSeparatorsChange?: (on: boolean) => void;
  contentPadding?: boolean;
  onContentPaddingChange?: (on: boolean) => void;
}) {
  const freezeIds = freezeableColumns ?? [];
  const showFreeze = freezeIds.length > 0 && onFixColumnChange != null;
  const showChrome = onColumnSeparatorsChange != null || onContentPaddingChange != null;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '0.75rem' }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.5rem' }}>
        {Object.keys(visibleColumns).map(col => (
          <SettingsCheckRow
            key={col}
            pressed={!!visibleColumns[col]}
            label={columnSettingLabel(col)}
            onClick={() => onToggle(col)}
          />
        ))}
      </div>
      {showChrome && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
              color: 'var(--text-dim)',
              padding: '0.15rem 0.15rem 0',
            }}
          >
            Appearance
          </div>
          {onColumnSeparatorsChange != null && (
            <SettingsCheckRow
              pressed={columnSeparators}
              label="Column separators"
              onClick={() => onColumnSeparatorsChange(!columnSeparators)}
            />
          )}
          {onContentPaddingChange != null && (
            <SettingsCheckRow
              pressed={contentPadding}
              label="Minimal content padding"
              onClick={() => onContentPaddingChange(!contentPadding)}
            />
          )}
        </div>
      )}
      {showFreeze && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '0.35rem' }}>
          <div
            style={{
              fontSize: '0.7rem',
              fontWeight: 700,
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
              color: 'var(--text-dim)',
              padding: '0.15rem 0.15rem 0',
            }}
          >
            Freeze through
          </div>
          <p style={{ margin: 0, fontSize: '0.75rem', color: 'var(--text-dim)', lineHeight: 1.35 }}>
            Columns left of the mark stay fixed; the rest scroll horizontally.
            The icon rail is always fixed — a frozen grid column is optional.
          </p>
          {([
            { key: 'rail', id: FIX_COLUMN_RAIL_ONLY as string | null, label: 'Icon rail only' },
            { key: 'sort', id: null as string | null, label: 'Sort default' },
          ]).map(opt => {
            const pressed = opt.id === FIX_COLUMN_RAIL_ONLY
              ? fixColumn === FIX_COLUMN_RAIL_ONLY
              : fixColumn == null;
            return (
              <button
                key={opt.key}
                type="button"
                className="setting-item"
                aria-pressed={pressed}
                onClick={() => onFixColumnChange!(opt.id)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  width: '100%',
                  padding: '0.5rem',
                  background: 'var(--bg-subtle)',
                  border: 'none',
                  borderRadius: 6,
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    border: `1px solid ${pressed ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                    boxSizing: 'border-box',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {pressed && (
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent-primary)' }} />
                  )}
                </span>
                <span style={{ fontSize: '0.85rem' }}>{opt.label}</span>
              </button>
            );
          })}
          {freezeIds.map(col => {
            const selected = fixColumn === col;
            return (
              <button
                key={col}
                type="button"
                className="setting-item"
                aria-pressed={selected}
                onClick={() => onFixColumnChange!(col)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: '0.6rem',
                  width: '100%',
                  padding: '0.5rem',
                  background: 'var(--bg-subtle)',
                  border: 'none',
                  borderRadius: 6,
                  color: 'var(--text-main)',
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span
                  aria-hidden
                  style={{
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    border: `1px solid ${selected ? 'var(--accent-primary)' : 'var(--border-color)'}`,
                    boxSizing: 'border-box',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {selected && (
                    <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--accent-primary)' }} />
                  )}
                </span>
                <span style={{ fontSize: '0.85rem' }}>{columnSettingLabel(col)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

interface ColumnSettingsDialogProps {
  visibleColumns: { [key: string]: boolean };
  onToggle: (col: string) => void;
  freezeableColumns?: readonly string[];
  fixColumn?: string | null;
  onFixColumnChange?: (col: string | null) => void;
  columnSeparators?: boolean;
  onColumnSeparatorsChange?: (on: boolean) => void;
  contentPadding?: boolean;
  onContentPaddingChange?: (on: boolean) => void;
  pos: { left: number; top: number };
  onPosChange: (pos: { left: number; top: number }) => void;
  /** Element the dialog must stay inside (the telegram table). */
  boundsEl: HTMLElement | null;
  onClose: () => void;
}

/**
 * Column checklist floating over the telegram list. Drag the title bar.
 * The close button, Escape, and a click outside the dialog dismiss it.
 */
export function ColumnSettingsDialog({
  visibleColumns,
  onToggle,
  freezeableColumns,
  fixColumn,
  onFixColumnChange,
  columnSeparators,
  onColumnSeparatorsChange,
  contentPadding,
  onContentPaddingChange,
  pos,
  onPosChange,
  boundsEl,
  onClose,
}: ColumnSettingsDialogProps) {
  const dialogRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    // The gear toggles itself. Any other press outside the dialog closes it.
    const onDown = (e: MouseEvent) => {
      const t = e.target;
      if (!(t instanceof Node)) return;
      if (dialogRef.current?.contains(t)) return;
      if (t instanceof Element && t.closest('[data-tt-column-settings]')) return;
      onClose();
    };
    window.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [onClose]);

  const onDragStart = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const target = e.target;
    if (target instanceof Element && target.closest('button')) return;
    const dialog = dialogRef.current;
    if (!dialog) return;
    e.preventDefault();
    const originX = e.clientX;
    const originY = e.clientY;
    const startLeft = pos.left;
    const startTop = pos.top;
    setDragging(true);
    const move = (ev: PointerEvent) => {
      let left = startLeft + ev.clientX - originX;
      let top = startTop + ev.clientY - originY;
      const bounds = boundsEl?.getBoundingClientRect();
      const dw = dialog.offsetWidth > 0 ? dialog.offsetWidth : COLUMN_SETTINGS_DIALOG_W;
      const dh = dialog.offsetHeight > 0 ? dialog.offsetHeight : 0;
      if (bounds && bounds.width > 1 && bounds.height > 1) {
        left = Math.max(0, Math.min(left, bounds.width - dw));
        top = Math.max(0, Math.min(top, bounds.height - dh));
      }
      onPosChange({ left, top });
    };
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-label="Table Columns"
      data-column-settings-dialog=""
      style={{
        position: 'absolute',
        left: pos.left,
        top: pos.top,
        zIndex: 40,
        width: COLUMN_SETTINGS_DIALOG_W,
        maxHeight: 'calc(100% - 16px)',
        display: 'flex',
        flexDirection: 'column',
        background: 'var(--bg-dark)',
        border: '1px solid var(--border-color)',
        borderRadius: 10,
        boxShadow: 'var(--shadow-lg)',
        overflow: 'hidden',
      }}
    >
      <KeepInWindow boxRef={dialogRef} />
      <div
        data-column-settings-drag=""
        role="group"
        aria-label="Drag column settings"
        onPointerDown={onDragStart}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: '0.4rem',
          padding: '0.45rem 0.45rem 0.45rem 0.75rem',
          cursor: dragging ? 'grabbing' : 'grab',
          borderBottom: '1px solid var(--border-color)',
          userSelect: 'none',
          flexShrink: 0,
        }}
      >
        <span
          role="heading"
          aria-level={2}
          style={{
            flex: 1,
            fontSize: '0.75rem',
            fontWeight: 700,
            letterSpacing: '0.05em',
            textTransform: 'uppercase',
            color: 'var(--text-dim)',
          }}
        >
          Table Columns
        </span>
        <button
          type="button"
          className="quick-filter-bar-toggle"
          aria-label="Close column settings"
          title="Close"
          onClick={onClose}
        >
          <X size={14} />
        </button>
      </div>
      <div style={{ overflowY: 'auto', padding: '0.65rem', minHeight: 0 }}>
        <TableColumnSettings
          visibleColumns={visibleColumns}
          onToggle={onToggle}
          freezeableColumns={freezeableColumns}
          fixColumn={fixColumn}
          onFixColumnChange={onFixColumnChange}
          columnSeparators={columnSeparators}
          onColumnSeparatorsChange={onColumnSeparatorsChange}
          contentPadding={contentPadding}
          onContentPaddingChange={onContentPaddingChange}
        />
      </div>
    </div>
  );
}
