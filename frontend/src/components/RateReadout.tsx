import { useCallback, useEffect, useState, useSyncExternalStore, type CSSProperties } from 'react';

import {
  formatDeltaFacet,
  formatRateText,
  liveDeltaText,
  liveDeltaWakeMs,
  nextRateMode,
  readRateMode,
  subscribeRateMode,
  writeRateMode,
  type RateMode,
} from '../utils/rateMode';

/** Last telegram: when it arrived, and the gap to the one before it. */
type ArrivalSnap = { at: number; gap: number | null };
let arrivalSnap: ArrivalSnap | null = null;
const arrivalListeners = new Set<() => void>();

// eslint-disable-next-line react-refresh/only-export-components -- shared arrival clock for every rate pill
export function noteLastArrival(at: number, gap: number | null) {
  if (arrivalSnap && arrivalSnap.at === at && arrivalSnap.gap === gap) return;
  arrivalSnap = { at, gap };
  arrivalListeners.forEach(listener => listener());
}

/** Drop the snap so the pill shows "—" until the next real arrival (error cleared, empty bus). */
// eslint-disable-next-line react-refresh/only-export-components -- shared arrival clock for every rate pill
export function clearLastArrival() {
  if (arrivalSnap == null) return;
  arrivalSnap = null;
  arrivalListeners.forEach(listener => listener());
}

function subscribeArrival(listener: () => void) {
  arrivalListeners.add(listener);
  return () => { arrivalListeners.delete(listener); };
}

const readArrival = () => arrivalSnap;
const readNoArrival = () => null;
const ignoreArrival = () => () => {};

/** One shared unit for every rate readout (header and info bar). */
// eslint-disable-next-line react-refresh/only-export-components -- shared rate-mode hook
export function useRateMode(): [RateMode, () => void] {
  const mode = useSyncExternalStore(subscribeRateMode, readRateMode, () => 's' as RateMode);
  const cycle = useCallback(() => writeRateMode(nextRateMode(readRateMode())), []);
  return [mode, cycle];
}

/**
 * `Ø 142.0/h` style: click walks s → m → h → Δt.
 * The status pill shows the gap to the previous telegram. Once that wait
 * passes 5 s — or when there is no prior gap (first event / history or WS error) —
 * it shows elapsed `mm:ss.mmm` since that moment, once a second.
 */
export function RateReadout({
  value,
  mode,
  onCycle,
  sinceLast = false,
  label,
  title,
  style,
}: {
  value: number;
  mode: RateMode;
  onCycle: () => void;
  /** Status pill: gap to the previous telegram, then elapsed `mm:ss.mmm` once a second. */
  sinceLast?: boolean;
  /** Replaces the formatted number. The info bar passes the row's own Δt string. */
  label?: string;
  title?: string;
  style?: CSSProperties;
}) {
  const snap = useSyncExternalStore(
    sinceLast ? subscribeArrival : ignoreArrival,
    sinceLast ? readArrival : readNoArrival,
    readNoArrival,
  );
  const arrivalAt = snap?.at ?? null;
  const gapMs = snap?.gap ?? null;
  const [clock, setClock] = useState(() => ({ at: arrivalAt, now: Date.now() }));
  if (clock.at !== arrivalAt) {
    setClock(() => ({ at: arrivalAt, now: Date.now() }));
  }
  useEffect(() => {
    if (!sinceLast || arrivalAt == null) return;
    const id = window.setTimeout(() => {
      setClock(prev => (prev.at === arrivalAt ? { at: arrivalAt, now: Date.now() } : prev));
    }, liveDeltaWakeMs(arrivalAt, clock.now, gapMs));
    return () => window.clearTimeout(id);
  }, [sinceLast, arrivalAt, gapMs, clock.now]);
  const text = label ?? (mode === 'dt'
    ? (sinceLast ? liveDeltaText(gapMs, arrivalAt, clock.now) : (Number.isFinite(value) ? formatDeltaFacet(value) : '—'))
    : formatRateText(value, mode));
  return (
    <span
      title={title}
      onClick={e => {
        e.stopPropagation();
        onCycle();
      }}
      style={{
        color: 'var(--accent-primary)',
        fontWeight: 600,
        cursor: 'pointer',
        fontVariantNumeric: 'tabular-nums',
        ...style,
      }}
    >
      {text}
    </span>
  );
}
