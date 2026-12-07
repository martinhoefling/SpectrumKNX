import { act, fireEvent, render, screen } from '@testing-library/react';
import { format } from 'date-fns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Visualizer } from './Visualizer';
import { useChartData } from '../hooks/useChartData';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from '../utils/anchorKey';
import { writeViewPref } from '../utils/visuViewScope';
import { clearVizChartScroll, readVizChartScroll } from '../utils/vizChartScroll';

const MIN = 1_700_000_000_000;
const HOUR = 3_600_000;

const bucket = {
  unit: '°C',
  isBinary: false,
  isEvents: false, isScenes: false,
  timestamps: [MIN, MIN + HOUR],
  series: [
    {
      address: '1/1/1',
      name: 'Temp',
      data: [21, 22],
      real: [true, true],
      keys: ['a', 'b'],
      views: [
        { value_numeric: 21, value_formatted: '21' },
        { value_numeric: 22, value_formatted: '22' },
      ],
    },
    {
      address: '1/1/2',
      name: 'Setpoint',
      data: [20, 20],
      real: [true, false],
      keys: ['c', null],
      views: [
        { value_numeric: 20, value_formatted: '20' },
        { value_numeric: 20, value_formatted: '20' },
      ],
    },
  ],
};

vi.mock('../hooks/useChartData', () => ({ useChartData: vi.fn() }));

const markHit = { key: '' };

interface ChartProps {
  maxTime: number;
  showCurrentValueBand?: boolean;
  onTimeClick?: (ms: number) => void;
  onMarkedDotClick?: (dot: { key: string; address: string; timeMs: number }) => void;
  onResumeLive?: () => void;
}

// Stands in for a chart: exposes what the Visualizer passes down, and its
// root carries the same marker a real chart's does.
vi.mock('./MixedChart', () => ({
  MixedChart: ({ bucket, maxTime, showCurrentValueBand, onTimeClick, onMarkedDotClick, onResumeLive }: ChartProps & {
    bucket?: { series: { address: string }[] };
  }) => (
    <div
      data-chart-root
      data-testid="chart"
      data-max={maxTime}
      data-band={String(!!showCurrentValueBand)}
      data-series={bucket?.series.map(s => s.address).join(',') ?? ''}
    >
      <span data-testid="dot" onMouseUp={() => onTimeClick?.(MIN + 1000)} />
      <button type="button" onClick={() => onMarkedDotClick?.({ key: markHit.key, address: '1/1/1', timeMs: MIN })}>mark dot</button>
      <button type="button" onClick={() => onResumeLive?.()}>dblclick chart</button>
      <button type="button">legend</button>
    </div>
  ),
}));
vi.mock('./TimelineChart', () => ({ TimelineChart: () => <div data-chart-root data-testid="chart" /> }));
vi.mock('./EventDotsChart', () => ({ EventDotsChart: () => <div data-chart-root data-testid="chart" /> }));
vi.mock('./TimeBrush', () => ({
  TimeBrush: ({ disabled, minTime, maxTime, value, onChange, onAnimatedChange, leftFollow, onToggleLeftFollow, following, onJumpToNow, showFf }: {
    disabled?: boolean; minTime: number; maxTime: number; value: [number, number] | null;
    onChange: (value: [number, number]) => void;
    onAnimatedChange?: (value: [number, number]) => void;
    leftFollow?: boolean; onToggleLeftFollow?: () => void; following?: boolean;
    onJumpToNow?: (opts?: { goLive?: boolean }) => void;
    showFf?: boolean;
  }) => (
    <div
      data-testid="ruler"
      data-disabled={String(!!disabled)}
      data-min={String(minTime)}
      data-max={String(maxTime)}
      data-value-min={value ? String(value[0]) : ''}
      data-value-max={value ? String(value[1]) : ''}
      data-left-follow={String(!!leftFollow)}
      data-following={String(!!following)}
      data-show-ff={String(!!showFf)}
    >
      <button type="button" onClick={() => onChange([(minTime + maxTime) / 2, maxTime])}>zoom to newest half</button>
      <button type="button" onClick={() => onChange([minTime, (minTime + maxTime) / 2])}>move right handle left</button>
      <button type="button" onClick={() => (onAnimatedChange ?? onChange)([minTime, value?.[1] ?? maxTime])}>dblclick left handle</button>
      <button type="button" onClick={() => (onAnimatedChange ?? onChange)([value?.[0] ?? minTime, maxTime])}>dblclick right handle</button>
      {/* Always available — including when the track is disabled after Clear. */}
      <button type="button" onClick={() => onToggleLeftFollow?.()}>toggle left follow</button>
      {showFf ? (
        <>
          <button type="button" onClick={() => onJumpToNow?.()}>jump to now</button>
          <button type="button" onClick={() => onJumpToNow?.({ goLive: true })}>jump to now go live</button>
        </>
      ) : null}
    </div>
  ),
}));

