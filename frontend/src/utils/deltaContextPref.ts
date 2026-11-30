import { getPref, setPref } from './prefs';
import type { ActiveFilters } from '../types/filters';

/**
 * The last Time-Delta-Context window the user entered in the telegram list's
 * DELTA TIME quick-filter cell (#530), so a new browser window starts with it
 * instead of 0/0. Only a fresh start without a workspace or share link uses
 * it — a URL that carries filters stays authoritative.
 *
 * That cell edits the Quick-Filter window (`qfDelta*`); the side-panel max
 * (`delta*`) belongs to the filter state and is not remembered here.
 */
type DeltaContext = Pick<ActiveFilters, 'qfDeltaBeforeMs' | 'qfDeltaAfterMs' | 'qfDeltaContextEnabled'>;

/** Stored shape; the `delta*` keys are what the cell wrote before the QF window was split off. */
type StoredDeltaContext = Partial<DeltaContext> & {
  deltaBeforeMs?: unknown;
  deltaAfterMs?: unknown;
  deltaContextEnabled?: unknown;
};

const PREF = 'deltaContext';

export function loadDeltaContextPref(): DeltaContext | null {
  const raw = getPref(PREF);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as StoredDeltaContext;
    const ms = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
    const enabled = p.qfDeltaContextEnabled ?? p.deltaContextEnabled;
    return {
      qfDeltaBeforeMs: ms(p.qfDeltaBeforeMs ?? p.deltaBeforeMs),
      qfDeltaAfterMs: ms(p.qfDeltaAfterMs ?? p.deltaAfterMs),
      qfDeltaContextEnabled: typeof enabled === 'boolean' ? enabled : true,
    };
  } catch {
    return null;
  }
}

export function saveDeltaContextPref(f: DeltaContext): void {
  const { qfDeltaBeforeMs, qfDeltaAfterMs, qfDeltaContextEnabled } = f;
  setPref(PREF, JSON.stringify({ qfDeltaBeforeMs, qfDeltaAfterMs, qfDeltaContextEnabled }));
}

/** `filters` with the stored window applied, or unchanged when none is stored. */
export function withStoredDeltaContext(filters: ActiveFilters): ActiveFilters {
  const stored = loadDeltaContextPref();
  return stored ? { ...filters, ...stored } : filters;
}
