// Debounced effect used for workspace URL and uiState persistence (C2 / C3).
import { useEffect, useRef, type DependencyList } from 'react';
import { PERSIST_DEBOUNCE_MS } from '../utils/persistDebounce';

/**
 * Runs `fn` after `ms` of quiet on `deps`. The latest `fn` is always used when
 * the timer fires, so callers need not memoize the callback.
 */
export function useDebouncedEffect(
  fn: () => void,
  deps: DependencyList,
  ms: number = PERSIST_DEBOUNCE_MS,
): void {
  const fnRef = useRef(fn);
  fnRef.current = fn;
  useEffect(() => {
    const handle = setTimeout(() => fnRef.current(), ms);
    return () => clearTimeout(handle);
    // Intentionally deps-only: fn is read from the ref at fire time.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- debounce on deps
  }, deps);
}
