import { ensureAddrActionsColumnFitPx } from './addrActionStrip';

/**
 * Auto-fit a Telegram List column from the painted cell layout (including
 * leading controls like Δt ± / context buttons) and header label/sort chrome.
 *
 * Important: cells live inside fixed column tracks. Measuring them in-flow
 * returns the track width. We therefore:
 *  1) sum multi-column grid tracks from detached, font-copied probes of each
 *     child (glyph/button + gap + value), and
 *  2) measure the whole cell as a detached probe with `fr` → `max-content`.
 */

/** Grid child may be a freeze sticky wrapper — use the inner cell. */
export function resolveColumnGridChild(child: HTMLElement): HTMLElement {
  if (child.hasAttribute('data-tt-freeze-sticky')) {
    const inner = child.firstElementChild;
    if (inner instanceof HTMLElement) return inner;
  }
  return child;
}

/** Turn `fr` / minmax tracks into `max-content` for intrinsic measure. */
export function gridTemplateToMaxContent(template: string): string {
  return template
    .trim()
    .replace(/minmax\([^)]*\)/gi, 'max-content')
    .replace(/[\d.]+fr/gi, 'max-content');
}

function clearClip(node: HTMLElement): void {
  node.style.setProperty('max-width', 'none', 'important');
  node.style.setProperty('overflow', 'visible', 'important');
  node.style.setProperty('text-overflow', 'clip', 'important');
  // Cells use minWidth:0 for ellipsis; that also collapses intrinsic measure.
  node.style.setProperty('min-width', 'max-content', 'important');
}

let measureCanvas: HTMLCanvasElement | null = null;

/** Canvas text width using a computed CSS font (px). */
export function measureTextWidthPx(text: string, font: string): number {
  if (!text) return 0;
  const approx = () => Math.ceil(text.length * 8.2);
  if (typeof document === 'undefined') return approx();
  if (/(?:^|\s)(?:\d*\.?\d+)(?:rem|em)(?:\s|$)/i.test(font)) return approx();
  measureCanvas ??= document.createElement('canvas');
  let ctx: CanvasRenderingContext2D | null;
  try {
    ctx = measureCanvas.getContext('2d');
  } catch {
    return approx();
  }
  if (!ctx) return approx();
  ctx.font = font;
  const w = ctx.measureText(text).width;
  if (!Number.isFinite(w) || (w <= 0 && text.length > 0)) return approx();
  return Math.ceil(w);
}

/** Readable text for fit floors — includes visibility:hidden facet previews. */
function fitTextOf(el: HTMLElement): string {
  // textContent keeps blank TIME/VALUE previews; innerText often drops them.
  return (el.textContent || '').replace(/\s+/g, ' ').trim();
}

function measureNodeTextFloorPx(el: HTMLElement): number {
  const texts: { text: string; font: string }[] = [];
  const push = (node: HTMLElement, text: string) => {
    if (!text) return;
    const cs = getComputedStyle(node);
    texts.push({
      text,
      font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
    });
  };

  // Value toggles stack every format in one grid cell — floor is the widest.
  if (el.classList.contains('tt-value-toggle') && el.children.length > 0) {
    for (const child of Array.from(el.children)) {
      if (!(child instanceof HTMLElement)) continue;
      push(child, fitTextOf(child));
    }
  } else {
    push(el, fitTextOf(el));
  }

  let max = 0;
  for (const { text, font } of texts) {
    max = Math.max(max, measureTextWidthPx(text, font));
  }
  return max;
}

/**
 * Floor from painted line text (facet toggles / cell lines) using live fonts.
 * Covers both TIME/VALUE facet rows and Source/Target address + name lines,
 * including blank-facet invisible previews.
 */
export function measurePaintedTextFloorPx(cell: HTMLElement): number {
  const pad = horizontalPaddingPx(getComputedStyle(cell));
  let max = 0;
  const nodes = cell.querySelectorAll<HTMLElement>('.tt-facet-toggle, [data-tt-cell-line]');
  for (const el of nodes) {
    max = Math.max(max, measureNodeTextFloorPx(el));
  }
  // +2px: subpixel / tabular-nums vs canvas; facet toggle has ±0.15rem pad.
  return max > 0 ? Math.ceil(max + pad + 2) : 0;
}

