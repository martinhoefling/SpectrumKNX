/** Dash length of one GA colour along a shared value line, in CSS px. */
export const VALUE_BAND_COLOR_DASH_CSS = 12;

export type ValueBandMark = { y: number; color: string; width: number };

export type ValueBandStroke = { color: string; width: number };

export type ValueBandRun = { y: number; x1: number; x2: number; color: string; width: number };

/**
 * Marks that land on the same pixel share one line. Order inside a group is
 * the order the marks were given (legend order).
 */
export function groupValueBandMarks(marks: readonly ValueBandMark[]): { y: number; strokes: ValueBandStroke[] }[] {
  const groups: { anchor: number; y: number; strokes: ValueBandStroke[] }[] = [];
  for (const mark of marks) {
    const stroke = { color: mark.color, width: mark.width };
    const group = groups.find((item) => Math.abs(item.anchor - mark.y) < 1);
    if (group) group.strokes.push(stroke);
    else groups.push({ anchor: mark.y, y: Math.round(mark.y), strokes: [stroke] });
  }
  return groups.map(({ y, strokes }) => ({ y, strokes }));
}

/**
 * One colour fills the whole span. Several colours take turns along it, then
 * repeat, so each GA stays visible on a shared value.
 */
export function valueBandColorRuns(
  x1: number,
  x2: number,
  y: number,
  strokes: readonly ValueBandStroke[],
  dashPx: number,
): ValueBandRun[] {
  if (strokes.length === 0 || !(x2 > x1)) return [];
  if (strokes.length === 1) return [{ y, x1, x2, color: strokes[0]!.color, width: strokes[0]!.width }];
  const dash = Math.max(1, dashPx);
  const runs: ValueBandRun[] = [];
  let x = x1;
  let i = 0;
  while (x < x2) {
    const next = Math.min(x2, x + dash);
    const stroke = strokes[i % strokes.length]!;
    runs.push({ y, x1: x, x2: next, color: stroke.color, width: stroke.width });
    x = next;
    i += 1;
  }
  return runs;
}
