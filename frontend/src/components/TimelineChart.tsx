import React, { useRef, useLayoutEffect, useState, useMemo } from 'react';
import UplotReact from 'uplot-react';
import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import type { ChartBucket } from '../hooks/useChartData';
import { useThemeTick } from '../hooks/useTheme';
import { spansMultipleDays, formatAxisTime, formatFullTime } from '../utils/timeFormat';
import { labelGutterWidth } from '../utils/chartGutter';

interface TimelineChartProps {
  bucket: ChartBucket;
  minTime: number | null;
  maxTime: number | null;
  /** Draw a tick at each telegram timestamp so cyclic repeats are visible (#195). */
  showDots: boolean;
  /** When true (no active zoom), let the chart re-fit to new data so a telegram
   * that extends the range stays visible instead of falling off a frozen scale
   * (#340). When zoomed, stays false to preserve the app-controlled range (#281). */
  autoFollow?: boolean;
  onZoomRangeChange?: (value: [number, number] | null) => void;
  /** Click (not drag-select) on the chart: navigate to the telegram list around
   * this timestamp (#308). Omitted from the deps key since it's stable from callers. */
  onTimeClick?: (ms: number) => void;
  /** Left gutter shared with the other charts on screen, so all time axes
   * start at the same column. Defaults to this chart's own label gutter. */
  leftGutter?: number;
  /** Click on a GA name in the legend: show that GA's telegrams in the list (#521). */
  onGaClick?: (address: string) => void;
}

const syncCursor = uPlot.sync('knx-time-axis');

const TIMELINE_ROW_HEIGHT = 40;
const TIMELINE_ROW_GAP = 4;
const PAD_TOP = 10;
const PAD_BOTTOM = 30;
const X_AXIS_SIZE = 50;

/** Full chart height for `rows` bars. uPlot subtracts the padding and the x
 * axis from this, so the plot area is exactly the rows plus a trailing gap and
 * the lowest bar is never clipped (#536). */
function timelineChartHeight(rows: number): number {
  return PAD_TOP + rows * (TIMELINE_ROW_HEIGHT + TIMELINE_ROW_GAP) + TIMELINE_ROW_GAP + PAD_BOTTOM + X_AXIS_SIZE;
}

