/**
 * Pack overflowable monitor ears into a bounded tab strip.
 *
 * Fixed ears + add/chevron are outside this packer. Callers force the
 * selected / targeted / first (undeletable) extras via `forceIds`.
 * When every extra fits, all stay in the strip ("+" mode). When any would
 * overflow, chevron mode keeps only forced ears — leftover extras go to the
 * menu (each deletable), not into free strip space.
 */

export type EarWidth = { id: string; widthPx: number };

export type EarStripPackInput = {
  /** Pixels left for overflowable extras (after fixed + core + add). */
  availableForExtrasPx: number;
  /** Extras in catalog order (after the core/protected ear). */
  extras: readonly EarWidth[];
  /**
   * Always keep these in the strip in chevron mode (e.g. active target /
   * ear just picked from the menu), even when they exceed the budget.
   */
  forceIds?: readonly string[];
  /** Prefer keeping these in the strip when everything still fits (MRU). */
  preferIds?: readonly string[];
  /**
   * Manual chevron (Ctrl-click "+"): use chevron packing even when every
   * extra would still fit beside the fixed ears.
   */
  forceChevron?: boolean;
  /** Shared negative margin between adjacent ears (positive number). */
  overlapPx?: number;
};

export type EarStripPackResult = {
  visibleIds: string[];
  overflowIds: string[];
  /** True when at least one extra is hidden — show chevron instead of "+". */
  useOverflowChevron: boolean;
};

const DEFAULT_OVERLAP_PX = 5.6; // 0.35rem at 16px root

/** Contribution of one ear after the first in a strip (width minus overlap). */
export function earStripContributionPx(widthPx: number, overlapPx = DEFAULT_OVERLAP_PX): number {
  return Math.max(0, widthPx - Math.max(0, overlapPx));
}

/**
 * Estimate an extra ear's natural width from its label (crosshair + pad + name).
 * Refined later from live measurements when the ear is visible.
 */
export function estimateExtraEarWidthPx(name: string): number {
  const label = Math.max(1, name.trim().length);
  // ~crosshair cluster 22 + inline pad ~16 + ~0.72rem/ch name + border
  return Math.ceil(22 + 16 + label * 7.2 + 4);
}

function totalContributionPx(ears: readonly EarWidth[], overlapPx: number): number {
  let total = 0;
  for (const ear of ears) {
    total += earStripContributionPx(ear.widthPx, overlapPx);
  }
  return total;
}

/**
 * Decide which extras stay in the strip.
 * - All fit → show all (preferIds only affect ordering intent; catalog order kept).
 * - Else chevron → only forceIds stay; every other extra goes to the menu.
 * Chevron only when the overflow list is non-empty (never for "forced over
 * budget" alone with nothing hidden).
 */
export function packEarStripExtras(input: EarStripPackInput): EarStripPackResult {
  const overlap = input.overlapPx ?? DEFAULT_OVERLAP_PX;
  const extras = input.extras;
  if (extras.length === 0) {
    return { visibleIds: [], overflowIds: [], useOverflowChevron: false };
  }

  const byId = new Map(extras.map(e => [e.id, e]));
  const force: EarWidth[] = [];
  const forceSet = new Set<string>();
  for (const id of input.forceIds ?? []) {
    const ear = byId.get(id);
    if (!ear || forceSet.has(id)) continue;
    force.push(ear);
    forceSet.add(id);
  }

  const available = input.availableForExtrasPx;
  const allFit = totalContributionPx(extras, overlap) <= available + 0.5;

  if (allFit && !input.forceChevron) {
    // preferIds reserved for future strip ordering; catalog order for now.
    void input.preferIds;
    return {
      visibleIds: extras.map(e => e.id),
      overflowIds: [],
      useOverflowChevron: false,
    };
  }

  // Chevron mode (auto overflow or manual force): only forced ears remain.
  const visibleSet = new Set(force.map(e => e.id));
  const visibleOrdered = extras.filter(e => visibleSet.has(e.id)).map(e => e.id);
  const overflowIds = extras.filter(e => !visibleSet.has(e.id)).map(e => e.id);

  return {
    visibleIds: visibleOrdered,
    overflowIds,
    // Manual force still shows chevron when nothing is hidden (only New …).
    useOverflowChevron: overflowIds.length > 0 || !!input.forceChevron,
  };
}

