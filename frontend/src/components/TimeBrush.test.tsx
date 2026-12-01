import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { TimeBrush } from './TimeBrush';

const minTime = 1784368800000; // 2026-07-18T10:00:00.000Z
const maxTime = 1784372400000; // 2026-07-18T11:00:00.000Z
const initialVal: [number, number] = [minTime + 1000000, maxTime - 1000000];

function mockTrack(container: HTMLElement) {
  const track = container.querySelector('div[style*="position: relative"]');
  expect(track).toBeTruthy();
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
  return track!;
}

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
  mockTrack(container);

  const middle = container.querySelector('div[style*="cursor: grab"]');
  expect(middle).toBeTruthy();

  // Trigger drag start
  fireEvent.mouseDown(middle!, { clientX: 200, button: 0 });

  // Drag to the right — onChange is rAF-coalesced and flushed on mouseup.
  fireEvent.mouseMove(window, { clientX: 250 });
  fireEvent.mouseUp(window);

  expect(onChangeMock).toHaveBeenCalled();
  const nextVal = onChangeMock.mock.calls[0][0];
  expect(nextVal[0]).toBeGreaterThan(initialVal[0]);
  expect(nextVal[1]).toBeGreaterThan(initialVal[1]);
});

test('dragging a span on the track sets the window to that span', () => {
  const onChange = vi.fn();
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={onChange}
      telegrams={[]}
    />,
  );
  mockTrack(container);

  const track = screen.getByLabelText('Drag to set the range');
  // The whole buffer is already selected, so this drag draws a new window.
  expect(container.querySelector('div[style*="cursor: grab"]')).toBeNull();

  fireEvent.mouseDown(track, { clientX: 100, button: 0 });
  fireEvent.mouseMove(window, { clientX: 300 });
  fireEvent.mouseUp(window);

  const range = maxTime - minTime;
  expect(onChange).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith([
    minTime + (100 / 500) * range,
    minTime + (300 / 500) * range,
  ]);
});

test('dragging beside the window replaces it instead of panning', () => {
  const onChange = vi.fn();
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChange}
      telegrams={[]}
    />,
  );
  mockTrack(container);

  fireEvent.mouseDown(screen.getByLabelText('Drag to set the range'), { clientX: 20, button: 0 });
  fireEvent.mouseMove(window, { clientX: 100 });
  fireEvent.mouseUp(window);

  const range = maxTime - minTime;
  expect(onChange).toHaveBeenCalledWith([
    minTime + (20 / 500) * range,
    minTime + (100 / 500) * range,
  ]);
});

test('a click on the track without a drag leaves the window', () => {
  const onChange = vi.fn();
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={onChange}
      telegrams={[]}
    />,
  );
  mockTrack(container);

  const track = screen.getByLabelText('Drag to set the range');
  fireEvent.mouseDown(track, { clientX: 100, button: 0 });
  fireEvent.mouseUp(window);

  expect(onChange).not.toHaveBeenCalled();
});

test('mousedown on the right handle auto-pauses while following', () => {
  const onChangeMock = vi.fn();
  const onLeaveLiveEdge = vi.fn();
  const liveVal: [number, number] = [maxTime - 600_000, maxTime];

  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={liveVal}
      onChange={onChangeMock}
      onLeaveLiveEdge={onLeaveLiveEdge}
      following
      telegrams={[]}
    />
  );
  mockTrack(container);

  fireEvent.mouseDown(screen.getByLabelText(/Right TimeBrush handle/i), { clientX: 500, button: 0 });
  expect(onLeaveLiveEdge).toHaveBeenCalledTimes(1);
  expect(onChangeMock).not.toHaveBeenCalled();

  fireEvent.mouseUp(window);
  // No move → nothing to commit.
  expect(onChangeMock).not.toHaveBeenCalled();
});

