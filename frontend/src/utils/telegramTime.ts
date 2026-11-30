// A telegram's time as a number, parsed once. The charts and the time ruler go
// over the whole buffer again with every live telegram; nearly all telegrams
// they meet were there the time before, so their times are remembered. A
// telegram is never edited after it was received.
const parsed = new WeakMap<object, number>();

/** `timestamp` in unix ms; NaN when it does not parse. */
export function telegramTimeMs(t: { timestamp: string }): number {
  let ms = parsed.get(t);
  if (ms === undefined) {
    ms = new Date(t.timestamp).getTime();
    parsed.set(t, ms);
  }
  return ms;
}
