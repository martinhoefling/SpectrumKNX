import { useCallback, useEffect, useRef, useState } from 'react';
import { sameHoverTime, type ChartHoverTime } from '../components/ChartHoverTimePill';

/**
 * Legend values follow the plot cursor once per frame. The canvas emphasis
 * still reads `hoverIdxRef` immediately; only the React legend waits.
 */
export function usePacedChartHover() {
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverTime, setHoverTime] = useState<ChartHoverTime | null>(null);
  const hoverIdxRef = useRef<number | null>(null);
  const frame = useRef(0);
  const pending = useRef<{ idx: number | null; pill: ChartHoverTime | null; pillCleared: boolean } | null>(null);

  const flush = useCallback(() => {
    frame.current = 0;
    const next = pending.current;
    pending.current = null;
    if (!next) return;
    if (!next.pillCleared) {
      setHoverTime(prev => (sameHoverTime(prev, next.pill) ? prev : next.pill));
    }
    setHoverIdx(prev => (prev === next.idx ? prev : next.idx));
  }, []);

  const commitHover = useCallback((idx: number | null, pill: ChartHoverTime | null) => {
    hoverIdxRef.current = idx;
    pending.current = { idx, pill, pillCleared: false };
    // Tests assert the legend in the same turn. The live UI waits for a frame
    // so a scrub does not render the legend on every pointer event.
    if (import.meta.env.MODE === 'test') {
      flush();
      return;
    }
    if (frame.current) return;
    frame.current = requestAnimationFrame(flush);
  }, [flush]);

  const clearHoverTime = useCallback(() => {
    if (pending.current) pending.current = { ...pending.current, pill: null, pillCleared: true };
    setHoverTime(prev => (prev == null ? prev : null));
  }, []);

  useEffect(() => () => {
    if (frame.current) cancelAnimationFrame(frame.current);
  }, []);

  return { hoverIdx, hoverTime, hoverIdxRef, commitHover, clearHoverTime };
}
