export interface PlotRuleSpan {
  top: number;
  height: number;
}

/**
 * Move spans measured at `measuredScroll` to `scrollTop` and clip them to the
 * chart scroller. No layout read: scrolling only writes these tops and heights.
 * A span that has left the scroller keeps its slot with height 0 so the node
 * list does not change mid-gesture.
 */
export function clipPlotRuleSpans(
  raw: readonly PlotRuleSpan[],
  measuredScroll: number,
  scrollTop: number,
  viewTop: number,
  viewBottom: number,
): PlotRuleSpan[] {
  const dy = measuredScroll - scrollTop;
  const out: PlotRuleSpan[] = new Array(raw.length);
  for (let i = 0; i < raw.length; i++) {
    const span = raw[i]!;
    const top = span.top + dy;
    const bottom = top + span.height;
    const cTop = top < viewTop ? viewTop : top;
    const cBottom = bottom > viewBottom ? viewBottom : bottom;
    const height = cBottom - cTop;
    out[i] = height < 1 ? { top: cTop, height: 0 } : { top: cTop, height };
  }
  return out;
}
