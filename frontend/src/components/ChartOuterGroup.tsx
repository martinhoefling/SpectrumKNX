import type { KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { foldOptsFromEvent, type GroupFoldOpts } from './ChartSectionLabel';
import { FOLD_HINT } from '../utils/branchFold';
import {
  CHART_GROUP_OPTIONS,
  NONE_FUNCTION_SECTION_LABEL,
  UNKNOWN_SECTION_LABEL,
  type ChartGroupBy,
} from '../utils/chartGrouping';

/**
 * Parent chart-area section from the visualizer header grouping: one attribute
 * frame that optically encloses the metric charts (binary / units / events).
 * Click the header to fold. Plain opens this group and closes siblings, or
 * closes only this group. Ctrl toggles this group. Shift folds the siblings.
 * Alt opens exclusively down to the leaves, or closes only this group down to the leaves.
 * Ctrl-Alt folds only this group down to the leaves. Shift-Alt does that for the siblings.
 */
export function ChartOuterGroup({
  label,
  groupBy,
  collapsed,
  onToggle,
  children,
}: {
  label: string;
  groupBy: ChartGroupBy;
  collapsed: boolean;
  onToggle: (opts?: GroupFoldOpts) => void;
  children: ReactNode;
}) {
  const fallback = groupBy === 'function' ? NONE_FUNCTION_SECTION_LABEL : UNKNOWN_SECTION_LABEL;
  const attr = label || fallback;
  const typeLabel = CHART_GROUP_OPTIONS.find(o => o.value === groupBy)?.label ?? groupBy;
  const title = `${typeLabel}: ${attr}`;
  const placeholder = !label
    || label === UNKNOWN_SECTION_LABEL
    || label === NONE_FUNCTION_SECTION_LABEL;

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

  return (
    <section
      style={{
        marginBottom: collapsed ? '0.45rem' : '0.85rem',
        border: '2px solid var(--border-color)',
        background: 'var(--bg-main)',
        display: 'flex',
        flexDirection: 'column',
        minWidth: 0,
      }}
    >
      <header
        role="button"
        tabIndex={0}
        aria-expanded={!collapsed}
        aria-label={collapsed ? `Expand ${title}` : `Collapse ${title}`}
        title={collapsed
          ? `Expand group (${FOLD_HINT})`
          : `Collapse group (${FOLD_HINT})`}
        onClick={onClick}
        onKeyDown={onKeyDown}
        style={{
          display: 'flex',
          justifyContent: 'flex-start',
          alignItems: 'center',
          gap: '0.3rem',
          padding: '0.4rem 0.75rem',
          background: 'var(--bg-inset)',
          flexShrink: 0,
          minWidth: 0,
          cursor: 'pointer',
          userSelect: 'none',
        }}
      >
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
        <span
          style={{
            fontSize: '0.9rem',
            fontWeight: 600,
            color: 'var(--text-main)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            textAlign: 'left',
            minWidth: 0,
          }}
          title={title}
        >
          {typeLabel}:{' '}
          <span
            style={{
              fontWeight: placeholder ? 400 : 600,
              fontStyle: placeholder ? 'italic' : undefined,
              color: placeholder ? 'var(--text-dim)' : 'var(--text-main)',
            }}
          >
            {attr}
          </span>
        </span>
      </header>
      {!collapsed && (
        <div
          className="viz-outer-group-body"
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: '0.4rem',
            padding: '0.5rem',
            background: 'var(--bg-subtle, var(--bg-inset))',
            minWidth: 0,
            boxSizing: 'border-box',
          }}
        >
          {children}
        </div>
      )}
    </section>
  );
}
