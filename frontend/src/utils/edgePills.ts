/** Gap kept between the newer pill and the marks pill. */
export const EDGE_PILL_GAP_PX = 8;
/** Inset from the live edge and from the container sides. */
export const EDGE_PILL_INSET_PX = 16;

export interface EdgePillLayout {
  /** `null` when that pill has no width yet — caller keeps its fallback anchor. */
  newerLeft: number | null;
  marksLeft: number | null;
  /** Offset from the live edge. Both pills share one vertical center. */
  newerEdge: number;
  marksEdge: number;
}

function clamp(n: number, lo: number, hi: number): number {
  if (!(hi > lo)) return lo;
  return Math.min(hi, Math.max(lo, n));
}

/**
 * Place the newer pill (preferred: centered) and the marks pill (preferred:
 * right inset) on one row. When they would overlap, the newer pill slides
 * left, then the marks pill slides right. If the pair is wider than the
 * container they stay fully inside and overlap as little as possible.
 */
export function layoutEdgePills(input: {
  containerWidth: number;
  newerWidth: number;
  marksWidth: number;
  newerHeight: number;
  marksHeight: number;
  inset?: number;
  gap?: number;
}): EdgePillLayout {
  const inset = input.inset ?? EDGE_PILL_INSET_PX;
  const gap = input.gap ?? EDGE_PILL_GAP_PX;
  const width = Math.max(0, input.containerWidth);
  const newerW = input.newerWidth > 0 ? input.newerWidth : 0;
  const marksW = input.marksWidth > 0 ? input.marksWidth : 0;
  const newerH = input.newerHeight > 0 ? input.newerHeight : 0;
  const marksH = input.marksHeight > 0 ? input.marksHeight : 0;

  let newerEdge = inset;
  let marksEdge = inset;
  if (newerH > 0 && marksH > 0) {
    const band = Math.max(newerH, marksH);
    const mid = inset + band / 2;
    newerEdge = mid - newerH / 2;
    marksEdge = mid - marksH / 2;
  }

  const base = { newerEdge, marksEdge };
  const hasNewer = newerW > 0;
  const hasMarks = marksW > 0;
  if (!hasNewer && !hasMarks) return { newerLeft: null, marksLeft: null, ...base };

  if (hasNewer && !hasMarks) {
    const maxLeft = Math.max(0, width - newerW);
    const centered = (width - newerW) / 2;
    return {
      newerLeft: clamp(centered, Math.min(inset, maxLeft), maxLeft),
      marksLeft: null,
      ...base,
    };
  }

  if (!hasNewer && hasMarks) {
    return {
      newerLeft: null,
      marksLeft: Math.max(0, width - inset - marksW),
      ...base,
    };
  }

  const idealMarks = width - inset - marksW;
  const idealNewer = Math.max(0, (width - newerW) / 2);
  const marksFits = idealMarks >= 0 && idealMarks + marksW <= width + 0.5;
  const clears = idealNewer + newerW + gap <= idealMarks + 0.5;
  if (clears && marksFits && idealNewer + newerW <= width + 0.5) {
    const newerLeft = idealNewer < inset && inset + newerW + gap <= idealMarks + 0.5
      ? inset
      : idealNewer;
    return { newerLeft, marksLeft: idealMarks, ...base };
  }

  const marksLeft = Math.max(0, Math.min(idealMarks, Math.max(0, width - marksW)));
  const slidNewer = marksLeft - gap - newerW;
  if (slidNewer >= 0 && marksLeft + marksW <= width + 0.5) {
    return { newerLeft: slidNewer, marksLeft, ...base };
  }

  const packedMarks = Math.max(0, width - marksW);
  let packedNewer = 0;
  if (newerW + gap + marksW <= width) {
    packedNewer = clamp((width - newerW) / 2, 0, packedMarks - gap - newerW);
  }
  return { newerLeft: packedNewer, marksLeft: packedMarks, ...base };
}
