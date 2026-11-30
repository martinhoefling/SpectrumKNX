import type { CSSProperties } from 'react';
import { ExclusiveFacetPair } from './ExclusiveFacetPair';
import { useExclusiveFacets } from '../hooks/useExclusiveFacets';
import { TT } from '../utils/telegramCellStyles';
import {
  clampExclusiveAssignment,
  cycleExclusiveSlot,
  peekExclusiveCycle,
} from '../utils/exclusiveFacets';
import {
  DATE_TIME_FACETS,
  DATE_TIME_FACETS_PAIR,
  formatDateTimeFacet,
  type DateTimeFacet,
} from '../utils/timeFormat';

const FACET_TITLE: Record<DateTimeFacet, string> = {
  time: 'Show time',
  date: 'Show date',
  none: 'Hide',
};

interface Props {
  /** Telegram timestamp (ISO) or epoch ms / Date. */
  value: Date | number | string;
  /** Match telegram TIME column centiseconds (default true). */
  withCentiseconds?: boolean;
  allowFocus?: boolean;
  className?: string;
  style?: CSSProperties;
  /** Preferred top/bottom order (default time then date). */
  preferred?: readonly DateTimeFacet[];
  /**
   * `2` (default): telegram TIME cell — time and date on two exclusive rows
   * (either line can cycle to blank). `1`: compact single row that cycles
   * time ↔ date (status pill edges; no blank).
   */
  lines?: 1 | 2;
  /**
   * Column-wide assignment (telegram TIME column): every row shows the same
   * facets and a click reports the cycled assignment instead of keeping
   * per-row state. Omit for the self-contained per-instance behavior.
   */
  assignment?: readonly DateTimeFacet[];
  onAssignmentChange?: (next: DateTimeFacet[]) => void;
}

const TIME_STYLE: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

const DATE_STYLE: CSSProperties = {
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
};

/**
 * Reusable date/time display as an exclusive facet pair (telegram TIME cell).
 * Click a row to swap/cycle so the visible rows always show different facets.
 * With two lines, either row can cycle to a blank ("none") facet.
 */
export function DateTimeFacetPair({
  value,
  withCentiseconds = true,
  allowFocus = false,
  className,
  style,
  preferred = DATE_TIME_FACETS,
  lines = 2,
  assignment: controlledAssignment,
  onAssignmentChange,
}: Props) {
  const slotCount = lines === 1 ? 1 : 2;
  const available = slotCount >= 2 ? DATE_TIME_FACETS_PAIR : DATE_TIME_FACETS;
  const local = useExclusiveFacets(
    available,
    slotCount,
    preferred,
  );
  const controlled = controlledAssignment != null;
  const assignment = controlled
    ? clampExclusiveAssignment(available, controlledAssignment)
    : local.assignment;
  const canCycle = controlled ? available.length > 1 && assignment.length >= 1 : local.canCycle;
  const cycle = (slotIndex: number) => {
    if (controlled) {
      onAssignmentChange?.(cycleExclusiveSlot(available, assignment, slotIndex));
    } else {
      local.cycle(slotIndex);
    }
  };
  const peek = (slotIndex: number) => (
    controlled ? peekExclusiveCycle(available, assignment, slotIndex) : local.peek(slotIndex)
  );

  return (
    <ExclusiveFacetPair
      className={className}
      style={style}
      canCycle={canCycle}
      allowFocus={allowFocus}
      onCycle={cycle}
      slots={assignment.map((facet, index) => {
        const next = peek(index);
        const label = formatDateTimeFacet(value, facet, withCentiseconds);
        const ariaLabel = facet === 'none' ? 'Hidden' : label;
        // Blank: reserve the width of the facet a click would reveal (invisible).
        if (facet === 'none') {
          const previewFacet = next && next !== 'none' ? next : 'time';
          const preview = formatDateTimeFacet(value, previewFacet, withCentiseconds) || '\u00a0';
          return {
            key: `${facet}-${index}`,
            label: ariaLabel,
            title: next ? FACET_TITLE[next] : undefined,
            className: previewFacet === 'time'
              ? `mono-addr ${TT.time}`
              : `subtitle-name ${TT.timeDate}`,
            style: previewFacet === 'time' ? TIME_STYLE : DATE_STYLE,
            body: <span aria-hidden style={{ visibility: 'hidden' }}>{preview}</span>,
            empty: true,
          };
        }
        return {
          key: `${facet}-${index}`,
          label: ariaLabel,
          title: next ? FACET_TITLE[next] : undefined,
          className: facet === 'time'
            ? `mono-addr ${TT.time}`
            : `subtitle-name ${TT.timeDate}`,
          style: facet === 'time' ? TIME_STYLE : DATE_STYLE,
          body: label,
          empty: false,
        };
      })}
    />
  );
}
