import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, test } from 'vitest';
import { registerDescendants, resetBuildingExpansion, useExpanded } from './buildingExpansion';

const plain = { altKey: false, ctrlKey: false, metaKey: false, shiftKey: false };

beforeEach(() => {
  resetBuildingExpansion();
});

describe('building carets', () => {
  test('plain open closes siblings and keeps their nested state', () => {
    registerDescendants('space:a', ['space:a/child']);
    registerDescendants('space:b', ['space:b/child']);
    const a = renderHook(() => useExpanded('space:a', false));
    const b = renderHook(() => useExpanded('space:b', true));
    const child = renderHook(() => useExpanded('space:b/child', true));
    act(() => {
      a.result.current[1](plain, ['space:a', 'space:b']);
    });
    expect(a.result.current[0]).toBe(true);
    expect(b.result.current[0]).toBe(false);
    expect(child.result.current[0]).toBe(true);
  });

  test('Ctrl toggles one caret; Alt and Ctrl-Alt fold down to the leaves', () => {
    registerDescendants('space:a', ['func:1']);
    registerDescendants('space:b', ['func:2']);
    const a = renderHook(() => useExpanded('space:a', false));
    const b = renderHook(() => useExpanded('space:b', false));
    const f1 = renderHook(() => useExpanded('func:1', false));
    const f2 = renderHook(() => useExpanded('func:2', false));

    act(() => {
      a.result.current[1]({ ...plain, ctrlKey: true }, ['space:a', 'space:b']);
    });
    expect(a.result.current[0]).toBe(true);
    expect(b.result.current[0]).toBe(false);
    expect(f1.result.current[0]).toBe(false);

    act(() => {
      b.result.current[1]({ ...plain, altKey: true }, ['space:a', 'space:b']);
    });
    expect(b.result.current[0]).toBe(true);
    expect(f2.result.current[0]).toBe(true);
    expect(a.result.current[0]).toBe(true);
    expect(f1.result.current[0]).toBe(false);

    act(() => {
      a.result.current[1]({ ...plain, altKey: true, ctrlKey: true }, ['space:a', 'space:b']);
    });
    expect(a.result.current[0]).toBe(false);
    expect(b.result.current[0]).toBe(false);
    expect(f1.result.current[0]).toBe(false);
    expect(f2.result.current[0]).toBe(false);
  });

  test('Shift does not fold', () => {
    const a = renderHook(() => useExpanded('space:a', false));
    act(() => {
      a.result.current[1]({ ...plain, shiftKey: true }, ['space:a']);
    });
    expect(a.result.current[0]).toBe(false);
  });
});
