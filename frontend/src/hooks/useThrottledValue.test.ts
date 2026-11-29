import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useThrottledValue } from './useThrottledValue';

describe('useThrottledValue', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  const setup = (initial: number) =>
    renderHook(({ value }) => useThrottledValue(value, 250), { initialProps: { value: initial } });

  it('returns the first value at once', () => {
    const { result } = setup(1);
    expect(result.current).toBe(1);
  });

  it('holds changes that follow within the interval and ends on the newest', () => {
    const { result, rerender } = setup(1);

    rerender({ value: 2 });
    rerender({ value: 3 });
    rerender({ value: 4 });
    expect(result.current).toBe(1);

    act(() => {
      vi.advanceTimersByTime(249);
    });
    expect(result.current).toBe(1);
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(result.current).toBe(4);
  });

  it('passes a change after a quiet interval straight through', () => {
    const { result, rerender } = setup(1);
    act(() => {
      vi.advanceTimersByTime(1000);
    });

    rerender({ value: 2 });
    expect(result.current).toBe(2);
  });

  it('delivers once per interval under a steady stream of changes', () => {
    const seen: number[] = [];
    const { rerender } = renderHook(({ value }) => {
      const shown = useThrottledValue(value, 250);
      if (seen[seen.length - 1] !== shown) seen.push(shown);
      return shown;
    }, { initialProps: { value: 0 } });

    // A new value every 50 ms for one second.
    for (let value = 1; value <= 20; value++) {
      act(() => {
        vi.advanceTimersByTime(50);
      });
      rerender({ value });
    }
    act(() => {
      vi.advanceTimersByTime(250);
    });

    expect(seen[seen.length - 1]).toBe(20);
    // Start value plus about four deliveries a second, not twenty.
    expect(seen.length).toBeLessThanOrEqual(7);
  });

  it('returns the current value in the render that changes the reset key', () => {
    const { result, rerender } = renderHook(
      ({ value, key }) => useThrottledValue(value, 250, key),
      { initialProps: { value: 1, key: false } },
    );
    rerender({ value: 2, key: false });
    rerender({ value: 3, key: false });
    expect(result.current).toBe(1);

    // Held changes are pending, and the interval is not over.
    rerender({ value: 4, key: true });
    expect(result.current).toBe(4);
    expect(vi.getTimerCount()).toBe(0);

    // The throttle goes on from there.
    rerender({ value: 5, key: true });
    expect(result.current).toBe(4);
    act(() => {
      vi.advanceTimersByTime(250);
    });
    expect(result.current).toBe(5);
  });

  it('delivers nothing after unmount', () => {
    const { result, rerender, unmount } = setup(1);
    rerender({ value: 2 });
    unmount();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(result.current).toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });
});
