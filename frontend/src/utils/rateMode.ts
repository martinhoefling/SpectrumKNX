import { getPref, setPref } from './prefs';

/** Shared readout: per second, per minute, per hour, then the Δt facet in ms. */
export type RateMode = 's' | 'm' | 'h' | 'dt';

export function parseRateMode(raw: string | null | undefined): RateMode {
  return raw === 'm' || raw === 'h' || raw === 'dt' ? raw : 's';
}

export function readRateMode(): RateMode {
  return parseRateMode(getPref('rateMode'));
}

const listeners = new Set<() => void>();

export function writeRateMode(mode: RateMode) {
  setPref('rateMode', mode);
  listeners.forEach(listener => listener());
}

export function subscribeRateMode(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function nextRateMode(mode: RateMode): RateMode {
  if (mode === 's') return 'm';
  if (mode === 'm') return 'h';
  if (mode === 'h') return 'dt';
  return 's';
}

/** Same windows as the header rate: 5 s average, else the raw count in that span. */
export function rateWindowMs(mode: Exclude<RateMode, 'dt'>): number {
  if (mode === 'm') return 60_000;
  if (mode === 'h') return 3_600_000;
  return 5_000;
}

/** Header semantics: `/s` is the count divided by the 5 s window; `/m` and `/h` are the count. */
export function rateDisplayValue(count: number, mode: Exclude<RateMode, 'dt'>): number {
  if (mode === 's') return count / (rateWindowMs('s') / 1000);
  return count;
}

/** `Ø 142.0/h` — the average mark in front of an already scaled rate. */
export function formatRateText(value: number, mode: Exclude<RateMode, 'dt'>): string {
  return `Ø ${value.toFixed(1)}/${mode}`;
}

export function formatRate(count: number, mode: Exclude<RateMode, 'dt'>): string {
  return formatRateText(rateDisplayValue(count, mode), mode);
}

/** Same clock as a row Δt, with Δ in place of the direction sign: `Δ 00:59.996`. */
export function formatDeltaFacet(ms: number): string {
  const abs = Math.max(0, Math.round(ms));
  const mm = String(Math.floor(abs / 60000)).padStart(2, '0');
  const ss = String(Math.floor((abs % 60000) / 1000)).padStart(2, '0');
  const frac = String(abs % 1000).padStart(3, '0');
  return `Δ ${mm}:${ss}.${frac}`;
}

/** Past this wait, the live rate switches from the frozen gap to elapsed `mm:ss.mmm`. */
export const LIVE_DELTA_EXACT_MS = 5_000;

/** Elapsed time in whole seconds: `Δ 00:06`. */
export function formatDeltaSeconds(ms: number): string {
  const total = Math.floor(Math.max(0, ms) / 1000);
  const mm = String(Math.floor(total / 60)).padStart(2, '0');
  const ss = String(total % 60).padStart(2, '0');
  return `Δ ${mm}:${ss}`;
}

/**
 * Live rate: the gap to the previous telegram while that wait is at most 5 s,
 * then the age of the last telegram (or history/WS error / first event) as
 * `mm:ss.mmm`, floored to whole seconds and refreshed once a second.
 * Without a prior gap there is nothing to freeze — count from `arrivedAt`.
 */
export function liveDeltaText(gapMs: number | null, arrivedAt: number | null, now: number): string {
  if (arrivedAt == null) return '—';
  const elapsed = now - arrivedAt;
  if (gapMs != null && elapsed <= LIVE_DELTA_EXACT_MS) return formatDeltaFacet(gapMs);
  return formatDeltaFacet(Math.floor(elapsed / 1000) * 1000);
}

/** How long until the live-rate text next changes. The precise gap does not tick. */
export function liveDeltaWakeMs(arrivedAt: number, now: number, gapMs: number | null = 0): number {
  const elapsed = now - arrivedAt;
  if (gapMs != null && elapsed <= LIVE_DELTA_EXACT_MS) {
    return Math.max(1, LIVE_DELTA_EXACT_MS - elapsed + 1);
  }
  const into = elapsed % 1000;
  return into === 0 ? 1000 : 1000 - into;
}

/** Row Δt keeps `+`/`-`; the facet shows Δ instead. */
export function toDeltaFacetLabel(rowLabel: string): string {
  return rowLabel.replace(/^[+-]/, 'Δ');
}
