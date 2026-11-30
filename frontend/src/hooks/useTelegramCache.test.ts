import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderHook, act, waitFor } from '@testing-library/react';
import { resolveFullBufferPaging, useTelegramCache } from './useTelegramCache';
import { TelegramBufferService } from '../services/telegram-buffer-service';
import { gaPhaseFor, gaReadPhases } from '../utils/groupValueEvents';
import { makeTelegram } from '../test/telegramFactory';
import { toEntry } from '../utils/telegramId';
import { COVERAGE_STORAGE_KEY } from '../services/telegram-coverage-service';
import type { Telegram } from './useWebSocket';

// In-memory IDB stand-in shared with the cache service.
const _idb = new Map<string, { ts: number; telegram: Telegram }>();
// Flip on to make cache writes reject (simulates IndexedDB quota failures).
let storeShouldFail = false;

vi.mock('idb-keyval', () => ({
  createStore: () => 'mock-store',
  setMany: async (pairs: [string, { ts: number; telegram: Telegram }][]) => {
    if (storeShouldFail) throw new Error('QuotaExceededError');
    for (const [k, v] of pairs) _idb.set(k, v);
  },
  entries: async () => Array.from(_idb.entries()),
  delMany: async (keys: string[]) => {
    for (const k of keys) _idb.delete(k);
  },
  clear: async () => _idb.clear(),
}));

/** Telegram with a distinct identity at the given epoch-ms timestamp. */
const tg = (ts: number, key = String(ts)): Telegram =>
  makeTelegram({
    timestamp: new Date(ts).toISOString(),
    source_address: `1.2.${key}`,
  });

const seedIdb = (telegrams: Telegram[]) => {
  for (const t of telegrams) {
    const e = toEntry(t);
    _idb.set(e.id, { ts: e.ts, telegram: e.telegram });
  }
};

interface MockResponse {
  telegrams: Telegram[];
  limitReached?: boolean;
}

let telegramResponses: MockResponse[];
let fetchCalls: string[];

const jsonRes = (body: unknown) =>
  ({ ok: true, json: async () => body }) as Response;

