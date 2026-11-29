import type { Telegram } from '../hooks/useWebSocket';

// The list asks for the key of every row it holds with each live telegram,
// several times over, and then looks each one up in sets and maps. A telegram
// is never edited after it was received, so its key is put together once:
// the same string comes back, already hashed for those lookups.
const keys = new WeakMap<Telegram, string>();

// Identity of a telegram for anchor tracking across list updates (#202), row
// marking (#310), and per-message Time-Delta-Context flags (#319). No index
// fallback here — the same telegram must map to the same key in consecutive
// lists even when its position shifts. Shared so callers outside the table
// (the delta-context expansion in App.tsx/HistorySearch.tsx) can test
// flagged-membership against the same identity.
export const anchorKey = (t: Telegram): string => {
  let key = keys.get(t);
  if (key === undefined) {
    key = `${t.timestamp}-${t.source_address}-${t.target_address}-${t.raw_hex ?? ''}`;
    keys.set(t, key);
  }
  return key;
};