test('clicking the left handle does not change the range (drag only)', () => {
  const onChangeMock = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      telegrams={[]}
    />
  );

  const leftHandle = screen.getByLabelText(/Left TimeBrush handle/i);
  fireEvent.mouseDown(leftHandle, { clientX: 10, button: 0 });
  fireEvent.mouseUp(window);
  expect(onChangeMock).not.toHaveBeenCalled();
});

test('double-clicking the left handle snaps to min', () => {
  const onChangeMock = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      telegrams={[]}
    />
  );

  fireEvent.doubleClick(screen.getByLabelText(/Left TimeBrush handle/i));
  expect(onChangeMock).toHaveBeenLastCalledWith([minTime, initialVal[1]]);
});

test('double-click prefers onAnimatedChange over onChange', () => {
  const onChangeMock = vi.fn();
  const onAnimatedChange = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      onAnimatedChange={onAnimatedChange}
      telegrams={[]}
    />
  );

  fireEvent.doubleClick(screen.getByLabelText(/Left TimeBrush handle/i));
  fireEvent.doubleClick(screen.getByLabelText(/Right TimeBrush handle/i));
  expect(onAnimatedChange).toHaveBeenCalledWith([minTime, initialVal[1]]);
  expect(onAnimatedChange).toHaveBeenCalledWith([initialVal[0], maxTime]);
  expect(onChangeMock).not.toHaveBeenCalled();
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
      following={false}
      telegrams={[]}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: /Jump to now/i }));
  expect(onJumpToNow).toHaveBeenCalledTimes(1);
  expect(onJumpToNow).toHaveBeenCalledWith(undefined);
  expect(onChangeMock).not.toHaveBeenCalled();
});

test('FF stays clickable when the brush track is disabled (empty buffer after Clear)', () => {
  const onJumpToNow = vi.fn();
  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={vi.fn()}
      onJumpToNow={onJumpToNow}
      following={false}
      disabled
      telegrams={[]}
    />,
  );
  const ff = screen.getByRole('button', { name: /Jump to now/i });
  expect(ff).not.toBeDisabled();
  fireEvent.click(ff);
  expect(onJumpToNow).toHaveBeenCalledTimes(1);
});

test('Ctrl-click on blue FF requests go-live', () => {
  const onJumpToNow = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      onJumpToNow={onJumpToNow}
      following={false}
      isManualPause
      telegrams={[]}
    />
  );

  fireEvent.click(screen.getByRole('button', { name: /Jump to now/i }), { ctrlKey: true });
  expect(onJumpToNow).toHaveBeenCalledWith({ goLive: true });
});

test('FF is hidden while live', () => {
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={vi.fn()}
      following
      rightPinned
      telegrams={[]}
    />
  );

  expect(container.querySelector('svg.lucide-fast-forward')).toBeNull();
  expect(screen.queryByRole('button', { name: /Jump to now/i })).toBeNull();
});

test('FF is blue in manual pause and green in auto-pause', () => {
  const { rerender } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      following={false}
      isManualPause
      telegrams={[]}
    />,
  );
  let ff = screen.getByRole('button', { name: /Jump to now/i });
  expect(ff.style.color).toBe('var(--accent-primary)');
  expect(ff.querySelector('svg.lucide-fast-forward')).toBeTruthy();

  rerender(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      following={false}
      isManualPause={false}
      telegrams={[]}
    />,
  );
  ff = screen.getByRole('button', { name: /Jump to now/i });
  expect(ff.style.color).toBe('var(--success-signal)');
});

test('rewind sits left of the pause button and animates to the start', () => {
  const onChange = vi.fn();
  const onAnimatedChange = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChange}
      onAnimatedChange={onAnimatedChange}
      telegrams={[]}
    />,
  );

  const rewind = screen.getByRole('button', { name: 'Rewind to start' });
  const pause = screen.getByRole('button', { name: /Left edge fixed in time/i });
  const glyph = rewind.querySelector('svg.lucide-rewind');
  expect(glyph).toBeTruthy();
  expect(rewind.style.color).toBe('var(--text-dim)');
  expect(glyph).toHaveAttribute('fill', 'none');
  expect(rewind.style.right).toBe('calc(100% + 14px)');
  expect(pause.style.right).toBe('100%');

  fireEvent.click(rewind);
  expect(onAnimatedChange).toHaveBeenCalledWith([minTime, initialVal[1]]);
  expect(onChange).not.toHaveBeenCalled();
});

