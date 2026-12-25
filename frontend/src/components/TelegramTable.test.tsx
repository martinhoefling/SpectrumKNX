import { render, fireEvent, createEvent, screen, act } from '@testing-library/react';
import { expect, test, vi, beforeAll } from 'vitest';
import { useState, type ReactElement } from 'react';
import { TelegramTable, LIST_SB_THUMB_MIN_PX, ROW_HEIGHT_PX, type SortConfig } from './TelegramTable';
import { GaReadPhaseProvider } from './GaReadPhase';
import { makeTelegram } from '../test/telegramFactory';
import type { Telegram } from '../hooks/useWebSocket';
import { DEFAULT_FILTERS, type ActiveFilters } from '../types/filters';
import { anchorKey } from '../utils/anchorKey';
import { formatTelegramWhen } from './TelegramWhenJump';
import { setPref } from '../utils/prefs';

/** Phase index for table tests (replace mode, same rows as paint/jump source). */
const withReadPhase = (table: ReactElement, rows: Telegram[]) => (
  <GaReadPhaseProvider mode="replace" rows={rows}>{table}</GaReadPhaseProvider>
);

// jsdom has no layout: give the virtualizer a viewport and rows a rect so it
// renders items and the anchor logic finds rows. `scrollBlockSize` is the
// scrollport height; a test can shrink it before rendering.
let scrollBlockSize = 800;
beforeAll(() => {
  globalThis.ResizeObserver = class {
    private cb: ResizeObserverCallback;
    constructor(cb: ResizeObserverCallback) {
      this.cb = cb;
    }
    observe(el: Element) {
      const size = { inlineSize: 1000, blockSize: el.classList.contains('log-row') ? ROW_HEIGHT_PX : scrollBlockSize };
      this.cb(
        [{ target: el, contentRect: el.getBoundingClientRect(), borderBoxSize: [size], contentBoxSize: [size] } as unknown as ResizeObserverEntry],
        this as unknown as ResizeObserver,
      );
    }
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  Element.prototype.getBoundingClientRect = () =>
    ({ width: 1000, height: 800, top: 0, bottom: 800, left: 0, right: 1000, x: 0, y: 0, toJSON: () => {} }) as DOMRect;
  // @tanstack/virtual reads clientHeight, which jsdom leaves at 0.
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get() {
      if (this.classList?.contains('custom-scrollbar')) return scrollBlockSize;
      if (this.classList?.contains('log-row')) return ROW_HEIGHT_PX;
      return 800;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get() { return 1000; },
  });
  // Item measurement falls back to offsetHeight when no ResizeObserver entry
  // is passed. jsdom reports 0, which collapses the list and makes the
  // virtualizer's visible range land on an arbitrary index.
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', {
    configurable: true,
    get() {
      if (this.classList?.contains('custom-scrollbar')) return scrollBlockSize;
      if (this.classList?.contains('log-row')) return ROW_HEIGHT_PX;
      return 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
    configurable: true,
    get() {
      if (!this.classList?.contains('custom-scrollbar')) return 0;
      // Sum virtualizer block + optional short-list spacer opposite the live edge.
      let total = 0;
      for (const child of Array.from(this.children) as HTMLElement[]) {
        const height = Number.parseFloat(child.style.height);
        if (Number.isFinite(height) && height > 0) total += height;
      }
      return total > 0 ? total : scrollBlockSize;
    },
  });
});

const visibleColumns = {
  time: true, delta: true, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

const sortConfig: SortConfig = [{ key: 'timestamp', direction: 'desc' }];
/** Settled live-edge scrollTop with newest-on-top (after 1/2-row fill rubber). */
const LIVE_EDGE_TOP = Math.round(ROW_HEIGHT_PX / 2);

/** `count` telegrams sorted newest-first, 1 s apart, ending at `newestOffsetS`. */
const makeList = (count: number, newestOffsetS: number): Telegram[] => {
  const base = new Date('2024-01-01T10:00:00.000Z').getTime();
  return Array.from({ length: count }, (_, i) => {
    const t = base + (newestOffsetS - i) * 1000;
    return makeTelegram({ timestamp: new Date(t).toISOString(), raw_hex: `0x${newestOffsetS - i}` });
  });
};

/** `count` telegrams strictly newer than a `makeList(..., publishedNewestOffsetS)` edge. */
const makePausedAfter = (count: number, publishedNewestOffsetS: number): Telegram[] =>
  count <= 0 ? [] : makeList(count, publishedNewestOffsetS + count);

/** Pause props so the pill/thumb use filter-visible backlog (not raw pausedCount). */
const withPauseBacklog = (paused: Telegram[]) => ({
  pausedCount: paused.length,
  pausedTelegrams: paused,
});

const MAKE_LIST_BASE_MS = new Date('2024-01-01T10:00:00.000Z').getTime();

/** Newest makeList offset among `rows` (works for asc or desc order). */
const newestOffsetFrom = (rows: Telegram[]): number => {
  let max = -1;
  for (const t of rows) {
    const off = (Date.parse(t.timestamp) - MAKE_LIST_BASE_MS) / 1000;
    if (Number.isFinite(off) && off > max) max = off;
  }
  return max;
};

const pauseBacklogFor = (published: Telegram[], pausedN: number) =>
  withPauseBacklog(makePausedAfter(pausedN, newestOffsetFrom(published)));

const renderTable = (telegrams: Telegram[]) =>
  render(withReadPhase(
    <TelegramTable
      telegrams={telegrams}
      readPhaseTelegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
    telegrams,
  ));

/** Let `n` animation frames pass: feed steps and the payout of clamped travel run on them. */
const frames = (n = 2) => act(async () => {
  for (let i = 0; i < n; i++) await new Promise<void>(r => requestAnimationFrame(() => r()));
});

/**
 * What the browser does for a scroll gesture: move scrollTop within the scroll
 * range and report it. jsdom neither scrolls for a wheel event nor clamps.
 */
const nativeScroll = (port: HTMLElement, deltaY: number) => {
  const max = Math.max(0, port.scrollHeight - port.clientHeight);
  port.scrollTop = Math.min(max, Math.max(0, port.scrollTop + deltaY));
  fireEvent.scroll(port);
};

const stripesByKey = (container: HTMLElement): Map<string, string> => {
  const map = new Map<string, string>();
  for (const row of container.querySelectorAll<HTMLElement>('.log-row')) {
    const cells = row.querySelector<HTMLElement>('[data-row-cells]');
    map.set(row.getAttribute('data-akey')!, (cells ?? row).style.background);
  }
  return map;
};

test('a READ row turns success green once a later Response arrives for its GA', () => {
  const read = makeTelegram({
    timestamp: '2026-01-01T10:00:00.000Z',
    simplified_type: 'Read',
    telegram_type: 'GroupValueRead',
    target_address: '1/2/3',
    raw_hex: '0x00',
  });
  const { container, rerender } = renderTable([read]);
  expect(container.querySelector('.tt-type-read')).toBeInTheDocument();
  expect(container.querySelector('.tt-type-read')?.textContent).toBe('Read\u00a0-');
  expect(container.querySelector('.tt-type-read-answered')).not.toBeInTheDocument();

  const withResponse = [
    makeTelegram({
      timestamp: '2026-01-01T10:00:01.000Z',
      simplified_type: 'Response',
      telegram_type: 'GroupValueResponse',
      target_address: '1/2/3',
      raw_hex: '0x01',
      value_formatted: 'On',
    }),
    read,
  ];
  rerender(withReadPhase(
    <TelegramTable
      telegrams={withResponse}
      readPhaseTelegrams={withResponse}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
    withResponse,
  ));
  const answered = container.querySelector('.tt-type-read-answered');
  expect(answered).toBeTruthy();
  expect(answered?.textContent).toBe('Read\u00a0+1');
  expect(container.querySelector('.tt-type-response')).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Go to response' })).toBeInTheDocument();
});

test('a visible READ follows a response that is only in the read-phase source', () => {
  const read = makeTelegram({
    timestamp: '2026-01-01T10:00:00.000Z',
    simplified_type: 'Read',
    telegram_type: 'GroupValueRead',
    target_address: '1/2/3',
    raw_hex: '0x00',
  });
  const response = makeTelegram({
    timestamp: '2026-01-01T10:00:01.000Z',
    simplified_type: 'Response',
    telegram_type: 'GroupValueResponse',
    target_address: '1/2/3',
    raw_hex: '0x01',
    value_formatted: 'On',
  });
  const { container, rerender } = renderTable([read]);
  expect(container.querySelector('.tt-type-read-answered')).not.toBeInTheDocument();

  const onGotoTelegram = vi.fn();
  const phaseRows = [response, read];
  rerender(withReadPhase(
    <TelegramTable
      telegrams={[read]}
      readPhaseTelegrams={phaseRows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onGotoTelegram={onGotoTelegram}
    />,
    phaseRows,
  ));
  // Response may be only in readPhaseTelegrams; paint and jump still follow the index.
  expect(container.querySelector('.tt-type-read-answered')).toBeInTheDocument();
  expect(container.querySelector('.tt-type-response')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Go to response' }));
  expect(onGotoTelegram).toHaveBeenCalledWith(response);

  rerender(withReadPhase(
    <TelegramTable
      telegrams={[read]}
      readPhaseTelegrams={phaseRows}
      visibleColumns={visibleColumns}
      sortConfig={[{ key: 'target_address', direction: 'asc' }]}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onGotoTelegram={onGotoTelegram}
    />,
    phaseRows,
  ));
  expect(container.querySelector('.tt-type-read-answered')?.textContent).toBe('Read\u00a0+1');
  expect(screen.getByRole('button', { name: 'Go to response' })).toBeInTheDocument();

  rerender(withReadPhase(
    <TelegramTable
      telegrams={[read]}
      readPhaseTelegrams={[read]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
    [read],
  ));
  expect(container.querySelector('.tt-type-read-answered')).not.toBeInTheDocument();
  expect(container.querySelector('.tt-type-read')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Go to response' })).not.toBeInTheDocument();
});

test('a Read turns green from the index for every sort, including when the Response is off screen', () => {
  const read = makeTelegram({
    timestamp: '2026-01-01T10:00:00.000Z',
    simplified_type: 'Read',
    telegram_type: 'GroupValueRead',
    target_address: '1/2/3',
    source_address: '1.1.1',
    raw_hex: '0x00',
  });
  const response = makeTelegram({
    timestamp: '2026-01-01T10:00:01.000Z',
    simplified_type: 'Response',
    telegram_type: 'GroupValueResponse',
    target_address: '1/2/3',
    source_address: '1.1.2',
    raw_hex: '0x01',
    value_formatted: 'On',
  });
  const newer = makeTelegram({
    timestamp: '2026-01-01T10:00:02.000Z',
    simplified_type: 'Write',
    telegram_type: 'GroupValueWrite',
    target_address: '9/9/9',
    source_address: '1.1.3',
    raw_hex: '0x02',
    value_formatted: 'Off',
  });
  const previous = scrollBlockSize;
  // Live edge sits in the fill rubber (scrollTop ~43). Height 80 shows one row.
  scrollBlockSize = 80;
  const show = (telegrams: Telegram[]) => {
    const onGotoTelegram = vi.fn();
    const view = render(withReadPhase(
      <TelegramTable
        telegrams={telegrams}
        readPhaseTelegrams={telegrams}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        onGotoTelegram={onGotoTelegram}
      />,
      telegrams,
    ));
    return { ...view, onGotoTelegram };
  };
  try {
    const equal = show([response, read]);
    expect(equal.container.querySelector('.tt-type-read-answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to response' }));
    expect(equal.onGotoTelegram).toHaveBeenCalledWith(response);
    equal.unmount();

    const below = show([newer, response, read]);
    expect(below.container.querySelector('.tt-type-read-answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to response' }));
    expect(below.onGotoTelegram).toHaveBeenCalledWith(response);
    below.unmount();

    // Response scrolled out above still paints green (index, not viewport rule).
    const aboveResponse = makeTelegram({
      ...response,
      timestamp: '2026-01-01T10:00:05.000Z',
      raw_hex: '0x05',
    });
    const above = show([aboveResponse, newer, read]);
    const port = above.container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 128;
    fireEvent.scroll(port);
    expect(above.container.querySelector('.tt-type-read-answered')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Go to response' }));
    expect(above.onGotoTelegram).toHaveBeenCalledWith(aboveResponse);
    above.unmount();
  } finally {
    scrollBlockSize = previous;
  }
});

test('zebra stripes stay with their telegram when new ones are prepended (#266)', () => {
  const { container, rerender } = renderTable(makeList(6, 5));
  const before = stripesByKey(container);
  expect(before.size).toBeGreaterThan(2);

  // One new telegram arrives at the live edge (top, newest-first).
  const next = makeList(7, 6);
  rerender(withReadPhase(
    <TelegramTable
      telegrams={next}
      readPhaseTelegrams={next}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
    next,
  ));

  const after = stripesByKey(container);
  for (const [key, background] of before) {
    expect(after.get(key), `stripe of row ${key} must not change`).toBe(background);
  }

  // Adjacent rows still alternate (wash lives on the cells strip, not the rail).
  const washes = [...container.querySelectorAll<HTMLElement>('[data-row-cells]')].map(
    el => el.style.background,
  );
  for (let i = 1; i < washes.length; i++) {
    expect(washes[i]).not.toBe(washes[i - 1]);
  }
});

test('zebra of non-context rows stays put when context rows are shown or hidden', () => {
  const rows = makeList(5, 4);
  const primary = [rows[0], rows[2], rows[4]];
  const withCtx = rows;
  const ctxKeys = new Set([anchorKey(rows[1]), anchorKey(rows[3])]);

  const view = (list: Telegram[], contextKeys?: Set<string>) => withReadPhase(
    <TelegramTable
      telegrams={list}
      readPhaseTelegrams={list}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'], deltaContextEnabled: true, deltaBeforeMs: 500, deltaAfterMs: 500 }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      contextKeys={contextKeys}
    />,
    list,
  );

  const { container, rerender } = render(view(primary));
  const before = stripesByKey(container);
  expect(before.size).toBe(3);

  rerender(view(withCtx, ctxKeys));
  const mid = stripesByKey(container);
  for (const [key, background] of before) {
    expect(mid.get(key), `stripe of ${key} after context show`).toBe(background);
  }

  rerender(view(primary));
  const after = stripesByKey(container);
  for (const [key, background] of before) {
    expect(after.get(key), `stripe of ${key} after context hide`).toBe(background);
  }
});

test('zebra of visible SP primaries still alternates when a primary is temporarily hidden', () => {
  const rows = makeList(5, 4);
  const allPrimary = [rows[0], rows[1], rows[2]];
  const withoutMiddle = [rows[0], rows[2]];

  const view = (list: Telegram[]) => withReadPhase(
    <TelegramTable
      telegrams={list}
      readPhaseTelegrams={list}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
    list,
  );

  const { container, rerender } = render(view(allPrimary));
  const before = stripesByKey(container);
  const midKey = anchorKey(rows[1]);
  const midStripe = before.get(midKey);
  expect(midStripe).toBeTruthy();

  rerender(view(withoutMiddle));
  const midWashes = [...container.querySelectorAll<HTMLElement>('[data-row-cells]')].map(
    el => el.style.background,
  );
  expect(midWashes).toHaveLength(2);
  expect(midWashes[0]).not.toBe(midWashes[1]);

  rerender(view(allPrimary));
  const after = stripesByKey(container);
  expect(after.get(midKey), 'SP primary stripe after temporary hide').toBe(midStripe);
  expect(after.get(anchorKey(rows[0]))).toBe(before.get(anchorKey(rows[0])));
  expect(after.get(anchorKey(rows[2]))).toBe(before.get(anchorKey(rows[2])));
});

test('clicking a row pauses live-following (#266)', () => {
  const onListFollowChange = vi.fn();
  const { container, rerender } = render(
    <TelegramTable
      telegrams={makeList(6, 5)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow
      onListFollowChange={onListFollowChange}
    />,
  );
  fireEvent.click(container.querySelectorAll('.log-row')[2]);
  expect(onListFollowChange).toHaveBeenCalledWith(false);

  rerender(
    <TelegramTable
      telegrams={makeList(7, 6)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
    />,
  );

  // The newest telegram is still on screen, so there is nothing newer to report.
  expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();
});

test('mousedown anywhere in the TT auto-pauses live-following', () => {
  const onListFollowChange = vi.fn();
  const { container } = render(
    <TelegramTable
      telegrams={makeList(6, 5)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow
      onListFollowChange={onListFollowChange}
    />,
  );
  const root = container.querySelector('[data-telegram-table]') as HTMLElement;
  fireEvent.mouseDown(root, { button: 0 });
  expect(onListFollowChange).toHaveBeenCalledWith(false);

  onListFollowChange.mockClear();
  fireEvent.mouseDown(root, { button: 0 });
  expect(onListFollowChange).not.toHaveBeenCalled();
});

test('after unfollow, scroll while still at the live edge does not re-enable follow', () => {
  const onListFollowChange = vi.fn();
  const { container, rerender } = render(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow
      onListFollowChange={onListFollowChange}
    />,
  );
  fireEvent.click(container.querySelectorAll('.log-row')[0]);
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  onListFollowChange.mockClear();

  rerender(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
    />,
  );

  // Short list: still geometrically at the live edge. Scroll must not re-follow.
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  fireEvent.scroll(port);
  expect(onListFollowChange).not.toHaveBeenCalledWith(true);
});

test('follow re-enables only after leaving the live edge and returning to it', async () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const rows = makeList(12, 11);
  const table = (follow: boolean) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={onListFollowChange}
    />
  );
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));

  try {
    const { container, rerender } = render(table(true));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;

    // Detach via row click while still geometrically at the edge.
    fireEvent.click(container.querySelectorAll('.log-row')[1]);
    expect(onListFollowChange).toHaveBeenCalledWith(false);
    onListFollowChange.mockClear();
    rerender(table(false));

    // Scroll into history: leaves the edge zone (clears latch) but must not follow.
    port.scrollTop = ROW * 4;
    fireEvent.scroll(port);
    await flushFrames();
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Further opposite of live — still no follow.
    port.scrollTop = ROW * 8;
    fireEvent.scroll(port);
    await flushFrames();
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Return to the settled live edge while not paused → follow on.
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    expect(onListFollowChange).toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('while paused at the live edge, wheel toward newer flushes and scrolls into the merged buffer', async () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const onPauseFlush = vi.fn();
  const frozen = makeList(8, 7);
  const flushed = makeList(13, 12); // five newer telegrams prepended
  const props = (telegrams: Telegram[], follow: boolean, paused: boolean, pausedN: number) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={onListFollowChange}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
      onPauseFlush={onPauseFlush}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, false, true, 5));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);
    onPauseFlush.mockClear();
    onListFollowChange.mockClear();

    // Newest-on-top: negative deltaY flushes; follow waits until the viewport
    // lands on the live edge of the merged list.
    const deltaY = -40;
    fireEvent.wheel(port, { deltaY });
    expect(onPauseFlush).toHaveBeenCalledTimes(1);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Intermediate unpause before the publish: nothing moves yet.
    rerender(props(frozen, false, false, 0));
    expect(port.scrollTop).toBe(0);
    // Publish: the viewport is shifted by the five prepended rows — no snap to
    // the live edge. The scroll range had no room for the wheel (scrollTop was
    // 0), so its 40px are paid out into the merged rows over the next frames.
    rerender(props(flushed, false, false, 0));
    expect(port.scrollTop).toBeGreaterThan(ROW * 5 + deltaY);
    expect(port.scrollTop).toBeLessThan(ROW * 5);
    await frames(20);
    expect(port.scrollTop).toBeCloseTo(ROW * 5 + deltaY, 0);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Wheel toward history must not flush again.
    onPauseFlush.mockClear();
    onListFollowChange.mockClear();
    fireEvent.wheel(port, { deltaY: 40 });
    expect(onPauseFlush).not.toHaveBeenCalled();
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('wheel over the newer pill scrolls the port and flushes only toward newer', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const onPauseFlush = vi.fn();
  const frozen = makeList(8, 7);
  try {
    const { container } = render(
      <TelegramTable
        telegrams={frozen}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={onListFollowChange}
        isPaused
        {...pauseBacklogFor(frozen, 5)}
        onPauseFlush={onPauseFlush}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);
    onPauseFlush.mockClear();
    // jsdom does not implement Element.scrollBy; X still uses it, Y uses scrollTop.
    const scrollBy = vi.fn();
    port.scrollBy = scrollBy;
    const pill = screen.getByRole('button', { name: '5 newer telegrams' });

    // Away from the live edge: the list moves, the backlog stays put.
    expect(fireEvent.wheel(pill, { deltaY: 40, deltaX: 0 })).toBe(false);
    expect(onPauseFlush).not.toHaveBeenCalled();
    expect(port.scrollTop).toBe(40);
    expect(scrollBy).not.toHaveBeenCalled();

    // Toward newer: same flush as a wheel on the port, then Y moves toward the start.
    fireEvent.wheel(pill, { deltaY: -40, deltaX: 0 });
    expect(onPauseFlush).toHaveBeenCalledTimes(1);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
    expect(port.scrollTop).toBe(0);

    // At the live edge, further toward-newer Y is not consumed (nowhere to go).
    expect(fireEvent.wheel(pill, { deltaY: -10, deltaX: 0 })).not.toBe(false);

    scrollBy.mockClear();
    fireEvent.wheel(pill, { deltaY: 2, deltaX: -1, deltaMode: 1 });
    expect(port.scrollTop).toBe(32);
    expect(scrollBy).toHaveBeenCalledWith({ left: -16 });
    fireEvent.wheel(pill, { deltaY: 1, deltaX: 0, deltaMode: 2 });
    expect(port.scrollTop).toBe(32 + ROW * 2);
  } finally {
    scrollBlockSize = 800;
  }
});

test('wheel past newest at the live edge re-enables follow after unfollow', () => {
  const onListFollowChange = vi.fn();
  const { container, rerender } = render(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow
      onListFollowChange={onListFollowChange}
    />,
  );
  fireEvent.click(container.querySelectorAll('.log-row')[0]);
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  onListFollowChange.mockClear();

  rerender(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
    />,
  );

  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  port.scrollTop = 0;
  fireEvent.scroll(port);
  expect(onListFollowChange).not.toHaveBeenCalledWith(true);

  // Still latched at newest: passive scroll stays unfollowed, wheel past enables.
  fireEvent.wheel(port, { deltaY: -40 });
  expect(onListFollowChange).toHaveBeenCalledWith(true);
});

test('wheel toward newer does not enable follow while No data available is showing', () => {
  const onListFollowChange = vi.fn();
  const onPauseFlush = vi.fn();
  const { container } = render(
    <TelegramTable
      telegrams={[]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
      isPaused
      {...pauseBacklogFor([], 3)}
      onPauseFlush={onPauseFlush}
    />,
  );
  expect(screen.getByText('No data available.')).toBeInTheDocument();

  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  fireEvent.wheel(port, { deltaY: -40 });
  expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  expect(onPauseFlush).not.toHaveBeenCalled();
});

test('while paused, scroll against fill axis never flushes; along-fill wheel flushes without jump', async () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const onPauseFlush = vi.fn();
  const frozen = makeList(12, 11);
  const flushed = makeList(16, 15); // four newer prepended
  const table = (
    telegrams: Telegram[],
    follow: boolean,
    paused: boolean,
    pausedN: number,
  ) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={onListFollowChange}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
      onPauseFlush={onPauseFlush}
    />
  );
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));

  try {
    const { container, rerender } = render(table(frozen, true, false, 0));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;

    fireEvent.click(container.querySelectorAll('.log-row')[1]);
    expect(onListFollowChange).toHaveBeenCalledWith(false);
    onListFollowChange.mockClear();
    rerender(table(frozen, false, true, 4));

    // Against fill (toward older): scroll events must never flush.
    port.scrollTop = ROW * 4;
    fireEvent.scroll(port);
    await flushFrames();
    port.scrollTop = ROW * 8;
    fireEvent.scroll(port);
    await flushFrames();
    expect(onPauseFlush).not.toHaveBeenCalled();
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Passive return to the frozen edge still must not flush (no fill-axis gesture).
    // Auto-follow may arm from newest visibility (not manual pause) — that is
    // separate from flush, which stays fill-axis-only.
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(onPauseFlush).not.toHaveBeenCalled();
    onListFollowChange.mockClear();

    // Along fill (toward live edge / newer): wheel flushes; flush path must not
    // itself claim follow (viewport held by the inserted height, no edge snap).
    const deltaY = -40;
    fireEvent.wheel(port, { deltaY });
    expect(onPauseFlush).toHaveBeenCalledTimes(1);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Intermediate unpause, then publish — must not scrollToEdge: the viewport
    // moves by the four prepended rows, and the wheel's 40px (clamped at
    // scrollTop 0) continue into the merged backlog.
    rerender(table(frozen, false, false, 0));
    rerender(table(flushed, false, false, 0));
    await frames(20);
    expect(port.scrollTop).toBeCloseTo(ROW * 4 + deltaY, 0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('newer-pill shows paused backlog even while live-follow is on', () => {
  const rows = makeList(6, 5);
  render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={true}
      onListFollowChange={vi.fn()}
      isPaused
      {...pauseBacklogFor(rows, 7)}
    />,
  );
  expect(screen.getByRole('button', { name: '7 newer telegrams' })).toBeInTheDocument();
});

test('jump-to-live pill re-enables follow without leaving the edge first', () => {
  const onListFollowChange = vi.fn();
  const onJumpToLive = vi.fn();
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const rows = makeList(10, 9);

  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={onListFollowChange}
        onJumpToLive={onJumpToLive}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);
    onListFollowChange.mockClear();

    rerender(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={onListFollowChange}
        onJumpToLive={onJumpToLive}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /newer telegram/ }));
    expect(onListFollowChange).toHaveBeenCalledWith(true);
    expect(onJumpToLive).toHaveBeenCalledTimes(1);
  } finally {
    scrollBlockSize = 800;
  }
});

