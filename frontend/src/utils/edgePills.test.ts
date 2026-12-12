import { describe, expect, test } from 'vitest';
import { layoutEdgePills } from './edgePills';

describe('layoutEdgePills', () => {
  test('centers the newer pill and parks marks on the right when they clear', () => {
    const box = layoutEdgePills({
      containerWidth: 800,
      newerWidth: 180,
      marksWidth: 160,
      newerHeight: 32,
      marksHeight: 28,
    });
    expect(box.newerLeft).toBe(310);
    expect(box.marksLeft).toBe(624);
    // Shared vertical center: inset 16 + half of the taller pill.
    expect(box.newerEdge + 16).toBeCloseTo(box.marksEdge + 14);
    expect(box.newerEdge).toBe(16);
    expect(box.marksEdge).toBe(18);
  });

  test('slides the newer pill left when a centered pill would cover marks', () => {
    const box = layoutEdgePills({
      containerWidth: 500,
      newerWidth: 200,
      marksWidth: 180,
      newerHeight: 30,
      marksHeight: 30,
    });
    expect(box.marksLeft).toBe(304);
    expect(box.newerLeft).toBe(96);
    expect(box.newerLeft! + 200 + 8).toBeLessThanOrEqual(box.marksLeft!);
    expect(box.newerEdge).toBe(box.marksEdge);
  });

  test('keeps both pills inside a container they cannot share without overlap', () => {
    const box = layoutEdgePills({
      containerWidth: 360,
      newerWidth: 200,
      marksWidth: 180,
      newerHeight: 30,
      marksHeight: 30,
    });
    expect(box.newerLeft).toBe(0);
    expect(box.marksLeft).toBe(180);
    expect(box.newerLeft! + 200).toBeLessThanOrEqual(360);
    expect(box.marksLeft! + 180).toBeLessThanOrEqual(360);
  });

  test('a lone newer pill stays centered and a lone marks pill stays on the right', () => {
    expect(layoutEdgePills({
      containerWidth: 400,
      newerWidth: 100,
      marksWidth: 0,
      newerHeight: 30,
      marksHeight: 0,
    }).newerLeft).toBe(150);
    expect(layoutEdgePills({
      containerWidth: 400,
      newerWidth: 0,
      marksWidth: 80,
      newerHeight: 0,
      marksHeight: 28,
    }).marksLeft).toBe(304);
  });
});
