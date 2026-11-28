import { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import type { Telegram } from './useWebSocket';
import { apiUrl } from '../utils/basePath';
import { toEntry, telegramTs, type TelegramEntry } from '../utils/telegramId';
import { tagListEdge } from '../utils/listEdge';
import { TelegramBufferService } from '../services/telegram-buffer-service';
import { TelegramCacheService, MAX_CACHE_SIZE } from '../services/telegram-cache-service';
import {
  TelegramCoverageService,
  loadCoverageIntervals,
  saveCoverageIntervals,
} from '../services/telegram-coverage-service';

/** How often the pending live batch is flushed to IndexedDB. */
const FLUSH_INTERVAL_MS = 2000;
/** Flush early once this many live telegrams are pending. */
const FLUSH_BATCH_SIZE = 200;
/** Cache size enforcement cadence (in flush ticks: 30 × 2 s = every minute). */
const EVICT_EVERY_TICKS = 30;
/**
 * A flush tick later than this after the previous one means the timers were
 * suspended: the computer slept or the browser froze the tab. The socket can
 * still look open then, so the elapsed time is not known to be covered — it
 * is refetched instead (forum post #277). Above the once-a-minute timer
 * throttling of hidden tabs, so a background tab does not refetch every tick.
 */
const SUSPEND_THRESHOLD_MS = 90_000;
/**
 * Telegrams pulled in for the first paint on startup (#284). We hydrate only
 * the newest slice from cache and fetch at most this many from the backend,
 * newest-first; older history stays in IDB and is loaded on demand via the
 * history loader. Keeps startup cheap on low-power hosts (e.g. RasPi4) and the
 * buffer off its capacity ceiling, where eviction churn lives (#297).
 */
const INITIAL_LOAD_LIMIT = 5000;
/**
 * Rows fetched per backend request while filling a gap (#284). History loads
 * page backward in chunks of this size and paint after every chunk, so the list
 * and charts build progressively instead of blocking on one large fetch.
 */
const HISTORY_CHUNK_SIZE = 2000;

/** Gap / loadRange paging direction. Default remains backward (newest-first). */
export type FillDirection = 'backward' | 'forward';

/**
 * Full-buffer early-break decision for gap paging (#313).
 * Overflow always evicts the oldest rows, so:
 * - backward below `oldestTs` → stop (discardable)
 * - forward below `oldestTs` → skip ahead to `oldestTs` (leave the older
 *   remainder uncovered; rows above the window are kept)
 * - forward above `newestTs` → keep paging (those rows stick)
 */
export type FullBufferPagingAction =
  | { action: 'continue' }
  | { action: 'break' }
  | { action: 'skip'; cursor: number };

export function resolveFullBufferPaging(opts: {
  forward: boolean;
  bufferFull: boolean;
  cursor: number;
  oldestTs: number | null;
}): FullBufferPagingAction {
  if (!opts.bufferFull || opts.oldestTs === null) return { action: 'continue' };
  if (opts.cursor >= opts.oldestTs) return { action: 'continue' };
  if (opts.forward) return { action: 'skip', cursor: opts.oldestTs };
  return { action: 'break' };
}

export interface TelegramCache {
  /** Current buffer contents, newest first. Frozen while paused. */
  telegrams: Telegram[];
  /**
   * Full buffer, newest first, including telegrams ingested while the
   * published snapshot is frozen. GA read phase follows this buffer
   * (published list plus pause backlog).
   */
  ingested: Telegram[];
  /** Ingest a live telegram from the WebSocket. */
  addLive: (t: Telegram) => void;
  /** Reflect the WS connection so offline windows become coverage gaps. */
  setConnected: (connected: boolean) => void;
  /** Freeze/unfreeze the published snapshot; ingestion continues while paused. */
  setPaused: (paused: boolean) => void;
  /** Telegrams ingested since the snapshot was frozen. */
  pausedCount: number;
  /**
   * Pause backlog as telegrams (newest first). Stable array, mutated in place —
   * do not copy it into React state. `pausedCount` is what changes per arrival.
   * Shorter than `pausedCount` once the buffer evicts older paused rows.
   */
  pausedTelegrams: Telegram[];
  /**
   * Reveal the oldest `n` of the paused backlog while staying paused: the
   * published snapshot grows by those rows and `pausedCount` shrinks by `n`.
   * Returns the backlog still hidden. No-op (returns current backlog) when not
   * paused or `n <= 0`.
   */
  revealPaused: (n: number) => number;
  /**
   * Load a time range: cache hits appear immediately, gaps fetch in background.
   * `direction` selects paging order (default backward = newest-first).
   */
  loadRange: (startMs: number, endMs: number, direction?: FillDirection) => Promise<void>;
  /** True while any backend history fetch is in flight (#222). */
  isLoading: boolean;
  /** Last background load failure, cleared by the next successful load. */
  loadError: string | null;
  /** Wipe buffer, persistent cache and coverage. */
  clear: () => Promise<void>;
}

interface FetchResult {
  entries: TelegramEntry[];
  limitReached: boolean;
}

/**
 * Fetches a time range from the backend, unfiltered.
 * backward → newest first (`order=desc`); forward → oldest first (`order=asc`).
 */
async function fetchRange(
  startMs: number,
  endMs: number,
  limit: number,
  direction: FillDirection = 'backward',
): Promise<FetchResult> {
  const params = new URLSearchParams({
    limit: String(limit),
    start_time: new Date(startMs).toISOString(),
    end_time: new Date(endMs).toISOString(),
    order: direction === 'forward' ? 'asc' : 'desc',
  });
  const res = await fetch(apiUrl(`/api/telegrams?${params}`));
  if (!res.ok) throw new Error(`Server error: ${res.status}`);
  const data = await res.json();
  return {
    entries: ((data.telegrams || []) as Telegram[]).map(toEntry),
    limitReached: data.metadata?.limit_reached ?? false,
  };
}

/**
 * Composes the buffer, IndexedDB cache and coverage services (#246) into the
 * Group Monitor's telegram state:
 *
 * - On mount, cached telegrams paint immediately; only coverage gaps up to
 *   "now" are fetched from the backend, in the background (#211, #222).
 * - Live telegrams extend the open coverage interval and are flushed to
 *   IndexedDB in batches.
 * - Disconnect/close windows become gaps that are re-fetched on reconnect.
 *
 * The persistent cache is advisory: every IDB/backend failure degrades to
 * live-only behavior identical to the pre-cache app.
 *
 * `restoreFromCache` (default on) controls the startup restore only: when off,
 * the buffer starts empty and only live telegrams and explicit `loadRange`
 * calls (the history loader) populate it. Live telegrams are still flushed to
 * the cache, so re-enabling the setting restores them on the next reload.
 */
export function useTelegramCache(maxSize: number, restoreFromCache = true): TelegramCache {
  const bufferRef = useRef<TelegramBufferService | null>(null);
  bufferRef.current ??= new TelegramBufferService(maxSize);
  const cacheRef = useRef<TelegramCacheService | null>(null);
  cacheRef.current ??= new TelegramCacheService();
  const coverageRef = useRef<TelegramCoverageService | null>(null);
  coverageRef.current ??= new TelegramCoverageService();

  /** Ids currently in the buffer — O(1) dedup for the live path. */
  const idsRef = useRef<Set<string>>(new Set());
  /** Live telegrams awaiting the next IDB flush. */
  const pendingRef = useRef<TelegramEntry[]>([]);
  const connectedRef = useRef(false);
  /** When the flush tick last vouched for the live interval, while connected. */
  const lastLiveTickRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  /** Bumped by clear() to invalidate any background load still in flight (#339). */
  const loadGenerationRef = useRef(0);
  /** Number of in-flight IDB store() calls — coverage saves are deferred while > 0 (#317). */
  const pendingStoreCountRef = useRef(0);

  const [telegrams, setTelegrams] = useState<Telegram[]>([]);
  /** Mirrors `telegrams` for prepends that must not wait on the next render. */
  const telegramsRef = useRef<Telegram[]>([]);
  /**
   * Oldest published rows the buffer has evicted since the last publish, while
   * paused. Applied as a tail drop on the next reveal so the list stays the
   * buffer minus the still-hidden newest entries.
   */
  const pendingDropRef = useRef(0);
  /**
   * A history merge or resize called `publish` while paused. The backlog
   * prepend no longer describes the buffer, so the next reveal or resume
   * copies the snapshot once.
   */
  const structuralWhilePausedRef = useRef(false);
  const [pausedCount, setPausedCount] = useState(0);
  /**
   * Newest-first pause backlog. One array for the life of the hook: arrivals
   * unshift a single telegram, reveals drop the tail. Never a snapshot copy.
   */
  const pausedBacklogRef = useRef<Telegram[]>([]);
  /** Mirrors `pausedCount` for synchronous reads (addLive / revealPaused). */
  const pausedCountRef = useRef(0);
  const [activeLoads, setActiveLoads] = useState(0);
  const [loadError, setLoadError] = useState<string | null>(null);

  /**
   * Sets the hidden-count and trims the backlog tail to match. Does not read
   * the buffer snapshot — callers that received a new telegram unshift it first.
   */
  const updatePausedCount = useCallback((next: number) => {
    const n = Math.max(0, next);
    pausedCountRef.current = n;
    const list = pausedBacklogRef.current;
    if (n <= 0) list.length = 0;
    else if (list.length > n) list.length = n;
    setPausedCount(n);
  }, []);

  const commitTelegrams = useCallback((next: Telegram[]) => {
    telegramsRef.current = next;
    setTelegrams(next);
  }, []);

  /**
   * Full newest-first copy of the buffer, minus its newest `hidden` entries.
   * History loads, resizes, and a pause that merged other rows use this.
   * Live appends and pause portions do not.
   */
  const publishFromBuffer = useCallback((hidden: number) => {
    const snap = bufferRef.current!.snapshot;
    const visible = Math.max(0, snap.length - Math.max(0, hidden));
    pendingDropRef.current = 0;
    commitTelegrams(snap.slice(0, visible).map(e => e.telegram).reverse());
  }, [commitTelegrams]);

  /**
   * Prepends `head` (newest first) onto the published list and drops `drop`
   * oldest rows. No-op when both are empty, so a resume after the last
   * portion does not publish the buffer again.
   */
  const publishPrepend = useCallback((head: readonly Telegram[], drop: number) => {
    if (head.length === 0 && drop <= 0) return;
    const prev = telegramsRef.current;
    const removed = Math.min(Math.max(0, drop), prev.length);
    const keep = prev.length - removed;
    const next = head.length === 0
      ? prev.slice(0, keep)
      : removed === 0
        ? head.concat(prev)
        : head.concat(prev.slice(0, keep));
    pendingDropRef.current = 0;
    commitTelegrams(tagListEdge(next, prev, 0, head.length, keep));
  }, [commitTelegrams]);

  /** Publishes the buffer as a newest-first snapshot unless frozen by pause. */
  const publish = useCallback(() => {
    if (pausedRef.current) {
      structuralWhilePausedRef.current = true;
      return;
    }
    publishFromBuffer(0);
  }, [publishFromBuffer]);

  const trackRemoved = useCallback((removed: TelegramEntry[]) => {
    for (const e of removed) idsRef.current.delete(e.id);
  }, []);

  /** Merges entries into the buffer; returns whether anything changed. */
  const mergeIntoBuffer = useCallback(
    (entries: TelegramEntry[]): boolean => {
      const { added, removed } = bufferRef.current!.merge(entries);
      for (const e of added) idsRef.current.add(e.id);
      trackRemoved(removed);
      return added.length > 0 || removed.length > 0;
    },
    [trackRemoved],
  );

  const saveCoverage = useCallback(() => {
    // Defer saving while IDB writes are in flight so a crash between the
    // coverage save and the IDB commit can't leave orphaned coverage (#317).
    if (pendingStoreCountRef.current > 0) return;
    saveCoverageIntervals(coverageRef.current!.covered);
  }, []);

  /**
   * Progressively fills one uncovered sub-range, publishing after every chunk
   * so the UI builds as data streams in (#284). Pages in `HISTORY_CHUNK_SIZE`
   * requests until the gap is exhausted or `budget` rows have been fetched.
   *
   * - `backward` (default): newest-first; budget cut-off leaves the older remainder
   * - `forward`: oldest-first; budget cut-off leaves the newer remainder
   *
   * When `skipBufferFullBreak` is true (user-initiated loads), the full-buffer
   * early break (#313) is disabled so the entire requested range is fetched and
   * persisted to IDB, even if the in-memory buffer evicts entries (#317).
   */
  const fetchGapProgressive = useCallback(
    async (
      gapStart: number,
      gapEnd: number,
      budget: number,
      skipBufferFullBreak = false,
      direction: FillDirection = 'backward',
    ): Promise<number> => {
      const gen = loadGenerationRef.current;
      const forward = direction === 'forward';
      let cursor = forward ? gapStart : gapEnd;
      let fetched = 0;
      while ((forward ? cursor <= gapEnd : cursor >= gapStart) && fetched < budget) {
        // Once the buffer is full, overflow drops the oldest rows. Backward
        // paging below oldestTs would only fetch discardable chunks — stop.
        // Forward paging below oldestTs skips ahead (leave that remainder
        // uncovered); paging above newestTs is kept, so it continues (#313).
        // User-initiated loads bypass this (#317).
        if (!skipBufferFullBreak) {
          const buf = bufferRef.current!;
          const decision = resolveFullBufferPaging({
            forward,
            bufferFull: buf.length >= maxSize,
            cursor,
            oldestTs: buf.oldestTs,
          });
          if (decision.action === 'break') break;
          if (decision.action === 'skip') {
            cursor = decision.cursor;
            continue;
          }
        }
        const limit = Math.min(HISTORY_CHUNK_SIZE, budget - fetched);
        const windowStart = forward ? cursor : gapStart;
        const windowEnd = forward ? gapEnd : cursor;
        const { entries, limitReached } = await fetchRange(windowStart, windowEnd, limit, direction);
        // A buffer clear during the fetch invalidates this load: drop the chunk
        // and stop paging, so a late arrival can't repopulate the cleared buffer
        // and leave a gap between it and newer telegrams (#339).
        if (loadGenerationRef.current !== gen) return fetched;
        if (entries.length === 0) {
          // Nothing left in this window — the rest is covered-but-empty.
          if (forward) coverageRef.current!.addCovered(cursor, gapEnd);
          else coverageRef.current!.addCovered(gapStart, cursor);
          break;
        }
        if (mergeIntoBuffer(entries)) publish();
        // Mark the range covered only once its rows are actually persisted. If
        // the cache write fails (e.g. IndexedDB quota), leaving coverage claiming
        // a range the cache can't serve surfaces later as a permanent gap (#317).
        pendingStoreCountRef.current++;
        const stored = await cacheRef.current!.store(entries).then(
          () => { pendingStoreCountRef.current--; return true; },
          () => { pendingStoreCountRef.current--; return false; },
        );
        fetched += entries.length;
        // Desc: newest-first → last is oldest. Asc: oldest-first → last is newest.
        const edgeTs = entries[entries.length - 1].ts;
        if (stored) {
          if (forward) coverageRef.current!.addCovered(cursor, edgeTs);
          else coverageRef.current!.addCovered(edgeTs, cursor);
        }
        if (!limitReached) {
          // The whole remaining window came back — the gap is fully covered.
          if (stored) {
            if (forward) coverageRef.current!.addCovered(cursor, gapEnd);
            else coverageRef.current!.addCovered(gapStart, cursor);
          }
          break;
        }
        // Advance the cursor. Re-including `edgeTs` (dedup handles the repeat)
        // avoids dropping siblings that share that millisecond; step past it only
        // when a whole chunk sat on one timestamp, to guarantee progress.
        if (forward) {
          cursor = edgeTs > cursor ? edgeTs : cursor + 1;
        } else {
          cursor = edgeTs < cursor ? edgeTs : cursor - 1;
        }
      }
      return fetched;
    },
    [mergeIntoBuffer, publish, maxSize],
  );

  /**
   * Fills the uncovered sub-ranges of [startMs, endMs] in `direction`, chunk by
   * chunk, up to `budget` telegrams total. The far-side remainder of the gap
   * where the budget runs out stays uncovered for on-demand loading (#284).
   *
   * `skipBufferFullBreak` is forwarded to `fetchGapProgressive` (#317).
   */
  const fillGapsBudgeted = useCallback(
    async (
      startMs: number,
      endMs: number,
      budget: number,
      skipBufferFullBreak = false,
      direction: FillDirection = 'backward',
    ) => {
      const gen = loadGenerationRef.current;
      const gaps = coverageRef.current!.gaps(startMs, endMs);
      let remaining = budget;
      if (direction === 'forward') {
        for (let i = 0; i < gaps.length && remaining > 0; i++) {
          remaining -= await fetchGapProgressive(
            gaps[i][0], gaps[i][1], remaining, skipBufferFullBreak, direction,
          );
          if (loadGenerationRef.current !== gen) return;
        }
      } else {
        for (let i = gaps.length - 1; i >= 0 && remaining > 0; i--) {
          remaining -= await fetchGapProgressive(
            gaps[i][0], gaps[i][1], remaining, skipBufferFullBreak, direction,
          );
          // A buffer clear invalidated this load — don't start further gaps (#339).
          if (loadGenerationRef.current !== gen) return;
        }
      }
      saveCoverage();
    },
    [fetchGapProgressive, saveCoverage],
  );

  /** Fills every uncovered sub-range of [startMs, endMs], bounded by the buffer size.
   *  `skipBufferFullBreak` is forwarded to `fetchGapProgressive` (#317). */
  const fillGaps = useCallback(
    (startMs: number, endMs: number, skipBufferFullBreak = false, direction: FillDirection = 'backward') =>
      fillGapsBudgeted(startMs, endMs, maxSize, skipBufferFullBreak, direction),
    [fillGapsBudgeted, maxSize],
  );

  /** Wraps a background load with the shared loading/error state. */
  const runLoad = useCallback(
    async (work: () => Promise<void>) => {
      setActiveLoads(n => n + 1);
      try {
        await work();
        setLoadError(null);
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : 'History load failed');
      } finally {
        setActiveLoads(n => n - 1);
      }
    },
    [],
  );

  const loadRange = useCallback(
    (startMs: number, endMs: number, direction: FillDirection = 'backward') =>
      runLoad(async () => {
        const gen = loadGenerationRef.current;
        // Cache hits paint immediately; the backend only fills the gaps.
        const cached = await cacheRef.current!.loadRange(startMs, endMs).catch(() => []);
        // A buffer clear during the cache read invalidates this load (#339).
        if (loadGenerationRef.current !== gen) return;
        if (cached.length > 0 && mergeIntoBuffer(cached)) publish();
        // User-initiated: bypass the full-buffer early break (#317).
        await fillGaps(startMs, endMs, /* skipBufferFullBreak */ true, direction);
      }),
    [runLoad, mergeIntoBuffer, publish, fillGaps],
  );

  // ── Startup: restore cache + coverage, then fill gaps up to now ─────────────
  useEffect(() => {
    // When restore is disabled the view starts empty; only live telegrams and
    // manual history loads populate it (the setting is read once, at mount).
    if (!restoreFromCache) return;
    let cancelled = false;
    void runLoad(async () => {
      const gen = loadGenerationRef.current;
      const coverage = coverageRef.current!;
      for (const [s, e] of loadCoverageIntervals()) coverage.addCovered(s, e);

      // Clamp everything to the backend's retention window when known.
      try {
        const res = await fetch(apiUrl('/api/database/info'));
        const info = await res.json();
        if (info.retention_days != null) {
          const minMs = Date.now() - (info.retention_days + 1) * 86_400_000;
          coverage.trim(minMs);
          cacheRef.current!.evictBefore(minMs).catch(() => {});
        }
      } catch {
        // Retention unknown — keep coverage as persisted.
      }
      if (cancelled) return;

      const cached = await cacheRef.current!.loadAll().catch(() => [] as TelegramEntry[]);
      if (cancelled || loadGenerationRef.current !== gen) return;
      // Hydrate only the newest slice for a fast first paint; the older cached
      // remainder stays in IDB and is pulled in on demand via the history
      // loader / lazy loads (#284). Never exceed the configured buffer size.
      const budget = Math.min(INITIAL_LOAD_LIMIT, maxSize);
      const initialCached = cached.slice(0, budget);
      if (initialCached.length > 0 && mergeIntoBuffer(initialCached)) publish();

      // Fill the most recent gaps up to the budget (#211): the dashboard-switch
      // / closed-tab window arrives without user action, but older history is
      // deferred so startup stays cheap on low-power hosts.
      const coveredStart = coverage.covered[0]?.[0];
      const oldestCached = cached.length > 0 ? cached[cached.length - 1].ts : undefined;
      const start = Math.min(coveredStart ?? Infinity, oldestCached ?? Infinity);
      if (Number.isFinite(start)) {
        await fillGapsBudgeted(start, Date.now(), budget);
      }
    });
    return () => {
      cancelled = true;
    };
    // Startup restore runs exactly once per mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Periodic flush: IDB batch, coverage save, size eviction ─────────────────
  useEffect(() => {
    let ticks = 0;

    const flush = () => {
      const pending = pendingRef.current;
      if (pending.length > 0) {
        pendingRef.current = [];
        pendingStoreCountRef.current++;
        cacheRef.current!.store(pending).then(
          () => { pendingStoreCountRef.current--; saveCoverage(); },
          () => { pendingStoreCountRef.current--; },
        );
      }
      if (connectedRef.current) {
        const coverage = coverageRef.current!;
        const now = Date.now();
        const last = lastLiveTickRef.current;
        lastLiveTickRef.current = now;
        if (last !== null && now - last > SUSPEND_THRESHOLD_MS) {
          // Timers were suspended (sleep, frozen tab): nothing vouches for the
          // time in between, even if the socket still looks open. Restart the
          // live interval now and fetch the window from the backend.
          coverage.closeLive();
          coverage.extendLive(now);
          void runLoad(() => fillGaps(last, now));
        } else {
          // A quiet-but-connected stream still covers the elapsed time.
          coverage.extendLive(now);
        }
      }
      saveCoverage();
    };

    const interval = setInterval(() => {
      flush();
      if (++ticks % EVICT_EVERY_TICKS === 0) {
        void cacheRef.current!
          .evictToSize(MAX_CACHE_SIZE)
          .then(oldestSurviving => {
            if (oldestSurviving !== null) {
              coverageRef.current!.trim(oldestSurviving);
              saveCoverage();
            }
          })
          .catch(() => {});
      }
    }, FLUSH_INTERVAL_MS);

    window.addEventListener('pagehide', flush);
    return () => {
      clearInterval(interval);
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, [saveCoverage, runLoad, fillGaps]);

  // Shrink/grow the buffer when the configured load limit changes.
  useEffect(() => {
    const removed = bufferRef.current!.setMaxSize(maxSize);
    if (removed.length > 0) {
      trackRemoved(removed);
      publish();
    }
  }, [maxSize, trackRemoved, publish]);

  const addLive = useCallback(
    (t: Telegram) => {
      const entry = toEntry(t);
      // A gap fetch racing the live stream may already have delivered this row.
      if (idsRef.current.has(entry.id)) return;
      const removed = bufferRef.current!.add(entry);
      trackRemoved(removed);
      idsRef.current.add(entry.id);
      coverageRef.current!.extendLive(entry.ts);
      pendingRef.current.push(entry);
      if (pendingRef.current.length >= FLUSH_BATCH_SIZE) {
        const batch = pendingRef.current;
        pendingRef.current = [];
        pendingStoreCountRef.current++;
        cacheRef.current!.store(batch).then(
          () => { pendingStoreCountRef.current--; saveCoverage(); },
          () => { pendingStoreCountRef.current--; },
        );
      }
      if (pausedRef.current) {
        if (!structuralWhilePausedRef.current) {
          const room = telegramsRef.current.length - pendingDropRef.current;
          pendingDropRef.current += Math.min(removed.length, Math.max(0, room));
        }
        const list = pausedBacklogRef.current;
        list.unshift(entry.telegram);
        const cap = bufferRef.current!.length;
        if (list.length > cap) list.length = cap;
        updatePausedCount(pausedCountRef.current + 1);
      } else {
        const head = telegramsRef.current[0];
        const inOrder = head === undefined || entry.ts >= telegramTs(head);
        if (inOrder) publishPrepend([entry.telegram], removed.length);
        else publish();
      }
    },
    [trackRemoved, publish, publishPrepend, saveCoverage, updatePausedCount],
  );

  const setConnected = useCallback(
    (connected: boolean) => {
      if (connectedRef.current === connected) return;
      connectedRef.current = connected;
      const coverage = coverageRef.current!;
      lastLiveTickRef.current = connected ? Date.now() : null;
      if (connected) {
        // Anchor the live interval at the (re)connect instant and pull in
        // whatever happened while the stream was down.
        const now = Date.now();
        coverage.extendLive(now);
        const coveredStart = coverage.covered[0]?.[0];
        if (coveredStart !== undefined) void runLoad(() => fillGaps(coveredStart, now));
      } else {
        // Everything up to this instant was seen; afterwards is a gap.
        coverage.extendLive(Date.now());
        coverage.closeLive();
        saveCoverage();
      }
    },
    [runLoad, fillGaps, saveCoverage],
  );

  const setPaused = useCallback(
    (paused: boolean) => {
      if (pausedRef.current === paused) return;
      pausedRef.current = paused;
      if (paused) {
        structuralWhilePausedRef.current = false;
        pendingDropRef.current = 0;
        updatePausedCount(0);
        return;
      }
      const diverged = structuralWhilePausedRef.current;
      const head = pausedBacklogRef.current.slice();
      const drop = pendingDropRef.current;
      structuralWhilePausedRef.current = false;
      pendingDropRef.current = 0;
      updatePausedCount(0);
      // The last portion already published the full buffer. Copying it again
      // is the stall at the end of a metered flush.
      if (diverged) publishFromBuffer(0);
      else publishPrepend(head, drop);
    },
    [publishFromBuffer, publishPrepend, updatePausedCount],
  );

  const revealPaused = useCallback(
    (n: number): number => {
      const backlog = pausedCountRef.current;
      if (!pausedRef.current || n <= 0 || backlog <= 0) return backlog;
      const hidden = Math.max(0, backlog - Math.floor(n));
      if (structuralWhilePausedRef.current) {
        updatePausedCount(hidden);
        publishFromBuffer(hidden);
        return hidden;
      }
      const list = pausedBacklogRef.current;
      const fromList = Math.max(0, list.length - hidden);
      const revealed = fromList === 0 ? [] : list.slice(list.length - fromList);
      const drop = pendingDropRef.current;
      pendingDropRef.current = 0;
      updatePausedCount(hidden);
      publishPrepend(revealed, drop);
      return hidden;
    },
    [publishFromBuffer, publishPrepend, updatePausedCount],
  );

  const clear = useCallback(async () => {
    // Invalidate any in-flight background load so a late-arriving history chunk
    // can't repopulate the buffer we're about to wipe (#339).
    loadGenerationRef.current++;
    trackRemoved(bufferRef.current!.clear());
    pendingRef.current = [];
    coverageRef.current!.clear();
    saveCoverage();
    // Drop the pause-backlog counter too — cleared telegrams must not keep the
    // jump-to-live pill alive with a count that can never appear in the list.
    updatePausedCount(0);
    telegramsRef.current = [];
    pendingDropRef.current = 0;
    structuralWhilePausedRef.current = false;
    setTelegrams([]);
    await cacheRef.current!.clear().catch(() => {});
  }, [trackRemoved, saveCoverage, updatePausedCount]);

  // Appended in place. `pausedCount` is the render signal — copying this array
  // into React state on every telegram is what made the newer pill stall.
  // eslint-disable-next-line react-hooks/refs
  const pausedTelegrams = pausedBacklogRef.current;

  // Full buffer for GA read phase. While playing this is the published list.
  // While paused it is the in-place backlog plus that list, allocated only when
  // one of those two changes — not a second snapshot on every live telegram.
  /* eslint-disable react-hooks/refs -- backlog is mutated in place; pausedCount is the render signal */
  const ingested = useMemo(() => {
    if (pausedCount <= 0) return telegrams;
    const backlog = pausedBacklogRef.current;
    return backlog.length === 0 ? telegrams : backlog.concat(telegrams);
  }, [pausedCount, telegrams]);
  /* eslint-enable react-hooks/refs */

  /* eslint-disable react-hooks/refs -- pausedTelegrams is the stable backlog above */
  return {
    telegrams,
    ingested,
    addLive,
    setConnected,
    setPaused,
    pausedCount,
    pausedTelegrams,
    revealPaused,
    loadRange,
    isLoading: activeLoads > 0,
    loadError,
    clear,
  };
  /* eslint-enable react-hooks/refs */
}
