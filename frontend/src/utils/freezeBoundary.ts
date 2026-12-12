/**
 * Horizontal freeze boundary for TelegramTable: columns at/left of the
 * boundary stay sticky; columns to the right scroll.
 */

/**
 * Pref / fix marker: freeze no grid column. The icon rail stays fixed; every
 * column scrolls. Distinct from `null` (sort-default freeze).
 */
export const FIX_COLUMN_RAIL_ONLY = '';

/** Normalize stored fix pref: column id, rail-only (`''`), or sort-default (`null`). */
export function parseFixColumnPref(raw: unknown): string | null {
  if (raw === FIX_COLUMN_RAIL_ONLY) return FIX_COLUMN_RAIL_ONLY;
  if (typeof raw === 'string' && raw.length > 0) return raw;
  return null;
}

export function resolveFreezeBoundaryColId(input: {
  visibleColIds: readonly string[];
  /**
   * Explicit column-config fix marker.
   * - `null` / omitted: sort-default (rightmost sorted visible, or rail-only)
   * - `FIX_COLUMN_RAIL_ONLY` (`''`): force rail-only — no fixed grid column
   * - column id: freeze through that visible column
   */
  fixColId?: string | null;
  /** Sort keys present in the list's multi-level sortConfig (not Δt). */
  sortKeysInConfig: ReadonlySet<string>;
  /** Map col id → optional SortKey (delta has none). */
  colSortKey: Readonly<Record<string, string | undefined>>;
}): string | null {
  const visible = input.visibleColIds;
  if (visible.length === 0) return null;

  const fix = input.fixColId ?? null;
  // Explicit: no fixed grid column (icon rail only). Sort is ignored.
  if (fix === FIX_COLUMN_RAIL_ONLY) return null;
  if (fix && visible.includes(fix)) return fix;

  let rightmost: string | null = null;
  for (const id of visible) {
    const sk = input.colSortKey[id];
    if (sk && input.sortKeysInConfig.has(sk)) rightmost = id;
  }
  // No sorted column → rail-only (null). A fixed grid column is never required.
  return rightmost;
}

/**
 * Sticky `left` offsets (px) for the icon rail (0) and each frozen column.
 * Columns after the boundary are omitted from the map.
 * `edgeWidthPx` is the freeze zone width (rail + frozen columns) — the snap
 * line where scrollable columns align.
 */
export function freezeStickyLeftPx(input: {
  visibleColIds: readonly string[];
  boundaryColId: string | null;
  widthFor: (id: string) => number;
  railWidthPx: number;
}): {
  railLeftPx: number;
  railWidthPx: number;
  leftPxByColId: Record<string, number>;
  frozenColIds: string[];
  edgeWidthPx: number;
} {
  const railLeftPx = 0;
  const leftPxByColId: Record<string, number> = {};
  const frozenColIds: string[] = [];
  // Constant left fixum: always at least the icon rail.
  const rail = Math.max(0, input.railWidthPx);
  if (!input.boundaryColId || input.visibleColIds.length === 0) {
    return { railLeftPx, railWidthPx: rail, leftPxByColId, frozenColIds, edgeWidthPx: rail };
  }
  const boundaryIdx = input.visibleColIds.indexOf(input.boundaryColId);
  if (boundaryIdx < 0) {
    return { railLeftPx, railWidthPx: rail, leftPxByColId, frozenColIds, edgeWidthPx: rail };
  }

  let left = rail;
  for (let i = 0; i <= boundaryIdx; i++) {
    const id = input.visibleColIds[i];
    frozenColIds.push(id);
    leftPxByColId[id] = left;
    left += Math.max(0, input.widthFor(id));
  }
  return {
    railLeftPx,
    railWidthPx: rail,
    leftPxByColId,
    frozenColIds,
    edgeWidthPx: Math.max(rail, left),
  };
}

