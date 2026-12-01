import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { foldOptsFromEvent, type GroupFoldOpts } from './ChartSectionLabel';
import { FOLD_HINT } from '../utils/branchFold';

const headerStyle: CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: '0.4rem',
  padding: '0.35rem 0.75rem',
  cursor: 'pointer',
  userSelect: 'none',
};

const titleStyle: CSSProperties = {
  margin: 0,
  fontSize: '0.8rem',
  fontWeight: 600,
  color: 'var(--text-main)',
  display: 'flex',
  alignItems: 'center',
  gap: '0.3rem',
  minWidth: 0,
};

/**
 * Chart card title row: click (or Enter/Space) folds the plot body.
 * Plain opens this chart and closes siblings, or closes only this chart.
 * Ctrl toggles this chart. Shift folds this chart and its siblings.
 * Alt opens exclusively down to the leaves, or closes only this chart down to the leaves.
 * Ctrl-Alt folds only this chart down to the leaves. Shift-Alt does that for the siblings.
 * `trailing` (e.g. Lock) stops propagation so it does not toggle collapse.
 */
export function ChartCollapseHeader({
  title,
  groupLabel,
  collapsed,
  onToggle,
  trailing,
}: {
  title: string;
  groupLabel?: string;
  collapsed: boolean;
  onToggle: (opts?: GroupFoldOpts) => void;
  trailing?: ReactNode;
}) {
  const fire = (e: { altKey: boolean; ctrlKey: boolean; metaKey: boolean; shiftKey?: boolean }) => {
    const opts = foldOptsFromEvent(e, !collapsed);
    if (!opts) return;
    onToggle(opts);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    fire(e);
  };
  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    fire(e);
  };
  const stopTrailing = (e: MouseEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-expanded={!collapsed}
      aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
      title={collapsed
        ? `Expand chart (${FOLD_HINT})`
        : `Collapse chart (${FOLD_HINT})`}
      onClick={onClick}
      onKeyDown={onKeyDown}
      style={headerStyle}
    >
      <h4 style={titleStyle}>
        <ChevronRight
          size={14}
          aria-hidden
          style={{
            flexShrink: 0,
            color: 'var(--text-dim)',
            transform: collapsed ? 'rotate(0deg)' : 'rotate(90deg)',
            transition: 'transform 0.15s ease',
          }}
        />
        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
          {title}
        </span>
        {groupLabel && (
          <span style={{ fontSize: '0.7rem', fontWeight: 400, color: 'var(--text-dim)', flexShrink: 0 }}>
            {groupLabel}
          </span>
        )}
      </h4>
      {trailing != null && (
        <div onClick={stopTrailing} onKeyDown={e => e.stopPropagation()} style={{ flexShrink: 0 }}>
          {trailing}
        </div>
      )}
    </div>
  );
}