/** Pause-backlog row newer than the default buffer end — unlocks the FF button. */
const newerPaused = () => [
  makeTelegram({ timestamp: new Date(MIN + HOUR + 60_000).toISOString() }),
];

const stampOf = (ms: number) => `${format(ms, 'yyyy-MM-dd')} ${format(ms, 'HH:mm:ss')}`;

const liveEdgeLabel = () => screen.queryByTitle('Live now — right edge of the charts');
const rightHandleLabel = () => screen.queryByTitle('Right TimeBrush handle');

function renderVisualizer(props: Partial<React.ComponentProps<typeof Visualizer>> = {}) {
  const base = { telegrams: [], selectedTargets: ['1/1/1', '1/1/2'] };
  const view = render(<Visualizer {...base} {...props} />);
  // The clock's first tick.
  act(() => { vi.advanceTimersByTime(0); });
  return { ...view, rerender: (next: Partial<React.ComponentProps<typeof Visualizer>>) => view.rerender(<Visualizer {...base} {...next} />) };
}

describe('Visualizer', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-01-02T03:04:05.000Z'));
    writeViewPref('chartLegendSearch', undefined, '');
    clearVizChartScroll();
    vi.mocked(useChartData).mockReturnValue({
      buckets: [bucket],
      minTime: MIN,
      maxTime: MIN + HOUR,
      addressToUnit: { '1/1/1': '°C', '1/1/2': '°C' },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('while following live data', () => {
    it('shows the current date/time and keeps it ticking', () => {
      renderVisualizer({ following: true });
      expect(liveEdgeLabel()!.textContent).toBe(stampOf(Date.now()));

      act(() => { vi.advanceTimersByTime(1000); });
      expect(liveEdgeLabel()!.textContent).toBe(stampOf(Date.now()));
    });

    it('runs the charts on to the present and turns their current-value band on', () => {
      renderVisualizer({ following: true });
      const chart = screen.getByTestId('chart');
      expect(chart).toHaveAttribute('data-max', String(Date.now()));
      expect(chart).toHaveAttribute('data-band', 'true');

      act(() => { vi.advanceTimersByTime(1000); });
      expect(chart).toHaveAttribute('data-max', String(Date.now()));
    });

    it('ends at the present, not in the padding around a single instant', () => {
      vi.mocked(useChartData).mockReturnValue({
        buckets: [{ ...bucket, timestamps: [MIN] }],
        minTime: MIN,
        maxTime: MIN,
        addressToUnit: { '1/1/1': '°C' },
      });
      vi.setSystemTime(MIN + 5000);
      renderVisualizer({ following: true });
      expect(screen.getByTestId('chart')).toHaveAttribute('data-max', String(MIN + 5000));
    });

    it('keeps the range of a view zoomed in on earlier data', () => {
      renderVisualizer({ following: true, zoomRange: [MIN + 600_000, MIN + 1_200_000] });
      expect(screen.getByTestId('chart')).toHaveAttribute('data-max', String(MIN + 1_200_000));
    });

    it('still runs on to the present when the zoom ends at the newest data', () => {
      renderVisualizer({ following: true });
      fireEvent.click(screen.getByText('zoom to newest half'));
      expect(screen.getByTestId('chart')).toHaveAttribute('data-max', String(Date.now()));
    });
  });

  describe('while not following', () => {
    it('ends the charts at the newest telegram and keeps the value band on that edge', () => {
      const view = renderVisualizer({ following: true });
      view.rerender({ following: false });
      const chart = screen.getByTestId('chart');
      expect(chart).toHaveAttribute('data-max', String(MIN + HOUR));
      expect(chart).toHaveAttribute('data-band', 'true');
      expect(liveEdgeLabel()).not.toBeInTheDocument();
      expect(rightHandleLabel()!.textContent).toBe(stampOf(MIN + HOUR));
    });

    it('does nothing on a click in a chart', () => {
      const onPauseFollow = vi.fn();
      renderVisualizer({ onPauseFollow });
      fireEvent.click(screen.getByTestId('chart'), { detail: 1 });
      act(() => { vi.advanceTimersByTime(1000); });
      expect(onPauseFollow).not.toHaveBeenCalled();
    });

    it('resumes live on a chart double-click when auto-paused', () => {
      const onCatchUp = vi.fn();
      renderVisualizer({ onCatchUp, following: false });
      fireEvent.click(screen.getByText('dblclick chart'));
      expect(onCatchUp).toHaveBeenCalledWith(undefined);
    });

    it('stays paused on a chart double-click when manually paused', () => {
      const onCatchUp = vi.fn();
      renderVisualizer({ onCatchUp, following: false, isManualPause: true });
      fireEvent.click(screen.getByText('dblclick chart'));
      expect(onCatchUp).not.toHaveBeenCalled();
    });
  });

  describe('a click in a chart while following', () => {
    const setup = () => {
      const onPauseFollow = vi.fn();
      renderVisualizer({ following: true, onPauseFollow });
      return onPauseFollow;
    };
    const settle = () => act(() => { vi.advanceTimersByTime(1000); });

    it('pauses following', () => {
      const onPauseFollow = setup();
      fireEvent.click(screen.getByTestId('chart'), { detail: 1 });
      expect(onPauseFollow).not.toHaveBeenCalled();
      settle();
      expect(onPauseFollow).toHaveBeenCalledTimes(1);
    });

    it('does not pause when it is a double-click, which resets the zoom', () => {
      const onPauseFollow = setup();
      const chart = screen.getByTestId('chart');
      fireEvent.click(chart, { detail: 1 });
      fireEvent.click(chart, { detail: 2 });
      settle();
      expect(onPauseFollow).not.toHaveBeenCalled();
    });

    it('does not pause at the end of a drag that selects a zoom range', () => {
      const onPauseFollow = setup();
      const chart = screen.getByTestId('chart');
      fireEvent.mouseDown(chart, { clientX: 100, clientY: 50 });
      fireEvent.click(chart, { detail: 1, clientX: 180, clientY: 50 });
      settle();
      expect(onPauseFollow).not.toHaveBeenCalled();
    });

    it('does not pause on a control inside the chart', () => {
      const onPauseFollow = setup();
      fireEvent.click(screen.getByText('legend'), { detail: 1 });
      settle();
      expect(onPauseFollow).not.toHaveBeenCalled();
    });

    it('legend search narrows visible series with quick-filter syntax', () => {
      renderVisualizer();
      const search = screen.getByLabelText('Search legend group addresses');
      fireEvent.change(search, { target: { value: 'Setpoint' } });
      expect(screen.getByTestId('chart')).toHaveAttribute('data-series', '1/1/2');
      expect(document.querySelector('[data-search-rule="narrows"]')).toBeTruthy();
    });

    it('does not pause on the background between the charts', () => {
      const onPauseFollow = setup();
      fireEvent.click(screen.getByTestId('visualization-chart-area'), { detail: 1 });
      settle();
      expect(onPauseFollow).not.toHaveBeenCalled();
    });
  });

  it('a click on a mark dot jumps to that telegram', () => {
    const telegram = makeTelegram({ target_address: '1/1/1', raw_hex: 'aa' });
    markHit.key = anchorKey(telegram);
    const onGotoTelegram = vi.fn();
    renderVisualizer({ telegrams: [telegram], onGotoTelegram });
    fireEvent.click(screen.getByRole('button', { name: 'mark dot' }));
    expect(onGotoTelegram).toHaveBeenCalledWith(telegram);
  });

  it('reports a time click together with the addresses plotted in that chart', () => {
    const onTimeClick = vi.fn();
    renderVisualizer({ onTimeClick });
    fireEvent.mouseUp(screen.getByTestId('dot'));
    expect(onTimeClick).toHaveBeenCalledWith(MIN + 1000, ['1/1/1', '1/1/2']);
  });

  describe('pan & zoom ruler', () => {
    it('takes input for a real time range', () => {
      renderVisualizer();
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-disabled', 'false');
    });

    it('on first display places both handles at the full buffer ends', () => {
      const bufStart = MIN - 2 * HOUR;
      const bufEnd = MIN + 3 * HOUR;
      // Plotted charts only cover MIN…MIN+HOUR; buffer telegrams are wider.
      const telegrams = [
        { timestamp: new Date(bufStart).toISOString(), destination: '0/0/1' },
        { timestamp: new Date(MIN).toISOString(), destination: '1/1/1' },
        { timestamp: new Date(MIN + HOUR).toISOString(), destination: '1/1/1' },
        { timestamp: new Date(bufEnd).toISOString(), destination: '9/9/9' },
      ];
      renderVisualizer({ telegrams: telegrams as never[], zoomRange: null });
      const ruler = screen.getByTestId('ruler');
      // Track + selection (left/right handles) span the whole buffer, not plotted GAs.
      expect(ruler).toHaveAttribute('data-min', String(bufStart));
      expect(ruler).toHaveAttribute('data-max', String(bufEnd));
      expect(ruler).toHaveAttribute('data-value-min', String(bufStart));
      expect(ruler).toHaveAttribute('data-value-max', String(bufEnd));
    });

    it('stays on screen, disabled, when all data is at a single instant', () => {
      vi.mocked(useChartData).mockReturnValue({
        buckets: [{ ...bucket, timestamps: [MIN] }],
        minTime: MIN,
        maxTime: MIN,
        addressToUnit: { '1/1/1': '°C' },
      });
      renderVisualizer();
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-disabled', 'true');
    });

    it('stays on screen, disabled, when nothing is plottable yet', () => {
      vi.mocked(useChartData).mockReturnValue({
        buckets: [],
        minTime: null,
        maxTime: null,
        addressToUnit: {},
      });
      renderVisualizer({ selectedTargets: [] });
      expect(screen.getByTestId('ruler')).toBeInTheDocument();
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-disabled', 'true');
    });

    it('allows toggling left-edge mode while the buffer is empty', () => {
      vi.mocked(useChartData).mockReturnValue({
        buckets: [],
        minTime: null,
        maxTime: null,
        addressToUnit: {},
      });
      renderVisualizer({ selectedTargets: [], following: false });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-disabled', 'true');
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'false');
      fireEvent.click(screen.getByText('toggle left follow'));
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'true');
      fireEvent.click(screen.getByText('toggle left follow'));
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'false');
    });

    it('after Clear, both clocks freeze on the newest telegram before the clear', () => {
      const newest = MIN + HOUR;
      const telegrams = [
        makeTelegram({ timestamp: new Date(MIN).toISOString(), destination: '1/1/1' }),
        makeTelegram({ timestamp: new Date(newest).toISOString(), destination: '1/1/1' }),
      ];
      const view = renderVisualizer({ telegrams, following: false });
      act(() => { vi.advanceTimersByTime(300); });

      vi.mocked(useChartData).mockReturnValue({
        buckets: [],
        minTime: null,
        maxTime: null,
        addressToUnit: {},
      });
      view.rerender({ telegrams: [], following: false, selectedTargets: [] });
      act(() => { vi.advanceTimersByTime(300); });

      expect(screen.getByTestId('ruler')).toHaveAttribute('data-disabled', 'true');
      const stamp = stampOf(newest);
      const clocks = screen.getAllByTitle('Buffer cleared — last newest telegram');
      expect(clocks).toHaveLength(2);
      expect(clocks[0].textContent).toBe(stamp);
      expect(clocks[1].textContent).toBe(stamp);
      // Not wall-clock now from the fake timer (2024-01-02…).
      expect(stamp).not.toBe(stampOf(Date.now()));
    });

    it('fixed left edge at domain min stays on the new oldest when older telegrams arrive', () => {
      const older = MIN - 2 * HOUR;
      const initial = [
        makeTelegram({ timestamp: new Date(MIN).toISOString(), destination: '1/1/1' }),
        makeTelegram({ timestamp: new Date(MIN + HOUR).toISOString(), destination: '1/1/1' }),
      ];
      const view = renderVisualizer({ telegrams: initial, following: false });
      act(() => { vi.advanceTimersByTime(300); });
      // Null zoom = full buffer → left pinned to domain min while fixed-in-time.
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(MIN));

      vi.mocked(useChartData).mockReturnValue({
        buckets: [bucket],
        minTime: older,
        maxTime: MIN + HOUR,
        addressToUnit: { '1/1/1': '°C', '1/1/2': '°C' },
      });
      view.rerender({
        telegrams: [
          makeTelegram({ timestamp: new Date(older).toISOString(), destination: '0/0/1' }),
          ...initial,
        ],
        following: false,
      });
      act(() => { vi.advanceTimersByTime(300); });

      expect(screen.getByTestId('ruler')).toHaveAttribute('data-min', String(older));
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(older));
    });

    it('fixed zoom away from the left edge keeps its absolute left when older telegrams arrive', () => {
      const older = MIN - 2 * HOUR;
      let zoom: [number, number] | null = [MIN + 600_000, MIN + HOUR];
      const onZoomRangeChange = vi.fn((next: [number, number] | null) => { zoom = next; });
      const initial = [
        makeTelegram({ timestamp: new Date(MIN).toISOString(), destination: '1/1/1' }),
        makeTelegram({ timestamp: new Date(MIN + HOUR).toISOString(), destination: '1/1/1' }),
      ];
      const view = renderVisualizer({
        telegrams: initial, following: false, zoomRange: zoom, onZoomRangeChange,
      });
      act(() => { vi.advanceTimersByTime(300); });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(MIN + 600_000));

      vi.mocked(useChartData).mockReturnValue({
        buckets: [bucket],
        minTime: older,
        maxTime: MIN + HOUR,
        addressToUnit: { '1/1/1': '°C', '1/1/2': '°C' },
      });
      view.rerender({
        telegrams: [
          makeTelegram({ timestamp: new Date(older).toISOString(), destination: '0/0/1' }),
          ...initial,
        ],
        following: false,
        zoomRange: zoom,
        onZoomRangeChange,
      });
      act(() => { vi.advanceTimersByTime(300); });

      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(MIN + 600_000));
    });

    it('is shown in the embedded view too', () => {
      renderVisualizer({ embed: true });
      expect(screen.getByTestId('ruler')).toBeInTheDocument();
    });

    it('auto-pauses when the right handle leaves the live edge while following', () => {
      const onPauseFollow = vi.fn();
      renderVisualizer({ following: true, onPauseFollow });
      fireEvent.click(screen.getByText('move right handle left'));
      expect(onPauseFollow).toHaveBeenCalledTimes(1);
    });

    it('does not pause when the right handle stays on the live edge', () => {
      const onPauseFollow = vi.fn();
      renderVisualizer({ following: true, onPauseFollow });
      fireEvent.click(screen.getByText('zoom to newest half'));
      expect(onPauseFollow).not.toHaveBeenCalled();
    });

    it('left-follow keeps a constant window width as the right edge tracks live', () => {
      const view = renderVisualizer({ following: true });
      fireEvent.click(screen.getByText('zoom to newest half'));
      fireEvent.click(screen.getByText('toggle left follow'));
      const locked = screen.getByTestId('ruler');
      expect(locked).toHaveAttribute('data-left-follow', 'true');
      const leftBefore = Number(locked.getAttribute('data-value-min'));
      const rightBefore = Number(locked.getAttribute('data-value-max'));
      const widthBefore = rightBefore - leftBefore;

      // Extend the live domain; with leftFollow the left edge wanders so width stays locked.
      vi.mocked(useChartData).mockReturnValue({
        buckets: [bucket],
        minTime: MIN,
        maxTime: MIN + HOUR + 120_000,
        addressToUnit: { '1/1/1': '°C', '1/1/2': '°C' },
      });
      view.rerender({ following: true });
      // Following paces domain max on the 1s clock tick.
      act(() => { vi.advanceTimersByTime(1000); });
      const afterExtend = screen.getByTestId('ruler');
      const leftAfter = Number(afterExtend.getAttribute('data-value-min'));
      const rightAfter = Number(afterExtend.getAttribute('data-value-max'));
      expect(rightAfter - leftAfter).toBe(widthBefore);
      expect(leftAfter).toBeGreaterThan(leftBefore);
      expect(rightAfter).toBeGreaterThan(rightBefore);
      expect(afterExtend).toHaveAttribute('data-left-follow', 'true');
    });

    it('hides FF when nothing is newer than the right handle', () => {
      renderVisualizer({ following: false });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-show-ff', 'false');
      expect(screen.queryByText('jump to now')).not.toBeInTheDocument();
    });

    it('shows FF when the pause backlog has telegrams after the right handle', () => {
      renderVisualizer({ following: false, pausedTelegrams: newerPaused() });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-show-ff', 'true');
      expect(screen.getByText('jump to now')).toBeInTheDocument();
    });

    it('shows FF when the right handle sits left of newer published telegrams', () => {
      renderVisualizer({
        following: false,
        zoomRange: [MIN, MIN + 600_000],
        telegrams: [
          makeTelegram({ timestamp: new Date(MIN).toISOString() }),
          makeTelegram({ timestamp: new Date(MIN + HOUR).toISOString() }),
        ],
      });
      act(() => { vi.advanceTimersByTime(300); });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-show-ff', 'true');
    });

    it('jump to now with fixed left keeps the left edge and grows the window', () => {
      renderVisualizer({ following: false, pausedTelegrams: newerPaused() });
      fireEvent.click(screen.getByText('zoom to newest half'));
      const before = screen.getByTestId('ruler');
      const leftBefore = Number(before.getAttribute('data-value-min'));
      const widthBefore = Number(before.getAttribute('data-value-max')) - leftBefore;
      const nowAtJump = Date.now();

      fireEvent.click(screen.getByText('jump to now'));
      act(() => { vi.advanceTimersByTime(1000); });

      const after = screen.getByTestId('ruler');
      const leftAfter = Number(after.getAttribute('data-value-min'));
      const rightAfter = Number(after.getAttribute('data-value-max'));
      expect(leftAfter).toBe(leftBefore);
      expect(rightAfter).toBe(nowAtJump);
      expect(rightAfter - leftAfter).toBeGreaterThan(widthBefore);
    });

    it('FF from the left-rail stop keeps fixed mode and the left anschlag', () => {
      const older = MIN - 2 * HOUR;
      const initial = [
        makeTelegram({ timestamp: new Date(MIN).toISOString(), destination: '1/1/1' }),
        makeTelegram({ timestamp: new Date(MIN + HOUR).toISOString(), destination: '1/1/1' }),
      ];
      const view = renderVisualizer({
        telegrams: initial, following: false, pausedTelegrams: newerPaused(),
      });
      act(() => { vi.advanceTimersByTime(300); });
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(MIN));
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'false');

      fireEvent.click(screen.getByText('jump to now'));
      act(() => { vi.advanceTimersByTime(1000); });

      // Mode unchanged; left still on the rail (not converted to a floating absolute).
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'false');
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(MIN));

      vi.mocked(useChartData).mockReturnValue({
        buckets: [bucket],
        minTime: older,
        maxTime: MIN + HOUR,
        addressToUnit: { '1/1/1': '°C', '1/1/2': '°C' },
      });
      view.rerender({
        telegrams: [
          makeTelegram({ timestamp: new Date(older).toISOString(), destination: '0/0/1' }),
          ...initial,
        ],
        following: false,
        pausedTelegrams: newerPaused(),
      });
      act(() => { vi.advanceTimersByTime(300); });

      expect(screen.getByTestId('ruler')).toHaveAttribute('data-left-follow', 'false');
      expect(screen.getByTestId('ruler')).toHaveAttribute('data-value-min', String(older));
    });

    it('jump to now with left-follow keeps the window duration', () => {
      renderVisualizer({ following: false, pausedTelegrams: newerPaused() });
      fireEvent.click(screen.getByText('zoom to newest half'));
      fireEvent.click(screen.getByText('toggle left follow'));
      const before = screen.getByTestId('ruler');
      const leftBefore = Number(before.getAttribute('data-value-min'));
      const widthBefore = Number(before.getAttribute('data-value-max')) - leftBefore;
      const nowAtJump = Date.now();

      fireEvent.click(screen.getByText('jump to now'));
      act(() => { vi.advanceTimersByTime(1000); });

      const after = screen.getByTestId('ruler');
      const leftAfter = Number(after.getAttribute('data-value-min'));
      const rightAfter = Number(after.getAttribute('data-value-max'));
      expect(after).toHaveAttribute('data-left-follow', 'true');
      expect(rightAfter).toBe(nowAtJump);
      expect(rightAfter - leftAfter).toBe(widthBefore);
      expect(leftAfter).toBeGreaterThan(leftBefore);
    });

    it('Ctrl-style jump to now asks catch-up to go live', () => {
      const onCatchUp = vi.fn();
      renderVisualizer({
        following: false, isManualPause: true, onCatchUp, pausedTelegrams: newerPaused(),
      });
      fireEvent.click(screen.getByText('jump to now go live'));
      expect(onCatchUp).toHaveBeenCalledWith({ goLive: true });
    });

    it('jump to now from the right edge keeps the handle glued while charts animate', () => {
      // Full buffer → right handle already on the track's outer right.
      renderVisualizer({ following: false, pausedTelegrams: newerPaused() });
      const before = screen.getByTestId('ruler');
      const fromR = Number(before.getAttribute('data-value-max'));
      expect(fromR).toBe(Number(before.getAttribute('data-max')));
      const nowAtJump = Date.now();

      fireEvent.click(screen.getByText('jump to now'));
      // Mid-animation: brush right sticks at now; charts are still catching up.
      act(() => { vi.advanceTimersByTime(200); });
      const mid = screen.getByTestId('ruler');
      expect(Number(mid.getAttribute('data-value-max'))).toBe(nowAtJump);
      expect(Number(mid.getAttribute('data-max'))).toBe(nowAtJump);
      const chartMid = Number(screen.getByTestId('chart').getAttribute('data-max'));
      expect(chartMid).toBeGreaterThan(fromR);
      expect(chartMid).toBeLessThan(nowAtJump);

      act(() => { vi.advanceTimersByTime(1000); });
      expect(Number(screen.getByTestId('ruler').getAttribute('data-value-max'))).toBe(nowAtJump);
      expect(Number(screen.getByTestId('chart').getAttribute('data-max'))).toBe(nowAtJump);
    });

    it('double-clicking a TimeBrush handle animates the view to the edge', () => {
      renderVisualizer({ following: false });
      fireEvent.click(screen.getByText('zoom to newest half'));
      const before = screen.getByTestId('ruler');
      const leftBefore = Number(before.getAttribute('data-value-min'));
      const rightBefore = Number(before.getAttribute('data-value-max'));
      const domainMin = Number(before.getAttribute('data-min'));
      expect(leftBefore).toBeGreaterThan(domainMin);

      fireEvent.click(screen.getByText('dblclick left handle'));
      // Mid-animation: left has moved toward min but is not there yet.
      act(() => { vi.advanceTimersByTime(200); });
      const midLeft = Number(screen.getByTestId('ruler').getAttribute('data-value-min'));
      expect(midLeft).toBeLessThan(leftBefore);
      expect(midLeft).toBeGreaterThan(domainMin);
      expect(Number(screen.getByTestId('ruler').getAttribute('data-value-max'))).toBe(rightBefore);

      act(() => { vi.advanceTimersByTime(1000); });
      expect(Number(screen.getByTestId('ruler').getAttribute('data-value-min'))).toBe(domainMin);
      expect(Number(screen.getByTestId('ruler').getAttribute('data-value-max'))).toBe(rightBefore);
    });
  });

  it('keeps each view\'s chart-list scroll across a panel switch', () => {
    const tops = new WeakMap<Element, number>();
    const proto = HTMLElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'scrollTop');
    Object.defineProperty(proto, 'scrollTop', {
      configurable: true,
      get() { return tops.get(this) ?? 0; },
      set(v: number) { tops.set(this, Number(v)); },
    });
    const area = () => screen.getByTestId('visualization-chart-area');
    try {
      const first = renderVisualizer({ viewId: 'view-a' });
      const portA = area();
      portA.scrollTop = 240;
      fireEvent.scroll(portA);
      expect(readVizChartScroll('view-a')).toBe(240);
      first.unmount();

      const second = renderVisualizer({ viewId: 'view-b' });
      expect(area().scrollTop).toBe(0);
      const portB = area();
      portB.scrollTop = 80;
      fireEvent.scroll(portB);
      second.unmount();

      renderVisualizer({ viewId: 'view-a' });
      expect(area().scrollTop).toBe(240);
      expect(readVizChartScroll('view-b')).toBe(80);
    } finally {
      if (desc) Object.defineProperty(proto, 'scrollTop', desc);
    }
  });
});
