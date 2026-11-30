import { describe, expect, it } from 'vitest';
import { fitImageToPage } from './exportVizPdf';

describe('fitImageToPage', () => {
  it('fits a wide chart to landscape width, top-aligned', () => {
    const pageW = 297;
    const pageH = 210;
    const box = fitImageToPage(1200, 300, pageW, pageH, 10);
    expect(box.w).toBeCloseTo(277, 5);
    expect(box.h).toBeCloseTo(277 * (300 / 1200), 5);
    expect(box.x).toBeCloseTo(10, 5);
    expect(box.y).toBe(10);
  });

  it('fits a tall image to page height', () => {
    const box = fitImageToPage(100, 400, 297, 210, 10);
    expect(box.h).toBeCloseTo(190, 5);
    expect(box.w).toBeCloseTo(190 * (100 / 400), 5);
  });
});