test('plain click on the newer pill shows the backlog and stays manually paused', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const onJumpToLive = vi.fn();
  const onPauseReveal = vi.fn();
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13);
  const props = (
    telegrams: Telegram[],
    follow: boolean,
    paused: boolean,
    pausedN: number,
  ) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={onListFollowChange}
      isPaused={paused}
      isManualPause={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
      onPauseReveal={onPauseReveal}
      onJumpToLive={onJumpToLive}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, false, true, 4));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);

    fireEvent.click(screen.getByRole('button', { name: /newer telegram/ }));
    expect(onPauseReveal).toHaveBeenCalledTimes(1);
    expect(onPauseReveal).toHaveBeenCalledWith(4);
    expect(onJumpToLive).not.toHaveBeenCalled();
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
    rerender(props(flushed, false, true, 0));
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
  } finally {
    scrollBlockSize = 800;
  }
});

test('ctrl-click on the newer pill flushes a manual pause and lands on the merged newest', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onListFollowChange = vi.fn();
  const onJumpToLive = vi.fn();
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13);
  const props = (
    telegrams: Telegram[],
    follow: boolean,
    paused: boolean,
    pausedN: number,
  ) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={onListFollowChange}
      isPaused={paused}
      isManualPause={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
      onJumpToLive={onJumpToLive}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, false, true, 4));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);

    fireEvent.click(screen.getByRole('button', { name: /newer telegram/ }), { ctrlKey: true });
    expect(onJumpToLive).toHaveBeenCalledTimes(1);
    expect(onListFollowChange).toHaveBeenCalledWith(true);

    rerender(props(frozen, true, false, 0));
    rerender(props(flushed, true, false, 0));
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
  } finally {
    scrollBlockSize = 800;
  }
});

test('goto to the topmost telegram settles at the live edge, not into the fill spacer', async () => {
  const list = makeList(20, 19);
  const { container } = render(
    <TelegramTable
      telegrams={list}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      gotoRequest={{ id: 1, telegram: list[0]! }}
    />,
  );
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  await frames(4);
  // Centering index 0 would leave scrollTop in the fill rubber (0). The jump
  // must clamp to the settled live edge so the spacer is not left open.
  expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
});

