import { describe, it, expect, beforeEach } from 'vitest';
import { loadDeltaContextPref, saveDeltaContextPref, withStoredDeltaContext } from './deltaContextPref';
import { DEFAULT_FILTERS } from '../types/filters';

describe('deltaContextPref (#530)', () => {
  beforeEach(() => localStorage.clear());

  it('returns null when nothing is stored', () => {
    expect(loadDeltaContextPref()).toBeNull();
    expect(withStoredDeltaContext(DEFAULT_FILTERS)).toBe(DEFAULT_FILTERS);
  });

  it('round-trips the entered Quick-Filter window and toggle', () => {
    saveDeltaContextPref({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: false });
    expect(loadDeltaContextPref()).toEqual({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: false });
    const f = withStoredDeltaContext({ ...DEFAULT_FILTERS, targets: ['1/2/3'] });
    expect(f).toMatchObject({
      targets: ['1/2/3'], qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: false,
    });
  });

  it('leaves the side-panel max window alone', () => {
    saveDeltaContextPref({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: true });
    const f = withStoredDeltaContext({ ...DEFAULT_FILTERS, deltaBeforeMs: 5000, deltaAfterMs: 7000, deltaContextEnabled: false });
    expect(f).toMatchObject({ deltaBeforeMs: 5000, deltaAfterMs: 7000, deltaContextEnabled: false });
  });

  it('reads a window stored before the Quick-Filter window was split off', () => {
    localStorage.setItem(
      'spectrum-knx.deltaContext',
      JSON.stringify({ deltaBeforeMs: 2000, deltaAfterMs: 100, deltaContextEnabled: false }),
    );
    expect(loadDeltaContextPref()).toEqual({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: false });
  });

  it('sanitizes malformed values', () => {
    localStorage.setItem('spectrum-knx.deltaContext', JSON.stringify({ qfDeltaBeforeMs: -5, qfDeltaAfterMs: 'x' }));
    expect(loadDeltaContextPref()).toEqual({ qfDeltaBeforeMs: 0, qfDeltaAfterMs: 0, qfDeltaContextEnabled: true });
    localStorage.setItem('spectrum-knx.deltaContext', '{not json');
    expect(loadDeltaContextPref()).toBeNull();
  });
});