/**
 * Max of each direct child line (two-line TIME / VALUE / Source / Target cells).
 * Skips Δt-style multi-column grids (handled by measureGridChildrenSumPx).
 */
export function measureStackedLinesPx(cell: HTMLElement): number {
  const cs = getComputedStyle(cell);
  const cols = gridColumnCount(cs);
  const kids = Array.from(cell.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement,
  );
  // Δt: 2-col × 2-row → four grid children; use grid-sum instead.
  if (cols >= 2 && kids.length >= cols * 2) return 0;
  if (kids.length === 0) return 0;
  const pad = horizontalPaddingPx(cs);
  let max = 0;
  for (const kid of kids) {
    // Probe the line chrome + its own facet/cell-line text (both rows matter).
    max = Math.max(
      max,
      measureDetachedProbePx(kid),
      measurePaintedTextFloorPx(kid),
    );
  }
  return Math.ceil(max + pad);
}

function copyPaintFonts(from: Element, to: Element): void {
  if (from instanceof HTMLElement && to instanceof HTMLElement) {
    const cs = getComputedStyle(from);
    to.style.fontFamily = cs.fontFamily;
    to.style.fontSize = cs.fontSize;
    to.style.fontWeight = cs.fontWeight;
    to.style.fontStyle = cs.fontStyle;
    to.style.fontVariantNumeric = cs.fontVariantNumeric;
    to.style.letterSpacing = cs.letterSpacing;
    to.style.lineHeight = cs.lineHeight;
    to.style.boxSizing = cs.boxSizing;
  }
  const a = from.children;
  const b = to.children;
  for (let i = 0; i < a.length && i < b.length; i++) {
    copyPaintFonts(a[i]!, b[i]!);
  }
}

function horizontalPaddingPx(cs: CSSStyleDeclaration): number {
  const pad = parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight);
  return Number.isFinite(pad) && pad > 0 ? pad : 0;
}

function columnGapPx(cs: CSSStyleDeclaration): number {
  const g = parseFloat(cs.columnGap || cs.gap);
  return Number.isFinite(g) && g > 0 ? g : 0;
}

function gridColumnCount(cs: CSSStyleDeclaration): number {
  const parts = cs.gridTemplateColumns.split(/\s+/).filter(Boolean);
  if (parts.length === 0 || parts[0] === 'none') return 0;
  return parts.length;
}

/** Leading ± / context track in the Δt body cell (matches TelegramTable). */
export const DELTA_LEADING_TRACK_PX = 16;

function isDeltaCell(cell: HTMLElement): boolean {
  return cell.hasAttribute('data-tt-delta-cell');
}

/**
 * Declared leading-track floor for a Δt cell. Fit must use this (not glyph
 * content width): live layout keeps a fixed 16px track + 1fr value column.
 */
export function deltaLeadingTrackPx(cell: HTMLElement): number {
  if (!isDeltaCell(cell)) return 0;
  return DELTA_LEADING_TRACK_PX;
}

/**
 * Detached probe of `el` with fonts copied from the live node so mono/tabular
 * metrics match the table. Parent column tracks cannot constrain the result.
 */
