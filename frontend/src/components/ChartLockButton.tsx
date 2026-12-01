import { Lock, LockOpen } from 'lucide-react';

/** Icon-only lock control for a visualization chart header (#349). */
export function ChartLockButton({
  locked,
  onToggle,
}: {
  locked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      onClick={e => {
        e.stopPropagation();
        onToggle();
      }}
      onMouseDown={e => e.stopPropagation()}
      aria-pressed={locked}
      aria-label={locked ? 'Unlock chart' : 'Lock chart'}
      title={locked
        ? 'Unlock: further selected GAs of this metric can join this chart again'
        : 'Lock: further selected GAs of this metric start a new chart'}
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: locked ? 'var(--warning, #f59e0b)' : 'transparent',
        border: `1px solid ${locked ? 'var(--warning, #f59e0b)' : 'var(--border-color)'}`,
        borderRadius: '5px',
        padding: '0.2rem',
        cursor: 'pointer',
        color: locked ? '#fff' : 'var(--text-dim)',
      }}
    >
      {locked ? <Lock size={12} /> : <LockOpen size={12} />}
    </button>
  );
}
