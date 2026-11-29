import { describe, expect, test } from 'vitest';
import { telegramTimeMs } from './telegramTime';

describe('telegramTimeMs', () => {
  test('the timestamp in unix ms', () => {
    const t = { timestamp: '2026-07-16T10:00:01.250Z' };
    expect(telegramTimeMs(t)).toBe(Date.parse('2026-07-16T10:00:01.250Z'));
    expect(telegramTimeMs(t)).toBe(Date.parse('2026-07-16T10:00:01.250Z'));
  });

  test('NaN for a timestamp that does not parse, also when asked again', () => {
    const t = { timestamp: 'garbage' };
    expect(telegramTimeMs(t)).toBeNaN();
    expect(telegramTimeMs(t)).toBeNaN();
  });

  test('two telegrams of the same instant', () => {
    const a = { timestamp: '2026-07-16T10:00:00.000Z' };
    const b = { timestamp: '2026-07-16T10:00:00.000Z' };
    expect(telegramTimeMs(a)).toBe(telegramTimeMs(b));
  });
});