export function measureDetachedProbePx(el: HTMLElement): number {
  const cs = getComputedStyle(el);
  const host = document.createElement('div');
  host.style.cssText = [
    'position:absolute',
    'left:-100000px',
    'top:0',
    'width:max-content',
    'max-width:none',
    'height:auto',
    'overflow:visible',
    'pointer-events:none',
    'visibility:hidden',
  ].join(';');

  const clone = el.cloneNode(true) as HTMLElement;
  copyPaintFonts(el, clone);
  clearClip(clone);
  for (const node of Array.from(clone.querySelectorAll<HTMLElement>('*'))) {
    clearClip(node);
    if (node.style.marginLeft === 'auto') node.style.marginLeft = '0';
    if (node.style.marginRight === 'auto') node.style.marginRight = '0';
  }

  // Preserve layout mode + gaps/padding from the live cell.
  clone.style.display = cs.display;
  clone.style.boxSizing = 'border-box';
  clone.style.paddingLeft = cs.paddingLeft;
  clone.style.paddingRight = cs.paddingRight;
  clone.style.paddingTop = cs.paddingTop;
  clone.style.paddingBottom = cs.paddingBottom;
  clone.style.columnGap = cs.columnGap;
  clone.style.rowGap = cs.rowGap;
  clone.style.gap = cs.gap;
  clone.style.alignItems = cs.alignItems;
  clone.style.width = 'max-content';
  clone.style.minWidth = 'max-content';
  clone.style.maxWidth = 'none';
  clone.style.height = 'auto';

  if (cs.display === 'grid' || cs.display === 'inline-grid') {
    const declared = el.style.gridTemplateColumns;
    const n = Math.max(
      declared ? 2 : 0,
      gridColumnCount(cs),
    );
    if (isDeltaCell(el) && n >= 2) {
      // Keep the live leading-track floor; only the value track is intrinsic.
      // Twin max-content would shrink ± glyphs below 16px and under-fit.
      const lead = deltaLeadingTrackPx(el);
      clone.style.gridTemplateColumns = `minmax(${lead}px, max-content) max-content`;
    } else if (n > 1) {
      clone.style.gridTemplateColumns = Array.from({ length: n }, () => 'max-content').join(' ');
    }
    for (const btn of Array.from(clone.querySelectorAll<HTMLElement>('[data-context-flag], .tt-context-edge-slot'))) {
      btn.style.setProperty('opacity', '1', 'important');
      btn.style.setProperty('visibility', 'visible', 'important');
      // Keep declared control size if present.
      const live = el.querySelector('[data-context-flag], .tt-context-edge-slot');
      if (live instanceof HTMLElement && live.style.width) {
        btn.style.width = live.style.width;
        btn.style.height = live.style.height || live.style.width;
      }
    }
  }

  // Facet / cell lines: force content width (inline max-content can still be capped).
  // Keep `.tt-value-toggle` as inline-grid so stacked VALUE formats share one
  // box (= max of decoded/hex/bin); flattening to inline-block under-measured
  // when only the visible format contributed to text floors.
  for (const node of Array.from(clone.querySelectorAll<HTMLElement>('.tt-facet-toggle, [data-tt-cell-line]'))) {
    node.style.setProperty('width', 'max-content', 'important');
    if (!node.classList.contains('tt-value-toggle')) {
      node.style.setProperty('display', 'inline-block', 'important');
    } else {
      node.style.setProperty('display', 'inline-grid', 'important');
      for (const child of Array.from(node.children)) {
        if (child instanceof HTMLElement) {
          child.style.setProperty('grid-area', '1 / 1', 'important');
        }
      }
    }
  }

  host.appendChild(clone);
  document.body.appendChild(host);
  const rect = clone.getBoundingClientRect().width;
  const w = Math.ceil(Math.max(host.offsetWidth, clone.offsetWidth, clone.scrollWidth, rect));
  host.remove();
  return Math.max(0, w);
}

/**
 * Floor for multi-column cell grids: per row, sum natural widths of each grid
 * child + column gaps + cell padding. Captures Δt ± / 16px context + value.
 */
export function measureGridChildrenSumPx(cell: HTMLElement): number {
  const cs = getComputedStyle(cell);
  if (cs.display !== 'grid' && cs.display !== 'inline-grid') return 0;
  const colCount = gridColumnCount(cs);
  if (colCount < 2) return 0;

  const gap = columnGapPx(cs);
  const pad = horizontalPaddingPx(cs);
  const leadFloor = deltaLeadingTrackPx(cell);
  const kids = Array.from(cell.children).filter(
    (c): c is HTMLElement => c instanceof HTMLElement,
  );
  if (kids.length === 0) return 0;

  const rows = Math.ceil(kids.length / colCount);
  let max = 0;
  for (let r = 0; r < rows; r++) {
    let rowW = 0;
    for (let c = 0; c < colCount; c++) {
      const kid = kids[r * colCount + c];
      if (!kid) continue;
      const natural = measureGridChildNaturalPx(kid);
      // Δt leading column is a fixed track — never fit below that floor when
      // the ± glyph alone measures narrower than the track.
      rowW += c === 0 && leadFloor > 0 ? Math.max(natural, leadFloor) : natural;
      if (c < colCount - 1) rowW += gap;
    }
    max = Math.max(max, rowW);
  }
  return Math.ceil(max + pad);
}

