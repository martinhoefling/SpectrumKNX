import { describe, it, expect } from 'vitest';
import { renderHook } from '@testing-library/react';
import { useOptionCounts } from './useOptionCounts';
import { makeTelegram } from '../test/telegramFactory';

const tg = (source: string) => makeTelegram({ source_address: source, raw_hex: source });

const setup = (list: ReturnType<typeof tg>[], need: boolean) =>
  renderHook(({ list, need }) => useOptionCounts(list, need), { initialProps: { list, need } });

describe('useOptionCounts', () => {
  it('counts a list while a pane reads the counts', () => {
    const { result } = setup([tg('1.1.1'), tg('1.1.1'), tg('1.1.2')], true);
    expect(result.current?.sources).toEqual({ '1.1.1': 2, '1.1.2': 1 });
  });

  it('leaves a list uncounted until the pane opens', () => {
    const list = [tg('1.1.1')];
    const { result, rerender } = setup(list, false);
    expect(result.current).toBeUndefined();

    rerender({ list, need: true });
    expect(result.current?.sources).toEqual({ '1.1.1': 1 });
  });

  it('keeps the counts of the current list after the pane closes', () => {
    const list = [tg('1.1.1')];
    const { result, rerender } = setup(list, true);
    const open = result.current;

    rerender({ list, need: false });
    expect(result.current).toBe(open);
  });

  it('does not carry counts over to a list loaded while the pane is closed', () => {
    const { result, rerender } = setup([tg('1.1.1')], true);
    expect(result.current).toBeDefined();

    const next = [tg('2.2.2')];
    rerender({ list: next, need: false });
    expect(result.current).toBeUndefined();

    rerender({ list: next, need: true });
    expect(result.current?.sources).toEqual({ '2.2.2': 1 });
  });

  it('returns the same counts for the same list across renders', () => {
    const list = [tg('1.1.1')];
    const { result, rerender } = setup(list, true);
    const first = result.current;
    rerender({ list, need: true });
    expect(result.current).toBe(first);
  });

  it('has no counts for an empty list', () => {
    const { result } = setup([], true);
    expect(result.current).toBeUndefined();
  });
});