test('rewind is hidden when the left handle is at the start', () => {
  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={vi.fn()}
      telegrams={[]}
    />,
  );

  expect(screen.queryByRole('button', { name: 'Rewind to start' })).toBeNull();
  expect(screen.getByRole('button', { name: /Left edge fixed in time/i })).toBeInTheDocument();
});

test('double-clicking a handle goes live unless the pause is manual', () => {
  const onGoLive = vi.fn();
  const onChange = vi.fn();
  const props = {
    minTime,
    maxTime,
    value: initialVal,
    onChange,
    onGoLive,
    telegrams: [] as [],
  };
  const { rerender } = render(<TimeBrush {...props} />);

  fireEvent.doubleClick(screen.getByLabelText(/Right TimeBrush handle/i));
  fireEvent.doubleClick(screen.getByLabelText(/Left TimeBrush handle/i));
  expect(onGoLive).toHaveBeenCalledTimes(2);
  expect(onChange).toHaveBeenCalledWith([initialVal[0], maxTime]);
  expect(onChange).toHaveBeenCalledWith([minTime, initialVal[1]]);

  onGoLive.mockClear();
  rerender(<TimeBrush {...props} isManualPause />);
  fireEvent.doubleClick(screen.getByLabelText(/Right TimeBrush handle/i));
  expect(onGoLive).not.toHaveBeenCalled();
});

test('releasing a right-handle drag on the green FF goes live', () => {
  const onGoLive = vi.fn();
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      onGoLive={onGoLive}
      following={false}
      telegrams={[]}
    />,
  );
  mockTrack(container);

  fireEvent.mouseDown(screen.getByLabelText(/Right TimeBrush handle/i), { clientX: 200, button: 0 });
  fireEvent.mouseMove(window, { clientX: 260 });
  fireEvent.mouseUp(screen.getByRole('button', { name: /Jump to now/i }));
  expect(onGoLive).toHaveBeenCalledTimes(1);
});

test('releasing a right-handle drag on the blue FF goes live only with Ctrl', () => {
  const onGoLive = vi.fn();
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      onGoLive={onGoLive}
      following={false}
      isManualPause
      telegrams={[]}
    />,
  );
  mockTrack(container);
  const handle = screen.getByLabelText(/Right TimeBrush handle/i);
  const ff = screen.getByRole('button', { name: /Jump to now/i });

  fireEvent.mouseDown(handle, { clientX: 200, button: 0 });
  fireEvent.mouseMove(window, { clientX: 260 });
  fireEvent.mouseUp(ff);
  expect(onGoLive).not.toHaveBeenCalled();

  fireEvent.mouseDown(handle, { clientX: 200, button: 0 });
  fireEvent.mouseMove(window, { clientX: 260 });
  fireEvent.mouseUp(ff, { ctrlKey: true });
  expect(onGoLive).toHaveBeenCalledWith({ goLive: true });
});

test('double-clicking the right handle snaps to max (#267)', () => {
  const onChangeMock = vi.fn();

  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={onChangeMock}
      telegrams={[]}
    />
  );

  fireEvent.doubleClick(screen.getByLabelText(/Right TimeBrush handle/i));
  expect(onChangeMock).toHaveBeenLastCalledWith([initialVal[0], maxTime]);
});

test('compact shows the track only, without the caption row', () => {
  render(
    <TimeBrush minTime={minTime} maxTime={maxTime} value={initialVal} onChange={vi.fn()} telegrams={[]} compact />
  );

  expect(screen.queryByText('Pan & Zoom Timeline')).not.toBeInTheDocument();
  expect(screen.getByLabelText(/Left TimeBrush handle/i)).toBeInTheDocument();
});

