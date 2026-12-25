import { describe, it, expect, beforeEach } from 'vitest';
import {
  loadDeltaContextPref,
  loadHistoryQfDelta,
  saveDeltaContextPref,
  saveHistoryQfDelta,
  startupListQfDelta,
  withDeltaContextEnabled,
  withDeltaContextWindow,
  withStoredDeltaContext,
} from './deltaContextPref';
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

  it('remembers a window edit and a toggle', () => {
    const edited = withDeltaContextWindow(DEFAULT_FILTERS, 5000, 200);
    expect(edited.qfDeltaBeforeMs).toBe(5000);
    expect(edited.qfDeltaAfterMs).toBe(200);
    expect(loadDeltaContextPref()).toMatchObject({ qfDeltaBeforeMs: 5000, qfDeltaAfterMs: 200 });
    const toggled = withDeltaContextEnabled(edited, false);
    expect(toggled.qfDeltaContextEnabled).toBe(false);
    expect(loadDeltaContextPref()?.qfDeltaContextEnabled).toBe(false);
  });

  it('keeps History Search\'s window apart from the last-entered one', () => {
    saveDeltaContextPref({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: true });
    saveHistoryQfDelta({ beforeMs: 40, afterMs: 80, enabled: false });
    expect(loadHistoryQfDelta()).toEqual({ beforeMs: 40, afterMs: 80, enabled: false });
    expect(loadDeltaContextPref()).toMatchObject({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100 });
  });

  it('a monitor URL with qf_* seeds unset lists; a bare monitor URL uses the pref', () => {
    saveDeltaContextPref({ qfDeltaBeforeMs: 2000, qfDeltaAfterMs: 100, qfDeltaContextEnabled: true });
    const filters = { ...DEFAULT_FILTERS, qfDeltaBeforeMs: 9, qfDeltaAfterMs: 8, qfDeltaContextEnabled: false };
    expect(startupListQfDelta({ filters }, '?view=monitor')).toEqual({ beforeMs: 2000, afterMs: 100, enabled: true });
    expect(startupListQfDelta({ filters }, '?view=monitor&qf_before=9&qf_after=8&delta_off=1')).toEqual({
      beforeMs: 9, afterMs: 8, enabled: false,
    });
    expect(startupListQfDelta(null, '')).toEqual({ beforeMs: 2000, afterMs: 100, enabled: true });
  });

  it('sanitizes malformed values', () => {
    localStorage.setItem('spectrum-knx.deltaContext', JSON.stringify({ qfDeltaBeforeMs: -5, qfDeltaAfterMs: 'x' }));
    expect(loadDeltaContextPref()).toEqual({ qfDeltaBeforeMs: 0, qfDeltaAfterMs: 0, qfDeltaContextEnabled: true });
    localStorage.setItem('spectrum-knx.deltaContext', '{not json');
    expect(loadDeltaContextPref()).toBeNull();
  });
});
