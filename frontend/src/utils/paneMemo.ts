/** Props every side pane shares with its `memo` comparator. */
export interface PaneMemoProps {
  /**
   * The pane is on screen. A closed pane stays mounted at zero width, so that
   * it keeps its scroll position and local state. Absent counts as on screen.
   */
  active?: boolean;
  /** Option counts. They change with every tally of the telegram buffer. */
  counts?: unknown;
  /** Live buffer (Association pairs). Same skip-while-closed rule as counts. */
  telegrams?: unknown;
}

/**
 * `memo` comparator of the side panes (Filter, Focus).
 *
 * Props are compared one by one, as `memo` does, with one exception: while the
 * pane is closed a change of buffer-driven props alone does not render it
 * (`counts`, `filteredCounts`, `telegrams`). The pane lists every address of
 * the project, and those props are the ones that change with the telegram
 * stream. It reads the current values in the render that opens it, since
 * `active` changes then.
 */
export function panePropsEqual<P extends PaneMemoProps>(prev: P, next: P): boolean {
  const closed = prev.active === false && next.active === false;
  const prevKeys = Object.keys(prev) as (keyof P)[];
  const nextKeys = Object.keys(next) as (keyof P)[];
  if (prevKeys.length !== nextKeys.length) return false;
  for (const key of nextKeys) {
    if (closed && (key === 'counts' || key === 'filteredCounts' || key === 'telegrams')) continue;
    if (!Object.hasOwn(prev, key) || !Object.is(prev[key], next[key])) return false;
  }
  return true;
}