/**
 * Explicit Δt floor: leading track + gap + widest value line + cell padding.
 * Keeps measurePaintedTextFloorPx (value-only) from winning a too-narrow fit.
 */
export function measureDeltaCellFloorPx(cell: HTMLElement): number {
  if (!isDeltaCell(cell)) return 0;
  const cs = getComputedStyle(cell);
  const lead = deltaLeadingTrackPx(cell);
  const gap = columnGapPx(cs);
  const pad = horizontalPaddingPx(cs);
  let maxVal = 0;
  for (const line of cell.querySelectorAll<HTMLElement>('[data-tt-cell-line]')) {
    maxVal = Math.max(maxVal, measureNodeTextFloorPx(line));
  }
  if (maxVal <= 0) return 0;
  return Math.ceil(lead + gap + maxVal + pad);
}

/** Natural width of one grid child (button, glyph, or value stack). */
export function measureGridChildNaturalPx(el: HTMLElement): number {
  // Explicit px control size (Δt context buttons are width/height 16).
  if (el.style.width && el.style.width.endsWith('px')) {
    const n = parseFloat(el.style.width);
    if (Number.isFinite(n) && n > 0) return Math.ceil(n);
  }
  if (el.hasAttribute('data-context-flag')) {
    const w = el.getBoundingClientRect().width;
    return Math.ceil(Math.max(16, w || 0));
  }
  return measureDetachedProbePx(el);
}

/** @deprecated Prefer measureDetachedProbePx / measureCellContentFitPx. */
export function measureUnconstrainedWidth(el: HTMLElement): number {
  return measureDetachedProbePx(el);
}

/** @deprecated alias */
export function measureIntrinsicWidth(el: HTMLElement): number {
  return measureDetachedProbePx(el);
}

/**
 * One cell’s fit width: max of whole-cell probe, multi-column track sum,
 * both stacked lines (TIME/VALUE/Source/Target), painted facet / cell-line
 * text floors (including blank-facet previews and stacked VALUE formats),
 * and the explicit Δt leading-track floor.
 */
export function measureCellContentFitPx(cell: HTMLElement): number {
  const whole = measureDetachedProbePx(cell);
  const gridSum = measureGridChildrenSumPx(cell);
  const stacked = measureStackedLinesPx(cell);
  const textFloor = measurePaintedTextFloorPx(cell);
  const deltaFloor = measureDeltaCellFloorPx(cell);
  return Math.max(whole, gridSum, stacked, textFloor, deltaFloor);
}

/**
 * Mounted body cells for `colIndex`: max natural content width.
 */
export function measureMountedBodyFitPx(
  root: HTMLElement,
  colIndex: number,
): number {
  let max = 0;
  root.querySelectorAll<HTMLElement>('[data-row-cells]').forEach(rowCells => {
    const grid = rowCells.querySelector(':scope > div');
    if (!(grid instanceof HTMLElement)) return;
    const child = grid.children[colIndex];
    if (!(child instanceof HTMLElement)) return;
    const cell = resolveColumnGridChild(child);
    if (cell.hasAttribute('data-repeat-blank')) return;
    max = Math.max(max, measureCellContentFitPx(cell));
  });
  return max;
}

/**
 * Header label + sort band only (not the QF power row / inputs).
 */
export function measureMountedHeaderFitPx(
  root: HTMLElement,
  colIndex: number,
): number {
  let max = 0;
  root.querySelectorAll<HTMLElement>('[data-tt-col-header] .header-col').forEach((header, i) => {
    if (i !== colIndex) return;
    const bands = Array.from(header.children).filter(
      (c): c is HTMLElement => (
        c instanceof HTMLElement && !c.classList.contains('col-resize-handle')
      ),
    );
    for (const band of bands.slice(0, 2)) {
      max = Math.max(max, measureDetachedProbePx(band));
    }
  });
  return max;
}

