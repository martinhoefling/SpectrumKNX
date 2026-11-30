import { describe, expect, test } from 'vitest';
import type { Telegram } from '../hooks/useWebSocket';
import { anchorKey } from './anchorKey';

const telegram = (o: Partial<Telegram> = {}): Telegram => ({
  timestamp: '2026-07-16T10:00:00.000Z',
  source_address: '1.1.1',
  target_address: '1/1/1',
  telegram_type: 'GroupValueWrite',
  dpt: null, dpt_main: null, dpt_sub: null, dpt_name: null,
  value_numeric: null, value_json: null, raw_data: null,
  ...o,
});

describe('anchorKey', () => {
  test('time, source, target and raw payload make the key', () => {
    expect(anchorKey(telegram({ raw_hex: '0x01' }))).toBe('2026-07-16T10:00:00.000Z-1.1.1-1/1/1-0x01');
    expect(anchorKey(telegram())).toBe('2026-07-16T10:00:00.000Z-1.1.1-1/1/1-');
  });

  test('the same telegram received as two objects has one key', () => {
    expect(anchorKey(telegram({ raw_hex: '0x01' }))).toBe(anchorKey(telegram({ raw_hex: '0x01' })));
  });

  test('asked again, a telegram gives the same key', () => {
    const t = telegram({ raw_hex: '0x01' });
    expect(anchorKey(t)).toBe(anchorKey(t));
  });

  test('a copy that differs in one part has its own key', () => {
    const t = telegram({ raw_hex: '0x01' });
    const key = anchorKey(t);
    for (const other of [
      { ...t, timestamp: '2026-07-16T10:00:01.000Z' },
      { ...t, source_address: '1.1.2' },
      { ...t, target_address: '1/1/2' },
      { ...t, raw_hex: '0x00' },
    ]) {
      expect(anchorKey(other)).not.toBe(key);
    }
    expect(anchorKey(t)).toBe(key);
  });
});