test('disabled takes no input', () => {
  const onChangeMock = vi.fn();

  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={onChangeMock}
      telegrams={[]}
      disabled
    />
  );

  const track = container.querySelector('[aria-disabled="true"]') as HTMLElement;
  expect(track).toHaveAttribute('title', expect.stringContaining('single instant'));
  track.getBoundingClientRect = () =>
    ({ width: 500, left: 0, right: 500, top: 0, bottom: 30, height: 30, x: 0, y: 0, toJSON: () => {} }) as DOMRect;

  const leftHandle = screen.getByLabelText(/Left TimeBrush handle/i);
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
});

test('handles stay plain bars; mode toggle sits left of the left handle', () => {
  const { container } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      telegrams={[]}
    />,
  );
  // Mode toggle (fixed) shows accent Pause; handles themselves have no lucide glyphs.
  const modeBtn = screen.getByRole('button', { name: /Left edge fixed in time/i });
  expect(modeBtn.querySelector('svg.lucide-pause')).toBeTruthy();
  expect(modeBtn.style.color).toBe('var(--accent-primary)');
  const leftHandle = screen.getByLabelText(/Left TimeBrush handle/i);
  expect(leftHandle.querySelector('svg')).toBeNull();
  expect(screen.getByLabelText(/Right TimeBrush handle/i).querySelector('svg')).toBeNull();
  expect(container.querySelector('svg.lucide-play')).toBeNull();
});

test('left-edge mode icon: blue pause when fixed, grey pause when following now', () => {
  const { rerender } = render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      telegrams={[]}
    />,
  );
  const fixed = screen.getByRole('button', { name: /Left edge fixed in time/i });
  expect(fixed.style.color).toBe('var(--accent-primary)');
  expect(fixed.querySelector('svg.lucide-pause')).toBeTruthy();

  rerender(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      telegrams={[]}
      leftFollow
      following
    />,
  );
  const follow = screen.getByRole('button', { name: /Left edge following now/i });
  expect(follow.style.color).toBe('var(--text-dim)');
  expect(follow.querySelector('svg.lucide-pause')).toBeTruthy();
});

test('left-edge mode icon stays clickable when the brush track is disabled', () => {
  const onToggle = vi.fn();
  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={[minTime, maxTime]}
      onChange={vi.fn()}
      onToggleLeftFollow={onToggle}
      disabled
      telegrams={[]}
    />,
  );
  const mode = screen.getByRole('button', { name: /Left edge fixed in time/i });
  expect(mode).not.toBeDisabled();
  fireEvent.click(mode);
  expect(onToggle).toHaveBeenCalledTimes(1);
});

test('clicking the left-edge mode icon toggles fixed ↔ follow-now', () => {
  const onToggle = vi.fn();
  render(
    <TimeBrush
      minTime={minTime}
      maxTime={maxTime}
      value={initialVal}
      onChange={vi.fn()}
      onToggleLeftFollow={onToggle}
      telegrams={[]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Left edge fixed in time/i }));
  expect(onToggle).toHaveBeenCalledTimes(1);
});

test('brush chrome stays auto-pause grey in live and paused modes', () => {
  const renderChrome = (props: Partial<React.ComponentProps<typeof TimeBrush>> = {}) => {
    const { container } = render(
      <TimeBrush
        minTime={minTime}
        maxTime={maxTime}
        value={initialVal}
        onChange={vi.fn()}
        telegrams={[]}
        {...props}
      />,
    );
    return container.querySelector('[data-timebrush-chrome]') as HTMLElement;
  };

  expect(renderChrome({}).style.color).toBe('var(--text-dim)');
  expect(renderChrome({ isManualPause: true }).style.color).toBe('var(--text-dim)');
  expect(renderChrome({ showFf: true }).style.color).toBe('var(--text-dim)');
});
