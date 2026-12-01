import { describe, expect, test } from 'vitest';
import { foldOptsFromEvent } from './ChartSectionLabel';

describe('foldOptsFromEvent', () => {
  test('plain click has no modifiers', () => {
    expect(foldOptsFromEvent({ altKey: false, ctrlKey: false, metaKey: false })).toBeUndefined();
  });

  test('Ctrl/Cmd sets all', () => {
    expect(foldOptsFromEvent({ altKey: false, ctrlKey: true, metaKey: false })).toEqual({ all: true });
    expect(foldOptsFromEvent({ altKey: false, ctrlKey: false, metaKey: true })).toEqual({ all: true });
  });

  test('Alt sets deep and combines with Ctrl', () => {
    expect(foldOptsFromEvent({ altKey: true, ctrlKey: false, metaKey: false })).toEqual({ deep: true });
    expect(foldOptsFromEvent({ altKey: true, ctrlKey: true, metaKey: false })).toEqual({ all: true, deep: true });
  });
});