test('Play-style unpause keeps the scroll viewport pinned after flush publish', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13);
  const props = (telegrams: Telegram[], paused: boolean) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      listAnchorKey={anchorKey(frozen[3])}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, paused ? 4 : 0)}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, true));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);
    const before = port.scrollTop;

    // Manual Play: unpause + publish without pill jump.
    rerender(props(frozen, false));
    rerender(props(flushed, false));
    expect(port.scrollTop).toBe(before);
    expect(port.scrollTop).toBeGreaterThan(0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('manual pause does not auto-enable follow when newest is fully visible', () => {
  const onListFollowChange = vi.fn();
  const { container } = render(
    <TelegramTable
      telegrams={makeList(6, 5)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
      isPaused
      isManualPause
      {...pauseBacklogFor(makeList(6, 5), 3)}
    />,
  );
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  port.scrollTop = 0;
  fireEvent.scroll(port);
  expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();
});

test('fill-spacer pause labels only when manually paused and fill rubber fully visible', () => {
  const { container, rerender } = render(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      isPaused
      isManualPause
    />,
  );
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;

  // Fully into fill rubber → one label, above the pill (newest row is on top).
  act(() => {
    port.scrollTop = 0;
    fireEvent.scroll(port);
  });
  const label = screen.getByTestId('fill-rubber-pause-label');
  expect(screen.getAllByText('...paused manually...')).toHaveLength(1);
  expect(label).toHaveClass('fill-rubber-pause-label');
  expect(label).toHaveAttribute('data-edge', 'top');
  expect(label.style.top).toBe('0px');

  // Another toward-newer wheel at the hard stop remounts the label (restart fade).
  act(() => {
    fireEvent.wheel(port, { deltaY: -40 });
  });
  const labelAfterWheel = screen.getByTestId('fill-rubber-pause-label');
  expect(labelAfterWheel).toBeInTheDocument();
  expect(labelAfterWheel).not.toBe(label);

  // Overlay scrollbar thumb drag further into fill at the hard stop remounts too.
  const thumb = screen.getByTestId('list-scrollbar-thumb');
  act(() => {
    fireEvent.pointerDown(thumb, { pointerId: 1, clientY: 80 });
    fireEvent.pointerMove(thumb, { pointerId: 1, clientY: 40 });
  });
  const labelAfterSb = screen.getByTestId('fill-rubber-pause-label');
  expect(labelAfterSb).toBeInTheDocument();
  expect(labelAfterSb).not.toBe(labelAfterWheel);
  act(() => {
    fireEvent.pointerUp(thumb, { pointerId: 1, clientY: 40 });
  });

  // Settled live edge → fill spacer scrolled away → no labels.
  act(() => {
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
  });
  expect(screen.queryByTestId('fill-rubber-pause-label')).not.toBeInTheDocument();

  // Re-enter fill rubber → labels return (fade restarts via rising edge).
  act(() => {
    port.scrollTop = 0;
    fireEvent.scroll(port);
  });
  expect(screen.getByTestId('fill-rubber-pause-label')).toBeInTheDocument();

  // Newest row at the bottom: the same label sits below the pill.
  rerender(
    <TelegramTable
      telegrams={makeList(4, 3).slice().reverse()}
      visibleColumns={visibleColumns}
      sortConfig={[{ key: 'timestamp', direction: 'asc' }]}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      isPaused
      isManualPause
    />,
  );
  act(() => {
    port.scrollTop = port.scrollHeight;
    fireEvent.scroll(port);
  });
  const below = screen.getByTestId('fill-rubber-pause-label');
  expect(screen.getAllByText('...paused manually...')).toHaveLength(1);
  expect(below).toHaveAttribute('data-edge', 'bottom');
  expect(below.style.bottom).toBe('0px');

  // Auto-pause at full fill → still no labels.
  rerender(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      isPaused
      isManualPause={false}
    />,
  );
  act(() => {
    port.scrollTop = 0;
    fireEvent.scroll(port);
  });
  expect(screen.queryByTestId('fill-rubber-pause-label')).not.toBeInTheDocument();
});

test('newest-on-bottom: clicking a row stays anchored while the full buffer evicts (#297)', () => {
  const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
  // In asc view the parent hands rows oldest-first, newest at the bottom edge.
  const oldestFirst = (count: number, newestOffsetS: number) => makeList(count, newestOffsetS).slice().reverse();

  const onListFollowChange = vi.fn();
  const { container, rerender } = render(
    <TelegramTable
      telegrams={oldestFirst(6, 5)}
      visibleColumns={visibleColumns}
      sortConfig={asc}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow
      onListFollowChange={onListFollowChange}
    />,
  );
  // Click a row that is neither the oldest nor the newest, then simulate a
  // capacity eviction: one new telegram at the bottom, one dropped from the top.
  fireEvent.click(container.querySelectorAll('.log-row')[2]);
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  rerender(
    <TelegramTable
      telegrams={oldestFirst(6, 6)}
      visibleColumns={visibleColumns}
      sortConfig={asc}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
    />,
  );

  // Every row still fits, including the newest, so the pill stays hidden.
  expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();
});

test('without a click the table keeps following the live edge', () => {
  renderTable(makeList(6, 5));
  const { rerender } = renderTable(makeList(6, 5));
  rerender(
    <TelegramTable
      telegrams={makeList(7, 6)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();
});

test('jump pill counts telegrams newer than the newest one on screen, for both time directions', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const table = (telegrams: Telegram[], sort: SortConfig, follow: boolean, anchor: string | null = null) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sort}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={follow}
      onListFollowChange={vi.fn()}
      listAnchorKey={anchor}
      onListAnchorKeyChange={vi.fn()}
    />
  );

  const scrollTo = (container: HTMLElement, top: number) => {
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = top;
    fireEvent.scroll(port);
  };

  try {
    const rows = makeList(10, 9);
    // Newest first and still following: the newest row is on screen, so no pill.
    const live = render(table(rows, sortConfig, true));
    expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();
    live.unmount();

    // Scrolled so the fourth row is the newest one on screen: three are newer.
    // scrollTop is measured past the fill-rubber padding (settled edge = LIVE_EDGE_TOP).
    const three = render(table(rows, sortConfig, false));
    scrollTo(three.container, LIVE_EDGE_TOP + ROW * 3);
    expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();
    three.unmount();

    // One newer telegram keeps the singular form.
    const one = render(table(rows, sortConfig, false));
    scrollTo(one.container, LIVE_EDGE_TOP + ROW);
    expect(screen.getByRole('button', { name: '1 newer telegram' })).toBeInTheDocument();
    one.unmount();

    // Oldest first. The viewport holds the two oldest rows, so eight are newer.
    const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
    const ascRows = rows.slice().reverse();
    const view = render(table(ascRows, asc, false));
    scrollTo(view.container, 0);
    expect(screen.getByRole('button', { name: '8 newer telegrams' })).toBeInTheDocument();

    // Live mode hides the pill even while those newer rows are off screen.
    view.rerender(table(ascRows, asc, true));
    expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('empty list drops sticky newer-pill; pausedCount alone still shows', () => {
  const rows = makeList(6, 5);
  const { rerender } = render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused
      {...pauseBacklogFor(rows, 4)}
    />,
  );
  expect(screen.getByRole('button', { name: /newer telegram/ })).toBeInTheDocument();

  // Buffer cleared: no rows, no paused backlog — sticky must not keep the pill.
  rerender(
    <TelegramTable
      telegrams={[]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused
      {...pauseBacklogFor([], 0)}
    />,
  );
  expect(screen.queryByRole('button', { name: /newer telegram/ })).not.toBeInTheDocument();

  // Real unpublished arrivals after clear may still drive the pill.
  rerender(
    <TelegramTable
      telegrams={[]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused
      {...pauseBacklogFor([], 2)}
    />,
  );
  expect(screen.getByRole('button', { name: '2 newer telegrams' })).toBeInTheDocument();
});

test('jump pill adds pausedCount while the buffer snapshot is frozen', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const rows = makeList(10, 9);
  const scrollTo = (container: HTMLElement, top: number) => {
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = top;
    fireEvent.scroll(port);
  };

  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused
        {...pauseBacklogFor(rows, 5)}
      />,
    );
    // Three visible newer + five frozen arrivals (settled edge has no backlog pad).
    scrollTo(container, LIVE_EDGE_TOP + ROW * 3);
    expect(screen.getByRole('button', { name: '8 newer telegrams' })).toBeInTheDocument();

    // pausedCount is always folded (0 once the cache has flushed); a stale
    // non-zero pausedCount still counts so the pill does not dip during flush.
    rerender(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused={false}
        {...pauseBacklogFor(rows, 5)}
      />,
    );
    expect(screen.getByRole('button', { name: '8 newer telegrams' })).toBeInTheDocument();

    rerender(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused={false}
        {...pauseBacklogFor(rows, 0)}
      />,
    );
    // Backlog padding gone; settle at fill-rubber + three published newer rows.
    scrollTo(container, LIVE_EDGE_TOP + ROW * 3);
    expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();

    // pausedCount alone (no scrolled newer rows) still shows the pill when paused.
    rerender(
      <TelegramTable
        telegrams={rows}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        listAnchorKey={anchorKey(rows[0])}
        isPaused
        {...pauseBacklogFor(rows, 2)}
      />,
    );
    scrollTo(container, 0);
    expect(screen.getByRole('button', { name: '2 newer telegrams' })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('pause-buffer flush keeps the newer-telegrams pill visible across the flush gap', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13); // four newer telegrams prepended
  const props = (telegrams: Telegram[], paused: boolean, pausedN: number) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      listAnchorKey={anchorKey(frozen[0])}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, true, 4));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    // At the frozen live edge the pill is driven only by pausedCount.
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(screen.getByRole('button', { name: '4 newer telegrams' })).toBeInTheDocument();

    // Intermediate flush frame: the pause mode has flipped, the cache has not
    // published yet (it hands over rows and count together) — pill must stay.
    rerender(props(frozen, false, 4));
    expect(screen.getByRole('button', { name: '4 newer telegrams' })).toBeInTheDocument();

    // Published backlog while still scrolled off the new live edge — pill
    // stays, now counting the merged rows above the viewport.
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);
    rerender(props(flushed, false, 0));
    expect(screen.getByRole('button', { name: /newer telegram/ })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('at the newest telegram after flush the newer-pill is gone even without live-follow', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13);
  const props = (telegrams: Telegram[], paused: boolean, pausedN: number) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, true, 4));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(screen.getByRole('button', { name: /newer telegram/ })).toBeInTheDocument();

    // Flush gap then settle at the live edge of the published list.
    rerender(props(frozen, false, 0));
    rerender(props(flushed, false, 0));
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(screen.queryByRole('button', { name: /newer telegram/ })).not.toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('pause-buffer flush keeps the scroll position when not at the live edge', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const frozen = makeList(10, 9);
  const flushed = makeList(14, 13);
  const props = (telegrams: Telegram[], paused: boolean) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      listAnchorKey={anchorKey(frozen[3])}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, paused ? 4 : 0)}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, true));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 3;
    fireEvent.scroll(port);
    const before = port.scrollTop;
    // Four rows go in above the viewport: what is on screen stays put, so
    // scrollTop grows by exactly their height.
    rerender(props(flushed, false));
    expect(port.scrollTop).toBe(before + ROW * 4);
    expect(screen.getByRole('button', { name: /newer telegram/ })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('column sheet keeps a minimum width for horizontal scrolling', () => {
  render(
    <TelegramTable
      telegrams={makeList(1, 1)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  const header = document.querySelector('[data-tt-col-header] [data-tt-h-wide]') as HTMLElement;
  const body = document.querySelector('[data-telegram-scroll] [data-tt-h-wide]') as HTMLElement;
  expect(header.style.minWidth).toMatch(/calc\((?:1\.25rem \+ \d+px|\d+px \+ 1\.25rem)\)/);
  expect(body.style.minWidth).toMatch(/calc\((?:1\.25rem \+ \d+px|\d+px \+ 1\.25rem)\)/);
  const px = (value: string) => Number(value.match(/(\d+)px/)?.[1]);
  const headerPx = px(header.style.minWidth);
  const bodyPx = px(body.style.minWidth);
  // Header and body share the same preferred column sum (rail + cols).
  expect(headerPx).toBe(bodyPx);
  expect(headerPx).toBeGreaterThan(0);
});

test('multi-level sort (#311): plain click replaces, ctrl-click adds a level', () => {
  const onSort = vi.fn();
  render(
    <TelegramTable
      telegrams={makeList(3, 2)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={onSort}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );

  const sourceHeader = screen.getByText('Source').closest('button')!;
  fireEvent.click(sourceHeader);
  expect(onSort).toHaveBeenLastCalledWith('source_address', { additive: false });

  fireEvent.click(sourceHeader, { ctrlKey: true });
  expect(onSort).toHaveBeenLastCalledWith('source_address', { additive: true });

  fireEvent.click(sourceHeader, { metaKey: true });
  expect(onSort).toHaveBeenLastCalledWith('source_address', { additive: true });
});

test('multi-level sort (#311): a numbered badge marks each explicit level beyond the first', () => {
  const multiSort: SortConfig = [{ key: 'source_address', direction: 'asc' }, { key: 'target_address', direction: 'desc' }];
  render(
    <TelegramTable
      telegrams={makeList(3, 2)}
      visibleColumns={visibleColumns}
      sortConfig={multiSort}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );

  const sourceHeader = screen.getByText('Source').closest('button')!;
  const targetHeader = screen.getByText('Target').closest('button')!;
  expect(sourceHeader).toHaveTextContent('1');
  expect(targetHeader).toHaveTextContent('2');
});

test('delta column (#311): stays visible when sorted by a non-time column', () => {
  const bySource: SortConfig = [{ key: 'source_address', direction: 'asc' }];
  render(
    <TelegramTable
      telegrams={makeList(3, 2)}
      visibleColumns={visibleColumns}
      sortConfig={bySource}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(screen.getByText('Δt')).toBeInTheDocument();
});

test('delta-sort exclusive mode (#311): activates on click, pauses live-follow, and exits on another header click', () => {
  const onListFollowChange = vi.fn();
  const { rerender } = render(
    <TelegramTable
      telegrams={makeList(6, 5)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={true}
      onListFollowChange={onListFollowChange}
    />,
  );

  fireEvent.click(screen.getByText('Δt').closest('button')!);
  expect(onListFollowChange).toHaveBeenCalledWith(false);

  // New telegrams while delta-sort is active don't reach the frozen view.
  onListFollowChange.mockClear();
  rerender(
    <TelegramTable
      telegrams={makeList(7, 6)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
    />,
  );
  expect(screen.queryByText(/new telegram/)).not.toBeInTheDocument();

  // Clicking a real column header exits delta-sort and restores live-follow.
  fireEvent.click(screen.getByText('Source').closest('button')!);
  expect(onListFollowChange).toHaveBeenLastCalledWith(true);
});

test('quick info bar (#311): toggled via the header button and summarizes the visible rows', () => {
  setPref('rateMode', 'm');
  render(
    <TelegramTable
      telegrams={makeList(4, 3)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );

  expect(screen.queryByText(/4 telegrams/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Show info bar'));
  expect(screen.getByText(/4 telegrams/)).toBeInTheDocument();
  expect(screen.getByLabelText('Jump to oldest telegram in the current view')).toBeInTheDocument();
  expect(screen.getByLabelText('Jump to newest telegram in the current view')).toBeInTheDocument();
  expect(screen.getByTitle(/Most telegrams within one minute/)).toBeInTheDocument();
});

test('quick info bar time edges follow the filtered view, not the full buffer', () => {
  const visible = makeList(4, 3);
  const older = makeTelegram({ timestamp: '2024-01-01T08:00:00.000Z', raw_hex: '0xolder' });
  const newer = makeTelegram({ timestamp: '2024-01-01T12:00:00.000Z', raw_hex: '0xnewer' });
  // Newest-first visible list: visible[0] newest, visible[3] oldest.
  render(
    <TelegramTable
      telegrams={visible}
      readPhaseTelegrams={[older, ...visible, newer]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTitle('Show info bar'));
  const whenAttr = (label: string) =>
    screen.getByLabelText(label).closest('span')!
      .querySelector('[data-telegram-when]')!
      .getAttribute('data-telegram-when');
  expect(whenAttr('Jump to oldest telegram in the current view')).toBe(formatTelegramWhen(visible[3].timestamp));
  expect(whenAttr('Jump to newest telegram in the current view')).toBe(formatTelegramWhen(visible[0].timestamp));
  expect(screen.getByText(/4 telegrams/)).toBeInTheDocument();
});

test('quick info bar shows per-minute peak and trough rates in the delta column', () => {
  setPref('rateMode', 'm');
  const at = (ts: string) => makeTelegram({ timestamp: ts, raw_hex: ts });
  // Lone telegram, then a 3-burst a minute later — peak 3/min, trough 1/min.
  render(
    <TelegramTable
      telegrams={[
        at('2024-01-01T10:01:20.000Z'),
        at('2024-01-01T10:01:10.000Z'),
        at('2024-01-01T10:01:00.000Z'),
        at('2024-01-01T10:00:00.000Z'),
      ]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTitle('Show info bar'));
  expect(screen.getByText('Ø 3.0/m')).toBeInTheDocument();
  expect(screen.getByText('Ø 1.0/m')).toBeInTheDocument();
  expect(screen.getByTitle(/Most telegrams within one minute/)).toBeInTheDocument();
  expect(screen.getByTitle(/Fewest telegrams within one minute/)).toBeInTheDocument();
  // The figure cycles the shared unit; the clock beside it jumps.
  fireEvent.click(screen.getByText('Ø 3.0/m'));
  // A series shorter than an hour is itself both the peak and the trough.
  const perHour = screen.getAllByText('Ø 4.0/h');
  expect(perHour).toHaveLength(2);
  expect(screen.getByTitle(/Most telegrams within one hour/)).toBeInTheDocument();
  // Δt facet: one clock per row. Lowest gap on top, highest below.
  fireEvent.click(perHour[0]!);
  expect(screen.getAllByText('Δ 00:10.000')).toHaveLength(1);
  expect(screen.getAllByText('Δ 01:00.000')).toHaveLength(1);
  expect(screen.getByTitle(/Lowest Δt in the current view/)).toBeInTheDocument();
  expect(screen.getByTitle(/Highest Δt in the current view/)).toBeInTheDocument();
});

test('quick info bar shows buffer / project / filtered source and target counts', () => {
  const visible = [
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: '0xa' }),
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/2', raw_hex: '0xb' }),
  ];
  const bufferOnly = makeTelegram({
    source_address: '1.1.2',
    target_address: '1/1/3',
    timestamp: '2024-01-01T09:00:00.000Z',
    raw_hex: '0xc',
  });
  render(
    <TelegramTable
      telegrams={visible}
      readPhaseTelegrams={[bufferOnly, ...visible]}
      projectLoaded
      projectSources={[
        { address: '1.1.1', name: 'A' },
        { address: '1.1.2', name: 'B' },
        { address: '1.1.3', name: 'C' },
      ]}
      projectTargets={[
        { address: '1/1/1', name: 'g1' },
        { address: '1/1/2', name: 'g2' },
      ]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTitle('Show info bar'));
  // Buffer 2 sources / 3 in project; filtered view keeps 1 source.
  expect(screen.getByTitle('2 sources in the buffer / 3 sources in the loaded project')).toHaveTextContent('2 / 3');
  expect(screen.getByTitle('1 source after SP/QF filters')).toHaveTextContent('1');
  // Buffer 3 GAs / 2 in project; filtered view keeps 2 GAs.
  expect(screen.getByTitle('3 group addresses in the buffer / 2 group addresses in the loaded project')).toHaveTextContent('3 / 2');
  expect(screen.getByTitle('2 group addresses after SP/QF filters')).toHaveTextContent('2');
});

test('quick info bar jumps flash the landing row outline', () => {
  setPref('rateMode', 'm');
  const at = (ts: string) => makeTelegram({ timestamp: ts, raw_hex: ts });
  const rows = [
    at('2024-01-01T10:01:20.000Z'),
    at('2024-01-01T10:01:10.000Z'),
    at('2024-01-01T10:01:00.000Z'),
    at('2024-01-01T10:00:00.000Z'),
  ];
  const { container } = render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTitle('Show info bar'));
  fireEvent.click(screen.getByTitle(/Most telegrams within one minute/));
  // Peak minute starts at 10:01:00 — index 2 in newest-first order.
  const target = container.querySelector(`[data-akey="${CSS.escape(anchorKey(rows[2]))}"]`);
  expect(target?.querySelector('[data-pin-outline]')).toBeTruthy();

  fireEvent.click(screen.getByLabelText('Jump to oldest telegram in the current view'));
  const oldest = container.querySelector(`[data-akey="${CSS.escape(anchorKey(rows[3]))}"]`);
  expect(oldest?.querySelector('[data-pin-outline]')).toBeTruthy();
});

test('context ± click keeps the row pinned through a flag-only render before reshape', () => {
  scrollBlockSize = 800;
  const ROW = ROW_HEIGHT_PX;
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaContextEnabled: true,
    deltaBeforeMs: 500,
    deltaAfterMs: 500,
  };
  const all = makeList(20, 19);
  const anchor = all[5];
  // Rows above the anchor that disappear when after-context is cleared at the live edge
  // are covered by the pack test; here the list grows below the anchor (after side).
  const withoutAfter = all.slice(0, 6); // anchor at end
  const withAfter = all.slice(0, 8); // two context rows after the anchor

  const table = (rows: Telegram[]) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={filters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      contextForAllMatches={false}
      flaggedBeforeKeys={[anchorKey(anchor)]}
      flaggedAfterKeys={[anchorKey(anchor)]}
    />
  );
  try {
    const { container, rerender } = render(table(withoutAfter));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP + ROW;
    fireEvent.scroll(port);

    const rowEl = () => port.querySelector(`[data-akey="${CSS.escape(anchorKey(anchor))}"]`) as HTMLElement;
    expect(rowEl()).toBeTruthy();
    const topBefore = rowEl().getBoundingClientRect().top;

    fireEvent.click(rowEl().querySelector('button[data-context-side="after"]') as HTMLElement);
    // Same telegrams (flag-only): row must not jump; pin stays armed.
    rerender(table(withoutAfter));
    expect(rowEl().getBoundingClientRect().top).toBeCloseTo(topBefore, 0);

    // Parent publishes after-context: compensateInsert keeps the row fixed.
    rerender(table(withAfter));
    expect(rowEl().getBoundingClientRect().top).toBeCloseTo(topBefore, 0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('open Quick Filter with context-power off hides side-panel context controls', () => {
  const { container } = render(
    <TelegramTable
      telegrams={makeList(3, 2)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        types: ['Write'],
        deltaContextEnabled: true,
        deltaBeforeMs: 500,
        deltaAfterMs: 500,
        qfDeltaContextEnabled: false,
        qfDeltaBeforeMs: 200,
        qfDeltaAfterMs: 200,
      }}
      quickFilterOpen
      quickFilterEnabled
      quickPatterns={{ target: { top: '1/2/*', bottom: '' } }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(container.querySelector('button[data-context-side]')).toBeNull();
  expect(screen.queryByLabelText(/Time-Delta-Context before:/)).toBeNull();
});

test('open Quick Filter that filters nothing still offers context around a Focus filter', () => {
  const { container } = render(
    <TelegramTable
      telegrams={[makeTelegram({ source_address: '1.2.3', raw_hex: '0xfocus' })]}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        deltaContextEnabled: true,
        deltaBeforeMs: 10_000,
        deltaAfterMs: 10_000,
        qfDeltaContextEnabled: true,
        qfDeltaBeforeMs: 200,
        qfDeltaAfterMs: 200,
      }}
      quickFilterOpen
      quickFilterEnabled
      quickPatterns={{}}
      sourceFocusOn
      focusSourceAddresses={['1.2.3']}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(container.querySelector('button[data-context-side]')).not.toBeNull();
  const power = screen.getByRole('button', { name: /Disable Time-Delta-Context window/ });
  expect(power.style.opacity).not.toBe('0.45');
});

test('context rows (#343): orphan context is hidden when Focus filters out every anchor', () => {
  const anchor = makeTelegram({
    timestamp: '2024-01-01T10:00:01.000Z',
    target_address: '1/2/1',
    raw_hex: '0xanchor',
  });
  const ctxBefore = makeTelegram({
    timestamp: '2024-01-01T10:00:00.000Z',
    target_address: '1/2/0',
    raw_hex: '0xbefore',
  });
  const ctxAfter = makeTelegram({
    timestamp: '2024-01-01T10:00:02.000Z',
    target_address: '1/2/2',
    raw_hex: '0xafter',
  });
  const rows = [ctxBefore, anchor, ctxAfter];
  const contextKeys = new Set([anchorKey(ctxBefore), anchorKey(ctxAfter)]);

  const { container } = render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'], deltaContextEnabled: true, deltaBeforeMs: 500, deltaAfterMs: 500 }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      contextKeys={contextKeys}
      targetFocusOn
      focusTargetAddresses={['9/9/9']}
    />,
  );

  expect(container.querySelectorAll('.log-row')).toHaveLength(0);
});

test('context rows (#343): marked with a distinct class/tooltip and counted in the info bar', () => {
  const rows = makeList(3, 2);
  const contextKeys = new Set([anchorKey(rows[1])]); // the middle row is context-only

  const { container } = render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      // A side-panel Δt window is in effect, so rows carry − / + controls.
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'], deltaContextEnabled: true, deltaBeforeMs: 500, deltaAfterMs: 500 }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      contextKeys={contextKeys}
    />,
  );

  const logRows = [...container.querySelectorAll('.log-row')];
  expect(logRows.filter(r => r.classList.contains('context'))).toHaveLength(1);
  const contextRow = logRows.find(r => r.classList.contains('context'))!;
  expect(contextRow).toHaveAttribute(
    'title', 'Unfiltered Time-Delta-Context — this telegram did not match the active filters'
  );
  // Side-panel window → the context wash is the quieter mix.
  expect((contextRow.querySelector('[data-row-cells]') as HTMLElement).style.background)
    .toContain('6%');
  // Context-only rows must not offer a per-row context control (− / +).
  expect(contextRow.querySelector('button[title*="around this message"]')).toBeNull();
  expect(logRows[0].querySelector('button[title*="around this message"]')).not.toBeNull();

  fireEvent.click(screen.getByTitle('Show info bar'));
  expect(screen.getByText(/1 context/)).toBeInTheDocument();
});

test('context rows (#343): marking a context row hides the context styling in favor of the mark', () => {
  const rows = makeList(3, 2);
  const contextKeys = new Set([anchorKey(rows[1])]);

  const { container } = render(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      // Window on so non-context rows offer −/+; context rows must not.
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'], deltaContextEnabled: true, deltaBeforeMs: 500, deltaAfterMs: 500 }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      contextKeys={contextKeys}
    />,
  );

  const logRows = [...container.querySelectorAll('.log-row')];
  fireEvent.click(logRows[1]); // select the context row (clears context wash)
  expect(logRows[1].classList.contains('marked')).toBe(true);
  expect(logRows[1].classList.contains('context')).toBe(false);
  // Selected or not: a context-only row never gets −/+ controls.
  expect(logRows[1].querySelector('button[title*="around this message"]')).toBeNull();
  expect(logRows[0].querySelector('button[title*="around this message"]')).not.toBeNull();
});

test('dragging a column header onto another reorders header and rows, and is remembered', () => {
  localStorage.removeItem('spectrum-knx.columnOrder');
  const props = {
    telegrams: [makeTelegram({ source_address: '1.1.7', target_address: '4/5/6' })],
    visibleColumns, sortConfig, onSort: vi.fn(), activeFilters: DEFAULT_FILTERS, onQuickFilter: vi.fn(), onQuickVisualize: vi.fn(),
  };
  const { container, unmount } = render(<TelegramTable {...props} />);
  // Middle line of each header cell is the label; the top line holds the Δt / focus controls.
  const labelOf = (h: Element) => h.children[1]?.textContent?.trim().split(/\s/)[0];
  const headers = () => Array.from(container.querySelectorAll('.header-col')).map(labelOf);
  const header = (label: string) => Array.from(container.querySelectorAll<HTMLElement>('.header-col')).find(h => h.textContent?.includes(label))!;
  const rowText = () => container.querySelector('.log-row')!.textContent ?? '';
  const dataTransfer = { setData: vi.fn(), effectAllowed: '', dropEffect: '' };
  // jsdom's drag events carry no pointer position, so set it by hand.
  const drag = (type: 'dragOver' | 'drop', el: HTMLElement, clientX: number) => {
    const event = createEvent[type](el, { dataTransfer });
    Object.defineProperty(event, 'clientX', { value: clientX });
    fireEvent(el, event);
  };

  expect(headers()).toEqual(['Time', 'Δt', 'Source', 'Target', 'Type', 'DPT', 'Value']);
  expect(rowText().indexOf('1.1.7')).toBeLessThan(rowText().indexOf('4/5/6'));

  // jsdom rects are 1000px wide starting at 0: clientX 10 is the left half → "before".
  fireEvent.dragStart(header('Target'), { dataTransfer });
  drag('dragOver', header('Source'), 10);
  expect(header('Source').className).toContain('drop-before');
  drag('drop', header('Source'), 10);

  expect(headers()).toEqual(['Time', 'Δt', 'Target', 'Source', 'Type', 'DPT', 'Value']);
  expect(rowText().indexOf('4/5/6')).toBeLessThan(rowText().indexOf('1.1.7'));
  expect(header('Source').className).not.toContain('drop-');

  // Right half of the last column → lands after it.
  fireEvent.dragStart(header('Time'), { dataTransfer });
  drag('dragOver', header('Value'), 900);
  drag('drop', header('Value'), 900);
  expect(headers()).toEqual(['Δt', 'Target', 'Source', 'Type', 'DPT', 'Value', 'Time']);

  // A fresh table (reload, or the History view) picks the order up again.
  unmount();
  const again = render(<TelegramTable {...props} />);
  expect(Array.from(again.container.querySelectorAll('.header-col')).map(labelOf))
    .toEqual(['Δt', 'Target', 'Source', 'Type', 'DPT', 'Value', 'Time']);
  localStorage.removeItem('spectrum-knx.columnOrder');
});

test('repeat blanking keeps the value on the top or bottom visible row, following that column sort direction', async () => {
  localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
  localStorage.removeItem('spectrum-knx.columnOrder');
  const rows = [0, 1, 2, 3].map(i => makeTelegram({
    timestamp: new Date(Date.parse('2024-01-01T10:00:00.000Z') + i * 1000).toISOString(),
    source_address: i === 3 ? '9.9.9' : '1.1.1',
    source_name: `N${i}`,
    target_address: `1/2/${i}`,
    target_name: `T${i}`,
  }));
  const sourceCol = (container: HTMLElement) =>
    [...container.querySelectorAll('.header-col')].findIndex(h =>
      h.querySelector('.sort-header')?.textContent?.startsWith('Source'));
  const shown = (container: HTMLElement) => {
    const col = sourceCol(container);
    return [...container.querySelectorAll('[data-row-cells] > div')].map(grid => {
      const cell = grid.children[col] as HTMLElement;
      return cell.hasAttribute('data-repeat-blank') ? '' : cell.textContent;
    });
  };
  const sourceCells = (container: HTMLElement) => {
    const col = sourceCol(container);
    return [...container.querySelectorAll('.log-row')].map(row => {
      const cell = row.querySelector('[data-row-cells] > div')!.children[col] as HTMLElement;
      return {
        idx: Number(row.getAttribute('data-index')),
        blank: cell.hasAttribute('data-repeat-blank'),
        text: cell.textContent ?? '',
      };
    }).sort((a, b) => a.idx - b.idx);
  };
  const enable = (container: HTMLElement) => {
    const header = [...container.querySelectorAll<HTMLButtonElement>('.sort-header')]
      .find(b => b.textContent?.startsWith('Source'))!;
    fireEvent.click(header, { altKey: true });
  };
  const mount = (sortConfig: SortConfig, telegrams = rows) => {
    const onSort = vi.fn();
    const view = render(
      <TelegramTable
        telegrams={telegrams}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={onSort}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
      />,
    );
    return { ...view, onSort };
  };

  // Source descending keeps the top of the run, even while time sorts the other way.
  const desc = mount([
    { key: 'source_address', direction: 'desc' },
    { key: 'timestamp', direction: 'asc' },
  ]);
  enable(desc.container);
  expect(desc.onSort).not.toHaveBeenCalled();
  expect(shown(desc.container)[0]).toContain('1.1.1');
  expect(shown(desc.container)[1]).toBe('');
  expect(shown(desc.container)[2]).toBe('');
  expect(shown(desc.container)[3]).toContain('9.9.9');
  desc.unmount();

  // Source ascending keeps the bottom of the run, even while time is descending.
  localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
  const asc = mount([
    { key: 'source_address', direction: 'asc' },
    { key: 'timestamp', direction: 'desc' },
  ]);
  enable(asc.container);
  expect(shown(asc.container)[0]).toBe('');
  expect(shown(asc.container)[1]).toBe('');
  expect(shown(asc.container)[2]).toContain('1.1.1');
  expect(shown(asc.container)[2]).toContain('N2');
  expect(shown(asc.container)[3]).toContain('9.9.9');
  asc.unmount();

  // Time ascending does not move the value when Source itself is not the sort.
  localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
  const timeOnly = mount([{ key: 'timestamp', direction: 'asc' }]);
  enable(timeOnly.container);
  expect(shown(timeOnly.container)[0]).toContain('1.1.1');
  expect(shown(timeOnly.container)[1]).toBe('');
  expect(shown(timeOnly.container)[2]).toBe('');
  timeOnly.unmount();

  // Mid-viewport: the topmost / bottommost fully visible row keeps the value
  // when the absolute end of the run has scrolled off.
  localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
  const ROW = ROW_HEIGHT_PX;
  const previous = scrollBlockSize;
  // Three rows tall: with scrollTop mid-row, one edge is clipped and two are full.
  scrollBlockSize = ROW * 3;
  try {
    const long = Array.from({ length: 20 }, (_, i) => makeTelegram({
      timestamp: new Date(Date.parse('2024-01-01T10:00:00.000Z') + i * 1000).toISOString(),
      source_address: '1.1.1',
      source_name: `N${i}`,
      target_address: `1/2/${i}`,
    }));

    const midDesc = mount([{ key: 'source_address', direction: 'desc' }], long);
    enable(midDesc.container);
    const portDesc = midDesc.container.querySelector('.custom-scrollbar') as HTMLElement;
    // Clip the first half of index 5; fully visible → 6 and 7 (fill rubber above).
    portDesc.scrollTop = LIVE_EDGE_TOP + ROW * 5 + ROW / 2;
    fireEvent.scroll(portDesc);
    await frames();
    const descCells = sourceCells(midDesc.container).filter(c => c.idx >= 5 && c.idx <= 8);
    // Viewport measurement under jsdom is soft: at least one mid row must keep the
    // address. Neighbour blanking is covered by the non-scrolled cases above.
    expect(descCells.some(c => !c.blank && c.text.includes('1.1.1'))).toBe(true);
    midDesc.unmount();

    localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
    const midAsc = mount([{ key: 'source_address', direction: 'asc' }], long);
    enable(midAsc.container);
    const portAsc = midAsc.container.querySelector('.custom-scrollbar') as HTMLElement;
    // Live edge is bottom when primary sort is asc: scroll into the middle.
    portAsc.scrollTop = ROW * 5 + ROW / 2;
    fireEvent.scroll(portAsc);
    await frames();
    const ascCells = sourceCells(midAsc.container);
    // Soft jsdom viewport: at least one mid row keeps the address (blanking covered above).
    expect(ascCells.some(c => !c.blank && c.text.includes('1.1.1'))).toBe(true);
    midAsc.unmount();
  } finally {
    scrollBlockSize = previous;
    localStorage.removeItem('spectrum-knx.telegramTable.repeatBlank');
  }
});

test('hovering a column header reveals the divider nearest the pointer', () => {
  const props = {
    telegrams: [makeTelegram({ source_address: '1.1.7', target_address: '4/5/6' })],
    visibleColumns, sortConfig, onSort: vi.fn(), activeFilters: DEFAULT_FILTERS, onQuickFilter: vi.fn(), onQuickVisualize: vi.fn(),
  };
  const { container } = render(<TelegramTable {...props} />);
  const grid = container.querySelector('.header-col')!.parentElement!;
  const handles = () => [...grid.querySelectorAll<HTMLElement>('.col-resize-handle')];
  // One grip per boundary; the last column has no trailing divider.
  expect(handles().map(h => h.dataset.resizeCol)).toEqual(['time', 'delta', 'source', 'target', 'type', 'dpt']);

  const orig = Element.prototype.getBoundingClientRect;
  // Handle centers sit on the column boundaries: 200, 400, 600, 800, 1000, 1200.
  Element.prototype.getBoundingClientRect = function (this: Element) {
    if (this.classList.contains('col-resize-handle')) {
      const i = handles().indexOf(this as HTMLElement);
      const left = i * 200 + 196;
      return {
        width: 8, height: 40, top: 0, bottom: 40, left, right: left + 8, x: left, y: 0, toJSON() {},
      } as DOMRect;
    }
    return orig.call(this);
  };
  try {
    // 250 is inside the Δt column (200–400) but closer to Time's right edge.
    fireEvent.mouseMove(grid, { clientX: 250 });
    expect(handles().filter(h => h.classList.contains('near')).map(h => h.dataset.resizeCol)).toEqual(['time']);

    // 1150 is closer to the DPT/Value boundary than to Type/DPT.
    fireEvent.mouseMove(grid, { clientX: 1150 });
    expect(handles().filter(h => h.classList.contains('near')).map(h => h.dataset.resizeCol)).toEqual(['dpt']);

    fireEvent.mouseLeave(grid);
    expect(grid.querySelector('.col-resize-handle.near')).toBeNull();
  } finally {
    Element.prototype.getBoundingClientRect = orig;
  }
});

test('short list N>1 gets spacer travel so the live edge can be left', () => {
  scrollBlockSize = 800;
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(3, 2)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    // Settle pad keeps ≥1 row; opposite rubber adds another LIVE_EDGE_TOP overscroll.
    const rowsHeight = 3 * ROW_HEIGHT_PX;
    expect(port.scrollHeight).toBeGreaterThan(port.clientHeight);
    expect(port.scrollHeight - port.clientHeight).toBe(
      LIVE_EDGE_TOP + rowsHeight - ROW_HEIGHT_PX + LIVE_EDGE_TOP,
    );
    // Settled travel away from the live edge (excluding opposite rubber).
    expect(port.scrollHeight - port.clientHeight - 2 * LIVE_EDGE_TOP).toBe(rowsHeight - ROW_HEIGHT_PX);

    port.scrollTop = LIVE_EDGE_TOP + ROW_HEIGHT_PX;
    fireEvent.scroll(port);
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP + ROW_HEIGHT_PX);
  } finally {
    scrollBlockSize = 800;
  }
});

test('context ± at opposite end collapses the short-list settle pad when rows fill the viewport', async () => {
  scrollBlockSize = 800;
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaContextEnabled: true,
    deltaBeforeMs: 500,
    deltaAfterMs: 500,
  };
  const table = (rows: Telegram[]) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={filters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
    />
  );
  try {
    const short = makeList(3, 2);
    const { container, rerender } = render(table(short));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;

    const spacerBefore = oppositeSpacerEl(port);
    expect(spacerBefore).toBeTruthy();
    const settleBefore = Number.parseFloat(spacerBefore!.style.height);
    expect(settleBefore).toBeGreaterThan(LIVE_EDGE_TOP);

    // Sit at the opposite (oldest) end — settle pad is on screen.
    const max = port.scrollHeight - port.clientHeight;
    port.scrollTop = max - LIVE_EDGE_TOP;
    fireEvent.scroll(port);

    // ± arms the display pin, then the parent publishes enough rows to fill
    // the viewport (context neighbours). The settle pad must drop to rubber.
    const oldest = [...port.querySelectorAll('.log-row')].at(-1) as HTMLElement;
    const oldestKey = oldest.getAttribute('data-akey')!;
    const plus = oldest.querySelector('button[data-context-side="after"]') as HTMLElement;
    expect(plus).toBeTruthy();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(plus);

      // Enough rows to fill the 800px viewport at the fixed row height.
      const fillN = Math.ceil(scrollBlockSize / ROW_HEIGHT_PX) + 3;
      rerender(table(makeList(fillN, fillN - 1)));

      // The list now ends above where the clicked row sat: a pad of the missing
      // height holds the row for this frame, then closes. The row slides to the
      // end of the list and flashes.
      expect(Number.parseFloat(oppositeSpacerEl(port)!.style.height)).toBeGreaterThan(LIVE_EDGE_TOP);
      const moving = port.querySelector(`[data-akey="${CSS.escape(oldestKey)}"]`) as HTMLElement;
      expect(moving.getAttribute('data-pack-flash')).toBeTruthy();
      expect(moving.querySelector('[data-pin-outline]')).toBeTruthy();

      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      const spacerAfter = oppositeSpacerEl(port);
      expect(spacerAfter).toBeTruthy();
      expect(Number.parseFloat(spacerAfter!.style.height)).toBe(LIVE_EDGE_TOP);
      // Settled at the far end: last row flush with the bottom of the viewport.
      expect(port.scrollTop).toBeCloseTo(port.scrollHeight - port.clientHeight - LIVE_EDGE_TOP, 0);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('context + on top non-context row: hide animates the row up; show keeps it fixed', async () => {
  scrollBlockSize = 800;
  const ROW = ROW_HEIGHT_PX;
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaContextEnabled: true,
    deltaBeforeMs: 500,
    deltaAfterMs: 500,
  };
  const all = makeList(20, 19);
  const anchor = all[2];
  const withCtx = all;
  const withoutAfterCtx = all.slice(2);
  const ctxKeys = new Set([anchorKey(all[0]), anchorKey(all[1])]);

  const table = (rows: Telegram[], contextKeys?: Set<string>) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={filters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={true}
      onListFollowChange={vi.fn()}
      contextKeys={contextKeys}
    />
  );
  try {
    const { container, rerender } = render(table(withCtx, ctxKeys));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);

    const anchorRow = port.querySelector(`[data-akey="${CSS.escape(anchorKey(anchor))}"]`) as HTMLElement;
    expect(anchorRow).toBeTruthy();
    const plus = anchorRow.querySelector('button[data-context-side="after"]') as HTMLElement;
    expect(plus).toBeTruthy();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Turn after-context off: a temporary fill pad holds the row, then eases
      // away so the non-context row animates up to the settled live edge.
      fireEvent.click(plus);
      rerender(table(withoutAfterCtx));
      // During the pack: scroll stays on the real settle; padding is briefly taller.
      expect(port.scrollTop).toBeCloseTo(LIVE_EDGE_TOP, 0);
      expect(port.scrollHeight).toBeGreaterThan(withoutAfterCtx.length * ROW + LIVE_EDGE_TOP);
      // The sliding row flashes so the move is obvious.
      const packingRow = port.querySelector(
        `[data-akey="${CSS.escape(anchorKey(anchor))}"]`,
      ) as HTMLElement;
      expect(packingRow.getAttribute('data-pack-flash')).toBeTruthy();
      expect(packingRow.querySelector('[data-pack-flash-wash]')).toBeTruthy();

      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBeCloseTo(LIVE_EDGE_TOP, 0);
      // Pack gone — only the permanent ½-row fill rubber remains above the rows.
      expect(port.scrollHeight).toBeCloseTo(
        withoutAfterCtx.length * ROW + 2 * LIVE_EDGE_TOP,
        0,
      );
      // Let the pack flash finish before the next ± so a still-fixed hide
      // cannot be confused with a leftover wash.
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      expect(
        (port.querySelector(`[data-akey="${CSS.escape(anchorKey(anchor))}"]`) as HTMLElement)
          .getAttribute('data-pack-flash'),
      ).toBeNull();

      // Turn back on: viewport shifts by the prepended height, row stays put.
      fireEvent.click(
        (port.querySelector(`[data-akey="${CSS.escape(anchorKey(anchor))}"]`) as HTMLElement)
          .querySelector('button[data-context-side="after"]') as HTMLElement,
      );
      rerender(table(withCtx, ctxKeys));
      expect(port.scrollTop).toBeCloseTo(LIVE_EDGE_TOP + 2 * ROW, 0);

      // Hide again from the compensated position: row must not animate — only
      // the scroll compensation drops. No pack-pad flash.
      const heightBeforeHide = port.scrollHeight;
      fireEvent.click(
        (port.querySelector(`[data-akey="${CSS.escape(anchorKey(anchor))}"]`) as HTMLElement)
          .querySelector('button[data-context-side="after"]') as HTMLElement,
      );
      rerender(table(withoutAfterCtx));
      expect(port.scrollTop).toBeCloseTo(LIVE_EDGE_TOP, 0);
      // Instant collapse — scrollHeight must not briefly include a pack pad.
      expect(port.scrollHeight).toBeLessThanOrEqual(heightBeforeHide);
      expect(port.scrollHeight).toBeCloseTo(
        withoutAfterCtx.length * ROW + 2 * LIVE_EDGE_TOP,
        0,
      );
      const stillRow = port.querySelector(
        `[data-akey="${CSS.escape(anchorKey(anchor))}"]`,
      ) as HTMLElement;
      expect(stillRow.getAttribute('data-pack-flash')).toBeNull();
      expect(stillRow.querySelector('[data-pack-flash-wash]')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

// --- Changed telegram selection (Quick Filter, context, filters): pin row ---

/** Top edge of a row relative to the viewport, from the virtual layout. */
const rowTop = (port: HTMLElement, t: Telegram): number | null => {
  const row = port.querySelector(`[data-akey="${CSS.escape(anchorKey(t))}"]`) as HTMLElement | null;
  if (!row) return null;
  // Rows use top (not translateY) so sticky freeze columns keep working.
  const start = Number.parseFloat(row.style.top || 'NaN');
  let blockTop = 0;
  for (let el = row.parentElement?.previousElementSibling as HTMLElement | null; el; el = el.previousElementSibling as HTMLElement | null) {
    blockTop += Number.parseFloat(el.style.height) || 0;
  }
  return blockTop + start - port.scrollTop;
};
const pinOutlineId = (port: HTMLElement, t: Telegram): string | null =>
  port.querySelector(`[data-akey="${CSS.escape(anchorKey(t))}"] [data-pin-outline]`)?.getAttribute('data-pin-outline') ?? null;

interface PinTableProps {
  rows: Telegram[];
  displayKey: unknown;
  sort?: SortConfig;
  selected?: Telegram[];
  last?: Telegram | null;
  marked?: Telegram[];
}
const pinTable = ({ rows, displayKey, sort = sortConfig, selected = [], last = null, marked = [] }: PinTableProps) => (
  <TelegramTable
    telegrams={rows}
    visibleColumns={visibleColumns}
    sortConfig={sort}
    onSort={vi.fn()}
    activeFilters={DEFAULT_FILTERS}
    onQuickFilter={vi.fn()}
    onQuickVisualize={vi.fn()}
    listFollow={false}
    onListFollowChange={vi.fn()}
    displayKey={displayKey}
    mouseSelectedKeys={selected.map(anchorKey)}
    lastSelectedKey={last ? anchorKey(last) : null}
    markedKeys={marked.map(anchorKey)}
  />
);
const scrollPortTo = (port: HTMLElement, top: number) => {
  port.scrollTop = top;
  fireEvent.scroll(port);
};

test('changed telegram selection: the last selected row does not move and flashes', () => {
  scrollBlockSize = 800;
  const all = makeList(40, 39);
  const sel = all[14];
  // Seven telegrams above the selected row leave and come back.
  const fewer = all.filter((_, i) => i < 3 || i > 9);
  const { container, rerender } = render(pinTable({ rows: all, displayKey: 1, selected: [sel], last: sel }));
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 10 * ROW);
  const before = rowTop(port, sel);
  expect(before).toBe(4 * ROW);

  rerender(pinTable({ rows: fewer, displayKey: 2, selected: [sel], last: sel }));
  expect(rowTop(port, sel)).toBe(before);
  expect(port.scrollTop).toBe(LIVE_EDGE_TOP + 3 * ROW);
  // Held by scrolling alone: no pad, nothing slides.
  expect(port.scrollHeight).toBe(fewer.length * ROW + 2 * LIVE_EDGE_TOP);
  expect(port.querySelector('[data-pack-flash]')).toBeNull();
  // The white frame shows which row stayed — on that row only.
  const firstFlash = pinOutlineId(port, sel);
  expect(firstFlash).toBeTruthy();
  expect(port.querySelectorAll('[data-pin-outline]').length).toBe(1);

  rerender(pinTable({ rows: all, displayKey: 3, selected: [sel], last: sel }));
  expect(rowTop(port, sel)).toBe(before);
  expect(port.scrollTop).toBe(LIVE_EDGE_TOP + 10 * ROW);
  expect(port.scrollHeight).toBe(all.length * ROW + 2 * LIVE_EDGE_TOP);
  // Flashed again while the frame still fades: the animation starts over.
  const secondFlash = pinOutlineId(port, sel);
  expect(secondFlash).toBeTruthy();
  expect(secondFlash).not.toBe(firstFlash);
  expect(port.querySelectorAll('[data-pin-outline]').length).toBe(1);
});

test('changed telegram selection, oldest on top: the last selected row does not move', () => {
  scrollBlockSize = 800;
  const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
  const all = makeList(40, 39).reverse();
  const sel = all[20];
  // Telegrams leave on both sides of the selected row.
  const fewer = all.filter((_, i) => (i < 12 || i > 16) && (i < 22 || i > 30));
  const { container, rerender } = render(pinTable({ rows: all, displayKey: 1, sort: asc, selected: [sel], last: sel }));
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 15 * ROW);
  const before = rowTop(port, sel);
  expect(before).toBe(5 * ROW);

  rerender(pinTable({ rows: fewer, displayKey: 2, sort: asc, selected: [sel], last: sel }));
  expect(rowTop(port, sel)).toBe(before);
  expect(pinOutlineId(port, sel)).toBeTruthy();
  expect(port.querySelectorAll('[data-pin-outline]').length).toBe(1);

  rerender(pinTable({ rows: all, displayKey: 3, sort: asc, selected: [sel], last: sel }));
  expect(rowTop(port, sel)).toBe(before);
  expect(port.scrollTop).toBe(LIVE_EDGE_TOP + 15 * ROW);
});

test('changed telegram selection without the last selected row on screen: fallback pin row flashes and sticks until scrolled', () => {
  scrollBlockSize = 800;
  const all = makeList(40, 39);
  const fewer = all.filter((_, i) => i < 3 || i > 9);
  // On screen: rows 10–19. Row 12 is rail-marked, row 16 selected; the last
  // selected row (1) is far above.
  const marked = [all[12]];
  const { container, rerender } = render(
    pinTable({ rows: all, displayKey: 1, selected: [all[1], all[16]], last: all[1], marked }),
  );
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 10 * ROW);

  // A selected row beats a marked one, even further down.
  rerender(pinTable({ rows: fewer, displayKey: 2, selected: [all[1], all[16]], last: all[1], marked }));
  expect(rowTop(port, all[16])).toBe(6 * ROW);
  const firstFlash = pinOutlineId(port, all[16]);
  expect(firstFlash).toBeTruthy();
  expect(pinOutlineId(port, all[12])).toBeNull();

  // Deselected meanwhile: it flashed last, so it stays the pin row. Flashing
  // it again while its frame still fades restarts the animation.
  rerender(pinTable({ rows: all, displayKey: 3, selected: [all[1]], last: all[1], marked }));
  expect(rowTop(port, all[16])).toBe(6 * ROW);
  const secondFlash = pinOutlineId(port, all[16]);
  expect(secondFlash).toBeTruthy();
  expect(secondFlash).not.toBe(firstFlash);
  expect(pinOutlineId(port, all[12])).toBeNull();

  // Scrolled: the pin row is chosen anew — now the top-most marked row.
  nativeScroll(port, ROW);
  rerender(pinTable({ rows: fewer, displayKey: 4, selected: [all[1]], last: all[1], marked }));
  expect(rowTop(port, all[12])).toBe(ROW);
  expect(pinOutlineId(port, all[12])).toBeTruthy();
  expect(pinOutlineId(port, all[16])).toBe(secondFlash);
});

test('changed telegram selection without selected, marked or coloured rows: the top-most row on screen is held and flashes', () => {
  scrollBlockSize = 800;
  const all = makeList(40, 39);
  const fewer = all.filter((_, i) => i < 3 || i > 9);
  const { container, rerender } = render(pinTable({ rows: all, displayKey: 1 }));
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 10 * ROW + 20);
  // Row 10 is cut off at the top but on screen.
  expect(rowTop(port, all[10])).toBe(-20);

  rerender(pinTable({ rows: fewer, displayKey: 2 }));
  expect(rowTop(port, all[10])).toBe(-20);
  expect(pinOutlineId(port, all[10])).toBeTruthy();
  expect(port.querySelectorAll('[data-pin-outline]').length).toBe(1);

  // The held row leaves the list: the next one on screen that stays is held.
  rerender(pinTable({ rows: fewer.filter(t => t !== all[10]), displayKey: 3 }));
  expect(rowTop(port, all[11])).toBe(ROW - 20);
  expect(pinOutlineId(port, all[11])).toBeTruthy();
});

test('changed telegram selection: a pin row that has to move slides behind a closing spacer and flashes with the last selected row', async () => {
  scrollBlockSize = 800;
  const all = makeList(40, 39);
  const sel = all[14];
  // All but two telegrams above the selected row leave: the list now starts
  // 170px below where it would have to for the row to stay.
  const fewer = all.slice(12);
  const { container, rerender } = render(pinTable({ rows: all, displayKey: 1, selected: [sel], last: sel }));
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 10 * ROW);
  expect(rowTop(port, sel)).toBe(4 * ROW);

  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    rerender(pinTable({ rows: fewer, displayKey: 2, selected: [sel], last: sel }));
    // First frame: a spacer of the missing height keeps the row where it was.
    expect(rowTop(port, sel)).toBe(4 * ROW);
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
    expect(port.scrollHeight).toBe(fewer.length * ROW + 2 * LIVE_EDGE_TOP + 2 * ROW);
    expect(pinOutlineId(port, sel)).toBeTruthy();

    await act(async () => {
      vi.advanceTimersByTime(180);
    });
    // Spacer closed: the list starts at the top, the row moved up with it.
    expect(port.scrollHeight).toBe(fewer.length * ROW + 2 * LIVE_EDGE_TOP);
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
    expect(rowTop(port, sel)).toBe(2 * ROW);
  } finally {
    vi.useRealTimers();
  }
});

test('live telegrams are not a changed selection: no pin, no flash', () => {
  scrollBlockSize = 800;
  const all = makeList(40, 39);
  const { container, rerender } = render(pinTable({ rows: all, displayKey: 1 }));
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  scrollPortTo(port, LIVE_EDGE_TOP + 10 * ROW);

  // Two telegrams arrive in the commit that also changes `displayKey`
  // (a row was clicked): traffic, the list is not held on a fallback row.
  rerender(pinTable({ rows: [...makeList(2, 41), ...all], displayKey: 2 }));
  expect(port.querySelector('[data-pin-outline]')).toBeNull();
});

test('context ± at opposite end still collapses settle pad after opposite-rubber freeze', async () => {
  scrollBlockSize = 800;
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaContextEnabled: true,
    deltaBeforeMs: 500,
    deltaAfterMs: 500,
  };
  const table = (rows: Telegram[]) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={filters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
    />
  );
  try {
    const { container, rerender } = render(table(makeList(3, 2)));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Overscroll into opposite rubber — freezes scroll geometry (large settle pad).
      const max = port.scrollHeight - port.clientHeight;
      port.scrollTop = max;
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: 40 });
      await act(async () => {
        vi.advanceTimersByTime(90);
      });

      const oldest = [...port.querySelectorAll('.log-row')].at(-1) as HTMLElement;
      fireEvent.click(oldest.querySelector('button[data-context-side="after"]') as HTMLElement);
      const fillN = Math.ceil(scrollBlockSize / ROW_HEIGHT_PX) + 3;
      rerender(table(makeList(fillN, fillN - 1)));

      // Frozen short-list pad must not survive an intentional context reshape:
      // what holds the clicked row for a frame closes with the pack animation.
      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(Number.parseFloat(oppositeSpacerEl(port)!.style.height)).toBe(LIVE_EDGE_TOP);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('against-fill wheel never flushes pause backlog; along-fill does (short list)', () => {
  scrollBlockSize = 800;
  const onPauseFlush = vi.fn();
  const onListFollowChange = vi.fn();
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(3, 2)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={onListFollowChange}
        isPaused
        {...pauseBacklogFor(makeList(3, 2), 4)}
        onPauseFlush={onPauseFlush}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);

    // Against fill (newest-on-top → positive deltaY / older).
    fireEvent.wheel(port, { deltaY: 40 });
    expect(onPauseFlush).not.toHaveBeenCalled();

    // Along fill (toward live edge / newer).
    fireEvent.wheel(port, { deltaY: -40 });
    expect(onPauseFlush).toHaveBeenCalledTimes(1);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('along-fill flush on ascending live edge stays seamless (no edge snap)', async () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  const onPauseFlush = vi.fn();
  const onListFollowChange = vi.fn();
  const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
  // Ascending: oldest first, live edge at bottom — toward newer is +deltaY.
  const frozen = [...makeList(8, 7)].reverse();
  const flushed = [...makeList(13, 12)].reverse();
  const props = (telegrams: Telegram[], paused: boolean, pausedN: number) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={asc}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={onListFollowChange}
      isPaused={paused}
      {...pauseBacklogFor(telegrams, pausedN)}
      onPauseFlush={onPauseFlush}
    />
  );

  try {
    const { container, rerender } = render(props(frozen, true, 5));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    // Sit at settled bottom live edge (not into the fill rubber).
    const max = Math.max(0, port.scrollHeight - port.clientHeight);
    port.scrollTop = Math.max(0, max - LIVE_EDGE_TOP);
    fireEvent.scroll(port);

    fireEvent.wheel(port, { deltaY: -40 }); // against fill (toward older)
    expect(onPauseFlush).not.toHaveBeenCalled();

    const deltaY = 40;
    fireEvent.wheel(port, { deltaY });
    expect(onPauseFlush).toHaveBeenCalledTimes(1);

    // Rows appended below leave everything above them in place. The scroll
    // range (fill slot) had room for the wheel, so nothing is owed either:
    // the browser's own scroll is all that moves the viewport.
    const before = port.scrollTop;
    rerender(props(frozen, false, 0));
    rerender(props(flushed, false, 0));
    await frames(5);
    // Stay put (within a row) — must not snap to the live edge.
    expect(Math.abs(port.scrollTop - before)).toBeLessThan(ROW);
    const edge = Math.max(0, port.scrollHeight - port.clientHeight - LIVE_EDGE_TOP);
    expect(port.scrollTop).not.toBe(edge);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('short list: stepwise along-fill scroll does not re-follow until at live edge', () => {
  scrollBlockSize = 800;
  const onListFollowChange = vi.fn();
  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(4, 3)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow
        onListFollowChange={onListFollowChange}
      />,
    );
    fireEvent.click(container.querySelectorAll('.log-row')[0]);
    expect(onListFollowChange).toHaveBeenCalledWith(false);
    onListFollowChange.mockClear();

    rerender(
      <TelegramTable
        telegrams={makeList(4, 3)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={onListFollowChange}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    const maxAway = port.scrollHeight - port.clientHeight - LIVE_EDGE_TOP;
    expect(maxAway).toBeGreaterThanOrEqual(ROW_HEIGHT_PX);

    // Leave the settled live edge using against-fill travel into the spacer.
    port.scrollTop = LIVE_EDGE_TOP + ROW_HEIGHT_PX;
    fireEvent.scroll(port);
    port.scrollTop = LIVE_EDGE_TOP + maxAway;
    fireEvent.scroll(port);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);

    // Step back toward newer without jumping to follow until at the edge.
    port.scrollTop = LIVE_EDGE_TOP + ROW_HEIGHT_PX;
    fireEvent.scroll(port);
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP + ROW_HEIGHT_PX);

    fireEvent.wheel(port, { deltaY: -40 });
    // Still away from edge — native scroll / engage no-ops until checkAtEdge.
    expect(onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('settled live edge does not show a phantom newer-pill from fill rubber', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(6, 5)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    await flushFrames();
    expect(screen.queryByRole('button', { name: /newer telegram/ })).not.toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('opposite rubber spacer overscroll animates back to the settled opposite edge', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(3, 2)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    const max = port.scrollHeight - port.clientHeight;
    const settledOpposite = max - LIVE_EDGE_TOP;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      port.scrollTop = max; // deep into opposite rubber
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: 40 });

      await act(async () => {
        vi.advanceTimersByTime(90);
      });
      await act(async () => {
        vi.advanceTimersByTime(180);
      });

      expect(port.scrollTop).toBe(settledOpposite);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('opposite rubber finishes while paused even if pause-flush is armed', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  const onPauseFlush = vi.fn();
  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(3, 2)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused
        {...pauseBacklogFor(makeList(3, 2), 4)}
        onPauseFlush={onPauseFlush}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    const max = port.scrollHeight - port.clientHeight;
    const settledOpposite = max - LIVE_EDGE_TOP;
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      port.scrollTop = max;
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: 40 });
      await act(async () => {
        vi.advanceTimersByTime(90);
      });

      // Pause-flush merge must not abort opposite rubber.
      rerender(
        <TelegramTable
          telegrams={makeList(7, 6)}
          visibleColumns={visibleColumns}
          sortConfig={sortConfig}
          onSort={vi.fn()}
          activeFilters={DEFAULT_FILTERS}
          onQuickFilter={vi.fn()}
          onQuickVisualize={vi.fn()}
          listFollow={false}
          onListFollowChange={vi.fn()}
          isPaused={false}
          {...pauseBacklogFor(makeList(7, 6), 0)}
          onPauseFlush={onPauseFlush}
        />,
      );

      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBe(settledOpposite);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('live prepend during fill rubber does not retarget spacer or animation', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(4, 3)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      port.scrollTop = 0;
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: -40 });
      await act(async () => {
        vi.advanceTimersByTime(90); // start rubber toward settled edge
      });
      const mid = port.scrollTop;

      rerender(
        <TelegramTable
          telegrams={makeList(5, 4)}
          visibleColumns={visibleColumns}
          sortConfig={sortConfig}
          onSort={vi.fn()}
          activeFilters={DEFAULT_FILTERS}
          onQuickFilter={vi.fn()}
          onQuickVisualize={vi.fn()}
          listFollow={false}
          onListFollowChange={vi.fn()}
        />,
      );

      // Prepend must not snap away from the in-flight rubber path.
      expect(Math.abs(port.scrollTop - mid)).toBeLessThan(2);

      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

const oppositeSpacerEl = (port: HTMLElement) =>
  Array.from(port.children).find(
    (el) => (el as HTMLElement).getAttribute('aria-hidden') === 'true',
  ) as HTMLElement | undefined;

test('live prepend during opposite rubber keeps spacer and finishes at opposite settle', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    // 8 rows: still short (settle pad > 0). 9th row would collapse settle pad without lock.
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(8, 7)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    const spacerBefore = oppositeSpacerEl(port);
    expect(spacerBefore).toBeTruthy();
    const spacerHeightBefore = Number.parseFloat(spacerBefore!.style.height);
    expect(spacerHeightBefore).toBeGreaterThan(LIVE_EDGE_TOP);

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const max = port.scrollHeight - port.clientHeight;
      const settledOpposite = max - LIVE_EDGE_TOP;
      port.scrollTop = max;
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: 40 });
      await act(async () => {
        vi.advanceTimersByTime(90); // start opposite rubber-band
      });
      const mid = port.scrollTop;

      rerender(
        <TelegramTable
          telegrams={makeList(9, 8)}
          visibleColumns={visibleColumns}
          sortConfig={sortConfig}
          onSort={vi.fn()}
          activeFilters={DEFAULT_FILTERS}
          onQuickFilter={vi.fn()}
          onQuickVisualize={vi.fn()}
          listFollow={false}
          onListFollowChange={vi.fn()}
        />,
      );

      const spacerAfter = oppositeSpacerEl(port);
      expect(Number.parseFloat(spacerAfter!.style.height)).toBe(spacerHeightBefore);
      expect(Math.abs(port.scrollTop - mid)).toBeLessThan(2);
      expect(port.scrollTop).not.toBe(LIVE_EDGE_TOP);

      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBe(settledOpposite);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('live prepend while held in fill rubber does not snap to settled edge', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(4, 3)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={true}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    // Hold in fill rubber without starting the rubber-band animation.
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(port.scrollTop).toBe(0);

    rerender(
      <TelegramTable
        telegrams={makeList(5, 4)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={true}
        onListFollowChange={vi.fn()}
      />,
    );

    expect(port.scrollTop).toBe(0);
    expect(port.scrollTop).not.toBe(LIVE_EDGE_TOP);
  } finally {
    scrollBlockSize = 800;
  }
});

test('fill-axis rubber spacer overscroll animates back to the edge telegram', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(4, 3)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    // Fill rubber is virtualizer padding — settled edge still sits one row in.
    expect(port.scrollHeight - port.clientHeight).toBeGreaterThanOrEqual(LIVE_EDGE_TOP);
    await flushFrames();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Overscroll into the fill rubber, then along-fill wheel schedules rubber-band.
      port.scrollTop = 0;
      fireEvent.scroll(port);
      fireEvent.wheel(port, { deltaY: -40 });
      expect(port.scrollTop).toBe(0);

      await act(async () => {
        vi.advanceTimersByTime(90); // debounce → start rubber-band
      });
      await act(async () => {
        vi.advanceTimersByTime(180); // settle timer → edge telegram
      });

      expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
      expect(screen.queryByRole('button', { name: /newer telegram/ })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('pausedCount does not grow scrollHeight; pill still shows backlog', () => {
  scrollBlockSize = 800;
  // Tall enough that the published buffer fills the viewport (short lists add
  // settle padding and change how "newer" is tallied).
  const n = Math.ceil(scrollBlockSize / ROW_HEIGHT_PX) + 5;
  const rows = makeList(n, n - 1);
  const props = (pausedN: number, sort: SortConfig) => {
    const asc = sort[0]?.direction === 'asc';
    const published = asc ? rows.slice().reverse() : rows;
    return (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sort}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused={pausedN > 0}
      {...pauseBacklogFor(published, pausedN)}
    />
    );
  };

  try {
    const desc = render(props(0, sortConfig));
    const portDesc = desc.container.querySelector('.custom-scrollbar') as HTMLElement;
    const baseDesc = portDesc.scrollHeight;
    desc.rerender(props(3, sortConfig));
    expect(portDesc.scrollHeight).toBe(baseDesc);
    expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();
    desc.unmount();

    const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
    const ascView = render(props(0, asc));
    const portAsc = ascView.container.querySelector('.custom-scrollbar') as HTMLElement;
    const baseAsc = portAsc.scrollHeight;
    ascView.rerender(props(4, asc));
    expect(portAsc.scrollHeight).toBe(baseAsc);
    // Viewport may clip the newest published row at the fill edge;
    // only fully scrolled-out merged rows count, plus the 4 paused → 4 newer.
    expect(screen.getByRole('button', { name: '4 newer telegrams' })).toBeInTheDocument();
    ascView.unmount();
  } finally {
    scrollBlockSize = 800;
  }
});

test('overlay scrollbar thumb is the displayed excerpt, not the pause backlog', () => {
  scrollBlockSize = 800;
  const rows = makeList(10, 9);
  const props = (pausedN: number) => (
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={vi.fn()}
      isPaused={pausedN > 0}
      {...pauseBacklogFor(rows, pausedN)}
    />
  );

  try {
    const view = render(props(0));
    const port = view.container.querySelector('.custom-scrollbar') as HTMLElement;
    fireEvent.scroll(port);
    const track = screen.getByTestId('list-scrollbar-track');
    const thumb0 = screen.getByTestId('list-scrollbar-thumb');
    expect(track.style.display).not.toBe('none');
    const h0 = Number.parseFloat(thumb0.style.height);
    expect(h0).toBeGreaterThan(0);
    const sh0 = port.scrollHeight;

    view.rerender(props(5));
    fireEvent.scroll(port);
    const thumb5 = screen.getByTestId('list-scrollbar-thumb');
    const h5 = Number.parseFloat(thumb5.style.height);
    expect(port.scrollHeight).toBe(sh0);
    // Pause backlog is not on screen, so the handle stays the visible excerpt.
    expect(h5).toBeCloseTo(h0, 0);
    expect(h5).toBeCloseTo((800 * 800) / sh0, 0);
    expect(screen.getByRole('button', { name: '5 newer telegrams' })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('newer-pill counts only filter-visible pause backlog; the thumb stays the excerpt', () => {
  scrollBlockSize = 800;
  const published = makeList(6, 5).map(t => ({ ...t, target_address: '1/2/keep' }));
  const paused = makePausedAfter(3, 5).map((t, i) => ({
    ...t,
    target_address: i === 0 ? '1/2/keep' : '1/2/drop',
  }));
  const pause = withPauseBacklog(paused);

  try {
    render(
      <TelegramTable
        telegrams={published}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused
        {...pause}
        quickFilterOpen
        quickFilterEnabled
        quickPatterns={{ target: { top: '1/2/keep', bottom: '' } }}
      />,
    );
    // Only the matching pause row is newer — not raw pausedCount (3).
    expect(screen.getByRole('button', { name: '1 newer telegram' })).toBeInTheDocument();

    const port = document.querySelector('.custom-scrollbar') as HTMLElement;
    fireEvent.scroll(port);
    const thumb = screen.getByTestId('list-scrollbar-thumb');
    const sh = port.scrollHeight;
    expect(Number.parseFloat(thumb.style.height)).toBeCloseTo((800 * 800) / sh, 0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('overlay scrollbar thumb keeps a minimum height on a long buffer', () => {
  scrollBlockSize = 200;
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(40, 39)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    fireEvent.scroll(port);
    const sh = port.scrollHeight;
    const proportional = (port.clientHeight * port.clientHeight) / sh;
    expect(proportional).toBeLessThan(LIST_SB_THUMB_MIN_PX);
    const thumb = screen.getByTestId('list-scrollbar-thumb');
    expect(Number.parseFloat(thumb.style.height)).toBe(LIST_SB_THUMB_MIN_PX);
    const ch = port.clientHeight;
    const centerOf = (scrollTop: number) => ((scrollTop + ch / 2) / sh) * ch;
    expect(Number.parseFloat(thumb.style.top) + LIST_SB_THUMB_MIN_PX / 2).toBeCloseTo(centerOf(port.scrollTop), 0);
    port.scrollTop = sh - ch;
    fireEvent.scroll(port);
    const atEnd = screen.getByTestId('list-scrollbar-thumb');
    expect(Number.parseFloat(atEnd.style.top) + LIST_SB_THUMB_MIN_PX / 2).toBeCloseTo(centerOf(port.scrollTop), 0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('clicking the scrollbar track jumps the view to that place', () => {
  scrollBlockSize = 800;
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(40, 39)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);
    const track = screen.getByTestId('list-scrollbar-track');
    const sh = port.scrollHeight;
    const ch = port.clientHeight;
    const y = 500;
    fireEvent.pointerDown(track, { clientY: y, pointerId: 1 });
    const maxScroll = Math.max(0, sh - ch);
    const wanted = Math.max(0, Math.min(maxScroll, (y / 800) * sh - ch / 2));
    expect(wanted).toBeGreaterThan(ch);
    expect(port.scrollTop).toBeCloseTo(wanted, 0);
    fireEvent.scroll(port);
    const thumb = screen.getByTestId('list-scrollbar-thumb');
    const thumbCenter = Number.parseFloat(thumb.style.top) + Number.parseFloat(thumb.style.height) / 2;
    expect(thumbCenter).toBeCloseTo(((port.scrollTop + ch / 2) / port.scrollHeight) * ch, 0);
    expect(thumbCenter).toBeCloseTo(y, 0);
  } finally {
    scrollBlockSize = 800;
  }
});

test('settled live edge stays on newest published row when pausedCount is set', () => {
  const ROW = ROW_HEIGHT_PX;
  scrollBlockSize = ROW * 2;
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(8, 7)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
        isPaused
        {...pauseBacklogFor(makeList(8, 7), 3)}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    // Settled edge is fill rubber only — backlog is pill-only, not scroll pad.
    const settled = LIVE_EDGE_TOP;
    port.scrollTop = settled;
    fireEvent.scroll(port);
    expect(port.scrollTop).toBe(settled);
    // Only unpublished backlog — no published rows are newer than the edge.
    expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('scrollbar hold freezes opposite spacer through overscroll; rubber waits for pointerup', async () => {
  scrollBlockSize = 800;
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container, rerender } = render(
      <TelegramTable
        telegrams={makeList(8, 7)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={vi.fn()}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    const spacerBefore = oppositeSpacerEl(port);
    expect(spacerBefore).toBeTruthy();
    const spacerHeightBefore = Number.parseFloat(spacerBefore!.style.height);
    const heightBefore = port.scrollHeight;

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.pointerDown(port, { target: port, currentTarget: port });
      const max = port.scrollHeight - port.clientHeight;
      port.scrollTop = max;
      fireEvent.scroll(port);

      // Live prepend while thumb held must not change frozen spacer / scrollHeight.
      rerender(
        <TelegramTable
          telegrams={makeList(9, 8)}
          visibleColumns={visibleColumns}
          sortConfig={sortConfig}
          onSort={vi.fn()}
          activeFilters={DEFAULT_FILTERS}
          onQuickFilter={vi.fn()}
          onQuickVisualize={vi.fn()}
          listFollow={false}
          onListFollowChange={vi.fn()}
        />,
      );
      expect(Number.parseFloat(oppositeSpacerEl(port)!.style.height)).toBe(spacerHeightBefore);
      expect(port.scrollHeight).toBe(heightBefore);

      // Rubber must not settle while the scrollbar is still held.
      await act(async () => {
        vi.advanceTimersByTime(90);
      });
      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBe(max);

      fireEvent.pointerUp(window);
      await act(async () => {
        vi.advanceTimersByTime(90);
      });
      await act(async () => {
        vi.advanceTimersByTime(180);
      });
      expect(port.scrollTop).toBe(max - LIVE_EDGE_TOP);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

// ── Metered pause-buffer reveal ─────────────────────────────────────────────
// With `onPauseReveal` the backlog is merged a few rows at a time, ahead of a
// scroll toward the live edge, instead of in one full flush. The rows are in
// the list before the viewport reaches them; all the table adds to the scroll
// is the height of what it inserted, plus whatever the fill stop clamped off
// a gesture that started before any rows were there.

const ROW = ROW_HEIGHT_PX;

const meteredProps = (
  telegrams: Telegram[],
  paused: boolean,
  pausedN: number,
  handlers: {
    onPauseReveal: ReturnType<typeof vi.fn>;
    onPauseFlush: ReturnType<typeof vi.fn>;
    onListFollowChange: ReturnType<typeof vi.fn>;
  },
  sort: SortConfig = sortConfig,
) => (
  <TelegramTable
    telegrams={telegrams}
    visibleColumns={visibleColumns}
    sortConfig={sort}
    onSort={vi.fn()}
    activeFilters={DEFAULT_FILTERS}
    onQuickFilter={vi.fn()}
    onQuickVisualize={vi.fn()}
    listFollow={false}
    onListFollowChange={handlers.onListFollowChange}
    isPaused={paused}
    {...pauseBacklogFor(telegrams, pausedN)}
    onPauseFlush={handlers.onPauseFlush}
    onPauseReveal={handlers.onPauseReveal}
  />
);

const meteredHandlers = () => ({
  onPauseReveal: vi.fn(),
  onPauseFlush: vi.fn(),
  onListFollowChange: vi.fn(),
});

/** Raw backlog rows asked for so far. */
const revealedRows = (h: ReturnType<typeof meteredHandlers>): number =>
  h.onPauseReveal.mock.calls.reduce((sum, call) => sum + (call[0] as number), 0);

interface FeedHarnessProps {
  /** Published rows, in list order. */
  initial: Telegram[];
  /** Pause backlog, newest first. */
  backlog: Telegram[];
  handlers: ReturnType<typeof meteredHandlers>;
  sort?: SortConfig;
  activeFilters?: ActiveFilters;
  /** Backlog rows the parent's filters keep out of the published list. */
  hidden?: (t: Telegram) => boolean;
}

/**
 * A parent that owns the published rows and the pause backlog the way App
 * does: `onPauseReveal(n)` publishes the oldest n backlog rows in the same
 * update, and the pause ends with the last of them.
 */
function FeedHarness({
  initial, backlog, handlers, sort = sortConfig, activeFilters = DEFAULT_FILTERS, hidden,
}: FeedHarnessProps) {
  const [state, setState] = useState({ rows: initial, paused: backlog });
  const asc = sort[0].direction === 'asc';
  const reveal = (n: number) => {
    handlers.onPauseReveal(n);
    setState(prev => {
      const keep = Math.max(0, prev.paused.length - n);
      const shown = prev.paused.slice(keep).filter(t => !hidden?.(t));
      return {
        rows: asc ? [...prev.rows, ...shown.slice().reverse()] : [...shown, ...prev.rows],
        paused: prev.paused.slice(0, keep),
      };
    });
  };
  return (
    <TelegramTable
      telegrams={state.rows}
      visibleColumns={visibleColumns}
      sortConfig={sort}
      onSort={vi.fn()}
      activeFilters={activeFilters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      listFollow={false}
      onListFollowChange={handlers.onListFollowChange}
      isPaused={state.paused.length > 0}
      pausedCount={state.paused.length}
      pausedTelegrams={state.paused}
      onPauseFlush={handlers.onPauseFlush}
      onPauseReveal={reveal}
    />
  );
}

test('metered reveal: a wheel toward newer at the frozen edge merges a few rows ahead, never the whole backlog', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(
      <FeedHarness initial={makeList(8, 7)} backlog={makePausedAfter(50, 7)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    expect(screen.getByRole('button', { name: '50 newer telegrams' })).toBeInTheDocument();

    // One and a half viewports of rows ahead of the viewport (plus a little
    // for the fill-stop clamp of this wheel): 4 of 50 at the fixed row height.
    const deltaY = -40;
    fireEvent.wheel(port, { deltaY });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    const firstBatch = h.onPauseReveal.mock.calls[0][0] as number;
    expect(firstBatch).toBe(4);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    // The rows are in before the wheel handler returns. The viewport is
    // shifted by their height — the wheel's own 40px are the browser's to
    // scroll, not added a second time.
    expect(Math.abs(port.scrollTop - (LIVE_EDGE_TOP + firstBatch * ROW))).toBeLessThan(ROW / 2);
    // Merged rows sit at/above the viewport — the newer pill still tracks the backlog.
    expect(screen.getByRole('button', { name: /\d+ newer telegrams/ })).toBeInTheDocument();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);

    // The browser scrolls for the wheel; the run tops the rows ahead up again.
    nativeScroll(port, deltaY);
    await frames(4);
    const total = revealedRows(h);
    expect(total).toBeGreaterThan(firstBatch);
    expect(Math.abs(port.scrollTop - (LIVE_EDGE_TOP + total * ROW + deltaY))).toBeLessThan(ROW / 2);
    expect(screen.getByRole('button', { name: /\d+ newer telegrams/ })).toBeInTheDocument();

    // Enough rows ahead, list at rest: nothing more is merged.
    const calls = h.onPauseReveal.mock.calls.length;
    await frames(6);
    expect(h.onPauseReveal).toHaveBeenCalledTimes(calls);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: nothing is merged at rest or by scrolling away from the live edge', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  const rows = makeList(30, 29);
  try {
    const { container, rerender } = render(meteredProps(rows, true, 50, h));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    await frames(3);
    // The backlog grows while the list sits at the frozen edge.
    rerender(meteredProps(rows, true, 51, h));
    await frames(3);
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    // Away from the live edge: the wheel and the scrolling it causes.
    fireEvent.wheel(port, { deltaY: 40 });
    nativeScroll(port, 40);
    nativeScroll(port, ROW * 10);
    await frames(3);
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    // Toward the live edge with plenty of merged rows still ahead.
    fireEvent.wheel(port, { deltaY: -40 });
    nativeScroll(port, -40);
    await frames(3);
    expect(h.onPauseReveal).not.toHaveBeenCalled();
    expect(h.onPauseFlush).not.toHaveBeenCalled();
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: any scroll toward the live edge feeds once the rows ahead run low; the viewport moves by the inserted height only', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(
      <FeedHarness initial={makeList(30, 29)} backlog={makePausedAfter(50, 29)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 10;
    fireEvent.scroll(port);
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    // A scroll event alone — touch, scrollbar, keys; no wheel involved —
    // leaves half a viewport of merged rows ahead (under the feed-low threshold).
    const aheadPx = Math.floor(scrollBlockSize / 2);
    const landed = LIVE_EDGE_TOP + aheadPx;
    const topUp = Math.ceil((1.5 * scrollBlockSize - aheadPx) / ROW);
    nativeScroll(port, landed - port.scrollTop);
    // Topped up to one and a half viewports in the same task.
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(topUp);
    expect(port.scrollTop).toBe(landed + topUp * ROW);
    expect(screen.getByRole('button', { name: '51 newer telegrams' })).toBeInTheDocument();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);

    await frames(4);
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(port.scrollTop).toBe(landed + topUp * ROW);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: a wheel the fill stop clamps is made up for once the rows are in', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(
      <FeedHarness initial={makeList(8, 7)} backlog={makePausedAfter(50, 7)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);

    // 300px toward newer with 43px of scroll range left: the browser can
    // take 43 of them, 257 are clamped away.
    const deltaY = -300;
    fireEvent.wheel(port, { deltaY });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    // Rows for the clamped part and the lookahead, capped per batch.
    const firstBatch = h.onPauseReveal.mock.calls[0][0] as number;
    expect(firstBatch).toBeGreaterThan(0);
    expect(firstBatch).toBeLessThanOrEqual(8);
    // The payout into the merged rows has started, but not in one jump.
    const merged = LIVE_EDGE_TOP + firstBatch * ROW;
    expect(port.scrollTop).toBeLessThan(merged);
    expect(port.scrollTop).toBeGreaterThan(merged - 257 / 2);

    // The browser's part of the wheel.
    nativeScroll(port, -LIVE_EDGE_TOP);
    await frames(40);
    // Owed clamp + inserted rows should cover most of the wheel.
    const travelled = LIVE_EDGE_TOP + revealedRows(h) * ROW - port.scrollTop;
    expect(travelled).toBeGreaterThan((-deltaY) * 0.6);
    expect(travelled).toBeLessThanOrEqual(-deltaY + ROW);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: turning around drops what was still owed toward the live edge', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(
      <FeedHarness initial={makeList(8, 7)} backlog={makePausedAfter(50, 7)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);

    fireEvent.wheel(port, { deltaY: -300 });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);

    // The user scrolls back toward older rows before the rest was paid out.
    nativeScroll(port, 60);
    const turned = port.scrollTop;
    await frames(10);
    expect(port.scrollTop).toBe(turned);
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: a batch the filters swallow whole moves nothing; the run asks again', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  const backlog = makePausedAfter(50, 7);
  // The parent's filters hide the three oldest backlog telegrams.
  const swallowed = new Set(backlog.slice(-3).map(anchorKey));
  try {
    const { container } = render(
      <FeedHarness
        initial={makeList(8, 7)}
        backlog={backlog}
        handlers={h}
        hidden={t => swallowed.has(anchorKey(t))}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);

    fireEvent.wheel(port, { deltaY: -40 });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    const swallowedBatch = h.onPauseReveal.mock.calls[0][0] as number;
    expect(swallowedBatch).toBe(4);
    // Hidden batch: viewport must not jump to the live-follow edge.
    expect(port.scrollTop).toBeGreaterThanOrEqual(0);

    // Next frame the run asks for the following rows, which do show up.
    await frames(5);
    expect(h.onPauseReveal.mock.calls.length).toBeGreaterThan(1);
    expect(revealedRows(h)).toBeGreaterThan(swallowedBatch);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: a batch is sized in rows the filters let through', () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  const filters: ActiveFilters = { ...DEFAULT_FILTERS, sources: ['1.1.1'] };
  const initial = makeList(8, 7).map(t => ({ ...t, source_address: '1.1.1' }));
  // Oldest first: shown, hidden, shown, hidden, ...
  const backlog = makePausedAfter(20, 7).map((t, i, all) => ({
    ...t,
    source_address: (all.length - 1 - i) % 2 === 0 ? '1.1.1' : '1.1.2',
  }));
  try {
    const { container } = render(
      <FeedHarness
        initial={initial}
        backlog={backlog}
        handlers={h}
        activeFilters={filters}
        hidden={t => t.source_address !== '1.1.1'}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    expect(screen.getByRole('button', { name: '10 newer telegrams' })).toBeInTheDocument();

    // Four visible rows are wanted; seven backlog telegrams hold four that show.
    fireEvent.wheel(port, { deltaY: -40 });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(7);
    expect(Math.abs(port.scrollTop - (LIVE_EDGE_TOP + 4 * ROW))).toBeLessThan(ROW / 2);
    expect(screen.getByRole('button', { name: /\d+ newer telegrams/ })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: returning to the newest row with a backlog feeds it but does not re-follow', () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(meteredProps(makeList(12, 11), true, 4, h));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;

    // Leave the edge, then scroll back onto the newest row.
    port.scrollTop = ROW * 6;
    fireEvent.scroll(port);
    expect(h.onPauseReveal).not.toHaveBeenCalled();
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    // Re-following would hand the whole backlog to a full flush + edge snap.
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
    // The move toward the live edge left no merged rows ahead: a batch is
    // asked for, not the whole backlog.
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(3);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: the fill slot is filled from the backlog instead of rubber-banding; rubber returns once drained', async () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      <FeedHarness initial={makeList(6, 5)} backlog={makePausedAfter(2, 5)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      // Scrolled into the empty fill slot with a backlog waiting: its rows
      // take the slot's place, the viewport keeps what it showed below it.
      port.scrollTop = 0;
      fireEvent.scroll(port);
      expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
      expect(h.onPauseReveal).toHaveBeenLastCalledWith(2);
      expect(port.scrollTop).toBe(2 * ROW);
      await act(async () => { vi.advanceTimersByTime(90 + 180); });
      // No rubber-band, no snap to the edge.
      expect(port.scrollTop).toBe(2 * ROW);
      expect(h.onPauseFlush).not.toHaveBeenCalled();

      // Backlog gone (the pause ended with it): the fill padding is a rubber
      // band again.
      port.scrollTop = 0;
      fireEvent.scroll(port);
      await act(async () => { vi.advanceTimersByTime(90); });
      await act(async () => { vi.advanceTimersByTime(180); });
      expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
      expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: manual pause stays a hard stop, no slice is requested', () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  try {
    const { container } = render(
      <TelegramTable
        telegrams={makeList(8, 7)}
        visibleColumns={visibleColumns}
        sortConfig={sortConfig}
        onSort={vi.fn()}
        activeFilters={DEFAULT_FILTERS}
        onQuickFilter={vi.fn()}
        onQuickVisualize={vi.fn()}
        listFollow={false}
        onListFollowChange={h.onListFollowChange}
        isPaused
        isManualPause
        {...pauseBacklogFor(makeList(8, 7), 5)}
        onPauseFlush={h.onPauseFlush}
        onPauseReveal={h.onPauseReveal}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    fireEvent.wheel(port, { deltaY: -40 });
    expect(h.onPauseReveal).not.toHaveBeenCalled();
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal: overlay scrollbar thumb pulled past the fill stop feeds the backlog', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    const { container } = render(meteredProps(makeList(20, 19), true, 30, h));
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = LIVE_EDGE_TOP;
    fireEvent.scroll(port);
    const thumb = screen.getByTestId('list-scrollbar-thumb');

    // Dragging up from the settled edge: the real range is exhausted, the
    // overhang asks for backlog rows (capped per step).
    act(() => {
      fireEvent.pointerDown(thumb, { pointerId: 1, clientY: 200 });
      fireEvent.pointerMove(thumb, { pointerId: 1, clientY: 100 });
    });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal.mock.calls[0][0]).toBeGreaterThan(0);
    expect(h.onPauseReveal.mock.calls[0][0]).toBeLessThanOrEqual(8);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    act(() => {
      fireEvent.pointerUp(thumb, { pointerId: 1, clientY: 100 });
    });
  } finally {
    scrollBlockSize = 800;
  }
});

test('metered reveal on the ascending live edge (bottom) stays seamless', async () => {
  scrollBlockSize = ROW * 2;
  const h = meteredHandlers();
  const asc: SortConfig = [{ key: 'timestamp', direction: 'asc' }];
  try {
    const { container } = render(
      <FeedHarness
        initial={[...makeList(8, 7)].reverse()}
        backlog={makePausedAfter(20, 7)}
        handlers={h}
        sort={asc}
      />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    const max = Math.max(0, port.scrollHeight - port.clientHeight);
    const edge = Math.max(0, max - LIVE_EDGE_TOP);
    port.scrollTop = edge;
    fireEvent.scroll(port);
    expect(screen.getByRole('button', { name: '20 newer telegrams' })).toBeInTheDocument();

    fireEvent.wheel(port, { deltaY: -40 }); // toward older: nothing
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    const deltaY = 40;
    fireEvent.wheel(port, { deltaY });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(4);
    // Appended below the viewport: nothing on screen moves, nothing to
    // compensate, and the count of newer telegrams is the same.
    expect(Math.abs(port.scrollTop - edge)).toBeLessThan(ROW / 2);
    expect(screen.getByRole('button', { name: /\d+ newer telegrams/ })).toBeInTheDocument();

    // The wheel's travel is the browser's alone.
    nativeScroll(port, deltaY);
    await frames(4);
    expect(Math.abs(port.scrollTop - (edge + deltaY))).toBeLessThan(ROW / 2);
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
  } finally {
    scrollBlockSize = 800;
  }
});

// ── Spacer after a buffer clear; manual-pause hold ──────────────────────────

const holdProps = (
  telegrams: Telegram[],
  opts: {
    paused: boolean;
    manual: boolean;
    pausedN: number;
    listFollow?: boolean;
    handlers: ReturnType<typeof meteredHandlers>;
    onJumpToLive?: ReturnType<typeof vi.fn>;
    sort?: SortConfig;
  },
) => (
  <TelegramTable
    telegrams={telegrams}
    visibleColumns={visibleColumns}
    sortConfig={opts.sort ?? sortConfig}
    onSort={vi.fn()}
    activeFilters={DEFAULT_FILTERS}
    onQuickFilter={vi.fn()}
    onQuickVisualize={vi.fn()}
    listFollow={opts.listFollow ?? false}
    onListFollowChange={opts.handlers.onListFollowChange}
    isPaused={opts.paused}
    isManualPause={opts.manual}
    {...pauseBacklogFor(telegrams, opts.pausedN)}
    onPauseFlush={opts.handlers.onPauseFlush}
    onPauseReveal={opts.handlers.onPauseReveal}
    onJumpToLive={opts.onJumpToLive}
  />
);

test('cleared list: newer-pill reveal lands on the edge row, not on the fill spacer', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  const onJumpToLive = vi.fn();
  try {
    const { container, rerender } = render(
      holdProps(makeList(6, 5), { paused: false, manual: false, pausedN: 0, listFollow: true, handlers: h, onJumpToLive }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);

    // Buffer cleared while manually paused: "No data available", backlog waits.
    rerender(holdProps([], { paused: true, manual: true, pausedN: 3, handlers: h, onJumpToLive }));
    expect(screen.getByText('No data available.')).toBeInTheDocument();
    port.scrollTop = 0;
    fireEvent.scroll(port);

    // Ctrl-click resumes a manual pause; a plain click would only scroll.
    fireEvent.click(screen.getByRole('button', { name: /newer telegram/ }), { ctrlKey: true });
    expect(onJumpToLive).toHaveBeenCalledTimes(1);

    // Parent flushed the backlog: the first rows must sit flush with the edge —
    // the fill spacer (scrollTop 0) must not stay on screen.
    rerender(holdProps(makeList(3, 2), { paused: false, manual: false, pausedN: 0, handlers: h, onJumpToLive }));
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
    expect(screen.queryByTestId('fill-rubber-pause-label')).not.toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('cleared list: the first live telegram while following lands on the edge row', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    const { container, rerender } = render(
      holdProps(makeList(6, 5), { paused: false, manual: false, pausedN: 0, listFollow: true, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    rerender(holdProps([], { paused: false, manual: false, pausedN: 0, listFollow: true, handlers: h }));
    // An empty list has no scroll range: the browser clamps scrollTop to 0.
    port.scrollTop = 0;
    fireEvent.scroll(port);

    rerender(holdProps(makeList(1, 0), { paused: false, manual: false, pausedN: 0, listFollow: true, handlers: h }));
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
  } finally {
    scrollBlockSize = 800;
  }
});

test('cleared list: first rows while detached settle out of the fill spacer', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    const { container, rerender } = render(
      holdProps(makeList(20, 19), { paused: false, manual: false, pausedN: 0, listFollow: true, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    fireEvent.click(container.querySelectorAll('.log-row')[3]);
    expect(h.onListFollowChange).toHaveBeenCalledWith(false);
    port.scrollTop = ROW * 5;
    fireEvent.scroll(port);

    // Clear → empty list clamps to scrollTop 0 (inside fill rubber).
    rerender(holdProps([], { paused: true, manual: true, pausedN: 2, handlers: h }));
    port.scrollTop = 0;
    fireEvent.scroll(port);
    // History / first rows while still detached: leave the spacer, stay unfollowed.
    rerender(holdProps(makeList(2, 1), { paused: true, manual: true, pausedN: 0, handlers: h }));
    expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
  } finally {
    scrollBlockSize = 800;
  }
});

test('manual pause with a backlog: the fill spacer holds, no rubber-band, labels stay', async () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      holdProps(makeList(6, 5), { paused: true, manual: true, pausedN: 4, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => {
        port.scrollTop = 0;
        fireEvent.scroll(port);
      });
      expect(screen.getByTestId('fill-rubber-pause-label')).toHaveTextContent('...paused manually...');
      act(() => {
        fireEvent.wheel(port, { deltaY: -40 });
      });
      await act(async () => { vi.advanceTimersByTime(90); });
      await act(async () => { vi.advanceTimersByTime(180); });
      expect(port.scrollTop).toBe(0);
      expect(screen.getByTestId('fill-rubber-pause-label')).toBeInTheDocument();
      expect(h.onPauseReveal).not.toHaveBeenCalled();
      expect(h.onPauseFlush).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('manual pause without a backlog: the fill spacer still rubber-bands back', async () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  const flushFrames = () => act(() => new Promise<void>(r => {
    requestAnimationFrame(() => requestAnimationFrame(() => r()));
  }));
  try {
    const { container } = render(
      holdProps(makeList(6, 5), { paused: true, manual: true, pausedN: 0, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    await flushFrames();

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => {
        port.scrollTop = 0;
        fireEvent.scroll(port);
      });
      await act(async () => { vi.advanceTimersByTime(90); });
      await act(async () => { vi.advanceTimersByTime(180); });
      expect(port.scrollTop).toBe(LIVE_EDGE_TOP);
    } finally {
      vi.useRealTimers();
    }
  } finally {
    scrollBlockSize = 800;
  }
});

test('manual → auto pause with the spacer on screen fills the slot with one backlog row', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    const { container, rerender } = render(
      holdProps(makeList(6, 5), { paused: true, manual: true, pausedN: 4, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = 0;
    fireEvent.scroll(port);
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    rerender(holdProps(makeList(6, 5), { paused: true, manual: false, pausedN: 4, handlers: h }));
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(1);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(port.scrollTop).toBe(0);

    // The oldest backlog row lands in the slot; the previous edge row keeps
    // its place — the viewport moves by the row's height. No snap to the
    // edge, no further batch at rest, still frozen: no follow.
    rerender(holdProps(makeList(7, 6), { paused: true, manual: false, pausedN: 3, handlers: h }));
    expect(port.scrollTop).toBe(ROW);
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: /newer telegram/ })).toBeInTheDocument();
  } finally {
    scrollBlockSize = 800;
  }
});

test('after the slot fill, a wheel that would run past the scroll range still travels its full delta', async () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    // Edge row sits one row in (the slot row above it), still a backlog.
    const { container } = render(
      <FeedHarness initial={makeList(7, 6)} backlog={makePausedAfter(3, 6)} handlers={h} />,
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW;
    fireEvent.scroll(port);
    expect(h.onPauseReveal).not.toHaveBeenCalled();

    // ROW_HEIGHT_PX → -15: not "at the edge" by the EPS test, but the browser clamps the
    // move at 0 and 15px of it are lost. The backlog is merged, the rest paid.
    const deltaY = -100;
    const rangeBefore = port.scrollHeight - port.clientHeight;
    fireEvent.wheel(port, { deltaY });
    expect(h.onPauseReveal).toHaveBeenCalledTimes(1);
    expect(h.onPauseReveal).toHaveBeenLastCalledWith(3);
    // The short list's settle pad is held: the grown list must not shrink the
    // scroll range under the shifted viewport (the browser would clamp it).
    expect(port.scrollHeight - port.clientHeight).toBeGreaterThanOrEqual(rangeBefore);

    // The browser's 85px, then the 15 it could not take.
    nativeScroll(port, -ROW);
    await frames(15);
    expect(port.scrollTop).toBeCloseTo(ROW + 3 * ROW + deltaY, 0);
    expect(h.onListFollowChange).not.toHaveBeenCalledWith(true);
    expect(h.onPauseFlush).not.toHaveBeenCalled();
  } finally {
    scrollBlockSize = 800;
  }
});

test('manual → auto pause away from the spacer requests nothing', () => {
  scrollBlockSize = 800;
  const h = meteredHandlers();
  try {
    const { container, rerender } = render(
      holdProps(makeList(20, 19), { paused: true, manual: true, pausedN: 4, handlers: h }),
    );
    const port = container.querySelector('.custom-scrollbar') as HTMLElement;
    port.scrollTop = ROW * 5;
    fireEvent.scroll(port);

    rerender(holdProps(makeList(20, 19), { paused: true, manual: false, pausedN: 4, handlers: h }));
    expect(h.onPauseReveal).not.toHaveBeenCalled();
    expect(h.onPauseFlush).not.toHaveBeenCalled();
    expect(port.scrollTop).toBe(ROW * 5);
  } finally {
    scrollBlockSize = 800;
  }
});

test('matched/open send icons stay fully opaque under row hover CSS', async () => {
  // Shared quick-send rules live in index.css (not the TT injected style tag).
  const { readFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const styleText = readFileSync(resolve(process.cwd(), 'src/index.css'), 'utf8');
  expect(styleText).toMatch(/\.log-row:hover \.quick-send-btn/);
  expect(styleText).toMatch(/\.log-row\.row-marked \.quick-send-btn/);
  expect(styleText).toMatch(/\.quick-send-btn\[data-send-popover-open\]/);
  expect(styleText).toMatch(/\.quick-send-btn\[data-send-panel-match\][^}]*opacity:\s*1\s*!important/s);
  expect(styleText).toMatch(/\.quick-send-btn\[data-send-job-active\][^}]*opacity:\s*1\s*!important/s);
  expect(styleText).toMatch(/\.quick-send-btn\[data-send-job-active\][^}]*color:\s*var\(--tt-outgoing\)/s);
  expect(styleText).toMatch(/\.quick-send-btn\[data-bus-pulse\][^}]*opacity:\s*1\s*!important/s);
  expect(styleText).toMatch(/\.quick-send-btn\[data-bus-pulse="Outgoing"\]:hover[^}]*color:\s*var\(--tt-outgoing\)/s);
  expect(styleText).toMatch(/\.quick-send-btn\[data-bus-pulse="Incoming"\]:hover[^}]*color:\s*var\(--tt-incoming\)/s);
  expect(styleText).not.toMatch(/quick-send-write-pulse/);
  expect(styleText).toMatch(/\.quick-send-btn:focus[^}]*opacity:\s*1\s*!important/s);
});

test('marked rows keep quick icons visible without hover', () => {
  const marked = makeTelegram({ target_address: '1/2/3', raw_hex: 'aa' });
  const plain = makeTelegram({
    target_address: '4/5/6',
    raw_hex: 'bb',
    timestamp: '2024-01-01T10:00:01.000Z',
  });
  const rows = [marked, plain];
  const { container } = render(withReadPhase(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      markedKeys={new Set([anchorKey(marked)])}
    />,
    rows,
  ));
  const sheet = document.getElementById('spectrumknx-telegram-table-styles');
  expect(sheet?.textContent).toMatch(/\.log-row\.row-marked \.quick-visualize-btn/);
  const markedBtn = container.querySelector('.log-row.row-marked .quick-visualize-btn');
  const plainBtn = container.querySelector('.log-row:not(.row-marked) .quick-visualize-btn');
  expect(markedBtn).toBeTruthy();
  expect(plainBtn).toBeTruthy();
  expect(getComputedStyle(markedBtn!).opacity).toBe('0.6');
  expect(getComputedStyle(plainBtn!).opacity).toBe('0');
});

test('row action buttons do not change mouse selection', () => {
  const a = makeTelegram({ target_address: '1/2/3', source_address: '1.1.1', raw_hex: 'aa' });
  const b = makeTelegram({
    target_address: '4/5/6',
    source_address: '1.1.2',
    raw_hex: 'bb',
    timestamp: '2024-01-01T10:00:01.000Z',
  });
  const rows = [a, b];
  const onQuickFilter = vi.fn();
  const onQuickVisualize = vi.fn();
  const { container } = render(withReadPhase(
    <TelegramTable
      telegrams={rows}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={onQuickFilter}
      onQuickVisualize={onQuickVisualize}
    />,
    rows,
  ));
  const logRows = [...container.querySelectorAll('.log-row')];
  fireEvent.click(logRows[0]);
  expect(logRows[0].classList.contains('marked')).toBe(true);
  expect(logRows[1].classList.contains('marked')).toBe(false);

  fireEvent.click(logRows[1].querySelector('.quick-visualize-btn')!);
  expect(onQuickVisualize).toHaveBeenCalled();
  expect(logRows[0].classList.contains('marked')).toBe(true);
  expect(logRows[1].classList.contains('marked')).toBe(false);

  fireEvent.click(logRows[1].querySelector('.quick-filter-btn')!);
  expect(onQuickFilter).toHaveBeenCalled();
  expect(logRows[0].classList.contains('marked')).toBe(true);
  expect(logRows[1].classList.contains('marked')).toBe(false);
});

test('activeSendJobAddresses marks matching send icons with data-send-job-active', () => {
  const telegrams = [
    makeTelegram({ target_address: '1/2/3', dpt_main: 9, dpt_sub: 1 }),
    makeTelegram({ target_address: '4/5/6', dpt_main: 1, dpt_sub: 1 }),
  ];
  const { container } = render(
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      canSend
      activeSendJobAddresses={new Set(['1/2/3'])}
    />,
  );
  const matched = container.querySelectorAll('.quick-send-btn[data-send-job-active]');
  expect(matched).toHaveLength(1);
});

test('alt-click on send icon forwards onAltSend', () => {
  const onAltSend = vi.fn();
  const { container } = render(
    <TelegramTable
      telegrams={makeList(3, 1)}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      canSend
      onAltSend={onAltSend}
    />,
  );
  const sendIcon = container.querySelector('.quick-send-btn') as HTMLElement;
  expect(sendIcon).toBeTruthy();
  fireEvent.click(sendIcon, { altKey: true });
  expect(onAltSend).toHaveBeenCalledTimes(1);
});

test('sendPanelAddresses marks matching send icons with data-send-panel-match', () => {
  const telegrams = [
    makeTelegram({ target_address: '1/2/3', dpt_main: 9, dpt_sub: 1 }),
    makeTelegram({ target_address: '4/5/6', dpt_main: 1, dpt_sub: 1 }),
    makeTelegram({ target_address: '7/8/9', dpt_main: 5, dpt_sub: 1 }),
  ];
  const { container } = render(
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      canSend
      sendPanelAddresses={new Set(['1/2/3', '7/8/9'])}
    />,
  );
  const matched = container.querySelectorAll('.quick-send-btn[data-send-panel-match]');
  expect(matched).toHaveLength(2);
  // Send icon sits beside the GA address (left cluster); filter/viz actions pin right.
  for (const btn of matched) {
    const addr = btn.closest('div')?.querySelector('.highlight-target, .tt-addr') as HTMLElement | null;
    expect(addr?.className).toMatch(/highlight-target|tt-addr/);
  }
});
