import { expect, test } from 'vitest';
import { focusPowerAfterCount } from './focusPower';

test('an empty address list turns focus power off', () => {
  expect(focusPowerAfterCount(3, 0)).toBe(false);
  expect(focusPowerAfterCount(0, 0)).toBe(false);
});

test('the first address turns focus power on', () => {
  expect(focusPowerAfterCount(0, 1)).toBe(true);
  expect(focusPowerAfterCount(0, 4)).toBe(true);
});

test('adding or removing while some addresses remain leaves the switch', () => {
  expect(focusPowerAfterCount(1, 2)).toBeNull();
  expect(focusPowerAfterCount(4, 1)).toBeNull();
});
