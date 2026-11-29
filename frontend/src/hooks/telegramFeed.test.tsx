import { describe, it, expect, vi } from 'vitest';
import type { ReactNode } from 'react';
import { render, renderHook, act, screen } from '@testing-library/react';
import {
  createTelegramFeed,
  TelegramFeedContext,
  useLatestTelegram,
  useTelegramFeedListener,
  type TelegramFeed,
} from './telegramFeed';
import { LatestTelegram } from '../components/LatestTelegram';
import { makeTelegram } from '../test/telegramFactory';
import type { Telegram } from './useWebSocket';

const tg = (target: string, n = 0): Telegram =>
  makeTelegram({ target_address: target, timestamp: new Date(1000 + n).toISOString() });

const within = (feed: TelegramFeed) =>
  ({ children }: { children: ReactNode }) => (
    <TelegramFeedContext.Provider value={feed}>{children}</TelegramFeedContext.Provider>
  );

describe('createTelegramFeed', () => {
  it('delivers each telegram to every listener, in arrival order', () => {
    const feed = createTelegramFeed();
    const seen: string[] = [];
    feed.subscribe(t => seen.push(`a:${t.target_address}`));
    feed.subscribe(t => seen.push(`b:${t.target_address}`));

    feed.emit(tg('1/1/1'));
    feed.emit(tg('1/1/2'));

    expect(seen).toEqual(['a:1/1/1', 'b:1/1/1', 'a:1/1/2', 'b:1/1/2']);
  });

  it('remembers the newest telegram and when it arrived', () => {
    const feed = createTelegramFeed();
    expect(feed.getLatest()).toBeNull();
    expect(feed.getLatestAt()).toBe(0);

    const t = tg('1/1/1');
    const before = performance.now();
    feed.emit(t);
    expect(feed.getLatest()).toBe(t);
    expect(feed.getLatestAt()).toBeGreaterThanOrEqual(before);
  });

  it('stops delivering after unsubscribe', () => {
    const feed = createTelegramFeed();
    const listener = vi.fn();
    const unsubscribe = feed.subscribe(listener);
    feed.emit(tg('1/1/1'));
    unsubscribe();
    feed.emit(tg('1/1/2'));
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('still reaches a listener when an earlier one unsubscribes during delivery', () => {
    const feed = createTelegramFeed();
    const second = vi.fn();
    const unsubscribeFirst = feed.subscribe(() => unsubscribeFirst());
    feed.subscribe(second);
    feed.emit(tg('1/1/1'));
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('useLatestTelegram', () => {
  it('follows the feed when no telegram is handed in', () => {
    const feed = createTelegramFeed();
    const { result } = renderHook(() => useLatestTelegram(), { wrapper: within(feed) });
    expect(result.current).toBeNull();

    const t = tg('1/1/1');
    act(() => feed.emit(t));
    expect(result.current).toBe(t);
  });

  it('starts from the telegram the feed already holds', () => {
    const feed = createTelegramFeed();
    const t = tg('1/1/1');
    feed.emit(t);
    const { result } = renderHook(() => useLatestTelegram(), { wrapper: within(feed) });
    expect(result.current).toBe(t);
  });

  it('lets an explicit telegram win, null included', () => {
    const feed = createTelegramFeed();
    const own = tg('2/2/2');
    const { result, rerender } = renderHook(
      ({ explicit }: { explicit: Telegram | null }) => useLatestTelegram(explicit),
      { wrapper: within(feed), initialProps: { explicit: own as Telegram | null } },
    );
    act(() => feed.emit(tg('1/1/1')));
    expect(result.current).toBe(own);

    rerender({ explicit: null });
    expect(result.current).toBeNull();
  });

  it('is null without a feed', () => {
    const { result } = renderHook(() => useLatestTelegram());
    expect(result.current).toBeNull();
  });

  describe('narrowed by `accepts`', () => {
    const setup = (feed: TelegramFeed, addresses: string[]) => {
      let renders = 0;
      const hook = renderHook(
        ({ wanted }: { wanted: string[] }) => {
          renders++;
          // A new function per render, as a component would pass it.
          return useLatestTelegram(undefined, t => wanted.includes(t.target_address));
        },
        { wrapper: within(feed), initialProps: { wanted: addresses } },
      );
      return { ...hook, renders: () => renders };
    };

    it('delivers only accepted telegrams and does not render for the others', () => {
      const feed = createTelegramFeed();
      const { result, renders } = setup(feed, ['1/1/1']);
      const settled = renders();

      act(() => {
        feed.emit(tg('9/9/9', 1));
        feed.emit(tg('9/9/8', 2));
      });
      expect(result.current).toBeNull();
      expect(renders()).toBe(settled);

      const mine = tg('1/1/1', 3);
      act(() => feed.emit(mine));
      expect(result.current).toBe(mine);

      // Later traffic of other addresses leaves the accepted telegram in place.
      const afterMine = renders();
      act(() => feed.emit(tg('9/9/9', 4)));
      expect(result.current).toBe(mine);
      expect(renders()).toBe(afterMine);
    });

    it('applies a changed test to the telegrams that follow', () => {
      const feed = createTelegramFeed();
      const { result, rerender } = setup(feed, ['1/1/1']);

      act(() => feed.emit(tg('2/2/2', 1)));
      expect(result.current).toBeNull();

      rerender({ wanted: ['2/2/2'] });
      const now = tg('2/2/2', 2);
      act(() => feed.emit(now));
      expect(result.current).toBe(now);

      act(() => feed.emit(tg('1/1/1', 3)));
      expect(result.current).toBe(now);
    });

    it('takes the telegram the feed already holds when it is accepted', () => {
      const feed = createTelegramFeed();
      const held = tg('1/1/1');
      feed.emit(held);
      const { result } = setup(feed, ['1/1/1']);
      expect(result.current).toBe(held);
    });

    it('ignores the telegram the feed already holds when it is not accepted', () => {
      const feed = createTelegramFeed();
      feed.emit(tg('9/9/9'));
      const { result } = setup(feed, ['1/1/1']);
      expect(result.current).toBeNull();
    });

    it('leaves an explicit telegram alone', () => {
      const feed = createTelegramFeed();
      const own = tg('9/9/9');
      const { result } = renderHook(
        () => useLatestTelegram(own, t => t.target_address === '1/1/1'),
        { wrapper: within(feed) },
      );
      expect(result.current).toBe(own);
    });
  });
});

describe('useTelegramFeedListener', () => {
  it('calls back per telegram without rendering the component', () => {
    const feed = createTelegramFeed();
    const listener = vi.fn();
    let renders = 0;
    renderHook(() => {
      renders++;
      useTelegramFeedListener(listener);
    }, { wrapper: within(feed) });
    const settled = renders;

    const t = tg('1/1/1');
    act(() => feed.emit(t));
    expect(listener).toHaveBeenCalledWith(t);
    expect(renders).toBe(settled);
  });

  it('does not listen while disabled', () => {
    const feed = createTelegramFeed();
    const listener = vi.fn();
    const { rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) => useTelegramFeedListener(listener, enabled),
      { wrapper: within(feed), initialProps: { enabled: false } },
    );
    act(() => feed.emit(tg('1/1/1')));
    expect(listener).not.toHaveBeenCalled();

    rerender({ enabled: true });
    act(() => feed.emit(tg('1/1/2')));
    expect(listener).toHaveBeenCalledTimes(1);
  });
});

describe('LatestTelegram', () => {
  it('renders its children with the newest telegram of the feed', () => {
    const feed = createTelegramFeed();
    render(
      <TelegramFeedContext.Provider value={feed}>
        <LatestTelegram>{latest => <span data-testid="latest">{latest?.target_address ?? 'none'}</span>}</LatestTelegram>
      </TelegramFeedContext.Provider>,
    );
    expect(screen.getByTestId('latest').textContent).toBe('none');

    act(() => feed.emit(tg('1/1/1')));
    expect(screen.getByTestId('latest').textContent).toBe('1/1/1');
  });
});
