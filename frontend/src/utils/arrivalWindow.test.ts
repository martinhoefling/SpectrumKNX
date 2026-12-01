import { describe, expect, test } from 'vitest';
import { countArrivalsSince, createArrivalWindow, lastArrival, pushArrival } from './arrivalWindow';

describe('arrivalWindow', () => {
  test('counts only arrivals inside the window and forgets the hour before', () => {
    const window = createArrivalWindow();
    pushArrival(window, 0);
    pushArrival(window, 1_000);
    pushArrival(window, 3_600_001);
    expect(countArrivalsSince(window, 0)).toBe(2);
    expect(countArrivalsSince(window, 3_600_001 - 5_000)).toBe(1);
    expect(lastArrival(window)).toEqual({ at: 3_600_001, gap: 3_599_001 });
  });

  test('the gap is null until a second arrival', () => {
    const window = createArrivalWindow();
    expect(pushArrival(window, 10)).toBeNull();
    expect(pushArrival(window, 25)).toBe(10);
    expect(lastArrival(window)).toEqual({ at: 25, gap: 15 });
  });
});
