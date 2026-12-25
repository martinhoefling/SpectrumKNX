import { describe, expect, test } from 'vitest';
import {
  allocateMonitorRow,
  growSidesEqual,
  resizeMonitorRow,
  shrinkSidesEqual,
} from './monitorRowLayout';

describe('shrinkSidesEqual', () => {
  test('takes the same amount from each side above its min', () => {
    const r = shrinkSidesEqual(
      { width: 300, min: 220 },
      { width: 300, min: 220 },
      40,
    );
    expect(r.filter).toBe(280);
    expect(r.focus).toBe(280);
    expect(r.remaining).toBe(0);
  });

  test('stops at each side\'s own minimum and returns the rest', () => {
    const r = shrinkSidesEqual(
      { width: 280, min: 260 },
      { width: 300, min: 220 },
      100,
    );
    expect(r.filter).toBe(260);
    expect(r.focus).toBe(220);
    expect(r.remaining).toBeCloseTo(0, 5);
  });

  test('a lone open side absorbs the whole shrink', () => {
    const r = shrinkSidesEqual({ width: 400, min: 220 }, null, 50);
    expect(r.filter).toBe(350);
    expect(r.focus).toBeNull();
    expect(r.remaining).toBe(0);
  });
});

describe('growSidesEqual', () => {
  test('splits growth evenly', () => {
    const r = growSidesEqual(280, 280, 40, 720);
    expect(r.filter).toBe(300);
    expect(r.focus).toBe(300);
    expect(r.remaining).toBe(0);
  });

  test('respects a side max and returns leftover', () => {
    const r = growSidesEqual(700, 700, 100, 720);
    expect(r.filter).toBe(720);
    expect(r.focus).toBe(720);
    expect(r.remaining).toBe(60);
  });
});

describe('resizeMonitorRow', () => {
  const base = {
    centerMin: 200,
    centerIdeal: 600,
    filterMin: 260,
    focusMin: 240,
  };

  test('narrowing shrinks sides equally and keeps the center stable', () => {
    const next = resizeMonitorRow({
      ...base,
      rowWidth: 1160,
      prev: { center: 600, filter: 300, focus: 300 },
    });
    // -40 total → -20 each side, center stays 600
    expect(next).toEqual({ center: 600, filter: 280, focus: 280 });
  });

  test('further narrowing hits side mins then shrinks the center', () => {
    const mid = resizeMonitorRow({
      ...base,
      rowWidth: 1100,
      prev: { center: 600, filter: 280, focus: 280 },
    });
    // need -60: filter 280→260 (−20), focus 280→240 (−40) = −60, center stays
    expect(mid.center).toBe(600);
    expect(mid.filter).toBe(260);
    expect(mid.focus).toBe(240);

    const tight = resizeMonitorRow({
      ...base,
      rowWidth: 1040,
      prev: mid,
    });
    // sides already at min (500); center loses 60 → 540
    expect(tight).toEqual({ center: 540, filter: 260, focus: 240 });
  });

  test('widening grows the center up to ideal before the sides', () => {
    const next = resizeMonitorRow({
      ...base,
      rowWidth: 1160,
      prev: { center: 500, filter: 260, focus: 240 },
    });
    // +160: center 500→600 (+100), leftover 60 → +30 each side
    expect(next).toEqual({ center: 600, filter: 290, focus: 270 });
  });

  test('widening with center already ideal grows sides equally', () => {
    const next = resizeMonitorRow({
      ...base,
      rowWidth: 1260,
      prev: { center: 600, filter: 280, focus: 280 },
    });
    expect(next).toEqual({ center: 600, filter: 330, focus: 330 });
  });

  test('pulls from sides when the center ideal rises (more columns)', () => {
    const next = resizeMonitorRow({
      ...base,
      centerIdeal: 700,
      prevCenterIdeal: 600,
      rowWidth: 1200,
      prev: { center: 600, filter: 300, focus: 300 },
    });
    // Equal pull until filter hits its higher min (260); focus gives the rest.
    expect(next).toEqual({ center: 700, filter: 260, focus: 240 });
  });

  test('does not pull from sides after a user drag left the center below ideal', () => {
    const next = resizeMonitorRow({
      ...base,
      centerIdeal: 600,
      prevCenterIdeal: 600,
      rowWidth: 1200,
      prev: { center: 500, filter: 350, focus: 350 },
    });
    expect(next).toEqual({ center: 500, filter: 350, focus: 350 });
  });

  test('closed sides leave the full row to the center', () => {
    expect(resizeMonitorRow({
      ...base,
      rowWidth: 900,
      prev: { center: 800, filter: null, focus: null },
    })).toEqual({ center: 900, filter: null, focus: null });
  });
});

describe('allocateMonitorRow', () => {
  test('grows sides equally from preferred once the center ideal is met', () => {
    const layout = allocateMonitorRow({
      rowWidth: 1400,
      centerMin: 200,
      centerIdeal: 600,
      filter: { min: 220, preferred: 320 },
      focus: { min: 220, preferred: 280 },
    });
    // preferred sum 1200 → +200 surplus → +100 each side
    expect(layout).toEqual({ center: 600, filter: 420, focus: 380 });
  });

  test('shrinks preferred sides equally when the row is tight', () => {
    const layout = allocateMonitorRow({
      rowWidth: 1000,
      centerMin: 200,
      centerIdeal: 600,
      filter: { min: 220, preferred: 300 },
      focus: { min: 220, preferred: 300 },
    });
    // Need −200; each side can only give 80 → center loses 40
    expect(layout).toEqual({ center: 560, filter: 220, focus: 220 });
  });
});
