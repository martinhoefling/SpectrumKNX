import React from 'react';

import {
  TT,
  ttAddrClass,
  ttAddrSubtitleClass,
  ttDirectionClass,
  ttDptKeyClass,
  ttDptSubtitleClass,
  type TtAddrRole,
} from '../utils/telegramCellStyles';

interface TtAddrStackProps {
  role: TtAddrRole;
  address: string;
  name?: string | null;
  /** When false, omit the name line (TT column toggle). Default true when name/reserve set. */
  showName?: boolean;
  /** Always render a second line (nbsp) for equal row height in compact lists. */
  reserveNameLine?: boolean;
  /** Placeholder when showName and name is empty (TT uses '-'). */
  emptyNamePlaceholder?: string;
  /** Extra classes on the address key (layout/helpers only — colors come from tt-*). */
  addressClassName?: string;
  /** Inline styles on the address key (e.g. sending-GA yellow frame). */
  addressStyle?: React.CSSProperties;
  /** Content immediately after the address text (send-to-GA icon). */
  afterAddress?: React.ReactNode;
  /** Trailing actions on the key row (last-seen, badges) — end of the line. */
  actions?: React.ReactNode;
  /**
   * When false, the address never ellipsizes (Filter / Focus panes). Default
   * true for fixed TT columns that must clip.
   */
  clipAddress?: boolean;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * Source/Target address stack: key (TT addr classes) + optional name subtitle.
 * Shared by TelegramTable cells and filter leaves.
 */
export const TtAddrStack: React.FC<TtAddrStackProps> = ({
  role,
  address,
  name,
  showName,
  reserveNameLine = false,
  emptyNamePlaceholder = '',
  addressClassName,
  addressStyle,
  afterAddress,
  actions,
  clipAddress = true,
  className,
  style,
}) => {
  const nameText = (name ?? '').trim();
  const renderName = showName ?? (reserveNameLine || Boolean(nameText) || Boolean(emptyNamePlaceholder));
  const title = nameText ? `${address}  ${nameText}` : address;
  const hasKeyExtras = Boolean(afterAddress || actions);

  return (
    <div className={className} style={{ minWidth: 0, width: '100%', ...style }} title={title}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0,
        // Match Focus / filter checkbox slot so controls sit on the key line.
        ...(hasKeyExtras ? { minHeight: '1.625rem' } : null),
      }}>
        <div
          data-filter-addr-cluster=""
          style={{
            display: 'inline-flex', alignItems: 'center', gap: '0.2rem',
            height: '1rem', lineHeight: '1rem',
            ...(clipAddress
              ? { minWidth: 0, maxWidth: '100%' }
              : { flexShrink: 0 }),
          }}
        >
          {/*
            Frame on the outer fit-content box (not clipped). Ellipsis lives on
            the inner span so overflow:hidden cannot eat the yellow outline.
            Send icon sits immediately after the GA text.
          */}
          <span
            style={{
              display: 'inline-block',
              width: 'fit-content',
              verticalAlign: 'bottom',
              ...(clipAddress ? { maxWidth: '100%' } : { flexShrink: 0 }),
              ...addressStyle,
            }}
          >
            <span
              className={[ttAddrClass(role), addressClassName].filter(Boolean).join(' ')}
              style={{
                display: 'block',
                whiteSpace: 'nowrap',
                ...(clipAddress
                  ? { overflow: 'hidden', textOverflow: 'ellipsis' }
                  : { flexShrink: 0 }),
              }}
            >
              {address}
            </span>
          </span>
          {afterAddress}
        </div>
        <div style={{ flex: 1, minWidth: 0 }} aria-hidden={actions ? undefined : true} />
        {actions}
      </div>
      {renderName && (
        <div className={ttAddrSubtitleClass(role)} title={nameText || undefined}>
          {nameText || (reserveNameLine ? '\u00A0' : emptyNamePlaceholder)}
        </div>
      )}
    </div>
  );
};

interface TtDptStackProps {
  dptKey: string;
  subtitle?: string | null;
  reserveSubtitleLine?: boolean;
  /** Leading content in the key row (colour dot). */
  keyLeading?: React.ReactNode;
  /** Trailing content in the key row (quick-filter). */
  keyTrailing?: React.ReactNode;
  className?: string;
  style?: React.CSSProperties;
}

/**
 * DPT stack: key on top, description (+ unit) below. Shared by TT DPT column and filter leaves.
 */
export const TtDptStack: React.FC<TtDptStackProps> = ({
  dptKey: key,
  subtitle,
  reserveSubtitleLine = false,
  keyLeading,
  keyTrailing,
  className,
  style,
}) => {
  const sub = (subtitle ?? '').trim();
  const title = sub ? `${key}  ${sub}` : key;
  const showSub = reserveSubtitleLine || Boolean(sub);

  return (
    <div className={className} style={{ minWidth: 0, width: '100%', ...style }} title={title}>
      <div style={{
        display: 'flex', alignItems: 'center', gap: '0.35rem', minWidth: 0,
        ...((keyLeading || keyTrailing) ? { minHeight: '1.625rem' } : null),
      }}>
        {keyLeading}
        <span className={ttDptKeyClass()} style={{ height: '1rem', lineHeight: '1rem' }}>{key}</span>
        {keyTrailing}
      </div>
      {showSub && (
        <div className={ttDptSubtitleClass()} title={sub || undefined}>
          {sub || '\u00A0'}
        </div>
      )}
    </div>
  );
};

/** Direction label using TT direction classes (Incoming / Outgoing). */
export const TtDirectionLabel: React.FC<{
  direction: string | null | undefined;
  as?: 'div' | 'span';
  className?: string;
}> = ({ direction, as: Tag = 'div', className }) => {
  const label = direction === 'Outgoing' ? 'Outgoing' : 'Incoming';
  return (
    <Tag className={[ttDirectionClass(direction), className].filter(Boolean).join(' ')}>
      {label}
    </Tag>
  );
};

export { TT };
