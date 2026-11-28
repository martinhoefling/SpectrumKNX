import { describe, it, expect, beforeEach } from 'vitest';
import { loadDeltaContextPref, saveDeltaContextPref, withStoredDeltaContext } from './deltaContextPref';
import { DEFAULT_FILTERS } from '../types/filters';

describe('deltaContextPref (#530)', () => {
  beforeEach(() => localStorage.clear());

  it('returns null when nothing is stored', () => {
    expect(loadDeltaContextPref()).toBeNull();
    expect(withStoredDeltaContext(DEFAULT_FILTERS)).toBe(DEFAULT_FILTERS);
  });

  it('round-trips the entered window and toggle', () => {
    saveDeltaContextPref({ deltaBeforeMs: 2000, deltaAfterMs: 100, deltaContextEnabled: false });
    expect(loadDeltaContextPref()).toEqual({ deltaBeforeMs: 2000, deltaAfterMs: 100, deltaContextEnabled: false });
    const f = withStoredDeltaContext({ ...DEFAULT_FILTERS, targets: ['1/2/3'] });
    expect(f).toMatchObject({ targets: ['1/2/3'], deltaBeforeMs: 2000, deltaAfterMs: 100, deltaContextEnabled: false });
  });

  it('sanitizes malformed values', () => {
    localStorage.setItem('spectrum-knx.deltaContext', JSON.stringify({ deltaBeforeMs: -5, deltaAfterMs: 'x' }));
    expect(loadDeltaContextPref()).toEqual({ deltaBeforeMs: 0, deltaAfterMs: 0, deltaContextEnabled: true });
    localStorage.setItem('spectrum-knx.deltaContext', '{not json');
    expect(loadDeltaContextPref()).toBeNull();
  });
});