export const TimelineChart: React.FC<TimelineChartProps> = ({ bucket, minTime, maxTime, showDots, autoFollow = false, onZoomRangeChange, onTimeClick, leftGutter, onGaClick }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(800);
  const themeTick = useThemeTick();
  const valueRefs = useRef<(HTMLDivElement | null)[]>([]);

  // Per-series real-telegram flags, refreshed every render and read from the
  // (stable, memoized) draw plugin so dots stay correct on live updates (#195/#207).
  // Written in render so it is fresh before uPlot's child draw effect on this
  // commit; only ever read inside the imperative draw plugin, never in render.
  const realRef = useRef<boolean[][]>([]);
  // eslint-disable-next-line react-hooks/refs
  realRef.current = bucket.series.map(s => s.real);
  // Same "ref read inside a stable plugin/hook" pattern as realRef above, so a
  // new onTimeClick identity each render doesn't force the chart to rebuild.
  const onTimeClickRef = useRef(onTimeClick);
  // eslint-disable-next-line react-hooks/refs
  onTimeClickRef.current = onTimeClick;

  useLayoutEffect(() => {
    if (!containerRef.current) return;
    const obs = new ResizeObserver(entries => {
      setWidth(entries[0].contentRect.width);
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  const { series, timestamps } = bucket;
  const data: uPlot.AlignedData = [
    timestamps.map(t => t / 1000),
    ...series.map(s => s.data)
  ];

  // Show a date alongside times once the visible range crosses midnight (#281).
  const multiDay = minTime != null && maxTime != null && spansMultipleDays(minTime, maxTime);
  // Shared with the other charts on screen so all time axes line up.
  const LEFT_GUTTER = leftGutter ?? labelGutterWidth(bucket.series);

  const rowHeight = TIMELINE_ROW_HEIGHT;
  const rowGap = TIMELINE_ROW_GAP;
  const chartHeight = timelineChartHeight(series.length);

  // Rebuild `options` only on structural changes (size, theme, series identity),
  // never on data — so a new telegram updates the chart via setData rather than
  // recreating it, keeping the cursor/hover alive (#207). The draw plugin below
  // therefore reads timestamps/values from `u.data`, not from this closure.
  const structureKey = [
    width, themeTick, showDots, minTime, maxTime, LEFT_GUTTER, series.map(s => s.name).join('|'),
  ].join('§');

  const options: uPlot.Options = useMemo(() => {
    const style = getComputedStyle(document.documentElement);
    const gridStroke = style.getPropertyValue('--border-subtle').trim();
    const axisStroke = style.getPropertyValue('--text-dim').trim();

    const timelinePlugin = () => ({
      hooks: {
        draw: [(u: uPlot) => {
          const { ctx } = u;
          const { left, top, width, height } = u.bbox;
          // bbox is in canvas pixels; the row layout (and the HTML legend next
          // to it) is in CSS pixels, so scale it on HiDPI screens (#536).
          const pr = uPlot.pxRatio;
          const rowH = rowHeight * pr;
          const pitch = (rowHeight + rowGap) * pr;

          ctx.save();
          ctx.beginPath();
          ctx.rect(left, top, width, height);
          ctx.clip();

          // Read x (seconds) and y from the live uPlot data, not the closure,
          // so the plugin stays correct while `options` is kept stable (#207).
          const xs = u.data[0];
          const seriesCount = u.data.length - 1;

          for (let sIdx = 0; sIdx < seriesCount; sIdx++) {
            const yData = u.data[sIdx + 1];
            const yTop = top + sIdx * pitch + rowGap * pr;

            for (let i = 0; i < xs.length; i++) {
              const val = yData[i];
              if (val === null) continue;

              const xStart = u.valToPos(xs[i], 'x', true);
              let xEnd;
              if (i < xs.length - 1) {
                xEnd = u.valToPos(xs[i + 1], 'x', true);
              } else {
                xEnd = left + width;
              }

              if (xEnd <= xStart) continue;

              const isOn = val === 1;
              ctx.fillStyle = isOn ? '#22c55e' : '#ef4444';
              ctx.fillRect(xStart, yTop, xEnd - xStart, rowH);

              // Centre the label on the visible part of the bar, so a bar that
              // starts before or ends after the plot isn't labelled off-screen (#521).
              const visStart = Math.max(xStart, left);
              const visEnd = Math.min(xEnd, left + width);
              if (visEnd - visStart > 40 * pr) {
                ctx.fillStyle = 'white';
                ctx.font = `bold ${11 * pr}px sans-serif`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.fillText(isOn ? 'On' : 'Off', visStart + (visEnd - visStart) / 2, yTop + rowH / 2);
              }
            }

            // Telegram dots: mark each actual receipt (not forward-filled holds),
            // so cyclic same-value repeats — e.g. a 90 s "server alive" — are
            // visible as ticks along the bar (#195). `real` is read from the ref
            // so it tracks live data while `options` stay stable (#207).
            if (showDots) {
              const real = realRef.current[sIdx];
              const yMid = yTop + rowH / 2;
              for (let i = 0; i < xs.length; i++) {
                if (!real?.[i] || yData[i] === null) continue;
                const x = u.valToPos(xs[i], 'x', true);
                ctx.beginPath();
                ctx.arc(x, yMid, 2.5 * pr, 0, Math.PI * 2);
                ctx.fillStyle = 'rgba(255,255,255,0.9)';
                ctx.fill();
                ctx.lineWidth = pr;
                ctx.strokeStyle = 'rgba(0,0,0,0.55)';
                ctx.stroke();
              }
            }
          }

          ctx.restore();
        }]
      }
    });

    return {
      width,
      height: chartHeight,
      padding: [PAD_TOP, 16, PAD_BOTTOM, 0],
      cursor: {
        sync: { key: syncCursor.key },
        drag: { x: true, y: false, setScale: false }
      },
      hooks: {
        setCursor: [
          (u) => {
            const idx = u.cursor.idx;
            const isOutside = u.cursor.left == null || u.cursor.left < 0;
            series.forEach((s, sIdx) => {
              const el = valueRefs.current[sIdx];
              if (!el) return;
              const val = isOutside || idx == null ? s.data[s.data.length - 1] : s.data[idx];
              el.textContent = val === 1 ? 'On' : val === 0 ? 'Off' : '-';
              el.style.color = val === 1 ? 'var(--success)' : val === 0 ? 'var(--error)' : 'var(--text-dim)';
            });
          }
        ],
        setSelect: [
          (u) => {
            if (u.select.width > 0) {
              const min = u.posToVal(u.select.left, 'x');
              const max = u.posToVal(u.select.left + u.select.width, 'x');
              onZoomRangeChange?.([min * 1000, max * 1000]);
            }
          }
        ],
        ready: [
          (u) => {
            // Click (not drag-select) navigates to the telegram list around this
            // time (#308); a dblclick still resets the zoom. The navigation is
            // delayed past the dblclick window so the first click of a dblclick
            // doesn't fire it before the reset cancels it.
            let clickTimer: ReturnType<typeof setTimeout> | null = null;
            let downX: number | null = null;
            u.over.addEventListener('mousedown', (e) => { downX = e.clientX; });
            u.over.addEventListener('mouseup', (e) => {
              const startX = downX;
              downX = null;
              if (startX === null || Math.abs(e.clientX - startX) >= 5) return;
              const rect = u.over.getBoundingClientRect();
              const ms = u.posToVal(e.clientX - rect.left, 'x') * 1000;
              clickTimer = setTimeout(() => onTimeClickRef.current?.(ms), 250);
            });
            u.over.addEventListener('dblclick', () => {
              if (clickTimer) { clearTimeout(clickTimer); clickTimer = null; }
              onZoomRangeChange?.(null);
            });
          }
        ]
      },
      plugins: [timelinePlugin()],
      scales: {
        x: {
          time: true,
          min: minTime ? minTime / 1000 : undefined,
          max: maxTime ? maxTime / 1000 : undefined,
        },
        y: { auto: false, range: [0, 1] }
      },
      axes: [
        {
          // Wider tick spacing for the longer "MM-DD HH:mm" labels so the ruler
          // stays readable instead of overlapping when zoomed out (#314).
          space: multiDay ? 95 : 55,
          size: X_AXIS_SIZE,
          stroke: axisStroke,
          grid: { stroke: gridStroke },
          values: (_u, splits) => splits.map(v => formatAxisTime(v * 1000, multiDay))
        },
        {
          show: true,
          stroke: axisStroke,
          grid: { stroke: gridStroke },
          size: LEFT_GUTTER,
          values: () => []
        }
      ],
      series: [
        {
          value: (_u, v) => v == null ? '-' : formatFullTime(v * 1000, multiDay)
        },
        ...series.map((s) => ({
          label: s.name,
          show: false,
        }))
      ]
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [structureKey]);

  const plotTop = PAD_TOP;
  return (
    <div style={{ marginBottom: '2rem', background: 'var(--bg-inset)', padding: '1rem', borderRadius: '8px', border: '1px solid var(--border-color)', overflow: 'visible' }}>
      <h4 style={{ margin: '0 0 1rem', fontSize: '0.9rem', color: 'var(--text-main)' }}>
        Binary States Timeline
      </h4>
      <div style={{ position: 'relative', width: '100%' }}>
        {/* HTML Legend Overlay on the left */}
        <div style={{
          position: 'absolute',
          left: '8px',
          top: `${plotTop + rowGap}px`,
          width: `${LEFT_GUTTER - 16}px`,
          height: `${series.length * (rowHeight + rowGap)}px`,
          display: 'flex',
          flexDirection: 'column',
          pointerEvents: 'none',
          zIndex: 10,
        }}>
          {series.map((s, sIdx) => {
            const lastVal = s.data[s.data.length - 1];
            return (
              <div
                key={s.address}
                style={{
                  height: `${rowHeight}px`,
                  marginBottom: `${rowGap}px`,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'center',
                  fontSize: '0.75rem',
                  lineHeight: '1.2',
                }}
              >
                {/* The overlay ignores the mouse so the plot stays hoverable;
                    the name opts back in for its tooltip and click (#521). */}
                <div
                  style={{
                    fontWeight: 600,
                    color: 'var(--text-main)',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                    pointerEvents: 'auto',
                    cursor: onGaClick ? 'pointer' : undefined,
                  }}
                  title={onGaClick ? `${s.name} (${s.address}) – show telegrams` : `${s.name} (${s.address})`}
                  onClick={onGaClick ? () => onGaClick(s.address) : undefined}
                >
                  {s.name}
                </div>
                <div
                  ref={el => { valueRefs.current[sIdx] = el; }}
                  style={{
                    fontSize: '0.7rem',
                    fontWeight: 700,
                    color: lastVal === 1 ? 'var(--success)' : lastVal === 0 ? 'var(--error)' : 'var(--text-dim)',
                    marginTop: '2px',
                  }}
                >
                  {lastVal === 1 ? 'On' : lastVal === 0 ? 'Off' : '-'}
                </div>
              </div>
            );
          })}
        </div>
        <div ref={containerRef} style={{ width: '100%', overflow: 'visible' }}>
           {/* Re-fit to new data only while not zoomed (#340): keeps a new telegram
               visible instead of dropping off a frozen scale. When the user has
               zoomed, autoFollow is false so the range is preserved (#281). */}
           <UplotReact options={options} data={data} resetScales={autoFollow} />
        </div>
      </div>
      {/* Always spell out the visible window's start and end (#314). Pad the
          caption to match the plot area boundaries. */}
      {minTime != null && maxTime != null && (
        <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '0.35rem', paddingLeft: `${LEFT_GUTTER}px`, paddingRight: '16px', fontSize: '0.7rem', color: 'var(--text-dim)', fontVariantNumeric: 'tabular-nums' }}>
          <span>{formatFullTime(minTime, multiDay)}</span>
          <span>{formatFullTime(maxTime, multiDay)}</span>
        </div>
      )}
    </div>
  );
};
