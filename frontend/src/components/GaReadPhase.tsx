import { createContext, useContext, useMemo, type ReactNode } from 'react';

import {
  applyGaReadResponse,
  cloneGaReadResponseIndex,
  combineGaReadPhase,
  createGaReadResponseIndex,
  gaPhaseFor,
  readHasLaterResponse,
  readOutcomeForTelegram,
  readOutcomeFromGaEntry,
  rebuildGaReadResponseIndex,
  type GaReadPhase,
  type GaReadResponseIndex,
  type GroupValueTelegram,
  type ReadOutcome,
} from '../utils/groupValueEvents';

type PhaseRow = GroupValueTelegram;

const EMPTY_ROWS: PhaseRow[] = [];
const EMPTY_INDEX: GaReadResponseIndex = createGaReadResponseIndex();

type PhaseState = { index: GaReadResponseIndex };
const EMPTY_STATE: PhaseState = { index: EMPTY_INDEX };
const GaReadPhaseContext = createContext<PhaseState>(EMPTY_STATE);

export type GaReadPhaseProviderMode = 'merge' | 'replace';

/**
 * Known Read/Response index for GA phase. Pass `index` from the live cache, or
 * `rows` to rebuild. Nested providers: `merge` (default) copies the parent and
 * applies local rows; `replace` ignores the parent (History Search).
 */
export function GaReadPhaseProvider({
  index: indexProp,
  rows,
  mode = 'merge',
  children,
}: {
  index?: GaReadResponseIndex;
  rows?: PhaseRow[];
  mode?: GaReadPhaseProviderMode;
  children: ReactNode;
}) {
  const parent = useContext(GaReadPhaseContext);
  const local = rows ?? EMPTY_ROWS;
  const value = useMemo(() => {
    if (indexProp) return { index: indexProp };
    if (local.length === 0) {
      return mode === 'replace' ? EMPTY_STATE : parent;
    }
    if (mode === 'replace') {
      return { index: rebuildGaReadResponseIndex(local) };
    }
    if (parent.index.size === 0) {
      return { index: rebuildGaReadResponseIndex(local) };
    }
    const merged = cloneGaReadResponseIndex(parent.index);
    for (const t of local) applyGaReadResponse(merged, t);
    return { index: merged };
  }, [parent, local, indexProp, mode]);
  return <GaReadPhaseContext.Provider value={value}>{children}</GaReadPhaseContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useGaReadResponseIndex(): GaReadResponseIndex {
  return useContext(GaReadPhaseContext).index;
}

// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useGaReadPhaseMap(): Map<string, GaReadPhase> {
  const index = useGaReadResponseIndex();
  return useMemo(() => {
    const map = new Map<string, GaReadPhase>();
    for (const addr of index.keys()) {
      const phase = gaPhaseFor(index, addr);
      if (phase !== 'none') map.set(addr, phase);
    }
    return map;
  }, [index]);
}

/** Green READ when a Response in the index is strictly newer than the Read. */
// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useReadAnswered(
  read: Parameters<typeof readHasLaterResponse>[1],
): boolean {
  const index = useGaReadResponseIndex();
  return readHasLaterResponse(index, read);
}

// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useGaReadPhase(address: string | null | undefined): GaReadPhase {
  const index = useGaReadResponseIndex();
  return gaPhaseFor(index, address);
}

/** Outcome of the latest Read on this GA (− / +1 / +x), or null when none. */
// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useGaReadOutcome(address: string | null | undefined): ReadOutcome | null {
  const index = useGaReadResponseIndex();
  const addr = address?.trim();
  if (!addr) return null;
  return readOutcomeFromGaEntry(index.get(addr));
}

/** Outcome for one Read telegram from the shared GA index. */
// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useReadOutcome(
  read: Parameters<typeof readOutcomeForTelegram>[1] | null | undefined,
): ReadOutcome | null {
  const index = useGaReadResponseIndex();
  if (!read) return null;
  return readOutcomeForTelegram(index, read);
}

// eslint-disable-next-line react-refresh/only-export-components -- phase hook beside its provider
export function useGaReadPhaseFor(addresses: string[]): GaReadPhase {
  const map = useGaReadPhaseMap();
  return combineGaReadPhase(map, addresses);
}
