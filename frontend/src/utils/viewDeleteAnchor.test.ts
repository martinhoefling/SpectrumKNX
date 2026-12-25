import { describe, expect, test } from 'vitest';
import { pinBoxToVisibleEdge } from './viewDeleteAnchor';

describe('pinBoxToVisibleEdge', () => {
  test('sits on the pane right edge when the pane fits', () => {
    const box = pinBoxToVisibleEdge({
      slotTop: 85,
      paneLeft: 200,
      paneRight: 1124,
      viewportWidth: 1600,
      size: 28,
    });
    expect(box).toEqual({ top: 85, left: 1096 });
  });

  test('stays on the window right edge when the pane is wider than the window', () => {
    const box = pinBoxToVisibleEdge({
      slotTop: 85,
      paneLeft: 0,
      paneRight: 441,
      viewportWidth: 315,
      size: 28,
    });
    expect(box).toEqual({ top: 85, left: 287 });
  });

  test('shifts up when the slot would hang below the window', () => {
    const box = pinBoxToVisibleEdge({
      slotTop: 900,
      paneLeft: 0,
      paneRight: 400,
      viewportWidth: 400,
      viewportHeight: 300,
      size: 28,
    });
    expect(box.top).toBe(272);
    expect(box.left).toBe(372);
  });

  test('does not hang off the left of a very narrow visible pane', () => {
    const box = pinBoxToVisibleEdge({
      slotTop: 10,
      paneLeft: 4,
      paneRight: 20,
      viewportWidth: 400,
      size: 28,
    });
    expect(box.left).toBe(4);
    expect(box.left + 28).toBeLessThanOrEqual(400);
  });
});