beforeEach(() => {
  _idb.clear();
  storeShouldFail = false;
  localStorage.clear();
  telegramResponses = [];
  fetchCalls = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: RequestInfo | URL) => {
      const u = String(url);
      fetchCalls.push(u);
      if (u.includes('/api/database/info')) {
        return jsonRes({ retention_days: null });
      }
      const next = telegramResponses.shift() ?? { telegrams: [] };
      return jsonRes({
        telegrams: next.telegrams,
        metadata: { limit_reached: next.limitReached ?? false },
      });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Waits for the startup restore + gap fill to settle. */
const settle = async (result: { current: { isLoading: boolean } }) => {
  await waitFor(() => expect(result.current.isLoading).toBe(false));
};

describe('resolveFullBufferPaging (#313)', () => {
  it('continues when the buffer is not full', () => {
    expect(resolveFullBufferPaging({
      forward: false, bufferFull: false, cursor: 100, oldestTs: 500,
    })).toEqual({ action: 'continue' });
    expect(resolveFullBufferPaging({
      forward: true, bufferFull: false, cursor: 100, oldestTs: 500,
    })).toEqual({ action: 'continue' });
  });

  it('continues when oldestTs is unknown', () => {
    expect(resolveFullBufferPaging({
      forward: false, bufferFull: true, cursor: 100, oldestTs: null,
    })).toEqual({ action: 'continue' });
  });

  it('continues once the cursor is inside or above the buffer window', () => {
    expect(resolveFullBufferPaging({
      forward: false, bufferFull: true, cursor: 500, oldestTs: 500,
    })).toEqual({ action: 'continue' });
    expect(resolveFullBufferPaging({
      forward: true, bufferFull: true, cursor: 900, oldestTs: 500,
    })).toEqual({ action: 'continue' });
  });

  it('breaks backward when the cursor is below oldestTs', () => {
    expect(resolveFullBufferPaging({
      forward: false, bufferFull: true, cursor: 100, oldestTs: 500,
    })).toEqual({ action: 'break' });
  });

  it('skips forward ahead to oldestTs when the cursor is below it', () => {
    // Mirror of #313 for forward: discardable [cursor, oldestTs) stays
    // uncovered; paging resumes at the kept window. Do not break above newestTs.
    expect(resolveFullBufferPaging({
      forward: true, bufferFull: true, cursor: 100, oldestTs: 500,
    })).toEqual({ action: 'skip', cursor: 500 });
  });
});

describe('useTelegramCache', () => {
  it('starts empty and fetches nothing without prior coverage or cache', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    expect(result.current.telegrams).toEqual([]);
    expect(fetchCalls.filter(u => u.includes('/api/telegrams'))).toEqual([]);
  });

  it('paints cached telegrams on startup and fetches only the gap up to now', async () => {
    const t1 = tg(1000, 'a');
    const t2 = tg(2000, 'b');
    seedIdb([t1, t2]);
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 2000]]));
    const gapTelegram = tg(5000, 'c');
    telegramResponses.push({ telegrams: [gapTelegram] });

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    // Newest first: gap fill result, then the cached entries.
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.c',
      '1.2.b',
      '1.2.a',
    ]);

    const gapCall = fetchCalls.find(u => u.includes('/api/telegrams'));
    expect(gapCall).toBeDefined();
    // The covered range [1000, 2000] is not re-fetched: the gap starts after it.
    const params = new URLSearchParams(gapCall!.split('?')[1]);
    expect(Date.parse(params.get('start_time')!)).toBe(2001);
  });

  it('skips the startup restore when restoreFromCache is off, keeping live and manual loads', async () => {
    seedIdb([tg(1000, 'a'), tg(2000, 'b')]);
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 2000]]));

    const { result } = renderHook(() => useTelegramCache(1000, false));
    await settle(result);

    // Nothing restored and nothing fetched from the backend on startup.
    expect(result.current.telegrams).toEqual([]);
    expect(fetchCalls.filter(u => u.includes('/api/telegrams'))).toEqual([]);

    // Live telegrams still flow into the view.
    act(() => {
      result.current.addLive(tg(3000, 'live'));
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.live']);

    // A manual history load still serves cache hits.
    await act(async () => {
      await result.current.loadRange(1000, 2000);
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.live',
      '1.2.b',
      '1.2.a',
    ]);
  });

  it('hydrates only the newest slice of a large cache on startup, keeping the rest loadable (#284)', async () => {
    // Seed more than the 5000 initial-load budget, all already covered so no
    // gap fetch masks the cap.
    const count = 5100;
    seedIdb(Array.from({ length: count }, (_, i) => tg(i + 1, `c${i + 1}`)));
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1, count]]));
    telegramResponses.push({ telegrams: [] }); // trailing [covered…now] gap is empty

    const { result } = renderHook(() => useTelegramCache(100_000));
    await settle(result);

    // Only the newest 5000 paint; the older remainder stays in IDB untouched.
    expect(result.current.telegrams).toHaveLength(5000);
    expect(result.current.telegrams[0].source_address).toBe(`1.2.c${count}`);
    expect(_idb.size).toBe(count);

    // The older cached rows are still reachable on demand, from cache alone.
    const before = fetchCalls.filter(u => u.includes('/api/telegrams')).length;
    await act(async () => {
      await result.current.loadRange(1, 100);
    });
    expect(result.current.telegrams).toHaveLength(count);
    expect(fetchCalls.filter(u => u.includes('/api/telegrams')).length).toBe(before);
  });

  it('publishes live telegrams newest first', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
      result.current.addLive(tg(2000, 'b'));
    });

    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.b', '1.2.a']);
  });

  it('deduplicates a live telegram already delivered by a fetch', async () => {
    const dup = tg(5000, 'dup');
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 1000]]));
    telegramResponses.push({ telegrams: [dup] });

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);
    expect(result.current.telegrams).toHaveLength(1);

    act(() => {
      result.current.addLive(dup);
    });
    expect(result.current.telegrams).toHaveLength(1);
  });

  it('freezes the snapshot while paused and reveals everything on resume', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
    });
    act(() => {
      result.current.setPaused(true);
    });
    act(() => {
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
    });

    // Snapshot frozen, but ingestion keeps counting. The backlog array is
    // mutated in place — a new arrival must not allocate a fresh copy.
    // The ingested view keeps the live tail for GA read phase.
    expect(result.current.telegrams).toHaveLength(1);
    expect(result.current.ingested).toHaveLength(3);
    expect(result.current.pausedCount).toBe(2);
    const backlog = result.current.pausedTelegrams;
    expect(backlog.map(t => t.source_address)).toEqual(['1.2.c', '1.2.b']);
    act(() => {
      result.current.addLive(tg(4000, 'd'));
    });
    expect(result.current.pausedTelegrams).toBe(backlog);
    expect(backlog.map(t => t.source_address)).toEqual(['1.2.d', '1.2.c', '1.2.b']);

    act(() => {
      result.current.addLive(makeTelegram({
        timestamp: new Date(5000).toISOString(),
        source_address: '1.2.read',
        target_address: '9/9/9',
        simplified_type: 'Read',
        telegram_type: 'GroupValueRead',
      }));
      result.current.addLive(makeTelegram({
        timestamp: new Date(6000).toISOString(),
        source_address: '1.2.rsp',
        target_address: '9/9/9',
        simplified_type: 'Response',
        telegram_type: 'GroupValueResponse',
      }));
    });
    // The pause backlog stays out of the published snapshot. GA read phase
    // follows `ingested`, so a Response still in the backlog still answers.
    expect(gaReadPhases(result.current.telegrams).get('9/9/9')).toBeUndefined();
    expect(gaReadPhases(result.current.ingested).get('9/9/9')).toBe('answered');
    expect(gaPhaseFor(result.current.gaReadResponseIndex, '9/9/9')).toBe('answered');

    act(() => {
      result.current.setPaused(false);
    });
    expect(result.current.telegrams).toHaveLength(6);
    expect(result.current.pausedCount).toBe(0);
    expect(result.current.pausedTelegrams).toEqual([]);
  });

  it('revealPaused publishes the oldest n of the backlog, stays paused and keeps counting', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
    });
    act(() => {
      result.current.setPaused(true);
    });
    act(() => {
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
      result.current.addLive(tg(4000, 'd'));
      result.current.addLive(tg(5000, 'e'));
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.a']);
    expect(result.current.pausedCount).toBe(4);

    // Oldest two of the backlog become visible; the two newest stay hidden.
    let remaining = -1;
    act(() => {
      remaining = result.current.revealPaused(2);
    });
    expect(remaining).toBe(2);
    expect(result.current.pausedCount).toBe(2);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.c', '1.2.b', '1.2.a']);

    // Still paused: a new live telegram is hidden and counted, nothing else moves.
    act(() => {
      result.current.addLive(tg(6000, 'f'));
    });
    expect(result.current.pausedCount).toBe(3);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.c', '1.2.b', '1.2.a']);

    // Over-revealing clamps at zero and shows everything.
    act(() => {
      remaining = result.current.revealPaused(10);
    });
    expect(remaining).toBe(0);
    expect(result.current.pausedCount).toBe(0);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.f', '1.2.e', '1.2.d', '1.2.c', '1.2.b', '1.2.a',
    ]);

    // Not paused: no-op.
    act(() => {
      result.current.setPaused(false);
      result.current.addLive(tg(7000, 'g'));
    });
    act(() => {
      remaining = result.current.revealPaused(1);
    });
    expect(remaining).toBe(0);
    expect(result.current.telegrams).toHaveLength(7);
  });

  it('revealPaused prepends the revealed rows and does not copy the buffer snapshot', async () => {
    const desc = Object.getOwnPropertyDescriptor(TelegramBufferService.prototype, 'snapshot')!;
    let reads = 0;
    Object.defineProperty(TelegramBufferService.prototype, 'snapshot', {
      configurable: true,
      get() {
        reads += 1;
        return desc.get!.call(this);
      },
    });
    try {
      const { result } = renderHook(() => useTelegramCache(1000));
      await settle(result);
      act(() => {
        result.current.addLive(tg(1000, 'a'));
      });
      const frozen = result.current.telegrams;
      act(() => {
        result.current.setPaused(true);
      });
      act(() => {
        result.current.addLive(tg(2000, 'b'));
        result.current.addLive(tg(3000, 'c'));
      });
      reads = 0;
      act(() => {
        result.current.revealPaused(1);
      });
      expect(reads).toBe(0);
      expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.b', '1.2.a']);
      expect(result.current.telegrams[1]).toBe(frozen[0]);

      act(() => {
        result.current.revealPaused(1);
      });
      const shown = result.current.telegrams;
      expect(shown.map(t => t.source_address)).toEqual(['1.2.c', '1.2.b', '1.2.a']);
      act(() => {
        result.current.setPaused(false);
      });
      expect(result.current.telegrams).toBe(shown);
      expect(reads).toBe(0);
    } finally {
      Object.defineProperty(TelegramBufferService.prototype, 'snapshot', desc);
    }
  });

  it('drops evicted rows when the buffer is full and a portion is revealed', async () => {
    const { result } = renderHook(() => useTelegramCache(3));
    await settle(result);
    act(() => {
      result.current.addLive(tg(1000, 'a'));
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
    });
    act(() => {
      result.current.setPaused(true);
    });
    act(() => {
      result.current.addLive(tg(4000, 'd'));
      result.current.addLive(tg(5000, 'e'));
      result.current.addLive(tg(6000, 'f'));
      result.current.addLive(tg(7000, 'g'));
    });
    act(() => {
      result.current.revealPaused(1);
    });
    expect(result.current.telegrams).toEqual([]);
    act(() => {
      result.current.revealPaused(10);
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.g', '1.2.f', '1.2.e']);
  });

  it('a live telegram on a full buffer prepends and drops the oldest', async () => {
    const { result } = renderHook(() => useTelegramCache(3));
    await settle(result);
    act(() => {
      result.current.addLive(tg(1000, 'a'));
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
    });
    const before = result.current.telegrams;
    act(() => {
      result.current.addLive(tg(4000, 'd'));
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.d', '1.2.c', '1.2.b']);
    expect(result.current.telegrams[1]).toBe(before[0]);
    expect(result.current.telegrams[2]).toBe(before[1]);
  });

  describe('addLiveBatch', () => {
    /** The same telegrams, once one by one and once as a single batch. */
    const bothWays = async (
      limit: number,
      telegrams: Telegram[],
      prepare?: (cache: ReturnType<typeof useTelegramCache>) => void,
    ) => {
      const single = renderHook(() => useTelegramCache(limit));
      await settle(single.result);
      if (prepare) act(() => prepare(single.result.current));
      act(() => {
        for (const t of telegrams) single.result.current.addLive(t);
      });
      const snapshot = {
        telegrams: single.result.current.telegrams.map(t => t.source_address),
        ingested: single.result.current.ingested.map(t => t.source_address),
        paused: single.result.current.pausedTelegrams.map(t => t.source_address),
        pausedCount: single.result.current.pausedCount,
      };
      single.unmount();
      _idb.clear();
      localStorage.clear();

      const batched = renderHook(() => useTelegramCache(limit));
      await settle(batched.result);
      if (prepare) act(() => prepare(batched.result.current));
      act(() => {
        batched.result.current.addLiveBatch(telegrams);
      });
      return { snapshot, batched: batched.result };
    };

    it('publishes a batch like the same telegrams one by one', async () => {
      const { snapshot, batched } = await bothWays(1000, [tg(1000, 'a'), tg(2000, 'b'), tg(3000, 'c')]);
      expect(snapshot.telegrams).toEqual(['1.2.c', '1.2.b', '1.2.a']);
      expect(batched.current.telegrams.map(t => t.source_address)).toEqual(snapshot.telegrams);
      expect(batched.current.ingested.map(t => t.source_address)).toEqual(snapshot.ingested);
    });

    it('prepends the batch to the previous snapshot without copying its rows', async () => {
      const { result } = renderHook(() => useTelegramCache(1000));
      await settle(result);
      act(() => {
        result.current.addLiveBatch([tg(1000, 'a'), tg(2000, 'b')]);
      });
      const before = result.current.telegrams;
      act(() => {
        result.current.addLiveBatch([tg(3000, 'c'), tg(4000, 'd')]);
      });
      expect(result.current.telegrams.map(t => t.source_address))
        .toEqual(['1.2.d', '1.2.c', '1.2.b', '1.2.a']);
      expect(result.current.telegrams[2]).toBe(before[0]);
      expect(result.current.telegrams[3]).toBe(before[1]);
    });

    it('drops a duplicate inside the batch and one already in the buffer', async () => {
      const { result } = renderHook(() => useTelegramCache(1000));
      await settle(result);
      const a = tg(1000, 'a');
      const b = tg(2000, 'b');
      act(() => {
        result.current.addLiveBatch([a]);
      });
      act(() => {
        result.current.addLiveBatch([a, b, b]);
      });
      expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.b', '1.2.a']);
    });

    it('evicts the oldest rows when a batch overfills the buffer', async () => {
      const { snapshot, batched } = await bothWays(
        3,
        [tg(3000, 'c'), tg(4000, 'd')],
        cache => {
          cache.addLive(tg(1000, 'a'));
          cache.addLive(tg(2000, 'b'));
        },
      );
      expect(snapshot.telegrams).toEqual(['1.2.d', '1.2.c', '1.2.b']);
      expect(batched.current.telegrams.map(t => t.source_address)).toEqual(snapshot.telegrams);
    });

    it('keeps only the newest rows of a batch larger than the buffer', async () => {
      const telegrams = [1, 2, 3, 4, 5].map(n => tg(n * 1000, `n${n}`));
      const { snapshot, batched } = await bothWays(3, telegrams, cache => cache.addLive(tg(500, 'old')));
      expect(snapshot.telegrams).toEqual(['1.2.n5', '1.2.n4', '1.2.n3']);
      expect(batched.current.telegrams.map(t => t.source_address)).toEqual(snapshot.telegrams);
    });

    it('sorts a batch that arrives out of order', async () => {
      const { snapshot, batched } = await bothWays(1000, [tg(3000, 'c'), tg(1000, 'a'), tg(2000, 'b')]);
      expect(snapshot.telegrams).toEqual(['1.2.c', '1.2.b', '1.2.a']);
      expect(batched.current.telegrams.map(t => t.source_address)).toEqual(snapshot.telegrams);
    });

    it('counts a batch into the pause backlog and keeps the snapshot frozen', async () => {
      const { snapshot, batched } = await bothWays(
        1000,
        [tg(2000, 'b'), tg(3000, 'c'), tg(4000, 'd')],
        cache => {
          cache.addLive(tg(1000, 'a'));
          cache.setPaused(true);
        },
      );
      expect(snapshot.telegrams).toEqual(['1.2.a']);
      expect(snapshot.paused).toEqual(['1.2.d', '1.2.c', '1.2.b']);
      expect(snapshot.pausedCount).toBe(3);
      expect(batched.current.telegrams.map(t => t.source_address)).toEqual(snapshot.telegrams);
      expect(batched.current.pausedTelegrams.map(t => t.source_address)).toEqual(snapshot.paused);
      expect(batched.current.ingested.map(t => t.source_address)).toEqual(snapshot.ingested);
      expect(batched.current.pausedCount).toBe(snapshot.pausedCount);

      act(() => {
        batched.current.setPaused(false);
      });
      expect(batched.current.telegrams.map(t => t.source_address))
        .toEqual(['1.2.d', '1.2.c', '1.2.b', '1.2.a']);
    });

    it('does nothing for an empty batch', async () => {
      const { result } = renderHook(() => useTelegramCache(1000));
      await settle(result);
      act(() => {
        result.current.addLiveBatch([tg(1000, 'a')]);
      });
      const before = result.current.telegrams;
      act(() => {
        result.current.addLiveBatch([]);
      });
      expect(result.current.telegrams).toBe(before);
    });
  });

  it('loadRange serves cache hits and fetches only the gaps', async () => {
    const cached = tg(1500, 'cached');
    seedIdb([cached]);
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 2000]]));
    // Startup gap [2001, now], then the explicit load's gap [0, 999].
    telegramResponses.push({ telegrams: [] });
    telegramResponses.push({ telegrams: [tg(500, 'older')] });

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    await act(async () => {
      await result.current.loadRange(0, 2000);
    });

    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.cached',
      '1.2.older',
    ]);
    const loadCall = fetchCalls.filter(u => u.includes('/api/telegrams')).at(-1)!;
    const params = new URLSearchParams(loadCall.split('?')[1]);
    expect(Date.parse(params.get('start_time')!)).toBe(0);
    expect(Date.parse(params.get('end_time')!)).toBe(999);
  });

  it('loads a gap in newest-first chunks, painting after each (#284)', async () => {
    // Coverage forces a single gap [0, 6000]; the backend serves it in two chunks.
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[6001, 6001]]));
    telegramResponses.push({ telegrams: [] }); // startup gap [6002, now]
    telegramResponses.push({ telegrams: [tg(5000, 'a'), tg(4000, 'b')], limitReached: true }); // chunk 1 (newest)
    telegramResponses.push({ telegrams: [tg(3000, 'c'), tg(2000, 'd')] }); // chunk 2 (older, final)

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    const before = fetchCalls.filter(u => u.includes('/api/telegrams')).length;
    await act(async () => {
      await result.current.loadRange(0, 6000);
    });
    const loadFetches = fetchCalls.filter(u => u.includes('/api/telegrams')).length - before;

    // Two chunk requests, all four telegrams merged newest-first.
    expect(loadFetches).toBe(2);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.a', '1.2.b', '1.2.c', '1.2.d',
    ]);
    // The second chunk paged back to just the older remainder (up to chunk 1's oldest ts).
    const chunk2 = fetchCalls.filter(u => u.includes('/api/telegrams')).at(-1)!;
    const chunk2Params = new URLSearchParams(chunk2.split('?')[1]);
    expect(Date.parse(chunk2Params.get('end_time')!)).toBe(4000);
    expect(chunk2Params.get('order')).toBe('desc');
  });

  it('loads a gap forward in oldest-first chunks with order=asc', async () => {
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[6001, 6001]]));
    telegramResponses.push({ telegrams: [] }); // startup gap
    // Ascending chunks: oldest first within each page.
    telegramResponses.push({ telegrams: [tg(2000, 'd'), tg(3000, 'c')], limitReached: true });
    telegramResponses.push({ telegrams: [tg(4000, 'b'), tg(5000, 'a')] });

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    const before = fetchCalls.filter(u => u.includes('/api/telegrams')).length;
    await act(async () => {
      await result.current.loadRange(0, 6000, 'forward');
    });
    const loadUrls = fetchCalls.filter(u => u.includes('/api/telegrams')).slice(before);

    expect(loadUrls).toHaveLength(2);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.a', '1.2.b', '1.2.c', '1.2.d',
    ]);
    const chunk1Params = new URLSearchParams(loadUrls[0].split('?')[1]);
    expect(chunk1Params.get('order')).toBe('asc');
    expect(Date.parse(chunk1Params.get('start_time')!)).toBe(0);
    // Second chunk continues from the newest ts of chunk 1.
    const chunk2Params = new URLSearchParams(loadUrls[1].split('?')[1]);
    expect(chunk2Params.get('order')).toBe('asc');
    expect(Date.parse(chunk2Params.get('start_time')!)).toBe(3000);
  });

  it('stops at the load budget and leaves the older remainder uncovered (#284)', async () => {
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[10_000, 10_000]]));
    telegramResponses.push({ telegrams: [] }); // startup gap fill

    // Buffer size 1 → the load budget is a single telegram: the first chunk
    // exhausts it and paging stops, deferring the rest.
    const { result } = renderHook(() => useTelegramCache(1));
    await settle(result);

    telegramResponses.push({ telegrams: [tg(9000, 'partial')], limitReached: true });
    await act(async () => {
      await result.current.loadRange(0, 10_000);
    });

    const saved = JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!) as [number, number][];
    // [0, 8999] must remain a gap; coverage starts at the oldest returned row.
    expect(saved.some(([s]) => s === 9000)).toBe(true);
    expect(saved.some(([s]) => s === 0)).toBe(false);
  });

  it('forward budget leaves the newer remainder uncovered', async () => {
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[10_000, 10_000]]));
    telegramResponses.push({ telegrams: [] }); // startup gap fill

    const { result } = renderHook(() => useTelegramCache(1));
    await settle(result);

    telegramResponses.push({ telegrams: [tg(1000, 'partial')], limitReached: true });
    await act(async () => {
      await result.current.loadRange(0, 10_000, 'forward');
    });

    const saved = JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!) as [number, number][];
    // Covered through the returned row; the newer side of the gap stays open.
    expect(saved.some(([s, e]) => s <= 1000 && 1000 <= e)).toBe(true);
    expect(saved.some(([s, e]) => s <= 0 && e >= 10_000)).toBe(false);
  });

  it('loadRange keeps IDB fill when the buffer is full but clears the spinner (#317)', async () => {
    // Buffer size 2, filled with the two newest (live) telegrams.
    const { result } = renderHook(() => useTelegramCache(2));
    await settle(result);
    act(() => {
      result.current.addLive(tg(8000, 'live1'));
      result.current.addLive(tg(9000, 'live2'));
    });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.live2', '1.2.live1']);

    // Gate the discardable fetch so we can observe the spinner drop before it
    // resolves: range [1000, 5000] is entirely older than buffer oldestTs.
    let releaseFetch!: (value: MockResponse) => void;
    const gated = new Promise<MockResponse>(resolve => {
      releaseFetch = resolve;
    });
    const originalFetch = globalThis.fetch;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url);
        fetchCalls.push(u);
        if (u.includes('/api/database/info')) {
          return jsonRes({ retention_days: null });
        }
        if (u.includes('/api/telegrams')) {
          const next = await gated;
          return jsonRes({
            telegrams: next.telegrams,
            metadata: { limit_reached: next.limitReached ?? false },
          });
        }
        return originalFetch(url);
      }),
    );

    let loadDone = false;
    act(() => {
      void result.current.loadRange(1000, 5000).then(() => {
        loadDone = true;
      });
    });

    // Spinner releases as soon as paging turns idb-only — before the DB reply.
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(loadDone).toBe(false);
    // In-memory buffer unchanged (no merge of discardable older rows).
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.live2', '1.2.live1']);

    await act(async () => {
      releaseFetch({ telegrams: [tg(3000, 'old')] });
      await waitFor(() => expect(loadDone).toBe(true));
    });

    // Silent fill still persisted the older telegram to IDB (#317).
    expect(_idb.has(toEntry(tg(3000, 'old')).id)).toBe(true);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.live2', '1.2.live1']);
  });

  it('startup gap fill still stops early when the buffer is full (#313)', async () => {
    // Buffer size 2 with prior coverage forcing a gap below the buffer window.
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 9000]]));
    seedIdb([tg(8000, 'a'), tg(9000, 'b')]);
    telegramResponses.push({ telegrams: [] }); // startup gap [9001, now]

    const { result } = renderHook(() => useTelegramCache(2));
    await settle(result);

    // The automatic startup restore still respects the full-buffer early break.
    // Reconnect gap fills hit fillGaps without skipBufferFullBreak.
    act(() => { result.current.setConnected(true); });
    act(() => { result.current.setConnected(false); });
    act(() => { result.current.setConnected(true); });

    // Only the reconnect gap [disconnect..now] is fetched, not older gaps.
    const reconnectFetches = fetchCalls
      .filter(u => u.includes('/api/telegrams'))
      .filter(u => {
        const p = new URLSearchParams(u.split('?')[1]);
        return Date.parse(p.get('end_time')!) < 8000;
      });
    expect(reconnectFetches).toHaveLength(0);
  });

  it('does not mark a range covered when the cache write fails (#317)', async () => {
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[10_000, 10_000]]));
    telegramResponses.push({ telegrams: [] }); // startup gap fill
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    // The load fetches a row, but persisting it to the cache fails.
    storeShouldFail = true;
    telegramResponses.push({ telegrams: [tg(5000, 'x')] });
    await act(async () => {
      await result.current.loadRange(0, 6000);
    });

    // The row is painted, but coverage must not claim its range — otherwise a
    // reload would trust coverage and never refetch the (uncached) row.
    expect(result.current.telegrams.map(t => t.source_address)).toContain('1.2.x');
    const saved = JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!) as [number, number][];
    expect(saved.some(([s, e]) => s <= 5000 && 5000 <= e)).toBe(false);
  });

  it('defers coverage persistence while IDB writes are in flight (#317)', async () => {
    // Use a gated store to keep the IDB write pending.
    let releaseStore: () => void = () => {};
    const storeGate = new Promise<void>(res => { releaseStore = res; });
    let storeGateArmed = false;
    const origSetMany = vi.mocked(await import('idb-keyval')).setMany;
    vi.mocked(await import('idb-keyval')).setMany = vi.fn(async (...args: Parameters<typeof origSetMany>) => {
      if (storeGateArmed) await storeGate;
      return origSetMany(...args);
    }) as unknown as typeof origSetMany;

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    // Arm the gate so the next IDB write blocks.
    storeGateArmed = true;
    localStorage.removeItem(COVERAGE_STORAGE_KEY);

    // Add a live telegram — its batch flush will start a pending store.
    act(() => {
      for (let i = 0; i < 200; i++) result.current.addLive(tg(1000 + i, `batch${i}`));
    });

    // Coverage should NOT have been saved while the write is in flight.
    expect(localStorage.getItem(COVERAGE_STORAGE_KEY)).toBeNull();

    // Release the store and let the deferred save run.
    await act(async () => {
      releaseStore();
      // Allow microtasks to flush.
      await new Promise(r => setTimeout(r, 10));
    });

    // Now coverage should be persisted.
    expect(localStorage.getItem(COVERAGE_STORAGE_KEY)).not.toBeNull();

    // Restore the original mock.
    vi.mocked(await import('idb-keyval')).setMany = origSetMany;
  });

  it('records a load failure without breaking the buffer', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
    });
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500 }) as Response));

    await act(async () => {
      await result.current.loadRange(0, 500);
    });

    expect(result.current.loadError).toContain('500');
    expect(result.current.telegrams).toHaveLength(1);
  });

  it('discards an in-flight history chunk when the buffer is cleared mid-load (#339)', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>(res => { release = res; });
    let gateArmed = false;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: RequestInfo | URL) => {
        const u = String(url);
        fetchCalls.push(u);
        if (u.includes('/api/database/info')) return jsonRes({ retention_days: null });
        // Hold the history chunk in flight until the test releases it.
        if (gateArmed) await gate;
        return jsonRes({
          telegrams: [tg(2000, 'x'), tg(1000, 'y')],
          metadata: { limit_reached: false },
        });
      }),
    );

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    gateArmed = true;
    let load!: Promise<void>;
    act(() => {
      load = result.current.loadRange(0, 5000);
    });
    await waitFor(() => expect(result.current.isLoading).toBe(true));

    // User clears the buffer while the chunk is still loading.
    await act(async () => {
      await result.current.clear();
    });

    // The now-stale chunk resolves: it must be dropped, not merged back in.
    await act(async () => {
      release();
      await load;
    });

    expect(result.current.telegrams).toEqual([]);
    // Nothing was marked covered, so a later load can still fetch the range —
    // no gap between the discarded chunk and newer telegrams (#339).
    expect(JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!)).toEqual([]);
  });

  it('clear wipes buffer, persistent cache and coverage', async () => {
    seedIdb([tg(1000, 'a')]);
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[1000, 1000]]));
    telegramResponses.push({ telegrams: [] });

    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);
    expect(result.current.telegrams).toHaveLength(1);

    await act(async () => {
      await result.current.clear();
    });

    expect(result.current.telegrams).toEqual([]);
    expect(_idb.size).toBe(0);
    expect(JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!)).toEqual([]);
  });

  it('clear resets pausedCount so the jump pill cannot show deleted telegrams', async () => {
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
      result.current.setPaused(true);
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
    });
    expect(result.current.pausedCount).toBe(2);

    await act(async () => {
      await result.current.clear();
    });

    expect(result.current.telegrams).toEqual([]);
    expect(result.current.pausedCount).toBe(0);
  });

  it('history chunks publish into the frozen snapshot while paused (Clear + Load History)', async () => {
    // Mimic Clear: empty + paused. Load History must fill list/visu without a newer-pill click.
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[6001, 6001]]));
    telegramResponses.push({ telegrams: [] }); // startup gap
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.setPaused(true);
    });
    await act(async () => {
      await result.current.clear();
    });
    expect(result.current.telegrams).toEqual([]);
    expect(result.current.pausedCount).toBe(0);

    telegramResponses.push({ telegrams: [tg(5000, 'h1'), tg(4000, 'h2')], limitReached: true });
    telegramResponses.push({ telegrams: [tg(3000, 'h3')] });
    await act(async () => {
      await result.current.loadRange(0, 6000);
    });

    // Still paused, but structural publishes made history visible.
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.h1', '1.2.h2', '1.2.h3',
    ]);
    expect(result.current.pausedCount).toBe(0);

    // Live arrivals stay in the backlog until flush/unpause.
    act(() => {
      result.current.addLive(tg(7000, 'live'));
    });
    expect(result.current.pausedCount).toBe(1);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.h1', '1.2.h2', '1.2.h3',
    ]);
  });

  it('Load History does not mix post-clear live backlog into the published list', async () => {
    // Clear → autopaused → live arrivals (newer pill) → Load History must show
    // only history; the pill count stays and those rows stay unpublished.
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[8001, 8001]]));
    telegramResponses.push({ telegrams: [] }); // startup gap
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.setPaused(true);
    });
    await act(async () => {
      await result.current.clear();
    });

    const liveA = tg(7000, 'liveA');
    const liveB = tg(7500, 'liveB');
    act(() => {
      result.current.addLive(liveA);
      result.current.addLive(liveB);
    });
    expect(result.current.pausedCount).toBe(2);
    expect(result.current.telegrams).toEqual([]);

    // Backend may also return the post-clear live rows (same ids) plus older history.
    telegramResponses.push({
      telegrams: [liveB, liveA, tg(5000, 'h1'), tg(4000, 'h2')],
      limitReached: true,
    });
    telegramResponses.push({ telegrams: [tg(3000, 'h3')] });
    await act(async () => {
      await result.current.loadRange(0, 8000);
    });

    expect(result.current.pausedCount).toBe(2);
    expect(result.current.pausedTelegrams.map(t => t.source_address)).toEqual([
      '1.2.liveB', '1.2.liveA',
    ]);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.h1', '1.2.h2', '1.2.h3',
    ]);
    expect(result.current.telegrams.map(t => t.source_address)).not.toContain('1.2.liveA');
    expect(result.current.telegrams.map(t => t.source_address)).not.toContain('1.2.liveB');
  });

  it('Load History keeps newer-pill backlog out even when a fetched row sorts above it', async () => {
    // publishFromBuffer(hidden) must not assume the backlog is the newest N
    // buffer rows — a history/gap row can sort above a paused live arrival.
    localStorage.setItem(COVERAGE_STORAGE_KEY, JSON.stringify([[9001, 9001]]));
    telegramResponses.push({ telegrams: [] });
    const { result } = renderHook(() => useTelegramCache(1000));
    await settle(result);

    act(() => {
      result.current.setPaused(true);
    });
    await act(async () => {
      await result.current.clear();
    });

    act(() => {
      result.current.addLive(tg(7000, 'liveA'));
      result.current.addLive(tg(7100, 'liveB'));
    });
    expect(result.current.pausedCount).toBe(2);

    // Gap after the live coverage window returns a row newer than the backlog.
    telegramResponses.push({ telegrams: [tg(8000, 'gapNewer'), tg(5000, 'h1')] });
    await act(async () => {
      await result.current.loadRange(0, 9000);
    });

    expect(result.current.pausedCount).toBe(2);
    expect(result.current.pausedTelegrams.map(t => t.source_address)).toEqual([
      '1.2.liveB', '1.2.liveA',
    ]);
    expect(result.current.telegrams.map(t => t.source_address)).toEqual([
      '1.2.gapNewer', '1.2.h1',
    ]);
    expect(result.current.telegrams.map(t => t.source_address)).not.toContain('1.2.liveA');
    expect(result.current.telegrams.map(t => t.source_address)).not.toContain('1.2.liveB');
  });

  it('evicts the oldest telegrams when shrinking the buffer limit', async () => {
    const { result, rerender } = renderHook(({ limit }) => useTelegramCache(limit), {
      initialProps: { limit: 3 },
    });
    await settle(result);

    act(() => {
      result.current.addLive(tg(1000, 'a'));
      result.current.addLive(tg(2000, 'b'));
      result.current.addLive(tg(3000, 'c'));
    });
    expect(result.current.telegrams).toHaveLength(3);

    rerender({ limit: 2 });
    expect(result.current.telegrams.map(t => t.source_address)).toEqual(['1.2.c', '1.2.b']);
  });
});

