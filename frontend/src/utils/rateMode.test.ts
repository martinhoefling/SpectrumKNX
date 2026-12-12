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

test('live rate keeps the gap for 5 s, then elapsed mm:ss.mmm once a second', () => {
  const at = 1_000_000;
  expect(liveDeltaText(336, at, at + 1_000)).toBe('Δ 00:00.336');
  expect(liveDeltaText(336, at, at + 5_000)).toBe('Δ 00:00.336');
  expect(liveDeltaText(336, at, at + 5_001)).toBe('Δ 00:05.000');
  expect(liveDeltaText(336, at, at + 6_500)).toBe('Δ 00:06.000');
  expect(liveDeltaText(null, null, at)).toBe('—');
  // No prior gap (first event / history error): elapsed from that moment.
  expect(liveDeltaText(null, at, at + 500)).toBe('Δ 00:00.000');
  expect(liveDeltaText(null, at, at + 6_500)).toBe('Δ 00:06.000');
  expect(liveDeltaWakeMs(at, at + 1_000, 336)).toBe(4_001);
  expect(liveDeltaWakeMs(at, at + 6_200, 336)).toBe(800);
  expect(liveDeltaWakeMs(at, at + 500, null)).toBe(500);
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