/**
 * Slack (px) for “preferred sheet fits the viewport”.
 *
 * Rem/subpixel rail math and monitor-row rounding can leave the scrollport a
 * few px short of the ideal sheet. Treating that as overflow unlocks
 * alone-snap, which inflates the last column to (viewport − freeze edge) and
 * paints a full H-scrollbar even though every column is already on screen.
 * Clip a few px of the last track instead of showing a phantom bar.
 */
export const SHEET_FIT_SLACK_PX = 8;

/**
 * Last visible column track width (px floor for the grid track).
 *
 * When the natural sheet (leading + preferred) already overflows the viewport,
 * floor to the viewport past the freeze edge so the last column can snap alone
 * and fill that band.
 *
 * When the natural sheet still fits, return preferred only — do **not** expand
 * to the leftover viewport in px. A `minmax(preferred, 1fr)` track absorbs
 * slack in CSS; inventing a viewport-sized px track creates a phantom
 * H-scrollbar and makes the last column magnetically dock to the freeze edge
 * without real overflow.
 *
 * Epsilon is {@link SHEET_FIT_SLACK_PX} so rem/subpixel rail math cannot
 * false-trigger snapFloor.
 */
export function lastColumnFloorForFreezeSnapPx(input: {
  preferredWidth: number;
  viewportWidthPx: number;
  freezeEdgeWidthPx: number;
  /** Rail + preferred widths of every visible column except the last. */
  leadingWidthPx: number;
}): number {
  const preferred = Math.max(0, input.preferredWidth);
  const viewport = Math.max(0, input.viewportWidthPx);
  const edge = Math.max(0, input.freezeEdgeWidthPx);
  const leading = Math.max(0, input.leadingWidthPx);
  const naturalSheet = leading + preferred;
  // Fits (or within rem/rounding slack) → no alone-snap floor, no phantom bar.
  if (naturalSheet <= viewport + SHEET_FIT_SLACK_PX) {
    return preferred;
  }
  const fitFloor = Math.max(0, viewport - leading);
  const snapFloor = Math.max(0, viewport - edge);
  return Math.max(preferred, fitFloor, snapFloor);
}

export type LastColumnTrackMode = 'flex' | 'overflow';

/**
 * How the last column is painted against the scrollport.
 *
 * - `flex`: preferred sheet fits — `minmax(preferred, 1fr)`, no H-bar, no magnet.
 * - `overflow`: preferred last column does not fit the leftover room. Keep at
 *   least preferred (alone-snap floor may grow it) so cell content is not
 *   clipped without a scrollbar — shrinking to `room` hid VALUE hex etc.
 *
 * `minWidth` is retained for callers / API compatibility; overflow is decided
 * against preferred, not minWidth. Near-fit slack ({@link SHEET_FIT_SLACK_PX})
 * avoids a phantom H-bar for rem/subpixel shortfalls.
 */
export function resolveLastColumnTrack(input: {
  preferredWidth: number;
  minWidth: number;
  viewportWidthPx: number;
  freezeEdgeWidthPx: number;
  /** Rail + preferred widths of every visible column except the last. */
  leadingWidthPx: number;
}): { trackPx: number; mode: LastColumnTrackMode } {
  const preferred = Math.max(0, input.preferredWidth);
  void input.minWidth;
  const viewport = Math.max(0, input.viewportWidthPx);
  if (viewport < 1) return { trackPx: preferred, mode: 'flex' };

  const leading = Math.max(0, input.leadingWidthPx);
  const room = viewport - leading;
  // Preferred sheet fits (rem/rounding slack included) — never unlock alone-snap
  // for a few-px shortfall (that paints a full phantom H-bar).
  if (room >= preferred - SHEET_FIT_SLACK_PX) return { trackPx: preferred, mode: 'flex' };

  return {
    trackPx: lastColumnFloorForFreezeSnapPx({
      preferredWidth: preferred,
      viewportWidthPx: viewport,
      freezeEdgeWidthPx: input.freezeEdgeWidthPx,
      leadingWidthPx: leading,
    }),
    mode: 'overflow',
  };
}

