import { describe, expect, it } from 'vitest';
import {
  clearGutterLive,
  getGutterLive,
  isGutterLive,
  publishGutterLive,
  subscribeGutterLive,
} from './chartGutterLive';

describe('chartGutterLive', () => {
  it('publishes to subscribers without leaving state after clear', () => {
    const seen: number[] = [];
    const unsub = subscribeGutterLive((g) => { seen.push(g); });
    publishGutterLive(120);
    expect(getGutterLive()).toBe(120);
    expect(isGutterLive()).toBe(true);
    expect(seen).toEqual([120]);
  clearGutterLive();
    expect(getGutterLive()).toBeNull();
    expect(isGutterLive()).toBe(false);
    unsub();
  });
});