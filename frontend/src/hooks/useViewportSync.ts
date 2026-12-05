import { useLayoutEffect } from 'react';
import { scheduleOnNextFrame } from '../utils/scheduleOnNextFrame';

/** Run `place` after layout, then coalesce scroll/resize to one pass per frame. */
export function useViewportSync(active: boolean, place: () => void) {
  useLayoutEffect(() => {
    if (!active) return;
    place();
    const onViewportChange = () => scheduleOnNextFrame(place);
    window.addEventListener('scroll', onViewportChange, true);
    window.addEventListener('resize', onViewportChange);
    return () => {
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
    };
  }, [active, place]);
}