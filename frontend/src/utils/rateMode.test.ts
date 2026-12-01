import { expect, test } from 'vitest';

import { formatDeltaFacet, formatRate, liveDeltaText, liveDeltaWakeMs, nextRateMode, rateDisplayValue, rateWindowMs } from './rateMode';

test('rate unit walks seconds, minutes, hours, then the Δt facet', () => {
  expect(nextRateMode('s')).toBe('m');
  expect(nextRateMode('m')).toBe('h');
  expect(nextRateMode('h')).toBe('dt');
  expect(nextRateMode('dt')).toBe('s');
  expect(formatDeltaFacet(842.4)).toBe('Δ 00:00.842');
  expect(formatDeltaFacet(59996)).toBe('Δ 00:59.996');
  expect(formatDeltaFacet(-3)).toBe('Δ 00:00.000');
});

test('live rate keeps the gap for 5 s, then counts whole seconds', () => {
  const at = 1_000_000;
  expect(liveDeltaText(336, at, at + 1_000)).toBe('Δ 00:00.336');
  expect(liveDeltaText(336, at, at + 5_000)).toBe('Δ 00:00.336');
  expect(liveDeltaText(336, at, at + 5_001)).toBe('Δ 00:05');
  expect(liveDeltaText(336, at, at + 6_500)).toBe('Δ 00:06');
  expect(liveDeltaText(null, null, at)).toBe('—');
  expect(liveDeltaWakeMs(at, at + 1_000)).toBe(4_001);
  expect(liveDeltaWakeMs(at, at + 6_200)).toBe(800);
});

test('seconds are an average over 5 s; minute and hour are the window count', () => {
  expect(rateWindowMs('s')).toBe(5_000);
  expect(rateWindowMs('m')).toBe(60_000);
  expect(rateWindowMs('h')).toBe(3_600_000);
  expect(rateDisplayValue(10, 's')).toBe(2);
  expect(formatRate(10, 's')).toBe('Ø 2.0/s');
  expect(formatRate(257, 'm')).toBe('Ø 257.0/m');
  expect(formatRate(142, 'h')).toBe('Ø 142.0/h');
});