/** @deprecated */
export function measureMountedColumnFitPx(
  root: HTMLElement,
  colIndex: number,
): number {
  return Math.max(
    measureMountedHeaderFitPx(root, colIndex),
    measureMountedBodyFitPx(root, colIndex),
  );
}

export function clampColumnFitWidth(measured: number, minWidth: number): number {
  return Math.max(minWidth, Math.ceil(measured));
}

/** True when any mounted body cell in the column paints the addr action strip. */
export function columnHasAddrActionsPainted(
  root: HTMLElement,
  colIndex: number,
): boolean {
  let found = false;
  root.querySelectorAll<HTMLElement>('[data-row-cells]').forEach(rowCells => {
    if (found) return;
    const grid = rowCells.querySelector(':scope > div');
    if (!(grid instanceof HTMLElement)) return;
    const child = grid.children[colIndex];
    if (!(child instanceof HTMLElement)) return;
    const cell = resolveColumnGridChild(child);
    if (cell.querySelector('.tt-addr-actions')) found = true;
  });
  return found;
}

/**
 * Auto-fit from rendered presentation: mounted cells (+ leading controls) and
 * header label/sort. Optional `addrActions` reserves Source/Target icon strip
 * width even when the strip is currently hidden for lack of space.
 */
export function fitTelegramColumnWidthPx(opts: {
  root: HTMLElement;
  colIndex: number;
  minWidth: number;
  addrActions?: {
    iconCount: number;
    withSend?: boolean;
  };
}): number {
  const body = measureMountedBodyFitPx(opts.root, opts.colIndex);
  const header = measureMountedHeaderFitPx(opts.root, opts.colIndex);
  let measured = Math.max(body, header);
  if (opts.addrActions && opts.addrActions.iconCount > 0) {
    measured = ensureAddrActionsColumnFitPx({
      measuredPx: measured,
      iconCount: opts.addrActions.iconCount,
      withSend: opts.addrActions.withSend,
      actionsPainted: columnHasAddrActionsPainted(opts.root, opts.colIndex),
    });
  }
  // Extra px so mono/tabular time lines do not ellipsize after rounding.
  return clampColumnFitWidth(measured > 0 ? measured + 4 : measured, opts.minWidth);
}

export type FitColumnSpec = { id: string; minWidth: number };

/**
 * Apply a content-fit width to one column, preferring a constant table width:
 * steal/give from columns to the right (never below each minWidth — keeps
 * resize handles separately operable). The fitted column is never clamped
 * below its content fit: if the right side cannot fund the growth, the table
 * widens instead.
 */
export function applyFitKeepTotalWidth(input: {
  widths: Record<string, number>;
  visibleCols: readonly FitColumnSpec[];
  fitIndex: number;
  fittedPx: number;
  widthFor: (id: string) => number;
}): Record<string, number> {
  const { visibleCols, fitIndex, widthFor } = input;
  if (fitIndex < 0 || fitIndex >= visibleCols.length) return { ...input.widths };

  const next: Record<string, number> = { ...input.widths };
  for (const c of visibleCols) {
    if (next[c.id] == null) next[c.id] = widthFor(c.id);
  }

  const col = visibleCols[fitIndex]!;
  const current = widthFor(col.id);
  const desired = Math.max(col.minWidth, Math.ceil(input.fittedPx));
  const grow = desired - current; // + = needs space from the right
  next[col.id] = desired;

  if (grow === 0) return next;

  const right = visibleCols.slice(fitIndex + 1);
  const pool = right.length > 0 ? right : visibleCols.filter((_, i) => i !== fitIndex);

  if (grow > 0) {
    let need = grow;
    for (const c of pool) {
      const w = next[c.id] ?? widthFor(c.id);
      const canTake = Math.max(0, w - c.minWidth);
      const take = Math.min(canTake, need);
      if (take > 0) next[c.id] = w - take;
      need -= take;
      if (need <= 0) break;
    }
    // Remaining `need` widens the table — never shrink the fitted column.
  } else {
    const give = -grow;
    const sink = pool[0];
    if (sink) {
      next[sink.id] = (next[sink.id] ?? widthFor(sink.id)) + give;
    }
  }
  return next;
}
