import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { TimeBrush } from './TimeBrush';

const minTime = 1784368800000; // 2026-07-18T10:00:00.000Z
const maxTime = 1784372400000; // 2026-07-18T11:00:00.000Z
const initialVal: [number, number] = [minTime + 1000000, maxTime - 1000000];

test('renders TimeBrush, handles middle click and drags to pan', () => {
  const onChangeMock = vi.fn();

  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      telegrams={[]}
    />
  );

  expect(screen.getByText('Pan & Zoom Timeline')).toBeInTheDocument();

  // Find container div that has clientWidth/getBoundingClientRect mocked
  const track = container.querySelector('div[style*="position: relative"]');
  expect(track).toBeTruthy();

  // Mock bounding rect
  track!.getBoundingClientRect = () => ({
    width: 500,
    left: 0,
    right: 500,
    top: 0,
    bottom: 30,
    height: 30,
    x: 0,
    y: 0,
    toJSON: () => {},
  });

  const middle = container.querySelector('div[style*="cursor: grab"]');
  expect(middle).toBeTruthy();

  // Trigger drag start
  fireEvent.mouseDown(middle!, { clientX: 200, button: 0 });

  // Drag to the right
  fireEvent.mouseMove(window, { clientX: 250 });

  // Assert onChange is called with increased range
  expect(onChangeMock).toHaveBeenCalled();
  const nextVal = onChangeMock.mock.calls[0][0];
  expect(nextVal[0]).toBeGreaterThan(initialVal[0]);
  expect(nextVal[1]).toBeGreaterThan(initialVal[1]);

  // Release drag
  fireEvent.mouseUp(window);
});

test('clicking the left handle toggles fixed ↔ follow without moving', () => {
  vi.useFakeTimers();
  const onChangeMock = vi.fn();
  const onToggleLeftFollow = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      onToggleLeftFollow={onToggleLeftFollow}
      telegrams={[]}
    />
  );

  const leftHandle = screen.getByRole('button', { name: /Left edge fixed in time/i });
  fireEvent.mouseDown(leftHandle, { clientX: 10, button: 0 });
  fireEvent.mouseUp(window);
  expect(onToggleLeftFollow).not.toHaveBeenCalled();
  vi.advanceTimersByTime(300);
  expect(onToggleLeftFollow).toHaveBeenCalledTimes(1);
  expect(onChangeMock).not.toHaveBeenCalled();
  vi.useRealTimers();
});

test('double-clicking the left handle snaps to min without toggling', () => {
  vi.useFakeTimers();
  const onChangeMock = vi.fn();
  const onToggleLeftFollow = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      onToggleLeftFollow={onToggleLeftFollow}
      telegrams={[]}
    />
  );

  const leftHandle = screen.getByRole('button', { name: /Left edge/i });
  // Real dblclick: two click cycles then dblclick; toggle is deferred and cancelled.
  fireEvent.mouseDown(leftHandle, { clientX: 10, button: 0 });
  fireEvent.mouseUp(window);
  fireEvent.mouseDown(leftHandle, { clientX: 10, button: 0 });
  fireEvent.mouseUp(window);
  fireEvent.doubleClick(leftHandle);
  vi.advanceTimersByTime(300);
  expect(onChangeMock).toHaveBeenLastCalledWith([minTime, initialVal[1]]);
  expect(onToggleLeftFollow).not.toHaveBeenCalled();
  vi.useRealTimers();
});

test('clicking the FF button jumps to now', () => {
  const onChangeMock = vi.fn();
  const onJumpToNow = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={onChangeMock}
      onJumpToNow={onJumpToNow}
      rightPinned
      showFf
      telegrams={[]}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: /Jump to now/i }));
  expect(onJumpToNow).toHaveBeenCalledTimes(1);
  expect(onChangeMock).not.toHaveBeenCalled();
});

test('FF is hidden while following even when the right handle is pinned', () => {
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={vi.fn()}
      rightPinned
      showFf={false}
      telegrams={[]}
    />
  );

  expect(container.querySelector('svg.lucide-fast-forward')).toBeNull();
});

test('double-clicking the right handle snaps to max (#267)', () => {
  const onChangeMock = vi.fn();

  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      telegrams={[]}
    />
  );

  const rightHandle = container.querySelector('div[style*="ew-resize"]');
  expect(rightHandle).toBeTruthy();

  fireEvent.doubleClick(rightHandle!);
  expect(onChangeMock).toHaveBeenLastCalledWith([initialVal[0], maxTime]);
});

test('compact shows the track only, without the caption row', () => {
  render(
    <TimeBrush minTime={minTime} maxTime={maxTime} value={initialVal} onChange={vi.fn()} telegrams={[]} compact />
  );

  expect(screen.queryByText('Pan & Zoom Timeline')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Left edge/i })).toBeInTheDocument();
});

test('disabled takes no input', () => {
  const onChangeMock = vi.fn();
  const onToggleLeftFollow = vi.fn();

  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={onChangeMock}
      onToggleLeftFollow={onToggleLeftFollow}
      telegrams={[]}
      disabled
    />
  );

  const track = container.querySelector('[aria-disabled="true"]') as HTMLElement;
  expect(track).toHaveAttribute('title', expect.stringContaining('single instant'));
  track.getBoundingClientRect = () =>
    ({ width: 500, left: 0, right: 500, top: 0, bottom: 30, height: 30, x: 0, y: 0, toJSON: () => {} }) as DOMRect;

  const leftHandle = screen.getByRole('button', { name: /Left edge/i });
  const divs = Array.from(track.children).filter(el => el.tagName === 'DIV') as HTMLElement[];
  // face (aria-hidden) · selection hit · left handle · right handle
  const rightHandle = divs[divs.length - 1];
  const selectedWindow = divs.find(
    el => el !== leftHandle && el !== rightHandle && !el.hasAttribute('aria-hidden')
  )!;

  fireEvent.mouseDown(selectedWindow, { clientX: 200, button: 0 });
  fireEvent.mouseMove(window, { clientX: 250 });
  fireEvent.mouseUp(window);
  fireEvent.mouseDown(leftHandle, { clientX: 0, button: 0 });
  fireEvent.mouseMove(window, { clientX: 50 });
  fireEvent.mouseUp(window);
  fireEvent.doubleClick(rightHandle);

  expect(onChangeMock).not.toHaveBeenCalled();
  expect(onToggleLeftFollow).not.toHaveBeenCalled();
});
