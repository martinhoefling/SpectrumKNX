import { useCallback, useEffect, useRef, useState } from 'react';
import { sameHoverTime, type ChartHoverTime } from '../components/ChartHoverTimePill';

/**
 * Legend values follow the plot cursor. The time pill is batched to one paint
 * per frame. `hoverIdx` itself is applied immediately so a leave cannot be
 * overwritten by a stale frame.
 */
export function usePacedChartHover() {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<ChartHoverTime | null>(null);
  const hoverIdxRef = useRef<number | null>(null);
  const frame = useRef(0);
  const pendingPill = useRef<ChartHoverTime | null>(null);

  const flushPill = useCallback(() => {
    frame.current = 0;
    const pill = pendingPill.current;
    pendingPill.current = null;
    setHoverTime(prev => (sameHoverTime(prev, pill) ? prev : pill));
  }, []);

  const commitHover = useCallback((idx: number | null, pill: ChartHoverTime | null) => {
    hoverIdxRef.current = idx;
    setHoverIdx(prev => (prev === idx ? prev : idx));
    if (import.meta.env.MODE === 'test') {
      setHoverTime(prev => (sameHoverTime(prev, pill) ? prev : pill));
      return;
    }
    pendingPill.current = pill;
    if (frame.current) return;
    frame.current = requestAnimationFrame(flushPill);
  }, [flushPill]);

  const clearHoverTime = useCallback(() => {
    pendingPill.current = null;
    if (frame.current) cancelAnimationFrame(frame.current);
    frame.current = 0;
    setHoverIdx(prev => (prev == null ? prev : null));
    setHoverTime(prev => (prev == null ? prev : null));
  }, []);

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
  }, []);

  return { hoverIdx, hoverTime, hoverIdxRef, commitHover, clearHoverTime };
}
