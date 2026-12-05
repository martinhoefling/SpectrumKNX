import { expect, test, vi } from 'vitest';
import { scheduleOnNextFrame } from './scheduleOnNextFrame';

test('scheduleOnNextFrame runs coalesced jobs once per frame', async () => {
  const a = vi.fn();
  const b = vi.fn();
  scheduleOnNextFrame(a);
  scheduleOnNextFrame(b);
  expect(a).not.toHaveBeenCalled();
  await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
  expect(a).toHaveBeenCalledTimes(1);
  expect(b).toHaveBeenCalledTimes(1);
});