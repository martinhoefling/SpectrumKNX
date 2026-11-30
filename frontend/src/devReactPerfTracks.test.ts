import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

describe('devReactPerfTracks', () => {
  const original = console.timeStamp;
  const timeStamp = vi.fn();

  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    console.timeStamp = timeStamp;
  });

  afterEach(() => {
    console.timeStamp = original;
  });

  it('hides console.timeStamp while react-dom loads and puts it back afterwards', async () => {
    const mod = await import('./devReactPerfTracks');
    // What React tests for when it decides whether to log to the timeline.
    expect(typeof console.timeStamp).not.toBe('function');

    mod.restoreConsoleTimeStamp();
    expect(console.timeStamp).toBe(timeStamp);
  });

  it('leaves console.timeStamp alone when the tracks are asked for', async () => {
    const { REACT_PERF_TRACKS_KEY } = await import('./devReactPerfTracks');
    console.timeStamp = timeStamp;
    vi.resetModules();
    localStorage.setItem(REACT_PERF_TRACKS_KEY, '1');

    const mod = await import('./devReactPerfTracks');
    expect(console.timeStamp).toBe(timeStamp);
    mod.restoreConsoleTimeStamp();
    expect(console.timeStamp).toBe(timeStamp);
  });

  it('restoring twice is harmless', async () => {
    const mod = await import('./devReactPerfTracks');
    mod.restoreConsoleTimeStamp();
    const replaced = vi.fn();
    console.timeStamp = replaced;
    mod.restoreConsoleTimeStamp();
    expect(console.timeStamp).toBe(replaced);
  });
});
