import { useEffect, useRef, useState } from 'react';

/**
 * `value`, passed on at most once per `intervalMs`.
 *
 * A change after a quiet interval goes through at once; changes that follow
 * faster are held and the newest one is delivered when the interval is over,
 * so the result always ends on the latest value. For figures that change with
 * every telegram but are only read by a person — the consumer then renders a
 * few times a second instead of on every frame.
 *
 * A change of `resetKey` starts over: the value of that render is returned in
 * that same render, held or not. For a value that is only kept current while
 * someone reads it — the reader that comes back then starts on the current
 * value rather than on the last one from before it left.
 */
export function useThrottledValue<T>(value: T, intervalMs: number, resetKey?: unknown): T {
  const [shown, setShown] = useState({ value, resetKey });
  const latestRef = useRef(value);
  const keyRef = useRef(resetKey);
  const passedAtRef = useRef(-Infinity);
  const timerRef = useRef(0);

  useEffect(() => {
    latestRef.current = value;
    const pass = () => {
      passedAtRef.current = performance.now();
      const next = latestRef.current;
      setShown(prev => (
        Object.is(prev.value, next) && Object.is(prev.resetKey, resetKey) ? prev : { value: next, resetKey }
      ));
    };
    if (!Object.is(keyRef.current, resetKey)) {
      keyRef.current = resetKey;
      window.clearTimeout(timerRef.current);
      timerRef.current = 0;
      pass();
      return;
    }
    // A held change is already due; it takes whatever is newest then.
    if (timerRef.current) return;
    const wait = passedAtRef.current + intervalMs - performance.now();
    if (wait <= 0) {
      pass();
      return;
    }
    timerRef.current = window.setTimeout(() => {
      timerRef.current = 0;
      pass();
    }, wait);
  }, [value, intervalMs, resetKey]);

  useEffect(() => () => {
    window.clearTimeout(timerRef.current);
    timerRef.current = 0;
  }, []);

  return Object.is(shown.resetKey, resetKey) ? shown.value : value;
}
