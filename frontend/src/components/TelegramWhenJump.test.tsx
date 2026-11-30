import { format } from 'date-fns';
import { render, screen, fireEvent } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { TelegramWhenJump, formatTelegramWhen, telegramEventType, telegramWhenParts } from './TelegramWhenJump';

describe('formatTelegramWhen', () => {
  it('formats ISO timestamps as local yyyy-MM-dd HH:mm:ss', () => {
    const iso = '2026-01-01T10:05:00.000000+00:00';
    expect(formatTelegramWhen(iso)).toBe(format(new Date(iso), 'yyyy-MM-dd HH:mm:ss'));
  });

  it('returns empty for missing values', () => {
    expect(formatTelegramWhen(null)).toBe('');
    expect(formatTelegramWhen(undefined)).toBe('');
    expect(formatTelegramWhen('')).toBe('');
  });
});

describe('telegramWhenParts', () => {
  it('converts UTC ISO clock digits to local time (same as TT TIME column)', () => {
    const iso = '2026-11-25T14:32:49.530000+00:00';
    const parts = telegramWhenParts(iso);
    expect(parts).toEqual({
      date: format(new Date(iso), 'yyyy-MM-dd'),
      time: format(new Date(iso), 'HH:mm:ss'),
    });
    // Must not echo the raw UTC hour from the string when local ≠ UTC.
    const localHour = format(new Date(iso), 'HH');
    const utcHour = '14';
    if (localHour !== utcHour) {
      expect(parts!.time.startsWith(utcHour)).toBe(false);
      expect(parts!.time.startsWith(localHour)).toBe(true);
    }
  });

  it('matches formatTelegramWhen for the same instant', () => {
    const iso = '2026-11-25T14:32:49.530Z';
    const parts = telegramWhenParts(iso)!;
    expect(`${parts.date} ${parts.time}`).toBe(formatTelegramWhen(iso));
  });
});

describe('telegramEventType', () => {
  it('prefers simplified_type as uppercase', () => {
    expect(telegramEventType({ simplified_type: 'Write', telegram_type: 'GroupValueWrite' })).toBe('WRITE');
    expect(telegramEventType({ simplified_type: 'Read', telegram_type: 'GroupValueRead' })).toBe('READ');
    expect(telegramEventType({ simplified_type: 'Response', telegram_type: 'GroupValueResponse' })).toBe('RESPONSE');
  });

  it('falls back to telegram_type without forcing uppercase', () => {
    expect(telegramEventType({ simplified_type: null, telegram_type: 'GroupValueRead' })).toBe('GroupValueRead');
  });
});

describe('TelegramWhenJump', () => {
  it('renders when, then jump, then event type', () => {
    const onJump = vi.fn();
    render(
      <TelegramWhenJump
        timestamp="2026-01-01T10:05:00.000Z"
        eventType="WRITE"
        onJump={onJump}
      />,
    );
    const when = screen.getByLabelText(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/);
    expect(when.querySelector('.tt-time-date-inline')).toBeTruthy();
    expect(when.querySelector('.tt-time-inline')).toBeTruthy();
    expect(when.textContent).not.toContain('T');
    const jump = screen.getByRole('button', { name: 'Go to telegram' });
    const type = screen.getByText('WRITE');
    expect(when.compareDocumentPosition(jump) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(jump.compareDocumentPosition(type) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(jump);
    expect(onJump).toHaveBeenCalledOnce();
  });

  it('omits the jump button when onJump is missing', () => {
    render(<TelegramWhenJump timestamp="2026-01-01T10:05:00.000Z" eventType="READ" />);
    expect(screen.queryByRole('button', { name: 'Go to telegram' })).not.toBeInTheDocument();
    expect(screen.getByText('READ')).toBeInTheDocument();
  });

  it('omits event type when not provided', () => {
    render(<TelegramWhenJump timestamp="2026-01-01T10:05:00.000Z" onJump={() => {}} />);
    expect(screen.getByRole('button', { name: 'Go to telegram' })).toBeInTheDocument();
    expect(screen.queryByText('WRITE')).not.toBeInTheDocument();
  });
});
