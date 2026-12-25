/**
 * Monitor row (Filter | center | Focus) width policy on window resize:
 *
 * Narrow: keep the center as stable as possible; shrink open side panes
 * equally down to each pane's own minimum; only then shrink the center.
 *
 * Widen: grow the center up to its ideal (full columns, no column-width
 * changes); then grow open side panes equally.
 */

export type MonitorSideWidth = {
  width: number;
  min: number;
};

export type MonitorRowLayout = {
  center: number;
  filter: number | null;
  focus: number | null;
};

function roundWidths(
  center: number,
  filter: number | null,
  focus: number | null,
  rowWidth: number,
): MonitorRowLayout {
  let c = Math.max(0, Math.round(center));
  const fl = filter == null ? null : Math.max(0, Math.round(filter));
  const fo = focus == null ? null : Math.max(0, Math.round(focus));
  const sum = c + (fl ?? 0) + (fo ?? 0);
  const drift = rowWidth - sum;
  if (drift !== 0) c = Math.max(0, c + drift);
  return { center: c, filter: fl, focus: fo };
}

/** Take `amount` px equally from sides that are still above their mins. */
export function shrinkSidesEqual(
  filter: MonitorSideWidth | null,
  focus: MonitorSideWidth | null,
  amount: number,
): { filter: number | null; focus: number | null; remaining: number } {
  let left = Math.max(0, amount);
  let fl = filter?.width ?? null;
  let fo = focus?.width ?? null;
  const fMin = filter?.min ?? 0;
  const oMin = focus?.min ?? 0;

  while (left > 0.5) {
    const reducible: ('filter' | 'focus')[] = [];
    if (fl != null && fl > fMin + 0.5) reducible.push('filter');
    if (fo != null && fo > oMin + 0.5) reducible.push('focus');
    if (reducible.length === 0) break;
    const share = left / reducible.length;
    let taken = 0;
    for (const id of reducible) {
      if (id === 'filter' && fl != null) {
        const next = Math.max(fMin, fl - share);
        taken += fl - next;
        fl = next;
      } else if (id === 'focus' && fo != null) {
        const next = Math.max(oMin, fo - share);
        taken += fo - next;
        fo = next;
      }
    }
    if (taken < 0.5) break;
    left -= taken;
  }
  return { filter: fl, focus: fo, remaining: Math.max(0, left) };
}

/** Add `amount` px equally across open sides. */
export function growSidesEqual(
  filter: number | null,
  focus: number | null,
  amount: number,
  maxSide: number,
): { filter: number | null; focus: number | null; remaining: number } {
  let left = Math.max(0, amount);
  let fl = filter;
  let fo = focus;

  while (left > 0.5) {
    const growable: ('filter' | 'focus')[] = [];
    if (fl != null && fl < maxSide - 0.5) growable.push('filter');
    if (fo != null && fo < maxSide - 0.5) growable.push('focus');
    if (growable.length === 0) break;
    const share = left / growable.length;
    let given = 0;
    for (const id of growable) {
      if (id === 'filter' && fl != null) {
        const next = Math.min(maxSide, fl + share);
        given += next - fl;
        fl = next;
      } else if (id === 'focus' && fo != null) {
        const next = Math.min(maxSide, fo + share);
        given += next - fo;
        fo = next;
      }
    }
    if (given < 0.5) break;
    left -= given;
  }
  return { filter: fl, focus: fo, remaining: Math.max(0, left) };
}

/**
 * Apply a row-width change to the previous layout, honouring shrink/grow
 * priorities. `centerIdeal` is only a grow target (never forces the center
 * narrower when the row stays the same size).
 */
