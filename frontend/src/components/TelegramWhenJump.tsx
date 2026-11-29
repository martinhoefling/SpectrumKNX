import type { CSSProperties, ReactNode } from 'react';
import { format } from 'date-fns';
import { Clock } from 'lucide-react';

import type { Telegram } from '../hooks/useWebSocket';
import type { ReadOutcome } from '../utils/groupValueEvents';
import { TT } from '../utils/telegramCellStyles';
import { EventTypeLabel } from './EventTypeLabel';

/** Shared event timestamp shape used by send panel, popover, and building views.
 *  Always local wall-clock (same as the telegram TIME column / date-fns `format`). */
// eslint-disable-next-line react-refresh/only-export-components -- shared timestamp helper
export function formatTelegramWhen(timestamp: string | Date | undefined | null): string {
  if (timestamp == null || timestamp === '') return '';
  const d = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(d.getTime())) return '';
  return format(d, 'yyyy-MM-dd HH:mm:ss');
}

/** Date / time parts for one-line display (no "T"; TT time-column styles).
 *  Absolute ISO instants (`Z` / offsets) are converted to local time — never
 *  show the raw UTC clock digits from the string. */
// eslint-disable-next-line react-refresh/only-export-components -- shared timestamp helper
export function telegramWhenParts(
  timestamp: string | number | Date | undefined | null,
  withSeconds = true,
): { date: string; time: string } | null {
  if (timestamp == null || timestamp === '') return null;
  const d = timestamp instanceof Date ? timestamp : new Date(timestamp);
  if (Number.isNaN(d.getTime())) return null;
  return {
    date: format(d, 'yyyy-MM-dd'),
    time: format(d, withSeconds ? 'HH:mm:ss' : 'HH:mm'),
  };
}

export type DatetimeDisplayMode = 'datetime' | 'date' | 'time';

/** Accessible label for a stored field/API datetime value (no "T"). */
// eslint-disable-next-line react-refresh/only-export-components -- shared timestamp helper
export function formatDatetimeDisplayLabel(
  value: string,
  mode: DatetimeDisplayMode = 'datetime',
  withSeconds = true,
): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (mode === 'date' || mode === 'time') return trimmed;
  const parts = telegramWhenParts(trimmed, withSeconds);
  return parts ? `${parts.date} ${parts.time}` : trimmed.replace('T', ' ');
}

/** Prefer simplified_type (READ / WRITE / RESPONSE); fall back to telegram_type. */
// eslint-disable-next-line react-refresh/only-export-components -- shared telegram helper
export function telegramEventType(telegram: Pick<Telegram, 'simplified_type' | 'telegram_type'> | null | undefined): string {
  if (!telegram) return '';
  const raw = (telegram.simplified_type ?? telegram.telegram_type ?? '').trim();
  if (raw === 'Write' || raw === 'Read' || raw === 'Response') return raw.toUpperCase();
  return raw;
}

/** One-line date + time using TT time-column styles (dim date, emphatic time). */
export function DateTimeInline({
  timestamp,
  withSeconds = true,
  className,
  style,
  'aria-hidden': ariaHidden,
}: {
  /** ISO string, `Date`, or epoch milliseconds (chart times). */
  timestamp: string | number | Date | null | undefined;
  withSeconds?: boolean;
  className?: string;
  style?: CSSProperties;
  'aria-hidden'?: boolean | 'true' | 'false';
}): ReactNode {
  const parts = telegramWhenParts(timestamp, withSeconds);
  if (!parts) return null;
  const label = `${parts.date} ${parts.time}`;
  return (
    <span
      className={className}
      data-telegram-when={label}
      aria-label={ariaHidden ? undefined : label}
      aria-hidden={ariaHidden}
      style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', ...style }}
    >
      <span className={TT.timeDateInline}>{parts.date}</span>
      {' '}
      <span className={TT.timeInline}>{parts.time}</span>
    </span>
  );
}

