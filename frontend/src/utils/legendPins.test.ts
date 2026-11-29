import { afterEach, expect, test, vi } from 'vitest';
import {
  clearLegendPinned,
  isLegendPinned,
  listLegendPinned,
  resetLegendPinsForTests,
  setLegendPinned,
  toggleLegendPinned,
} from './legendPins';

afterEach(() => {
  resetLegendPinsForTests([]);
  vi.unstubAllGlobals();
});

test('toggle and read pinned legend GAs', () => {
  expect(isLegendPinned('1/1/1')).toBe(false);
  expect(toggleLegendPinned('1/1/1')).toBe(true);
  expect(isLegendPinned('1/1/1')).toBe(true);
  expect(listLegendPinned()).toEqual(['1/1/1']);
  expect(toggleLegendPinned('1/1/1')).toBe(false);
  expect(isLegendPinned('1/1/1')).toBe(false);
});

test('pins survive a store reload from prefs', () => {
  setLegendPinned('1/1/2', true);
  setLegendPinned('2/2/2', true);
  // Simulate a fresh module load by reading what was persisted.
  const raw = localStorage.getItem('spectrum-knx.legendPinnedAddresses');
  expect(JSON.parse(raw!)).toEqual(expect.arrayContaining(['1/1/2', '2/2/2']));
  resetLegendPinsForTests(JSON.parse(raw!) as string[]);
  expect(isLegendPinned('1/1/2')).toBe(true);
  expect(isLegendPinned('2/2/2')).toBe(true);
});

test('clearLegendPinned drops only the listed addresses', () => {
  setLegendPinned('1/1/1', true);
  setLegendPinned('2/2/2', true);
  clearLegendPinned(['1/1/1']);
  expect(isLegendPinned('1/1/1')).toBe(false);
  expect(isLegendPinned('2/2/2')).toBe(true);
});