export function resizeMonitorRow(input: {
  rowWidth: number;
  prev: MonitorRowLayout;
  centerMin: number;
  centerIdeal: number;
  /** Previous ideal — pull from sides only when this rises (more columns). */
  prevCenterIdeal?: number;
  filterMin: number;
  focusMin: number;
  maxSide?: number;
}): MonitorRowLayout {
  const maxSide = input.maxSide ?? Number.POSITIVE_INFINITY;
  const rowWidth = Math.max(0, input.rowWidth);
  const centerMin = Math.max(0, input.centerMin);
  const centerIdeal = Math.max(centerMin, input.centerIdeal);
  const prevIdeal = input.prevCenterIdeal ?? centerIdeal;

  const filterOpen = input.prev.filter != null;
  const focusOpen = input.prev.focus != null;

  if (!filterOpen && !focusOpen) {
    return { center: Math.round(rowWidth), filter: null, focus: null };
  }

  let center = Math.max(centerMin, input.prev.center);
  let filter = filterOpen
    ? Math.max(input.filterMin, input.prev.filter as number)
    : null;
  let focus = focusOpen
    ? Math.max(input.focusMin, input.prev.focus as number)
    : null;

  const prevTotal = center + (filter ?? 0) + (focus ?? 0);
  const delta = rowWidth - prevTotal;

  if (delta < -0.5) {
    const shrunk = shrinkSidesEqual(
      filter == null ? null : { width: filter, min: input.filterMin },
      focus == null ? null : { width: focus, min: input.focusMin },
      -delta,
    );
    filter = shrunk.filter;
    focus = shrunk.focus;
    if (shrunk.remaining > 0.5) {
      center = Math.max(centerMin, center - shrunk.remaining);
    }
  } else if (delta > 0.5) {
    let left = delta;
    const towardIdeal = Math.max(0, centerIdeal - center);
    const giveCenter = Math.min(left, towardIdeal);
    center += giveCenter;
    left -= giveCenter;
    if (left > 0.5) {
      const grown = growSidesEqual(filter, focus, left, maxSide);
      filter = grown.filter;
      focus = grown.focus;
      if (grown.remaining > 0.5) center += grown.remaining;
    }
  }

  // Steal from sides only when the column ideal itself grew — never when the
  // user narrowed the center by dragging a side pane (that caused flicker).
  if (centerIdeal > prevIdeal + 0.5 && center < centerIdeal - 0.5) {
    const need = centerIdeal - center;
    const pulled = shrinkSidesEqual(
      filter == null ? null : { width: filter, min: input.filterMin },
      focus == null ? null : { width: focus, min: input.focusMin },
      need,
    );
    filter = pulled.filter;
    focus = pulled.focus;
    // Center is recomputed from the row width after side shrink below.
  }

  // Guarantee side mins even if the row is too narrow (center absorbs).
  if (filter != null && filter < input.filterMin) filter = input.filterMin;
  if (focus != null && focus < input.focusMin) focus = input.focusMin;
  const sideSum = (filter ?? 0) + (focus ?? 0);
  center = Math.max(centerMin, rowWidth - sideSum);

  return roundWidths(center, filter, focus, rowWidth);
}

/**
 * Build an initial layout from preferred side widths (prefs / defaults).
 * Center gets at least `centerIdeal` when the row allows it; leftover is
 * split so each open side stays as close as possible to its preferred
 * width (equal shrink/grow from preferred).
 */
export function allocateMonitorRow(input: {
  rowWidth: number;
  centerMin: number;
  centerIdeal: number;
  filter: { min: number; preferred: number } | null;
  focus: { min: number; preferred: number } | null;
  maxSide?: number;
}): MonitorRowLayout {
  const filter = input.filter == null
    ? null
    : Math.max(input.filter.min, input.filter.preferred);
  const focus = input.focus == null
    ? null
    : Math.max(input.focus.min, input.focus.preferred);
  const center = Math.max(input.centerMin, input.centerIdeal);
  return resizeMonitorRow({
    rowWidth: input.rowWidth,
    prev: { center, filter, focus },
    centerMin: input.centerMin,
    centerIdeal: input.centerIdeal,
    filterMin: input.filter?.min ?? 0,
    focusMin: input.focus?.min ?? 0,
    maxSide: input.maxSide,
  });
}