/**
 * Styled display for any stored date / time / datetime field value
 * (recents, readouts, etc.). Datetime never shows a "T".
 */
export function DatetimeValueDisplay({
  value,
  mode = 'datetime',
  withSeconds = true,
  className,
  style,
}: {
  value: string;
  mode?: DatetimeDisplayMode;
  withSeconds?: boolean;
  className?: string;
  style?: CSSProperties;
}): ReactNode {
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (mode === 'date') {
    return (
      <span
        className={className}
        data-telegram-when={trimmed}
        style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', ...style }}
      >
        <span className={TT.timeDateInline}>{trimmed}</span>
      </span>
    );
  }
  if (mode === 'time') {
    return (
      <span
        className={className}
        data-telegram-when={trimmed}
        style={{ whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', ...style }}
      >
        <span className={TT.timeInline}>{trimmed}</span>
      </span>
    );
  }
  return (
    <DateTimeInline
      timestamp={trimmed}
      withSeconds={withSeconds}
      className={className}
      style={style}
    />
  );
}

interface Props {
  /** ISO timestamp or Date of the bus event. */
  timestamp?: string | Date | null;
  /** Optional event kind shown after the jump (READ / WRITE / RESPONSE). */
  eventType?: string | null;
  /** When the kind is a Read, color the suffix green once a later Response has answered it. */
  readAnswered?: boolean;
  /** Classified Read outcome for −/+1/+x suffix. */
  readOutcome?: ReadOutcome | null;
  /** When set, render the jump button immediately right of the timestamp. */
  onJump?: () => void;
  /** aria-label / title for the jump button. */
  jumpLabel?: string;
  /** Reserve the usual row height with no content (empty send-panel cells). */
  empty?: boolean;
  /** Keep a jump-sized spacer when `onJump` is absent (column alignment). */
  reserveJump?: boolean;
  className?: string;
  style?: CSSProperties;
}

/**
 * Compact event chrome: Date/Time, optional Jump immediately to its right,
 * then optional event type. Jump never sits between other content and the time.
 */
export function TelegramWhenJump({
  timestamp,
  eventType,
  readAnswered = false,
  readOutcome = null,
  onJump,
  jumpLabel = 'Go to telegram',
  empty = false,
  reserveJump = false,
  className,
  style,
}: Props) {
  if (empty) {
    return <span aria-hidden className={className} style={{ display: 'inline-block', height: 18, ...style }} />;
  }

  const when = formatTelegramWhen(timestamp);
  const typeLabel = (eventType ?? '').trim();
  if (!when && !typeLabel && !onJump && !reserveJump) {
    return <span aria-hidden className={className} style={{ display: 'inline-block', height: 18, ...style }} />;
  }

  const jump = onJump ? (
    <button
      type="button"
      className="quick-filter-bar-toggle"
      title={jumpLabel}
      aria-label={jumpLabel}
      onClick={e => {
        e.stopPropagation();
        onJump();
      }}
      style={{ flexShrink: 0, margin: 0 }}
    >
      <Clock size={13} />
    </button>
  ) : reserveJump ? (
    <span aria-hidden style={{ display: 'inline-block', width: 18, height: 18, flexShrink: 0 }} />
  ) : null;

  return (
    <span
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: '0.35rem',
        minWidth: 0,
        fontSize: '0.72rem',
        color: 'var(--text-dim)',
        whiteSpace: 'nowrap',
        ...style,
      }}
    >
      {when ? (
        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem', flexShrink: 0 }}>
          <DateTimeInline timestamp={timestamp} />
          {jump}
        </span>
      ) : (
        jump
      )}
      {typeLabel ? (
        <EventTypeLabel
          kind={typeLabel}
          answered={readAnswered}
          outcome={readOutcome}
          style={{ flexShrink: 0 }}
        />
      ) : null}
    </span>
  );
}
