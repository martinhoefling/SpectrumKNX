import { useLayoutEffect, useRef, type MutableRefObject, type WheelEvent } from 'react';
import uPlot from 'uplot';
import { TEXT_TONE, type TextTone } from '../utils/chartChrome';
import { getChartLive } from '../utils/chartLiveScale';
import { attachPinnedTimeAxis } from '../utils/chartPointer';
import { formatAxisTime } from '../utils/timeFormat';

/**
 * Time axis parked on the chart's resize handle. The lane plot above it
 * scrolls on its own; this strip keeps the same x scale and the same
 * left/right insets so the ticks stay under the plot.
 */
export function PinnedTimeAxis({
  axisRef,
  plotRef,
  width,
  size,
  left,
  right,
  minTime,
  maxTime,
  multiDay,
  textTone,
  themeTick,
  xs,
  onTimeClick,
  onResetZoom,
  onWheel,
}: {
  axisRef: MutableRefObject<uPlot | null>;
  plotRef: MutableRefObject<uPlot | null>;
  width: number;
  size: number;
  left: number;
  right: number;
  minTime: number | null;
  maxTime: number | null;
  multiDay: boolean;
  textTone?: TextTone;
  themeTick: number;
  xs: number[];
  onTimeClick?: (ms: number) => void;
  onResetZoom?: () => void;
  onWheel?: (e: WheelEvent<HTMLDivElement>) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const rangeRef = useRef({ minTime, maxTime });
  rangeRef.current = { minTime, maxTime };
  const onTimeClickRef = useRef(onTimeClick);
  const onResetZoomRef = useRef(onResetZoom);
  onTimeClickRef.current = onTimeClick;
  onResetZoomRef.current = onResetZoom;
  const fixed = minTime != null && maxTime != null;

  const readScale = (): { min: number; max: number } | null => {
    const src = plotRef.current?.scales.x;
    if (src?.min != null && src?.max != null) return { min: src.min, max: src.max };
    const live = getChartLive();
    if (live) return { min: live[0] / 1000, max: live[1] / 1000 };
    const range = rangeRef.current;
    if (range.minTime == null || range.maxTime == null) return null;
    return { min: range.minTime / 1000, max: range.maxTime / 1000 };
  };

  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host || width < 2 || size < 2) return;
    // jsdom has no canvas. uPlot's constructor returns, then clearRect rejects.
    if (/jsdom/i.test(navigator.userAgent)) return;
    const style = getComputedStyle(document.documentElement);
    const stroke = textTone ? TEXT_TONE[textTone].dim : style.getPropertyValue('--text-dim').trim();
    const scale = readScale();
    const xData = xs.length >= 2 ? xs : [scale?.min ?? 0, scale?.max ?? (scale?.min ?? 0) + 1];
    let plot: uPlot;
    try {
      plot = new uPlot({
        width,
        height: size,
        padding: [0, right, 0, 0],
        legend: { show: false },
        cursor: { show: false, drag: { x: false, y: false, setScale: false } },
        scales: {
          x: {
            time: true,
            auto: !fixed,
            min: scale?.min,
            max: scale?.max,
          },
          y: { auto: false, range: [0, 1] },
        },
        axes: [
          {
            space: multiDay ? 95 : 55,
            size,
            stroke,
            grid: { show: false },
            values: (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDay)),
          },
          {
            size: left,
            stroke,
            grid: { show: false },
            ticks: { show: false },
            values: () => [],
          },
        ],
        series: [{}],
      }, [xData], host);
    } catch {
      host.replaceChildren();
      return;
    }
    axisRef.current = plot;
    const detach = attachPinnedTimeAxis(plot, () => plotRef.current, {
      onTimeClick: ms => onTimeClickRef.current?.(ms),
      onResetZoom: () => onResetZoomRef.current?.(),
    });
    return () => {
      detach();
      plot.destroy();
      if (axisRef.current === plot) axisRef.current = null;
    };
    // xs is pushed with setData. Scale moves are setScale on the existing plot.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width, size, left, right, multiDay, textTone, themeTick, fixed, axisRef, plotRef]);

  useLayoutEffect(() => {
    const plot = axisRef.current;
    if (!plot) return;
    if (xs.length >= 2 && plot.data[0] !== xs) plot.setData([xs]);
    const scale = readScale();
    if (!scale) return;
    const cur = plot.scales.x;
    if (cur.min === scale.min && cur.max === scale.max) return;
    plot.setScale('x', scale);
    // Re-apply after a rebuild (width / insets) and after setData, which can
    // put the axis back on the data extent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [xs, width, size, left, right, multiDay, textTone, themeTick, fixed, axisRef, plotRef]);

  return (
    <div
      ref={hostRef}
      data-time-axis=""
      onWheel={onWheel}
      style={{ height: size, flexShrink: 0, overflow: 'hidden' }}
    />
  );
}
