import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type uPlot from 'uplot';
import type { ChartBucket } from '../hooks/useChartData';
import { MixedChart } from './MixedChart';
import { setRightSideHoverSource } from '../utils/rightSideHoverSync';
import { clearSeriesHidden } from '../utils/legendVisibility';
import { clearKeptSeriesLineColors, clearPinnedChartSeriesColors } from '../utils/seriesColors';
import { resetTargetColors, setTargetColor, TARGET_COLORS } from '../utils/targetColors';
import {
  CHART_SERIES_WIDTH_CSS,
  CHART_SERIES_WIDTH_EMPHASIS_CSS,
  CHART_SERIES_WIDTH_HOVER_CSS,
} from '../utils/chartSeriesStyle';

interface CapturedProps {
  options: uPlot.Options;
  data: uPlot.AlignedData;
  onCreate: (chart: uPlot) => void;
  onDelete?: () => void;
}

const { captured } = vi.hoisted(() => ({ captured: [] as CapturedProps[] }));

vi.mock('uplot-react', () => ({
  default: (props: CapturedProps) => {
    captured.push(props);
    return <div data-testid="uplot" />;
  },
}));

vi.mock('uplot', () => ({
  default: {
    sync: () => ({ key: 'sync-key' }),
    paths: { stepped: () => null },
    pxRatio: 1,
  },
}));

// Telegrams at 1 s, 2 s and 3 s; the visible range runs on to 10 s.
const bucket: ChartBucket = {
  unit: '°C',
  isBinary: false,
  isEvents: false, isScenes: false,
  timestamps: [1000, 2000, 3000],
  series: [{
    address: '1/1/1',
    name: 'Temperature',
    data: [20, 21, 22],
    real: [true, true, true],
    keys: ['k1', 'k2', 'k3'],
    dpt: '9.001',
    views: [
      { value_numeric: 20, value_formatted: '20', unit: '°C' },
      { value_numeric: 21, value_formatted: '21', unit: '°C' },
      { value_numeric: 22, value_formatted: '22', unit: '°C' },
    ],
  }],
};

const renderChart = (props: Partial<React.ComponentProps<typeof MixedChart>> = {}) =>
  render(<MixedChart bucket={bucket} minTime={1000} maxTime={10_000} stepped={false} showDots={false} {...props} />);

const latest = () => captured.at(-1)!;

/** A chart with the cursor at `seconds` on the time axis (null: not hovering). */
const chartWithCursorAt = (seconds: number | null) => ({
  data: latest().data,
  cursor: { left: seconds === null ? -10 : 100, top: 0 },
  posToVal: () => seconds,
  valToPos: () => 0,
}) as unknown as uPlot;

const moveCursor = (seconds: number | null) => {
  const [setCursor] = latest().options.hooks!.setCursor!;
  act(() => { setCursor!(chartWithCursorAt(seconds)); });
};

/** BusValueText puts the unit in a nested span — match the leaf's stacked text. */
const legendShows = (text: string) => {
  expect(screen.getByText((_, el) => {
    if (!el || el.textContent !== text) return false;
    return !Array.from(el.children).some(child => child.textContent === text);
  })).toBeInTheDocument();
};

