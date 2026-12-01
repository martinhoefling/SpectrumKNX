import type { KeyboardEvent, MouseEvent } from 'react';
import { ChevronRight } from 'lucide-react';
import { SECTION_PATH_SEP } from '../utils/chartGrouping';

/**
 * Slot width matching {@link ChartLockButton} (12px icon + 0.2rem pad ×2 + 2px border)
 * so the section attribute lines up under the grouping dropdown, not under the lock.
 */
export const CHART_LOCK_SLOT = 'calc(12px + 0.4rem + 2px)';

/** Branch path: ancestors stay regular, the leaf (last segment) is bold. */
function AttributeText({ label }: { label: string }) {
  const parts = label.split(SECTION_PATH_SEP);
  if (parts.length < 2) return <>{label}</>;
  const leaf = parts[parts.length - 1];
  const branches = parts.slice(0, -1).join(SECTION_PATH_SEP);
  return (
    <>
      <span style={{ fontWeight: 400 }}>{branches}{SECTION_PATH_SEP}</span>
      <span style={{ fontWeight: 700 }}>{leaf}</span>
    </>
  );
}

/**
 * Fold modifiers for outer groups, chart sections, and chart headers.
 * - `all`: Ctrl/Cmd — same open/closed state for every peer at this level.
 * - `deep`: Alt — also apply that state to nested sub-branches.
 * Both can be set together.
 */
export type GroupFoldOpts = { all?: boolean; deep?: boolean; exclusive?: boolean };

/** Map click/keyboard modifiers to fold opts. Same map as tree chevrons. */
// eslint-disable-next-line react-refresh/only-export-components -- shared fold modifier helper
export function foldOptsFromEvent(e: {
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
}): GroupFoldOpts | undefined {
  const all = e.ctrlKey || e.metaKey;
  const deep = e.altKey;
  if (!all && !deep) return undefined;
  return { ...(all ? { all: true } : {}), ...(deep ? { deep: true } : {}) };
}

const FOLD_HINT = 'Ctrl-click: same level · Alt-click: sub-branches';

/** Section attribute under the grouping dropdown — right edge flush with the select. */
export function ChartSectionLabel({
  label,
  unknown = false,
  reserveLock = true,
  collapsed = false,
  onToggle,
}: {
  label: string;
  /** No resolvable group parent — render italic placeholder (`unknown` / `none`). */
  unknown?: boolean;
  /** Leave a lock-width gap on the right when the header shows a lock. */
  reserveLock?: boolean;
  /** When foldable: whether the section body is hidden. */
  collapsed?: boolean;
  /**
   * Makes the row a fold control; chevron sits to the right of the attribute.
   * Ctrl/Cmd-click sets `all`; Alt-click sets `deep`.
   */
  onToggle?: (opts?: GroupFoldOpts) => void;
}) {
  if (!label) return null;
  const foldable = !!onToggle;
  const fire = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
    onToggle?.(foldOptsFromEvent(e));
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onToggle) return;
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    fire(e);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    fire(e);
  };

  return (
    <div
      role={foldable ? 'button' : undefined}
      tabIndex={foldable ? 0 : undefined}
      aria-expanded={foldable ? !collapsed : undefined}
      aria-label={foldable ? (collapsed ? `Expand ${label}` : `Collapse ${label}`) : undefined}
      title={foldable
        ? (collapsed
          ? `Expand section (${FOLD_HINT})`
          : `Collapse section (${FOLD_HINT})`)
        : label}
      onClick={foldable ? onClick : undefined}
      onKeyDown={foldable ? onKeyDown : undefined}
      style={{
        flexShrink: 0,
        display: 'flex',
        justifyContent: 'flex-end',
        alignItems: 'center',
        gap: '0.25rem',
        // Same horizontal inset as ChartCollapseHeader.
        padding: '0.2rem 0.75rem 0.05rem',
        minWidth: 0,
        cursor: foldable ? 'pointer' : undefined,
        userSelect: foldable ? 'none' : undefined,
      }}
    >
      <span
        style={{
          fontSize: '0.65rem',
          fontWeight: unknown ? 400 : 600,
          fontStyle: unknown ? 'italic' : undefined,
          color: 'var(--text-dim)',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          minWidth: 0,
          textAlign: 'right',
        }}
        title={label}
      >
        {unknown ? label : <AttributeText label={label} />}
      </span>
      {foldable && (
        <ChevronRight
          size={12}
          aria-hidden
          style={{
            flexShrink: 0,
            color: 'var(--text-dim)',
            transform: collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
            transition: 'transform 0.15s ease',
          }}
        />
      )}
      {reserveLock && (
        <span
          aria-hidden
          style={{ width: CHART_LOCK_SLOT, flexShrink: 0 }}
        />
      )}
    </div>
  );
}
