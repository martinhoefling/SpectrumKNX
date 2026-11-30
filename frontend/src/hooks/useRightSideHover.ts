import { useCallback, useEffect, useId, useRef } from 'react';
import { setRightSideHoverSource, subscribeRightSideHover } from '../utils/rightSideHoverSync';

/**
 * Connects a chart to the hover state of the current-value band, which all
 * charts on screen share: while the pointer is in any chart's band, every
 * chart shows its right-edge value (TimeBrush handle / live) instead of the
 * value at its plot cursor.
 *
 * Returns the function a chart reports its own band's hover with. `onChange`
 * runs whenever the shared state (`isRightSideHoverActive`) flips.
 */
export function useRightSideHover(onChange: () => void): (hovering: boolean) => void {
  const sourceId = useId();
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  });

  useEffect(() => {
    const unsubscribe = subscribeRightSideHover(() => onChangeRef.current());
    return () => {
      unsubscribe();
      setRightSideHoverSource(sourceId, false);
    };
  }, [sourceId]);

  return useCallback(
    (hovering: boolean) => setRightSideHoverSource(sourceId, hovering),
    [sourceId],
  );
}
