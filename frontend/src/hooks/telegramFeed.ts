import { createContext, useContext, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { Telegram } from './useWebSocket';

/**
 * Live bus feed outside React state.
 *
 * The newest telegram used to be App state, so every telegram on the bus
 * re-rendered the whole application — the telegram list, the filter pane and
 * the send panel included. The feed delivers each telegram only to the parts
 * that asked for it: a component that needs every telegram subscribes through
 * {@link useLatestTelegram} or {@link useTelegramFeedListener}, the rest never
 * hears about it.
 */
export interface TelegramFeed {
  /** Called once per telegram, in arrival order. Returns the unsubscribe. */
  subscribe: (listener: (t: Telegram) => void) => () => void;
  emit: (t: Telegram) => void;
  getLatest: () => Telegram | null;
  /** `performance.now()` of the newest telegram's arrival; 0 before the first. */
  getLatestAt: () => number;
}

export function createTelegramFeed(): TelegramFeed {
  const listeners = new Set<(t: Telegram) => void>();
  let latest: Telegram | null = null;
  let latestAt = 0;
  return {
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    emit(t) {
      latest = t;
      latestAt = performance.now();
      // A listener may unsubscribe (a row unmounts) while the telegram is
      // being delivered; the snapshot keeps this round's order intact.
      for (const listener of [...listeners]) listener(t);
    },
    getLatest: () => latest,
    getLatestAt: () => latestAt,
  };
}

/** Provide with `<TelegramFeedContext.Provider value={feed}>`. */
export const TelegramFeedContext = createContext<TelegramFeed | null>(null);

type Accepts = (t: Telegram) => boolean;

interface LatestStore {
  subscribe: (onChange: () => void) => () => void;
  getSnapshot: () => Telegram | null;
  /** Narrowed stores only: the test for the telegrams arriving from now on. */
  setAccepts?: (accepts: Accepts) => void;
}

const NO_STORE: LatestStore = { subscribe: () => () => {}, getSnapshot: () => null };

/**
 * The newest telegram that passed the test given to `setAccepts`. Telegrams it
 * turns down change nothing, so they cost the subscriber no render.
 */
function createAcceptedStore(feed: TelegramFeed): LatestStore {
  let accepts: Accepts | null = null;
  let accepted: Telegram | null = null;
  let offered: Telegram | null = null;
  const offer = (t: Telegram | null) => {
    if (!t || t === offered || !accepts) return;
    offered = t;
    if (accepts(t)) accepted = t;
  };
  return {
    setAccepts(next) {
      accepts = next;
    },
    subscribe(onChange) {
      // The newest telegram so far counts as well (it arrived before anyone
      // listened); React reads the snapshot again right after subscribing.
      offer(feed.getLatest());
      return feed.subscribe(t => {
        const before = accepted;
        offer(t);
        if (accepted !== before) onChange();
      });
    },
    getSnapshot: () => accepted,
  };
}

/**
 * Newest telegram for a component that takes it as a value.
 *
 * An explicit `latestTelegram` (also `null`) wins, so a parent that already
 * holds the feed value — and every existing test — keeps driving the component
 * through the prop. `undefined` means "not wired": the component then follows
 * the feed from context and re-renders once per telegram on its own, without
 * its parents.
 *
 * `accepts` narrows the feed to the telegrams the component can use (those of
 * its own group addresses, say): the others are not delivered, and do not
 * render it. It may change between renders; it applies to telegrams arriving
 * from then on. An explicit prop is never narrowed.
 */
export function useLatestTelegram(
  explicit?: Telegram | null,
  accepts?: (t: Telegram) => boolean,
): Telegram | null {
  const feed = useContext(TelegramFeedContext);
  const fromFeed = explicit === undefined && feed != null;
  const narrowed = accepts != null;
  const store = useMemo<LatestStore>(() => {
    if (!fromFeed) return NO_STORE;
    if (!narrowed) return { subscribe: onChange => feed.subscribe(onChange), getSnapshot: feed.getLatest };
    return createAcceptedStore(feed);
  }, [feed, fromFeed, narrowed]);
  // Declared before the subscription below, so the store has its test by the
  // time it starts listening.
  useEffect(() => {
    if (accepts) store.setAccepts?.(accepts);
  }, [store, accepts]);
  const latest = useSyncExternalStore(store.subscribe, store.getSnapshot);
  return explicit === undefined ? latest : explicit;
}

/**
 * Calls `listener` for every telegram without rendering. For a component that
 * reacts to few telegrams (a list row pulsing for its own group address) and
 * would otherwise render for all of them.
 */
export function useTelegramFeedListener(listener: (t: Telegram) => void, enabled = true): void {
  const feed = useContext(TelegramFeedContext);
  const listenerRef = useRef(listener);
  useEffect(() => {
    listenerRef.current = listener;
  });
  useEffect(() => {
    if (!enabled || !feed) return;
    return feed.subscribe(t => listenerRef.current(t));
  }, [feed, enabled]);
}