/**
 * Geometry for the floating H-bar under the scrollable (non-frozen) band.
 * Left inset = freeze edge; optional trailing inset clears the vertical
 * overview/thumb. Track + spacer share maxScroll with the main scrollport
 * (`sheetScrollWidth − viewport`).
 */
export function freezeHorizontalBarLayoutPx(input: {
  freezeEdgeWidthPx: number;
  viewportWidthPx: number;
  sheetScrollWidthPx: number;
  /** Right overlay chrome (buffer overview / v-thumb) reserved from the track. */
  trailingInsetPx?: number;
}): { edgePadPx: number; trailingPadPx: number; trackWidthPx: number; spacerWidthPx: number } {
  const viewport = Math.max(0, input.viewportWidthPx);
  const trailingPadPx = Math.max(0, Math.min(Math.max(0, input.trailingInsetPx ?? 0), viewport));
  const edgePadPx = Math.max(
    0,
    Math.min(Math.max(0, input.freezeEdgeWidthPx), Math.max(0, viewport - trailingPadPx)),
  );
  const trackWidthPx = Math.max(0, viewport - edgePadPx - trailingPadPx);
  // No visible scrollable band → no H-bar track/spacer.
  if (trackWidthPx < 1) {
    return { edgePadPx, trailingPadPx, trackWidthPx: 0, spacerWidthPx: 0 };
  }
  // spacer − track === sheet − viewport (same maxScroll as the main port).
  const spacerWidthPx = Math.max(
    trackWidthPx,
    Math.max(0, input.sheetScrollWidthPx) - edgePadPx - trailingPadPx,
  );
  return { edgePadPx, trailingPadPx, trackWidthPx, spacerWidthPx };
}

/**
 * Horizontal scrollLeft positions where each scrollable column's left edge
 * meets the frozen edge (scrollLeft 0 = first scrollable already aligned).
 */
export function freezeHorizontalSnapOffsetsPx(input: {
  visibleColIds: readonly string[];
  boundaryColId: string | null;
  widthFor: (id: string) => number;
}): number[] {
  const { visibleColIds, boundaryColId, widthFor } = input;
  if (!boundaryColId || visibleColIds.length === 0) return [0];
  const bi = visibleColIds.indexOf(boundaryColId);
  if (bi < 0 || bi >= visibleColIds.length - 1) return [0];
  const snaps = [0];
  let acc = 0;
  for (let i = bi + 1; i < visibleColIds.length - 1; i++) {
    acc += Math.max(0, widthFor(visibleColIds[i]));
    snaps.push(acc);
  }
  return snaps;
}

/**
 * Magnetic snap: pull `scrollLeft` to the nearest freeze-edge column snap when
 * within `magnetPx` (omit / Infinity = always nearest). Clamped to `[0, maxScroll]`.
 */
export function magnetSnapScrollLeft(
  scrollLeft: number,
  snaps: readonly number[],
  opts?: { maxScroll?: number; magnetPx?: number },
): number {
  const maxScroll = Math.max(0, opts?.maxScroll ?? Number.POSITIVE_INFINITY);
  const clamped = Math.max(0, Math.min(maxScroll, scrollLeft));
  if (snaps.length === 0) return clamped;
  let best = snaps[0];
  let bestDist = Math.abs(best - clamped);
  for (let i = 1; i < snaps.length; i++) {
    const s = snaps[i];
    const d = Math.abs(s - clamped);
    if (d < bestDist) {
      bestDist = d;
      best = s;
    }
  }
  const magnet = opts?.magnetPx;
  if (magnet != null && Number.isFinite(magnet) && bestDist > magnet) return clamped;
  return Math.max(0, Math.min(maxScroll, best));
}
