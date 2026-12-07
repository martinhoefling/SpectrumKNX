import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import type uPlot from 'uplot';

/**
 * Runs `onAfterCreate` once uplot-react has finished its effects for the commit
 * that (re)created the chart. Pass the returned function to `onCreate`.
 *
 * uplot-react 1.2.4 rebuilds the chart from the *previous* data when options and
 * data change in one render, then calls `setData(data, false)` and `redraw()`.
 * That redraw re-applies the x scale before uPlot's first commit, while it is
 * still null, so the time axis loses its ticks and every series disappears until
 * the next rebuild (#585). The chart's own layout effects run before uplot-react's
 * passive effects and so act on the old instance. This parent passive effect runs
 * after them, on the new one.
 */
export function useAfterChartCreate(onAfterCreate: (u: uPlot) => void): (u: uPlot) => void {
  const createdRef = useRef<uPlot | null>(null);
  const callbackRef = useRef(onAfterCreate);
  useLayoutEffect(() => {
    callbackRef.current = onAfterCreate;
  });
  useEffect(() => {
    const u = createdRef.current;
    if (!u) return;
    createdRef.current = null;
    callbackRef.current(u);
  });
  return useCallback((u: uPlot) => {
    createdRef.current = u;
  }, []);
}
