import type { CSSProperties, KeyboardEvent, MouseEvent, ReactNode } from 'react';
import { TT } from '../utils/telegramCellStyles';

export interface ExclusiveFacetSlotModel {
  key: string;
  label: string;
  title?: string;
  className?: string;
  style?: CSSProperties;
  body: ReactNode;
  /** When false, render a plain row (spacer / single-facet pad). Default true. */
  interactive?: boolean;
  /** Blank facet: body is an invisible preview of the next click width. */
  empty?: boolean;
}

interface Props {
  slots: ExclusiveFacetSlotModel[];
  canCycle: boolean;
  onCycle: (slotIndex: number) => void;
  /** When false, toggle is mouse-only (telegram table body). */
  allowFocus?: boolean;
  /** Outer cell chrome (e.g. tt-cell + cellBox). */
  className?: string;
  style?: CSSProperties;
}

/**
 * Generic two-line (or N-line) exclusive facet display: each row shows a facet;
 * only the text hit-target cycles (cell-line background still selects the row).
 */
export function ExclusiveFacetPair({
  slots,
  canCycle,
  onCycle,
  allowFocus = true,
  className,
  style,
}: Props) {
  return (
    <div className={className} style={style}>
      {slots.map((slot, index) => {
        const interactive = canCycle && slot.interactive !== false;
        if (!interactive) {
          return (
            <div
              key={slot.key}
              className={slot.className}
              style={slot.style}
              title={slot.title}
              aria-hidden={!slot.label}
            >
              {slot.body}
            </div>
          );
        }
        const facetClass = [
          slot.empty ? TT.facetToggleEmpty : TT.facetToggle,
          slot.className,
        ].filter(Boolean).join(' ');
        return (
          <div
            key={slot.key}
            style={{ minWidth: 0, overflow: 'hidden' }}
          >
            <span
              role="button"
              tabIndex={allowFocus ? 0 : -1}
              className={facetClass}
              style={{
                ...slot.style,
                cursor: 'pointer',
                // Hover wash hugs the text (or NBSP for blank facets), not the cell.
                display: 'inline-block',
                width: 'max-content',
                maxWidth: '100%',
                boxSizing: 'border-box',
                verticalAlign: 'top',
              }}
              title={slot.title}
              aria-label={slot.label}
              onMouseDown={(e: MouseEvent) => {
                if (!allowFocus) e.preventDefault();
              }}
              onClick={(e: MouseEvent) => {
                e.stopPropagation();
                onCycle(index);
              }}
              onKeyDown={(e: KeyboardEvent) => {
                if (!allowFocus) return;
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  e.stopPropagation();
                  onCycle(index);
                }
              }}
            >
              {slot.body}
            </span>
          </div>
        );
      })}
    </div>
  );
}
