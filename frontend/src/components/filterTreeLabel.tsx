import React from 'react';

import { associationLeafFrameStyle } from '../utils/sendingGaHighlight';
import type { TtAddrRole } from '../utils/telegramCellStyles';
import { TtAddrStack } from './TtCellLabels';

/** Width of the expand/collapse chevron icon used by group rows. */
export const CHEVRON_SIZE = 12;

/** Empty spacer matching the chevron slot so leaf checkboxes align with groups. */
export const ChevronSpacer: React.FC = () => (
  <div style={{ width: CHEVRON_SIZE, height: CHEVRON_SIZE, flexShrink: 0 }} aria-hidden />
);

type LabelVariant = 'group' | 'leaf';

interface FilterTreeLabelProps {
  keyText: string;
  descText?: string;
  /** Shared column width in `ch` for group labels (ignored for leaves). */
  keyColCh: number;
  variant?: LabelVariant;
  /** Source/Target TT styling for leaves / association branch roles. */
  addrRole?: TtAddrRole;
  /** Full yellow frame: ETS sending GA / transmitting device. */
  sending?: boolean;
  /**
   * Buffer-observed frame: PA (source) = dimmed, GA (target) = weaker.
   * Association device branches pass source; GA branches pass target.
   */
  observed?: boolean;
  /** Content immediately after the address text (send-to-GA). */
  afterAddress?: React.ReactNode;
  /** Trailing icons / badge on the address key line. */
  actions?: React.ReactNode;
  /**
   * Keep an empty name line so leaves share one height. Off when the list has
   * no names (no ETS project).
   */
  reserveNameLine?: boolean;
}

/** True when any address in the list has an ETS name — then reserve a name line. */
// eslint-disable-next-line react-refresh/only-export-components -- shared by Filter trees
export function anyHasName(items: readonly { name?: string | null }[]): boolean {
  return items.some(item => Boolean((item.name ?? '').trim()));
}

/**
 * Group: key + italic description side by side on a shared key column.
 * Leaf: TT address stack (Source/Target styles).
 */
export const FilterTreeLabel: React.FC<FilterTreeLabelProps> = ({
  keyText, descText, keyColCh: colCh, variant = 'group', addrRole = 'source',
  sending = false, observed = false, afterAddress, actions, reserveNameLine = true,
}) => {
  const frameRole = addrRole === 'target' ? 'target' : 'source';
  const frame = associationLeafFrameStyle(sending, observed, frameRole);

  if (variant === 'leaf') {
    return (
      <TtAddrStack
        role={addrRole}
        address={keyText}
        name={descText}
        reserveNameLine={reserveNameLine}
        addressStyle={frame}
        afterAddress={afterAddress}
        actions={actions}
        style={{ flex: 1 }}
      />
    );
  }

  const title = descText ? `${keyText}  ${descText}` : keyText;
  const observedHint = observed
    ? (frameRole === 'source' ? ' — seen as sender on bus' : ' — seen on bus')
    : '';
  return (
    <div
      title={`${title}${observedHint}`}
      style={{
        flex: 1,
        minWidth: 0,
        width: '100%',
        overflow: 'hidden',
        display: 'grid',
        // minmax(0, …) so a wide key column never pushes icons/badges off the row.
        gridTemplateColumns: actions
          ? `minmax(0, ${colCh}ch) minmax(0, 1fr) auto`
          : `minmax(0, ${colCh}ch) minmax(0, 1fr)`,
        columnGap: '0.35rem',
        alignItems: 'center',
      }}
    >
      <div style={{
        fontSize: '0.8rem',
        fontWeight: 600,
        color: 'var(--text-main)',
        overflow: 'hidden',
        textOverflow: 'ellipsis',
        whiteSpace: 'nowrap',
        textAlign: 'left',
        minWidth: 0,
        ...(frame ?? {}),
      }}>{keyText}</div>
      {descText ? (
        <div style={{
          fontSize: '0.8rem',
          fontWeight: 400,
          fontStyle: 'italic',
          color: 'var(--text-dim)',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          minWidth: 0,
        }}>{descText}</div>
      ) : (
        <div style={{ minWidth: 0 }} />
      )}
      {actions ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', flexShrink: 0, minWidth: 0 }}>
          {actions}
        </span>
      ) : null}
    </div>
  );
};
