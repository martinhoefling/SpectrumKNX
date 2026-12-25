import { act, renderHook } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { subscribeClearHoverOnBlur, useClearHoverOnBlur } from './clearHoverOnBlur';

test('window blur clears subscribed hover', () => {
  const clear = vi.fn();
  const stop = subscribeClearHoverOnBlur(clear);
  window.dispatchEvent(new Event('blur'));
  expect(clear).toHaveBeenCalledTimes(1);
  stop();
  window.dispatchEvent(new Event('blur'));
  expect(clear).toHaveBeenCalledTimes(1);
});

test('pointer leaving the document clears hover', () => {
  const clear = vi.fn();
  const stop = subscribeClearHoverOnBlur(clear);
  window.dispatchEvent(new PointerEvent('pointerout', { relatedTarget: null }));
  expect(clear).toHaveBeenCalledTimes(1);
  stop();
});

test('useClearHoverOnBlur follows the latest clear callback', () => {
  const first = vi.fn();
  const second = vi.fn();
  const { rerender, unmount } = renderHook(
    ({ clear }) => useClearHoverOnBlur(clear),
    { initialProps: { clear: first } },
  );
  rerender({ clear: second });
  act(() => { window.dispatchEvent(new Event('blur')); });
  expect(first).not.toHaveBeenCalled();
  expect(second).toHaveBeenCalledTimes(1);
  unmount();
});
