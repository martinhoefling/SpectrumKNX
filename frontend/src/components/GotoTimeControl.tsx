import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { format } from 'date-fns';
import { Clock } from 'lucide-react';

import { KeepInWindow } from '../hooks/useFitInWindow';
import { fitBoxInWindow } from '../utils/fitInWindow';
import { ThemedDatetimePicker } from './ThemedDatetimePicker';
import { GOTO_TIME_RECENT_KEY } from '../utils/recentList';

// "Quick goto time" (#282): a clock button in the column-header rail. Click
// opens a time field vertically centered on the column header, beside the
// button, together with the date/time picker. Ctrl/Cmd-click jumps back to
// the last jumped row.

interface GotoTimeControlProps {
  /** Newest telegram time (epoch ms) used to seed the field, or null when empty. */
  seedMs: number | null;
  /** Called with the chosen time (epoch ms) when the user confirms. */
  onGoto: (targetMs: number) => void;
  /** Ctrl/Cmd-click: return to the last jumped row. */
  onRecall?: () => void;
}

/** date-fns pattern matching the picker's committed datetime value (local time). */
const INPUT_FMT = "yyyy-MM-dd'T'HH:mm:ss";
const FIELD_H = 24;
const FIELD_W = 196;
/** Opaque in both themes, so the field and picker stay readable over the list. */
const SOLID_BG = 'var(--bg-dark)';

export const GotoTimeControl: React.FC<GotoTimeControlProps> = ({ seedMs, onGoto, onRecall }) => {
  const btnRef = useRef<HTMLButtonElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const seed = seedMs != null ? format(new Date(seedMs), INPUT_FMT) : '';

  const openField = () => {
    const btn = btnRef.current;
    if (!btn) return;
    const r = btn.getBoundingClientRect();
    const header = btn.closest('[data-tt-col-header]');
    const hr = header instanceof HTMLElement ? header.getBoundingClientRect() : r;
    const preferTop = hr.top + (hr.height - FIELD_H) / 2;
    const preferLeft = r.right + 6;
    const fitted = fitBoxInWindow({
      top: preferTop,
      left: preferLeft,
      width: FIELD_W,
      height: FIELD_H,
    });
    setPos({ top: fitted.top, left: fitted.left });
    setOpen(true);
  };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const n = e.target as Node;
      if (btnRef.current?.contains(n) || fieldRef.current?.contains(n)) return;
      if (n instanceof Element && n.closest('[data-themed-datetime-picker]')) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const confirm = (v: string) => {
    if (!v.trim()) return;
    const ms = new Date(v).getTime();
    if (!Number.isNaN(ms)) onGoto(ms);
    setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`quick-filter-bar-toggle ${open ? 'open' : ''}`}
        aria-label="Go to time"
        title="Go to time · Ctrl-click jumps to the last jumped row"
        onClick={(e) => {
          e.stopPropagation();
          if (e.ctrlKey || e.metaKey) {
            e.preventDefault();
            onRecall?.();
            return;
          }
          if (open) setOpen(false);
          else openField();
        }}
      >
        <Clock size={13} />
      </button>
      {open && pos && createPortal(
        <div
          ref={fieldRef}
          data-goto-time-field=""
          style={{
            position: 'fixed',
            top: pos.top,
            left: pos.left,
            width: FIELD_W,
            height: FIELD_H,
            zIndex: 1000,
            display: 'flex',
            alignItems: 'center',
            background: SOLID_BG,
            borderRadius: 5,
          }}
        >
          <KeepInWindow boxRef={fieldRef} />
          <ThemedDatetimePicker
            value={seed}
            withSeconds
            autoFocus
            className="quick-filter-bar-input"
            aria-label="Target time"
            placeholder="YYYY-MM-DD HH:mm:ss"
            style={{ height: FIELD_H, boxSizing: 'border-box', background: SOLID_BG }}
            panelStyle={{ background: SOLID_BG, backdropFilter: 'none', WebkitBackdropFilter: 'none' }}
            recentKey={GOTO_TIME_RECENT_KEY}
            onChange={() => {}}
            onConfirm={confirm}
            onClear={() => setOpen(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                setOpen(false);
              }
            }}
          />
        </div>,
        document.body,
      )}
    </>
  );
};
