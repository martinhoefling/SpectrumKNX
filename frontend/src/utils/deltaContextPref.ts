import { getPref, setPref } from './prefs';
import type { ActiveFilters } from '../types/filters';

/**
 * The last Time-Delta-Context window the user entered (#530), so a new browser
 * window starts with it instead of 0/0. Only a fresh start without a workspace
 * or share link uses it — a URL that carries filters stays authoritative.
 */
type DeltaContext = Pick<ActiveFilters, 'deltaBeforeMs' | 'deltaAfterMs' | 'deltaContextEnabled'>;

const PREF = 'deltaContext';

export function loadDeltaContextPref(): DeltaContext | null {
  const raw = getPref(PREF);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as Partial<DeltaContext>;
    const ms = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : 0);
    return {
      deltaBeforeMs: ms(p.deltaBeforeMs),
      deltaAfterMs: ms(p.deltaAfterMs),
      deltaContextEnabled: typeof p.deltaContextEnabled === 'boolean' ? p.deltaContextEnabled : true,
    };
  } catch {
    return null;
  }
}

export function saveDeltaContextPref(f: DeltaContext): void {
  const { deltaBeforeMs, deltaAfterMs, deltaContextEnabled } = f;
  setPref(PREF, JSON.stringify({ deltaBeforeMs, deltaAfterMs, deltaContextEnabled }));
}

/** `filters` with the stored window applied, or unchanged when none is stored. */
export function withStoredDeltaContext(filters: ActiveFilters): ActiveFilters {
  const stored = loadDeltaContextPref();
  return stored ? { ...filters, ...stored } : filters;
}
