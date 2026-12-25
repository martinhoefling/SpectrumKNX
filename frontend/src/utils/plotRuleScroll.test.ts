import { describe, expect, test } from 'vitest';
import { clipPlotRuleSpans } from './plotRuleScroll';

describe('clipPlotRuleSpans', () => {
  const raw = [
    { top: 40, height: 120 },
    { top: 200, height: 80 },
  ];

  test('leaves spans put when the scroll has not moved', () => {
    expect(clipPlotRuleSpans(raw, 100, 100, 0, 500)).toEqual(raw);
  });

  test('shifts with the scroll and clips to the scroller', () => {
    // Content moved up 50px. The first span now starts above the scroller.
    expect(clipPlotRuleSpans(raw, 100, 150, 0, 220)).toEqual([
      { top: 0, height: 110 },
      { top: 150, height: 70 },
    ]);
  });

  test('keeps a span that scrolled away so the node list stays stable', () => {
    expect(clipPlotRuleSpans(raw, 0, 300, 0, 200)).toEqual([
      { top: 0, height: 0 },
      { top: 0, height: 0 },
    ]);
  });
});