describe('MixedChart', () => {
  beforeEach(() => {
    captured.length = 0;
  });

  describe('legend value', () => {
    it('is the series\' value at the right edge while not hovering', () => {
      renderChart();
      moveCursor(null);
      legendShows('22 °C');
    });

    it('is the value at the right TimeBrush handle when that edge sits before the newest telegram', () => {
      // Window ends at 2.5 s → held value from the 2 s telegram (21 °C), not 22.
      renderChart({ maxTime: 2500 });
      moveCursor(null);
      legendShows('21 °C');
    });

    it('is the value of the telegram before the hovered time, not of the nearest one', () => {
      renderChart();
      // 2.9 s is closer to the telegram at 3 s, which has not happened yet there.
      moveCursor(2.9);
      legendShows('21 °C');
    });

    it('is empty before the first telegram', () => {
      renderChart();
      moveCursor(0.5);
      expect(screen.queryByRole('button', { name: /22|21|20/ })).toBeNull();
      expect(screen.queryByText('–')).toBeNull();
      // Invisible placeholder keeps the value line; no decoded glyph.
      expect(screen.queryByText('22')).toBeNull();
    });

    it('is the right-edge value while the pointer is in a chart\'s current-value band', () => {
      renderChart({ maxTime: 2500 });
      setRightSideHoverSource('another-chart', true);
      try {
        moveCursor(1.5);
        legendShows('21 °C');
      } finally {
        setRightSideHoverSource('another-chart', false);
      }
    });
  });

  describe('legend', () => {
    afterEach(() => {
      clearSeriesHidden(['1/1/1', '1/1/2', '1/1/3', '0/0/1']);
      clearKeptSeriesLineColors(['1/1/1', '1/1/2', '1/1/3', '0/0/1']);
      clearPinnedChartSeriesColors();
    });

    it('names each GA, outside the chart area that pauses on a click', () => {
      renderChart();
      const name = screen.getByText('Temperature');
      expect(name.closest('[data-legend-name]')).toBeTruthy();
      // Name lives in the legend strip, not inside the uPlot hit area.
      expect(name.closest('[data-chart-root]')).toBeNull();
      expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
    });

    it('hides and shows a series with its dot', () => {
      renderChart();
      const chart = {
        root: document.createElement('div'),
        series: [{}, { show: true }],
        scales: { x: { min: 1, max: 10 }, y: { min: 0, max: 30 } },
        setSeries: vi.fn(),
        setScale: vi.fn(),
      };
      act(() => latest().onCreate(chart as unknown as uPlot));

      fireEvent.click(screen.getByRole('button', { name: 'Hide Temperature' }), { altKey: true });
      expect(chart.setSeries).toHaveBeenCalledWith(1, { show: false });
      // Re-apply x so y auto-ranges to the remaining visible series.
      expect(chart.setScale).toHaveBeenCalledWith('x', { min: 1, max: 10 });

      // uPlot reports the change back; the legend follows it.
      const [setSeries] = latest().options.hooks!.setSeries!;
      act(() => setSeries!(chart as unknown as uPlot, 1, { show: false }));
      expect(screen.getByRole('button', { name: 'Show Temperature' })).toHaveAttribute('aria-pressed', 'false');
    });

    it('gives a newly created chart the visible range again (#585)', () => {
      const { rerender } = renderChart();
      const chart = { root: document.createElement('div'), series: [{}, { show: true }], setScale: vi.fn() };
      // uplot-react calls onCreate inside a commit's effects; the next commit stands in for that
      act(() => latest().onCreate(chart as unknown as uPlot));
      rerender(<MixedChart bucket={bucket} minTime={1000} maxTime={10_000} stepped={false} showDots={false} />);
      expect(chart.setScale).toHaveBeenCalledWith('x', { min: 1, max: 10 });
    });

    it('re-fits the y-scale after unhiding a series', () => {
      renderChart();
      const chart = {
        root: document.createElement('div'),
        series: [{}, { show: false }],
        scales: { x: { min: 1, max: 10 }, y: { min: 0, max: 1 } },
        setSeries: vi.fn(),
        setScale: vi.fn(),
      };
      act(() => latest().onCreate(chart as unknown as uPlot));
      // Start hidden so the first click shows it again.
      const [setSeriesHook] = latest().options.hooks!.setSeries!;
      act(() => setSeriesHook!(chart as unknown as uPlot, 1, { show: false }));

      fireEvent.click(screen.getByRole('button', { name: 'Show Temperature' }), { altKey: true });
      expect(chart.setSeries).toHaveBeenCalledWith(1, { show: true });
      expect(chart.setScale).toHaveBeenCalledWith('x', { min: 1, max: 10 });
    });

    it('leaves legend visibility alone when GAs or colours change', () => {
      resetTargetColors();
      setTargetColor('1/1/1', TARGET_COLORS[0]);
      setTargetColor('1/1/2', TARGET_COLORS[0]);
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0]!,
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [20.1, 21.1, 22.1],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 20.1, value_formatted: '20.1', unit: '%' },
              { value_numeric: 21.1, value_formatted: '21.1', unit: '%' },
              { value_numeric: 22.1, value_formatted: '22.1', unit: '%' },
            ],
          },
        ],
      };
      const co2: ChartBucket = {
        ...twoSeries,
        series: [
          ...twoSeries.series,
          {
            address: '1/1/3',
            name: 'CO2',
            data: [400, 410, 420],
            real: [true, true, true],
            dpt: '9.008',
            views: [
              { value_numeric: 400, value_formatted: '400', unit: 'ppm' },
              { value_numeric: 410, value_formatted: '410', unit: 'ppm' },
              { value_numeric: 420, value_formatted: '420', unit: 'ppm' },
            ],
          },
        ],
      };
      const chartProps = {
        minTime: 1000,
        maxTime: 10_000,
        stepped: false as const,
        showDots: false,
      };
      try {
        const view = render(<MixedChart bucket={twoSeries} {...chartProps} />);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();

        view.rerender(<MixedChart bucket={co2} {...chartProps} />);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide CO2' })).toBeInTheDocument();

        act(() => setTargetColor('1/1/2', TARGET_COLORS[1]));
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Hide Humidity' }), { altKey: true });
        expect(screen.getByRole('button', { name: 'Show Humidity' })).toBeInTheDocument();

        act(() => setTargetColor('1/1/2', TARGET_COLORS[2]));
        expect(screen.getByRole('button', { name: 'Show Humidity' })).toBeInTheDocument();
        act(() => setTargetColor('1/1/2', TARGET_COLORS[0]));
        expect(screen.getByRole('button', { name: 'Show Humidity' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Show Humidity' }), { altKey: true });
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();
      } finally {
        resetTargetColors();
        clearSeriesHidden(['1/1/1', '1/1/2', '1/1/3']);
      }
    });

    it('keeps every GA visible when another series of its colour is added or removed', () => {
      resetTargetColors();
      setTargetColor('1/1/1', TARGET_COLORS[0]);
      setTargetColor('1/1/2', TARGET_COLORS[0]);
      setTargetColor('0/0/1', TARGET_COLORS[0]);
      const series = (
        address: string,
        name: string,
      ): ChartBucket['series'][number] => ({
        address,
        name,
        data: [1, 2, 3],
        real: [true, true, true],
        dpt: '9.001',
        views: [
          { value_numeric: 1, value_formatted: '1', unit: '°C' },
          { value_numeric: 2, value_formatted: '2', unit: '°C' },
          { value_numeric: 3, value_formatted: '3', unit: '°C' },
        ],
      });
      const two: ChartBucket = {
        ...bucket,
        series: [series('1/1/1', 'Temperature'), series('1/1/2', 'Humidity')],
      };
      const three: ChartBucket = {
        ...bucket,
        series: [series('0/0/1', 'Setpoint'), ...two.series],
      };
      const chartProps = {
        minTime: 1000,
        maxTime: 10_000,
        stepped: false as const,
        showDots: false,
      };
      try {
        const view = render(<MixedChart bucket={two} {...chartProps} />);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();

        view.rerender(<MixedChart bucket={three} {...chartProps} />);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Setpoint' })).toBeInTheDocument();

        view.rerender(<MixedChart bucket={two} {...chartProps} />);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();
      } finally {
        resetTargetColors();
        clearSeriesHidden(['1/1/1', '1/1/2', '0/0/1']);
      }
    });

    it('highlights legend GAs for the nearest plot line and stacked overlaps', () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [20.1, 21.1, 22.1],
            real: [true, true, true],
            keys: ['h1', 'h2', 'h3'],
            dpt: '9.007',
            views: [
              { value_numeric: 20.1, value_formatted: '20.1', unit: '%' },
              { value_numeric: 21.1, value_formatted: '21.1', unit: '%' },
              { value_numeric: 22.1, value_formatted: '22.1', unit: '%' },
            ],
          },
        ],
      };
      renderChart({ bucket: twoSeries });
      const strokePath = {} as Path2D;
      const seriesOpts = [
        {},
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#aaa', _paths: { stroke: strokePath }, _stroke: '#aaa' },
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#bbb', _paths: { stroke: strokePath }, _stroke: '#bbb' },
      ];
      const host = document.createElement('div');
      const over = {
        offsetLeft: 0,
        offsetTop: 0,
        offsetWidth: 400,
        parentElement: host,
      };
      const stroke = vi.fn();
      const ctx = {
        setTransform: vi.fn(),
        clearRect: vi.fn(),
        save: vi.fn(),
        restore: vi.fn(),
        beginPath: vi.fn(),
        rect: vi.fn(),
        clip: vi.fn(),
        stroke,
        lineJoin: '',
        lineCap: '',
        lineWidth: 0,
        strokeStyle: '',
      };
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      const chart = {
        root: document.createElement('div'),
        over,
        ctx: { canvas: { width: 400, height: 200, style: { width: '400px', height: '200px' } } },
        bbox: { left: 0, top: 0, width: 400, height: 200 },
        axes: [ {}, { _splits: [] } ],
        series: seriesOpts,
        data: latest().data,
        cursor: { left: 100, top: 50 },
        posToVal: () => 2,
        // Both series land within OVERLAP_PX of the cursor → both legend rows wash.
        valToPos: (v: number) => (v < 21 ? 48 : 55),
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
      };
      try {
        act(() => latest().onCreate(chart as unknown as uPlot));
        fireEvent.mouseEnter(screen.getByText(/Metrics/).closest('div')!.parentElement!);

        const [setCursor] = latest().options.hooks!.setCursor!;
        act(() => setCursor!(chart as unknown as uPlot));

        const tempRow = screen.getByText('Temperature').closest('[data-legend-row]')!;
        const humidRow = screen.getByText('Humidity').closest('[data-legend-row]')!;
        expect(tempRow).toHaveAttribute('data-legend-highlight', '1');
        expect(humidRow).toHaveAttribute('data-legend-highlight', '1');
        // Hover thickness is the overlay canvas — series.width stays the base CSS size.
        expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
        expect(host.querySelector('[data-metric-emphasis]')).not.toBeNull();
        expect(ctx.lineWidth).toBe(CHART_SERIES_WIDTH_HOVER_CSS);
        expect(stroke).toHaveBeenCalledTimes(2);
      } finally {
        getContext.mockRestore();
      }
    });

    it('keeps the line hover when a legend filter rebuilds the chart under a still pointer', () => {
      const humid = {
        address: '1/1/2',
        name: 'Humidity',
        data: [40, 41, 42],
        real: [true, true, true],
        keys: ['h1', 'h2', 'h3'],
        dpt: '9.007',
        views: [
          { value_numeric: 40, value_formatted: '40', unit: '%' },
          { value_numeric: 41, value_formatted: '41', unit: '%' },
          { value_numeric: 42, value_formatted: '42', unit: '%' },
        ],
      };
      const twoSeries: ChartBucket = { ...bucket, series: [bucket.series[0], humid] };
      const filtered: ChartBucket = { ...bucket, series: [bucket.series[0]] };
      const rect = (right: number, bottom: number) => ({
        left: 0, top: 0, right, bottom, width: right, height: bottom,
        x: 0, y: 0, toJSON() { return {}; },
      });
      const host = document.createElement('div');
      const over = {
        offsetLeft: 0,
        offsetTop: 0,
        offsetWidth: 400,
        offsetHeight: 200,
        parentElement: host,
        getBoundingClientRect: () => rect(400, 200),
      };
      const root = document.createElement('div');
      root.getBoundingClientRect = () => rect(560, 200);
      const stroke = vi.fn();
      const ctx = {
        setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), stroke, moveTo: vi.fn(), lineTo: vi.fn(),
        lineJoin: '', lineCap: '', lineWidth: 0, strokeStyle: '', font: '',
        measureText: () => ({ width: 40 }),
      };
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      const elementFromPoint = document.elementFromPoint;
      const chart = {
        root,
        over,
        ctx: { canvas: { width: 560, height: 200, style: { width: '560px', height: '200px' } } },
        bbox: { left: 0, top: 0, width: 400, height: 200 },
        axes: [{}, { _splits: [] }],
        series: [
          {},
          { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#aaa', _paths: { stroke: {} as Path2D }, _stroke: '#aaa' },
        ],
        data: [] as uPlot.AlignedData,
        cursor: { left: 120, top: 50 },
        posToVal: (_px: number, scale: string) => (scale === 'y' ? 21 : 2),
        valToPos: (v: number, scale: string) => (scale === 'y' ? (v < 30 ? 50 : 180) : 100),
        scales: { x: { min: 0, max: 10 }, y: { min: 0, max: 40 } },
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
        setCursor: vi.fn((pos: { left: number; top: number }) => {
          chart.cursor.left = pos.left;
          chart.cursor.top = pos.top;
        }),
      };
      try {
        const view = renderChart({ bucket: twoSeries });
        chart.data = latest().data;
        const card = document.querySelector('[data-chart-card]') as HTMLElement;
        document.elementFromPoint = () => card;
        const same = (
          <MixedChart bucket={twoSeries} minTime={1000} maxTime={10_000} stepped={false} showDots={false} />
        );
        act(() => { latest().onCreate(chart as unknown as uPlot); });
        view.rerender(same);
        fireEvent.mouseEnter(card);
        fireEvent.pointerMove(card, { clientX: 120, clientY: 50 });
        const [setCursor] = latest().options.hooks!.setCursor!;
        act(() => { setCursor!(chart as unknown as uPlot); });

        const tempRow = () => screen.getByText('Temperature').closest('[data-legend-row]')!;
        expect(tempRow()).toHaveAttribute('data-legend-highlight', '1');

        act(() => {
          window.dispatchEvent(new PointerEvent('pointerout', { relatedTarget: null }));
        });
        expect(tempRow()).toHaveAttribute('data-legend-highlight', '1');

        const parked = chart.setCursor.mock.calls.length;
        act(() => { latest().onDelete?.(); });
        view.rerender(
          <MixedChart bucket={filtered} minTime={1000} maxTime={10_000} stepped={false} showDots={false} />,
        );
        chart.data = latest().data;
        act(() => { latest().onCreate(chart as unknown as uPlot); });
        view.rerender(
          <MixedChart bucket={filtered} minTime={1000} maxTime={10_000} stepped={false} showDots={false} />,
        );

        expect(chart.setCursor).toHaveBeenCalledTimes(parked + 1);
        expect(chart.setCursor).toHaveBeenLastCalledWith({ left: 120, top: 50 });
        expect(tempRow()).toHaveAttribute('data-legend-highlight', '1');
        expect(screen.queryByText('Humidity')).toBeNull();
      } finally {
        document.elementFromPoint = elementFromPoint;
        getContext.mockRestore();
      }
    });

    it('emphasizes the matching graph line when hovering a GA in the legend', async () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      renderChart({ bucket: twoSeries });
      // Real uPlot.setSeries ignores width/stroke; emphasis mutates series + redraw.
      const seriesOpts = [
        {},
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#aaa', _paths: {}, _stroke: '#aaa' },
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#bbb', _paths: {}, _stroke: '#bbb' },
      ];
      const chart = {
        root: document.createElement('div'),
        series: seriesOpts,
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
      };
      act(() => latest().onCreate(chart as unknown as uPlot));

      // Card pointer-over gate must be set before legend hover paints emphasis.
      fireEvent.mouseEnter(screen.getByText(/Metrics/).closest('div')!.parentElement!);
      // Name → value column → legend row (owns onMouseEnter → series emphasis).
      const humidityRow = screen.getByText('Humidity').closest('[data-legend-row]')!;
      fireEvent.mouseEnter(humidityRow);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
      expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);
      expect(chart.redraw).not.toHaveBeenCalled();

      fireEvent.mouseLeave(humidityRow);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);
      expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
    });

    it('keeps the drawn line colour while a legend hover thickens it', async () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      renderChart({
        bucket: twoSeries,
        strokeColors: { '1/1/1': '#112233', '1/1/2': '#445566' },
      });
      const seriesOpts = [
        {},
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#112233', _paths: {}, _stroke: '#112233' },
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#445566', _paths: {}, _stroke: '#445566' },
      ];
      const chart = {
        root: document.createElement('div'),
        series: seriesOpts,
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
      };
      act(() => latest().onCreate(chart as unknown as uPlot));
      const strokeAt = (seriesIdx: number) => {
        const stroke = seriesOpts[seriesIdx].stroke as unknown;
        return typeof stroke === 'function' ? (stroke as () => string)() : stroke;
      };

      fireEvent.mouseEnter(screen.getByText(/Metrics/).closest('div')!.parentElement!);
      fireEvent.mouseEnter(screen.getByText('Humidity').closest('[data-legend-row]')!);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
      expect(strokeAt(2)).toBe('#445566');
      expect(strokeAt(1)).toBe('#112233');

      fireEvent.mouseLeave(screen.getByText('Humidity').closest('[data-legend-row]')!);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
      expect(strokeAt(2)).toBe('#445566');
    });

    it('does not thicken a line on legend hover when only the value band is drawn', async () => {
      renderChart({ bandMode: 'right' });
      const seriesOpts = [
        {},
        { show: true, width: 0, stroke: () => 'transparent', _paths: {}, _stroke: 'transparent' },
      ];
      const chart = {
        root: document.createElement('div'),
        series: seriesOpts,
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
      };
      act(() => latest().onCreate(chart as unknown as uPlot));
      fireEvent.mouseEnter(screen.getByText(/Metrics/).closest('div')!.parentElement!);
      fireEvent.mouseEnter(screen.getByText('Temperature').closest('[data-legend-row]')!);
      await act(async () => {
        await Promise.resolve();
      });
      expect(seriesOpts[1].width).toBe(0);
      expect(chart.redraw).not.toHaveBeenCalled();
    });

    it('highlights the line of a selected legend GA, and a set colour thickens the series', async () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      renderChart({ bucket: twoSeries });
      const strokePath = {} as Path2D;
      const seriesOpts = [
        {},
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#aaa', _paths: { stroke: strokePath }, _stroke: '#aaa' },
        { show: true, width: CHART_SERIES_WIDTH_CSS, stroke: () => '#bbb', _paths: { stroke: strokePath }, _stroke: '#bbb' },
      ];
      const host = document.createElement('div');
      const over = document.createElement('div');
      host.appendChild(over);
      const stroke = vi.fn();
      const ctx = {
        setTransform: vi.fn(), clearRect: vi.fn(), save: vi.fn(), restore: vi.fn(),
        beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), stroke, moveTo: vi.fn(), lineTo: vi.fn(),
        lineJoin: '', lineCap: '', lineWidth: 0, strokeStyle: '', font: '',
        measureText: () => ({ width: 40 }),
      };
      const getContext = vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
      const chart = {
        root: document.createElement('div'),
        over,
        ctx: { canvas: { width: 400, height: 200, style: { width: '400px', height: '200px' } } },
        bbox: { left: 0, top: 0, width: 400, height: 200 },
        series: seriesOpts,
        data: latest().data,
        scales: { x: { min: 0, max: 10 } },
        valToPos: () => 0,
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
      };
      try {
        act(() => latest().onCreate(chart as unknown as uPlot));

        const humidityRow = screen.getByText('Humidity').closest('[data-legend-row]')!;
        fireEvent.click(humidityRow);
        expect(humidityRow).toHaveAttribute('data-legend-selected', '1');
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
        expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);
        expect(stroke).toHaveBeenCalled();
        expect(ctx.lineWidth).toBe(CHART_SERIES_WIDTH_HOVER_CSS);

        act(() => setTargetColor('1/1/2', TARGET_COLORS[1]));
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_EMPHASIS_CSS);
        expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);

        fireEvent.mouseEnter(screen.getByText(/Metrics/).closest('div')!.parentElement!);
        fireEvent.mouseEnter(humidityRow);
        await act(async () => {
          await Promise.resolve();
        });
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_EMPHASIS_CSS);
        expect(seriesOpts[1].width).toBe(CHART_SERIES_WIDTH_CSS);
        fireEvent.mouseLeave(humidityRow);
        await act(async () => {
          await Promise.resolve();
        });
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_EMPHASIS_CSS);

        act(() => resetTargetColors());
        expect(seriesOpts[2].width).toBe(CHART_SERIES_WIDTH_CSS);
      } finally {
        getContext.mockRestore();
      }
    });

    it('selects the GA under a line click, and ctrl-click adds another', () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      renderChart({ bucket: twoSeries });
      const rect = (right: number, bottom: number) => ({
        left: 0, top: 0, right, bottom, width: right, height: bottom, x: 0, y: 0, toJSON() { return {}; },
      });
      const root = document.createElement('div');
      const over = document.createElement('div');
      root.appendChild(over);
      root.getBoundingClientRect = () => rect(560, 200);
      over.getBoundingClientRect = () => rect(400, 200);
      const chart = {
        root,
        over,
        data: latest().data,
        cursor: { left: -10, top: -10 },
        select: { left: 0, top: 0, width: 0, height: 0 },
        scales: { x: { min: 0, max: 10 }, y: { min: 0, max: 50 } },
        posToVal: () => 2,
        valToPos: (v: number) => (v < 30 ? 50 : 180),
        setCursor: vi.fn(),
        setSelect: vi.fn(),
        setSeries: vi.fn(),
        redraw: vi.fn(),
        setScale: vi.fn(),
        series: [{}, { show: true }, { show: true }],
        bbox: { left: 0, top: 0, width: 400, height: 200 },
        ctx: { canvas: { width: 400, height: 200, style: {} } },
        axes: [{}, {}],
      };
      act(() => latest().onCreate(chart as unknown as uPlot));
      const clickAt = (y: number, ctrl = false) => {
        act(() => {
          root.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, clientX: 80, clientY: y, ctrlKey: ctrl }));
          root.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, clientX: 80, clientY: y, ctrlKey: ctrl }));
        });
      };
      const row = (name: string) => screen.getByText(name).closest('[data-legend-row]')!;
      clickAt(50);
      expect(row('Temperature')).toHaveAttribute('data-legend-selected', '1');
      expect(row('Humidity')).not.toHaveAttribute('data-legend-selected');
      clickAt(180, true);
      expect(row('Temperature')).toHaveAttribute('data-legend-selected', '1');
      expect(row('Humidity')).toHaveAttribute('data-legend-selected', '1');
    });

    it('cycles only the clicked GA and leaves the others visible', () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      resetTargetColors();
      setTargetColor('1/1/1', TARGET_COLORS[0]);
      setTargetColor('1/1/2', TARGET_COLORS[1]);
      try {
        renderChart({ bucket: twoSeries });
        const temp = screen.getByRole('button', { name: 'Hide Temperature' });
        const humid = screen.getByRole('button', { name: 'Hide Humidity' });
        const humidColor = humid.querySelector('span')!.style.backgroundColor;
        expect(humid.querySelector('span')!.style.width).toBe('14px');

        fireEvent.click(temp);
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Humidity' })).toBeInTheDocument();
        const humidAfter = screen.getByRole('button', { name: 'Hide Humidity' });
        expect(humidAfter.querySelector('span')!.style.width).toBe('14px');
        expect(humidAfter.querySelector('span')!.style.borderColor).toBe(humidColor);

        const cycled = screen.getByRole('button', { name: 'Hide Temperature' });
        const lineColor = cycled.querySelector('span')!.style.backgroundColor;
        fireEvent.click(cycled, { ctrlKey: true });
        const cleared = screen.getByRole('button', { name: 'Hide Temperature' });
        expect(cleared.querySelector('span')!.style.width).toBe('8px');
        expect(cleared.querySelector('span')!.style.backgroundColor).toBe(lineColor);
        expect(humidAfter.querySelector('span')!.style.width).toBe('14px');
      } finally {
        resetTargetColors();
        clearSeriesHidden(['1/1/1', '1/1/2']);
      }
    });

    it('shows a hidden legend GA with alt-click and leaves its colour', () => {
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [40, 41, 42],
            real: [true, true, true],
            dpt: '9.007',
            views: [
              { value_numeric: 40, value_formatted: '40', unit: '%' },
              { value_numeric: 41, value_formatted: '41', unit: '%' },
              { value_numeric: 42, value_formatted: '42', unit: '%' },
            ],
          },
        ],
      };
      resetTargetColors();
      setTargetColor('1/1/1', TARGET_COLORS[0]);
      setTargetColor('1/1/2', TARGET_COLORS[0]);
      try {
        renderChart({ bucket: twoSeries });
        const humid = screen.getByRole('button', { name: 'Hide Humidity' });
        const humidColor = humid.querySelector('span')!.style.borderColor;
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();

        fireEvent.click(humid, { altKey: true });
        const hidden = screen.getByRole('button', { name: 'Show Humidity' });
        expect(hidden.querySelector('span')!.style.borderColor).toBe(humidColor);
        expect(hidden).toHaveAttribute(
          'title',
          'Next colour. Ctrl-click clears it. Alt-click shows this series',
        );
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();

        fireEvent.click(hidden);
        expect(screen.getByRole('button', { name: 'Show Humidity' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();

        fireEvent.click(screen.getByRole('button', { name: 'Show Humidity' }), { altKey: true });
        const shown = screen.getByRole('button', { name: 'Hide Humidity' });
        expect(shown.querySelector('span')!.style.width).toBe('14px');
        expect(screen.getByRole('button', { name: 'Hide Temperature' })).toBeInTheDocument();
      } finally {
        resetTargetColors();
        clearSeriesHidden(['1/1/1', '1/1/2']);
      }
    });
  });

  it('keeps series data free of a synthetic now point (scale + hold plugin track the edge)', () => {
    renderChart();
    // Timestamps stay on telegrams only — clock/now moves via setScale, and the
    // hold-to-edge draw plugin paints out to the plot's right edge (like binary).
    expect(latest().data).toEqual([[1, 2, 3], [20, 21, 22]]);
    expect(latest().options.plugins?.length).toBeGreaterThanOrEqual(1);
  });

  it('keeps the chart when only the time range moves', () => {
    const view = renderChart();
    const before = latest().options.hooks;
    const dataBefore = latest().data;
    view.rerender(<MixedChart bucket={bucket} minTime={1000} maxTime={11_000} stepped={false} showDots={false} />);
    expect(latest().options.hooks).toBe(before);
    // Clock-only range move must not rewrite series data (TimelineChart parity).
    expect(latest().data).toBe(dataBefore);
  });

  it('reserves the current-value band right of the plot', () => {
    renderChart();
    expect(latest().options.padding).toEqual([8, 160, 4, 0]);
  });

  it('y-scale includes the held value from before the visible window', () => {
    // Telegrams at 1s=100°C and 6s=20°C; window starts at 5s so only 20 is in-view.
    const prior: ChartBucket = {
      ...bucket,
      timestamps: [1000, 6000],
      series: [{
        ...bucket.series[0],
        data: [100, 20],
        real: [true, true],
        views: [
          { value_numeric: 100, value_formatted: '100', unit: '°C' },
          { value_numeric: 20, value_formatted: '20', unit: '°C' },
        ],
      }],
    };
    renderChart({ bucket: prior, minTime: 5000, maxTime: 10_000 });
    const range = latest().options.scales!.y!.range as (u: uPlot, min: number, max: number) => number[];
    const [lo, hi] = range({} as uPlot, 20, 20);
    expect(lo).toBeLessThan(20);
    expect(hi).toBeGreaterThan(100);
  });


  describe('current-value markers', () => {
    const draw = () => {
      const ctx = {
        canvas: { width: 800 },
        save: vi.fn(), restore: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn(),
      };
      const u = {
        ctx,
        bbox: { left: 150, top: 8, width: 490, height: 250 },
        data: latest().data,
        valToPos: () => 100,
      } as unknown as uPlot;
      // currentValueMarkers sits after hold-to-edge + vlines, before emphasize-on-top.
      const plugins = latest().options.plugins ?? [];
      plugins[2].hooks.draw![0]!(u);
      return ctx;
    };

    it('are drawn in the band while it is on', () => {
      renderChart({ showCurrentValueBand: true });
      const ctx = draw();
      expect(ctx.moveTo).toHaveBeenCalledWith(654, 100);
      expect(ctx.lineTo).toHaveBeenCalledWith(792, 100);
      expect(ctx.stroke).toHaveBeenCalledTimes(1);
    });

    it('rolls every GA colour along a shared value', () => {
      resetTargetColors();
      setTargetColor('1/1/1', TARGET_COLORS[0]);
      setTargetColor('1/1/2', TARGET_COLORS[1]);
      const twoSeries: ChartBucket = {
        ...bucket,
        series: [
          bucket.series[0],
          {
            address: '1/1/2',
            name: 'Humidity',
            data: [20, 21, 22],
            real: [true, true, true],
            dpt: '9.007',
            views: bucket.series[0].views,
          },
        ],
      };
      try {
        renderChart({ bucket: twoSeries, showCurrentValueBand: true });
        const styles: string[] = [];
        const widths: number[] = [];
        let style = '';
        let lineWidth = 0;
        const ctx = {
          canvas: { width: 800 },
          save: vi.fn(),
          restore: vi.fn(),
          beginPath: vi.fn(),
          moveTo: vi.fn(),
          lineTo: vi.fn(),
          set strokeStyle(value: string) { style = value; },
          get strokeStyle() { return style; },
          set lineWidth(value: number) { lineWidth = value; },
          get lineWidth() { return lineWidth; },
          stroke: vi.fn(() => { styles.push(style); widths.push(lineWidth); }),
        };
        const u = {
          ctx,
          bbox: { left: 150, top: 8, width: 490, height: 250 },
          data: latest().data,
          series: [{}, { width: CHART_SERIES_WIDTH_HOVER_CSS }, { width: CHART_SERIES_WIDTH_EMPHASIS_CSS }],
          valToPos: () => 100,
        } as unknown as uPlot;
        const plugins = latest().options.plugins ?? [];
        plugins[2].hooks.draw![0]!(u);
        expect(styles.slice(0, 3)).toEqual([TARGET_COLORS[0], TARGET_COLORS[1], TARGET_COLORS[0]]);
        expect(widths.slice(0, 3)).toEqual([
          CHART_SERIES_WIDTH_HOVER_CSS,
          CHART_SERIES_WIDTH_EMPHASIS_CSS,
          CHART_SERIES_WIDTH_HOVER_CSS,
        ]);
        expect(styles.length).toBeGreaterThan(3);
      } finally {
        resetTargetColors();
      }
    });

    it('are left out while it is off', () => {
      renderChart();
      expect(draw().stroke).not.toHaveBeenCalled();
    });
  });
});
