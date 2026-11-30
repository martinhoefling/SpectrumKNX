import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { FRAME_BATCH_MAX_DELAY_MS, useFrameBatcher } from './useFrameBatcher';

describe('useFrameBatcher', () => {
  let frames: Map<number, FrameRequestCallback>;
  let nextFrameId: number;

  /** Runs the animation frames requested so far. */
  const runFrame = () => {
    const due = [...frames.values()];
    frames.clear();
    act(() => {
      for (const cb of due) cb(performance.now());
    });
  };

  beforeEach(() => {
    vi.useFakeTimers();
    frames = new Map();
    nextFrameId = 1;
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = nextFrameId++;
      frames.set(id, cb);
      return id;
    });
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      frames.delete(id);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('hands over everything pushed before the frame at once, in arrival order', () => {
    const onFlush = vi.fn();
    const { result } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    result.current.push(2);
    result.current.push(3);
    expect(onFlush).not.toHaveBeenCalled();

    runFrame();
    expect(onFlush).toHaveBeenCalledTimes(1);
    expect(onFlush).toHaveBeenCalledWith([1, 2, 3]);
  });

  it('starts a new batch after each frame', () => {
    const onFlush = vi.fn();
    const { result } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    runFrame();
    result.current.push(2);
    result.current.push(3);
    runFrame();

    expect(onFlush.mock.calls).toEqual([[[1]], [[2, 3]]]);
  });

  it('does not call back for a frame with nothing queued', () => {
    const onFlush = vi.fn();
    const { result } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    act(() => result.current.flush());
    expect(onFlush).toHaveBeenCalledTimes(1);

    // The frame and the timer of that batch were cancelled with it.
    runFrame();
    act(() => {
      vi.advanceTimersByTime(FRAME_BATCH_MAX_DELAY_MS * 2);
    });
    expect(onFlush).toHaveBeenCalledTimes(1);
  });

  it('hands over after the maximum delay when no frame comes (hidden tab)', () => {
    const onFlush = vi.fn();
    const { result } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    result.current.push(2);
    act(() => {
      vi.advanceTimersByTime(FRAME_BATCH_MAX_DELAY_MS - 1);
    });
    expect(onFlush).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onFlush).toHaveBeenCalledWith([1, 2]);

    // The frame that was still requested finds nothing left.
    runFrame();
    expect(onFlush).toHaveBeenCalledTimes(1);
  });

  it('flush hands over in the caller\'s own turn', () => {
    const onFlush = vi.fn();
    const { result } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    result.current.push(2);
    act(() => result.current.flush());
    expect(onFlush).toHaveBeenCalledWith([1, 2]);

    act(() => result.current.flush());
    expect(onFlush).toHaveBeenCalledTimes(1);
  });

  it('calls the newest callback, not the one of the render that pushed', () => {
    const first = vi.fn();
    const second = vi.fn();
    const { result, rerender } = renderHook(({ cb }) => useFrameBatcher<number>(cb), {
      initialProps: { cb: first },
    });
    const batcher = result.current;

    batcher.push(1);
    rerender({ cb: second });
    expect(result.current).toBe(batcher);

    runFrame();
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledWith([1]);
  });

  it('hands over what is still queued when the owner unmounts', () => {
    const onFlush = vi.fn();
    const { result, unmount } = renderHook(() => useFrameBatcher<number>(onFlush));

    result.current.push(1);
    unmount();
    expect(onFlush).toHaveBeenCalledWith([1]);

    runFrame();
    expect(onFlush).toHaveBeenCalledTimes(1);
  });
});