describe('useTelegramCache: suspended timers (forum post #277)', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  /** `settle` polls via setInterval, which is faked here; wait on real setTimeout instead. */
  const settleFake = async (result: { current: { isLoading: boolean } }) => {
    for (let i = 0; i < 100 && result.current.isLoading; i++) {
      await act(async () => { await new Promise(r => setTimeout(r, 0)); });
    }
    expect(result.current.isLoading).toBe(false);
  };

  /** Connects, sleeps ten hours without any timer firing, then runs the first tick after waking. */
  const sleepAndWake = async (result: { current: { isLoading: boolean; setConnected: (c: boolean) => void } }) => {
    act(() => { result.current.setConnected(true); });
    act(() => { vi.advanceTimersByTime(2000); }); // a normal flush tick while connected
    const asleepAt = Date.now();
    // No timer fires while asleep, and the socket still looks open afterwards.
    vi.setSystemTime(asleepAt + 10 * 3_600_000);
    // The first tick after waking runs before the socket reports the disconnect.
    await act(async () => { vi.advanceTimersByTime(2000); });
    await settleFake(result);
    return { asleepAt, midSleep: asleepAt + 5 * 3_600_000 };
  };

  it('refetches the sleep window instead of assuming it was covered', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: 1_000_000 });
    const { result } = renderHook(() => useTelegramCache(1000));
    await settleFake(result);
    const before = fetchCalls.filter(u => u.includes('/api/telegrams')).length;

    const { asleepAt, midSleep } = await sleepAndWake(result);

    const gapFetches = fetchCalls
      .filter(u => u.includes('/api/telegrams'))
      .slice(before)
      .map(u => new URLSearchParams(u.split('?')[1]));
    expect(gapFetches.some(p =>
      Date.parse(p.get('start_time')!) <= asleepAt + 3_600_000 && Date.parse(p.get('end_time')!) >= midSleep,
    )).toBe(true);
  });

  it('leaves the sleep window a gap when the refetch fails', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: 1_000_000 });
    const { result } = renderHook(() => useTelegramCache(1000));
    await settleFake(result);
    // The backend is unreachable right after waking (Wi-Fi not back yet).
    const working = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (String(url).includes('/api/telegrams')) throw new TypeError('Failed to fetch');
      return working(url, init);
    });

    const { midSleep } = await sleepAndWake(result);

    // Before the fix the flush tick marked the whole sleep as covered, so no
    // reconnect, reload or history load ever fetched it.
    const saved = JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!) as [number, number][];
    expect(saved.some(([s, e]) => s <= midSleep && midSleep <= e)).toBe(false);
  });

  it('keeps extending coverage over regular ticks', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval', 'Date'], now: 1_000_000 });
    const { result } = renderHook(() => useTelegramCache(1000));
    await settleFake(result);
    act(() => { result.current.setConnected(true); });
    const start = Date.now();
    act(() => { vi.advanceTimersByTime(20_000); });

    const saved = JSON.parse(localStorage.getItem(COVERAGE_STORAGE_KEY)!) as [number, number][];
    expect(saved.some(([s, e]) => s <= start && e >= start + 18_000)).toBe(true);
  });
});