/**
 * Space available for overflowable extras inside a tabs strip of `tabsClientWidth`,
 * after reserving fixed ears, the core extra, and the add/chevron control.
 */
export function availableForExtrasPx(input: {
  tabsClientWidth: number;
  fixedWidths: readonly number[];
  coreExtraWidth: number;
  addWidth: number;
  overlapPx?: number;
}): number {
  const overlap = input.overlapPx ?? DEFAULT_OVERLAP_PX;
  const parts = [
    ...input.fixedWidths.map(w => Math.max(0, w)),
    Math.max(0, input.coreExtraWidth),
    Math.max(0, input.addWidth),
  ].filter(w => w > 0);
  if (parts.length === 0) return Math.max(0, input.tabsClientWidth);
  const reserved = parts.reduce((a, b) => a + b, 0) - overlap * Math.max(0, parts.length - 1);
  return Math.max(0, input.tabsClientWidth - reserved);
}

/**
 * Sum of overflowable-ear contributions, matching `packEarStripExtras`
 * (each ear pays `width - overlap`).
 */
export function extrasContributionPx(
  widthsPx: readonly number[],
  overlapPx = DEFAULT_OVERLAP_PX,
): number {
  let total = 0;
  for (const w of widthsPx) total += earStripContributionPx(w, overlapPx);
  return total;
}

/**
 * Brand-aligned status pill vs the monitor header.
 *
 * The pill stays on the brand's horizontal center in the header row. It parks
 * under the brand as soon as that box would be covered by the trailing header
 * buttons or would meet the additional tabs on the left. Ear packing does not
 * reserve pill width — once the pill leaves, extras keep the full strip.
 */
export function bufferPillShouldElevate(input: {
  pillLeft: number;
  pillRight: number;
  /** Left edge of the right-hand header buttons. Null when that cluster is absent. */
  trailingLeft: number | null;
  /** Right edge of additional tabs (not fixed ears). Null when none are shown. */
  extrasRight: number | null;
  /** Clearance before counting a touch as a collision. */
  gapPx?: number;
  /** Extra slack required before returning from under the brand. */
  hysteresisPx?: number;
}): boolean {
  if (!(input.pillRight > input.pillLeft)) return false;
  const pad = Math.max(0, input.gapPx ?? 8) + Math.max(0, input.hysteresisPx ?? 0);
  if (input.trailingLeft != null && input.pillRight + pad > input.trailingLeft + 0.5) {
    return true;
  }
  if (input.extrasRight != null && input.pillLeft - pad < input.extrasRight - 0.5) {
    return true;
  }
  return false;
}

/**
 * Hard budget for the ear strip from the header row: header width minus the
 * trailing cluster and non-tabs leading chrome (send-dock / filter spacer).
 *
 * Prefer this over `tabs.clientWidth` alone — when the strip's flex item grows
 * with its content, clientWidth === scrollWidth even while ears paint over
 * Export, so pack never enters chevron mode.
 */
export function measureEarStripBudgetPx(input: {
  headerWidthPx: number;
  trailingWidthPx: number;
  /** Widths of leading siblings that are not the tabs strip (send-dock, spacer). */
  leadingChromeWidthsPx?: readonly number[];
  gapPx?: number;
}): number {
  const gap = Math.max(0, input.gapPx ?? 8);
  const chrome = input.leadingChromeWidthsPx ?? [];
  let budget = Math.max(0, input.headerWidthPx) - Math.max(0, input.trailingWidthPx);
  if (input.trailingWidthPx > 0) budget -= gap;
  for (const w of chrome) {
    if (w <= 0) continue;
    budget -= w;
    budget -= gap;
  }
  return Math.max(0, budget);
}
