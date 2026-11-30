import { act, fireEvent, render, screen } from '@testing-library/react';
import { format } from 'date-fns';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Visualizer } from './Visualizer';
import { useChartData } from '../hooks/useChartData';

const MIN = 1_700_000_000_000;
const HOUR = 3_600_000;

const bucket = {
  unit: '°C',
  isBinary: false,
  isEvents: false,
  timestamps: [MIN, MIN + HOUR],
  series: [
    {
      address: '1/1/1',
      name: 'Temp',
      data: [21, 22],
      real: [true, true],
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
      views: [
        { value_numeric: 20, value_formatted: '20' },
        { value_numeric: 20, value_formatted: '20' },
      ],
    },
  ],
};

vi.mock('../hooks/useChartData', () => ({ useChartData: vi.fn() }));

interface ChartProps {
  maxTime: number;
  showCurrentValueBand?: boolean;
  onTimeClick?: (ms: number) => void;
}

// Stands in for a chart: exposes what the Visualizer passes down, and its
// root carries the same marker a real chart's does.
vi.mock('./MixedChart', () => ({
  MixedChart: ({ maxTime, showCurrentValueBand, onTimeClick }: ChartProps) => (
    <div data-chart-root data-testid="chart" data-max={maxTime} data-band={String(!!showCurrentValueBand)}>
      <span data-testid="dot" onMouseUp={() => onTimeClick?.(MIN + 1000)} />
      <button type="button">legend</button>
    </div>
  ),
}));
vi.mock('./TimelineChart', () => ({ TimelineChart: () => <div data-chart-root data-testid="chart" /> }));
vi.mock('./EventDotsChart', () => ({ EventDotsChart: () => <div data-chart-root data-testid="chart" /> }));
vi.mock('./TimeBrush', () => ({
  TimeBrush: ({ disabled, minTime, maxTime, value, onChange }: {
    disabled?: boolean; minTime: number; maxTime: number; value: [number, number] | null;
    onChange: (value: [number, number]) => void;
  }) => (
    <div
      data-testid="ruler"
      data-disabled={String(!!disabled)}
      data-min={String(minTime)}
      data-max={String(maxTime)}
      data-value-min={value ? String(value[0]) : ''}
      data-value-max={value ? String(value[1]) : ''}
    >
      <button type="button" onClick={() => onChange([(minTime + maxTime) / 2, maxTime])}>zoom to newest half</button>
      <button type="button" onClick={() => onChange([minTime, (minTime + maxTime) / 2])}>move right handle left</button>
    </div>
  ),
}));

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

    it('does not pause on the background between the charts', () => {
      const onPauseFollow = setup();
      fireEvent.click(screen.getByTestId('visualization-chart-area'), { detail: 1 });
      settle();
      expect(onPauseFollow).not.toHaveBeenCalled();
    });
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
  });
});
