import { useLayoutEffect } from 'react';
import type uPlot from 'uplot';
import { subscribeGutterLive } from '../utils/chartGutterLive';
import { fitShareInsets } from '../utils/chartGutter';

export type LiveGutterLayout = {
  width: number;
  legendRight: number;
  wantedBand: number;
  /** uPlot axis index whose `size` is the left gutter */
  leftAxisIdx: number;
  usesSharedGutter: boolean;
};

function applyLeftAxisGutter(u: uPlot, axisIdx: number, left: number): void {
  const ax = u.axes[axisIdx] as (uPlot.Axis & { _size?: number }) | undefined;
  if (!ax) return;
  const size = Math.max(0, left);
  if (ax._size === size) return;
  ax._size = size;
  u.setSize({ width: u.width, height: u.height });
}

export function useLiveGutterPlot(
  plotRef: React.MutableRefObject<uPlot | null>,
  layoutRef: React.MutableRefObject<LiveGutterLayout>,
  afterApply?: (u: uPlot) => void,
): void {
  useLayoutEffect(() => subscribeGutterLive((gutterPx) => {
    const layout = layoutRef.current;
    if (!layout.usesSharedGutter) return;
    const u = plotRef.current;
    if (!u) return;
    const fit = fitShareInsets(layout.width, gutterPx, layout.legendRight, layout.wantedBand);
    applyLeftAxisGutter(u, layout.leftAxisIdx, fit.left);
    afterApply?.(u);
  }), [plotRef, layoutRef, afterApply]);
}