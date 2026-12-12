import { render, screen, fireEvent, act, waitFor } from '@testing-library/react';
import { expect, onTestFinished, test, vi } from 'vitest';
import React from 'react';
import App from './App';
import { ROW_HEIGHT_PX } from './components/TelegramTable';
import { makeTelegram } from './test/telegramFactory';
import { rebuildGaReadResponseIndex } from './utils/groupValueEvents';
import { FIXED_VISU_ID, findView } from './utils/monitorViews';
import { patchVisuView } from './utils/monitorCatalogState';
import { DEFAULT_UI_STATE, UI_STORAGE_KEY, loadUiState, saveUiState } from './utils/uiState';

/** Ear name from aria-label (title may append " — drag to reorder"). */
const earLabel = (el: Element) => el.getAttribute('aria-label') ?? el.getAttribute('title');
const earLabels = (root: ParentNode = document) =>
  [...root.querySelectorAll('[data-tt-panel-tabs] [role="tab"]')].map(earLabel);

/**
 * Starts the app with the filter master off for this test (explicit unfiltered
 * path; empty applied sets also allow-all while the master is on).
 */
const startWithFilterMasterOff = () => {
  const before = localStorage.getItem(UI_STORAGE_KEY);
  saveUiState({ ...DEFAULT_UI_STATE, filtersEnabled: false });
  onTestFinished(() => {
    if (before === null) localStorage.removeItem(UI_STORAGE_KEY);
    else localStorage.setItem(UI_STORAGE_KEY, before);
  });
};

// Mock the WebSocket hook
vi.mock('./hooks/useWebSocket', () => ({
  useWebSocket: () => ({
    isConnected: true,
    telegrams: [],
  }),
}));

/** Test handle into the mocked cache: inject live telegrams, observe reveals. */
const cacheCtl = vi.hoisted(() => ({
  addLive: null as null | ((t: { timestamp: string }) => void),
  revealCalls: [] as number[],
}));

/** Controllable cache so pause/clear tests can leave the empty-buffer lock. */
vi.mock('./hooks/useTelegramCache', () => {
  return {
    useTelegramCache: () => {
      const [telegrams, setTelegrams] = React.useState(() => [makeTelegram({ raw_hex: '0xseed' })]);
      const [pausedCount, setPausedCount] = React.useState(0);
      const pausedRef = React.useRef(false);
      const backlogRef = React.useRef<ReturnType<typeof makeTelegram>[]>([]);
      const addLive = (t: ReturnType<typeof makeTelegram>) => {
        if (pausedRef.current) {
          backlogRef.current.push(t);
          setPausedCount(c => c + 1);
        } else {
          setTelegrams(prev => [t, ...prev]);
        }
      };
      cacheCtl.addLive = addLive as (t: { timestamp: string }) => void;
      // Newest first, like the real cache; re-read whenever the count changes.
      const pausedTelegrams = React.useMemo(
        () => backlogRef.current.slice().reverse(),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [pausedCount],
      );
      const ingested = React.useMemo(
        () => (pausedCount > 0 ? pausedTelegrams.concat(telegrams) : telegrams),
        [pausedCount, pausedTelegrams, telegrams],
      );
      const gaReadResponseIndex = React.useMemo(
        () => rebuildGaReadResponseIndex(ingested),
        [ingested],
      );
      return {
        telegrams,
        ingested,
        gaReadResponseIndex,
        addLive,
        setConnected: () => {},
        setPaused: (paused: boolean) => {
          if (pausedRef.current === paused) return;
          pausedRef.current = paused;
          setPausedCount(0);
          if (!paused && backlogRef.current.length > 0) {
            const batch = backlogRef.current;
            backlogRef.current = [];
            setTelegrams(prev => [...batch, ...prev]);
          }
        },
        pausedCount,
        pausedTelegrams,
        revealPaused: (n: number) => {
          cacheCtl.revealCalls.push(n);
          if (!pausedRef.current || n <= 0) return backlogRef.current.length;
          const batch = backlogRef.current.splice(0, n);
          if (batch.length > 0) setTelegrams(prev => [...batch.reverse(), ...prev]);
          const remaining = backlogRef.current.length;
          setPausedCount(remaining);
          return remaining;
        },
        loadRange: async () => {},
        isLoading: false,
        loadError: null,
        clear: async () => {
          backlogRef.current = [];
          setPausedCount(0);
          setTelegrams([]);
        },
      };
    },
  };
});

// Mock fetch calls. Settings renders Storage, which treats any JSON body as
// database info — an empty object crashes on telegram_count.toLocaleString.
vi.stubGlobal('fetch', vi.fn().mockImplementation((url: string) =>
  Promise.resolve({
    json: () => Promise.resolve(
      String(url).includes('/api/database/info')
        ? {
          backend: 'sqlite',
          telegram_count: 0,
          oldest_timestamp: null,
          newest_timestamp: null,
          size_bytes: 0,
          retention_days: null,
          supports_size_stats: false,
          supports_optimize: false,
          read_only: false,
        }
        : {},
    ),
  })
));

test('renders app title', async () => {
  render(<App />);
  const titleElement = screen.getByText(/Spectrum KNX/i);
  expect(titleElement).toBeInTheDocument();
});

test('opening Settings keeps panel=database so a reload restores it', async () => {
  window.history.replaceState(null, '', '/');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  fireEvent.click(await screen.findByRole('tab', { name: 'Settings' }));
  expect(screen.getByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
  await waitFor(() => {
    expect(new URLSearchParams(window.location.search).get('panel')).toBe('database');
  });
});

test('a legacy import bookmark is rewritten to panel=database without leaving Settings', async () => {
  window.history.replaceState(null, '', '/?view=monitor&tab=import');
  onTestFinished(() => window.history.replaceState(null, '', '/'));
  render(<App />);
  expect(await screen.findByRole('tab', { name: 'Settings' })).toHaveAttribute('aria-selected', 'true');
  await waitFor(() => {
    const params = new URLSearchParams(window.location.search);
    expect(params.get('panel')).toBe('database');
    expect(params.get('tab')).toBeNull();
  });
});

test('shows workspace tabs with the monitor list active by default (#374)', async () => {
  render(<App />);
  const workspace = await screen.findByRole('tablist', { name: 'Workspace' });
  expect([...workspace.querySelectorAll('[role="tab"]')].map(t => t.getAttribute('title'))).toEqual([
    'Settings',
    'Building',
    'Statistics',
    'History Search',
    'Monitor',
  ]);
  expect(screen.getByRole('tab', { name: 'Monitor' })).toHaveAttribute('aria-selected', 'true');
  // List / Visualization / Last Seen stay as ears inside the monitor.
  const listTabs = document.querySelector('[data-tt-header] [data-tt-panel-tabs]')!;
  expect(earLabels(listTabs)).toEqual([
    'Telegram List',
    'Visualization',
    'Last Seen Values',
  ]);
  const list = screen.getByRole('tab', { name: 'Telegram List' });
  expect(list).toHaveAttribute('aria-selected', 'true');
});

test('play/pause and the filter toggle live with the Telegram List (#374)', async () => {
  render(<App />);
  // The list panel owns its own header with the filter toggle and play/pause.
  expect(await screen.findByRole('button', { name: 'Toggle filter panel' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Playing' })).toBeInTheDocument();
});

test('manual pause latches as Paused manually', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Playing' }));
  expect(screen.getByRole('button', { name: 'Paused manually' })).toBeInTheDocument();
});

test('newer pill does not leave manual pause', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Playing' }));
  await act(async () => {
    cacheCtl.addLive!(makeTelegram({
      timestamp: new Date().toISOString(),
      raw_hex: '0xmanual',
    }));
  });
  const revealsBefore = cacheCtl.revealCalls.length;
  fireEvent.click(screen.getByRole('button', { name: '1 newer telegram' }));
  expect(screen.getByRole('button', { name: 'Paused manually' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /newer telegram/ })).not.toBeInTheDocument();
  expect(cacheCtl.revealCalls.slice(revealsBefore)).toEqual([1]);
});

test('ctrl-click on the newer pill leaves manual pause and flushes the backlog', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Playing' }));
  await act(async () => {
    cacheCtl.addLive!(makeTelegram({
      timestamp: new Date().toISOString(),
      raw_hex: '0xctrl',
    }));
  });
  fireEvent.click(screen.getByRole('button', { name: '1 newer telegram' }), { ctrlKey: true });
  expect(screen.getByRole('button', { name: 'Playing' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: '1 newer telegram' })).not.toBeInTheDocument();
});

test('Pause icon toggles Paused manually ↔ Paused automatically', async () => {
  render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Playing' }));
  expect(screen.getByRole('button', { name: 'Paused manually' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Paused manually' }));
  expect(screen.getByRole('button', { name: 'Paused automatically' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Paused automatically' }));
  expect(screen.getByRole('button', { name: 'Paused manually' })).toBeInTheDocument();
});

test('auto-pause backlog is fed in batches ahead of a scroll toward the live edge and resumes playing once drained', async () => {
  cacheCtl.revealCalls.length = 0;
  startWithFilterMasterOff();
  const { container } = render(<App />);
  expect(await screen.findByRole('button', { name: 'Playing' })).toBeInTheDocument();
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  // jsdom has no layout: give the scrollport a real range so edge / rubber
  // zone checks behave (scrollTop 60 is "at the live edge", not overscrolled).
  Object.defineProperty(port, 'scrollHeight', { configurable: true, get: () => 2000 });
  Object.defineProperty(port, 'clientHeight', { configurable: true, get: () => 800 });
  // Let the mount-time scrollToEdge's programmatic mark expire.
  await act(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

  // Scrolling away from the live edge unfollows → auto pause.
  await act(async () => {
    port.scrollTop = 500;
    fireEvent.scroll(port);
  });
  expect(screen.getByRole('button', { name: 'Paused automatically' })).toBeInTheDocument();

  // Twelve telegrams arrive into the frozen snapshot: more than one batch.
  const base = Date.now();
  await act(async () => {
    for (let i = 0; i < 12; i++) {
      cacheCtl.addLive!(makeTelegram({ timestamp: new Date(base + i * 1000).toISOString(), raw_hex: `0xb${i}` }));
    }
  });
  expect(screen.getByRole('button', { name: '12 newer telegrams' })).toBeInTheDocument();

  // Scrolling back toward the live edge merges one batch ahead of the scroll,
  // in the same turn — not the whole backlog.
  port.scrollTop = 60;
  fireEvent.scroll(port);
  expect(cacheCtl.revealCalls).toEqual([8]);
  expect(screen.getByRole('button', { name: 'Paused automatically' })).toBeInTheDocument();

  // The run tops the rows ahead up, one batch per frame; the batch that
  // drains the backlog resumes playing.
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise<void>(r => requestAnimationFrame(() => r()));
  });
  expect(cacheCtl.revealCalls).toEqual([8, 4]);
  expect(screen.getByRole('button', { name: 'Playing' })).toBeInTheDocument();
});

test('manual → auto pause with the fill spacer on screen reveals one backlog row, not the whole backlog', async () => {
  cacheCtl.revealCalls.length = 0;
  startWithFilterMasterOff();
  const { container } = render(<App />);
  fireEvent.click(await screen.findByRole('button', { name: 'Playing' }));
  expect(screen.getByRole('button', { name: 'Paused manually' })).toBeInTheDocument();
  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  Object.defineProperty(port, 'scrollHeight', { configurable: true, get: () => 2000 });
  Object.defineProperty(port, 'clientHeight', { configurable: true, get: () => 800 });
  await act(() => new Promise<void>(r => requestAnimationFrame(() => requestAnimationFrame(() => r()))));

  const base = Date.now();
  await act(async () => {
    for (let i = 0; i < 3; i++) {
      cacheCtl.addLive!(makeTelegram({ timestamp: new Date(base + i * 1000).toISOString(), raw_hex: `0xm${i}` }));
    }
  });
  expect(screen.getByRole('button', { name: '3 newer telegrams' })).toBeInTheDocument();

  // Fill spacer fully on screen: manual pause holds it (labels, no reveal).
  await act(async () => {
    port.scrollTop = 0;
    fireEvent.scroll(port);
  });
  expect(screen.getByTestId('fill-rubber-pause-label')).toHaveTextContent('...paused manually...');
  expect(cacheCtl.revealCalls).toEqual([]);

  // Switching to auto pause fills the slot with the oldest backlog row only.
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Paused manually' }));
  });
  expect(screen.getByRole('button', { name: 'Paused automatically' })).toBeInTheDocument();
  expect(cacheCtl.revealCalls).toEqual([1]);
  expect(screen.getByRole('button', { name: '2 newer telegrams' })).toBeInTheDocument();
  // The previous edge row kept its place: the viewport moved by one row
  // (jsdom has no layout) — no snap to the settled edge.
  expect(port.scrollTop).toBe(ROW_HEIGHT_PX);
});

test('clearing the buffer locks Paused automatically while empty', async () => {
  render(<App />);
  expect(await screen.findByRole('button', { name: 'Playing' })).toBeInTheDocument();
  await act(async () => {
    fireEvent.click(screen.getByTitle('Alt clears the list and the local telegram cache'), { altKey: true });
  });
  const pauseBtn = await screen.findByRole('button', { name: 'Paused automatically' });
  expect(pauseBtn).toBeDisabled();
  fireEvent.click(pauseBtn);
  expect(screen.getByRole('button', { name: 'Paused automatically' })).toBeDisabled();
});

test('companion mode warns while Home Assistant\'s store holds pre-UTC timestamps (#462)', async () => {
  const fetchMock = vi.mocked(fetch);
  const original = fetchMock.getMockImplementation();
  const respondWith = (legacy: boolean) =>
    fetchMock.mockImplementation(((url: string) =>
      Promise.resolve({
        json: () => Promise.resolve(
          String(url).includes('/api/server/config')
            ? { mode: 'companion', status: { connected: true, write_enabled: false, legacy_timestamps: legacy } }
            : {},
        ),
      })) as unknown as typeof fetch);

  try {
    respondWith(true);
    const first = render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Telegram times may be wrong/);
    first.unmount();

    respondWith(false);
    render(<App />);
    await screen.findAllByRole('tab');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  } finally {
    fetchMock.mockImplementation(original!);
  }
});

test('Back and Forward step through panel changes', async () => {
  window.history.replaceState(null, '', '/');
  render(<App />);
  const selected = () => {
    const el = document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]');
    return el ? earLabel(el) : null;
  };
  await screen.findAllByRole('tab');
  // Let the first sync pass: it only tidies the URL and adds no entry.
  await act(() => new Promise(r => setTimeout(r, 600)));
  const start = window.history.length;

  fireEvent.click(screen.getByRole('tab', { name: 'Visualization' }));
  await waitFor(() => expect(window.location.search).toContain('panel=visualizer'), { timeout: 2000 });
  fireEvent.click(screen.getByRole('tab', { name: 'Last Seen Values' }));
  await waitFor(() => expect(window.location.search).toContain('panel=last-seen-values'), { timeout: 2000 });
  expect(window.history.length).toBe(start + 2);

  act(() => window.history.back());
  await waitFor(() => expect(selected()).toBe('Visualization'));
  act(() => window.history.back());
  await waitFor(() => expect(selected()).toBe('Telegram List'));
  expect(window.location.search).toBe('');

  act(() => window.history.forward());
  await waitFor(() => expect(selected()).toBe('Visualization'));
  // Navigating must not have pushed anything itself.
  expect(window.history.length).toBe(start + 2);
});

test('ears: add, rename, retarget and delete an additional list', async () => {
  window.history.replaceState(null, '', '/');
  render(<App />);
  await screen.findAllByRole('tab');
  expect(earLabels()).toEqual(['Telegram List', 'Visualization', 'Last Seen Values']);

  // Protected: no trash on non-deletable ears.
  fireEvent.click(screen.getByRole('tab', { name: 'Last Seen Values' }));
  expect(screen.queryByRole('button', { name: 'Delete Last Seen Values' })).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Add view' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'New Telegram List' }));
  await waitFor(() => expect(earLabels()).toHaveLength(4));
  const added = earLabels()[3]!;
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe(added);

  // New ear opens with the name field focused.
  const input = await screen.findByRole('textbox', { name: `Rename ${added}` });
  expect(input).toHaveFocus();
  fireEvent.change(input, { target: { value: 'Heating' } });
  expect(input.style.width).toBe('8ch');
  fireEvent.keyDown(input, { key: 'Enter' });
  await waitFor(() => expect(earLabels()[3]).toBe('Heating'));

  // New ear becomes the active target automatically.
  expect(screen.getByRole('button', { name: 'Set Heating as target' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Set Last Seen Values as target' })).toHaveAttribute('aria-pressed', 'false');

  // Target icon: plain click on a non-target retargets without selecting.
  fireEvent.click(screen.getByRole('tab', { name: 'Last Seen Values' }));
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Last Seen Values');
  fireEvent.click(screen.getByRole('button', { name: 'Set Last Seen Values as target' }));
  expect(screen.getByRole('button', { name: 'Set Last Seen Values as target' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Set Heating as target' })).toHaveAttribute('aria-pressed', 'false');
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Last Seen Values');

  // Retarget to Heating without selecting it.
  fireEvent.click(screen.getByRole('button', { name: 'Set Heating as target' }));
  expect(screen.getByRole('button', { name: 'Set Heating as target' })).toHaveAttribute('aria-pressed', 'true');
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Last Seen Values');
  // Plain click on the already-active target selects that ear.
  fireEvent.click(screen.getByRole('button', { name: 'Set Heating as target' }));
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Heating');
  expect(screen.getByRole('button', { name: 'Set Heating as target' })).toHaveAttribute('aria-pressed', 'true');

  // Alt-click selects without retargeting.
  fireEvent.click(screen.getByRole('button', { name: 'Set Last Seen Values as target' }));
  expect(screen.getByRole('button', { name: 'Set Last Seen Values as target' })).toHaveAttribute('aria-pressed', 'true');
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Heating');
  fireEvent.click(screen.getByRole('button', { name: 'Set Heating as target' }), { altKey: true });
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Heating');
  expect(screen.getByRole('button', { name: 'Set Last Seen Values as target' })).toHaveAttribute('aria-pressed', 'true');

  // Destructive: plain click flashes; Alt deletes and falls back left to Last Seen Values.
  const del = screen.getByRole('button', { name: 'Delete Heating' });
  fireEvent.click(del);
  expect(earLabels()).toContain('Heating');
  fireEvent.click(del, { altKey: true });
  await waitFor(() => expect(earLabels()).toEqual(['Telegram List', 'Visualization', 'Last Seen Values']));
  expect(earLabel(document.querySelector('[data-tt-panel-tabs] [role="tab"][aria-selected="true"]')!)).toBe('Last Seen Values');
  expect(screen.getByRole('button', { name: 'Set Last Seen Values as target' })).toHaveAttribute('aria-pressed', 'true');
});

test('toggling the filter pane updates the URL without a history entry', async () => {
  window.history.replaceState(null, '', '/');
  render(<App />);
  const toggle = await screen.findByRole('button', { name: 'Toggle filter panel' });
  await act(() => new Promise(r => setTimeout(r, 600)));
  const start = window.history.length;

  fireEvent.click(toggle);
  await waitFor(() => expect(window.location.search).toContain('fp=0'), { timeout: 2000 });
  expect(window.history.length).toBe(start);
});

test('focus pane opens and closes from the always-visible header chevron', async () => {
  render(<App />);
  const toggle = await screen.findByRole('button', { name: 'Toggle focus panel' });
  expect(screen.queryByRole('button', { name: 'Targets' })).not.toBeInTheDocument();

  fireEvent.click(toggle);
  expect(await screen.findByRole('button', { name: 'Targets' })).toBeInTheDocument();
  // Overlay chevron stays; same control closes the pane.
  fireEvent.click(screen.getByRole('button', { name: 'Toggle focus panel' }));
  await waitFor(() => {
    expect(screen.queryByRole('button', { name: 'Targets' })).not.toBeInTheDocument();
  });
  expect(screen.getByRole('button', { name: 'Toggle focus panel' })).toBeInTheDocument();
});

test('send dock opens above the monitor header and is not another panel tab', async () => {
  const fetchMock = vi.mocked(fetch);
  const original = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(((url: string) =>
    Promise.resolve({
      json: () => Promise.resolve(
        String(url).includes('/api/server/config')
          ? { mode: 'server', status: { connected: true, write_enabled: true } }
          : String(url).includes('/api/database/info')
            ? {
              backend: 'sqlite',
              telegram_count: 0,
              oldest_timestamp: null,
              newest_timestamp: null,
              size_bytes: 0,
              retention_days: null,
              supports_size_stats: false,
              supports_optimize: false,
              read_only: false,
            }
            : {},
      ),
    })) as unknown as typeof fetch);
  onTestFinished(() => {
    if (original) fetchMock.mockImplementation(original);
  });

  render(<App />);
  const dockBtn = await screen.findByRole('button', { name: 'Send / read telegrams' });
  expect(dockBtn.className).toContain('tt-send-dock');
  expect(dockBtn).toHaveAttribute('aria-expanded', 'false');
  const listTab = screen.getByRole('tab', { name: 'Telegram List' });
  expect(dockBtn.compareDocumentPosition(listTab) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'Send / read telegrams' })).toBeInTheDocument();
  const dock = document.querySelector('[data-send-dock]');
  const header = document.querySelector('[data-tt-header]');
  expect(dock).toHaveAttribute('aria-hidden', 'true');
  expect(dock!.compareDocumentPosition(header!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(dock!.contains(screen.getByText('Write to bus', { hidden: true }))).toBe(true);

  fireEvent.click(dockBtn);
  expect(dockBtn).toHaveAttribute('aria-expanded', 'true');
  expect(dock).toHaveAttribute('aria-hidden', 'false');
  expect(await screen.findByText('Write to bus')).toBeInTheDocument();
  expect(dock!.contains(screen.getByText('Write to bus'))).toBe(true);
});

test('send panel rows survive switching between Send tab and monitor dock', async () => {
  const fetchMock = vi.mocked(fetch);
  const original = fetchMock.getMockImplementation();
  fetchMock.mockImplementation(((url: string) =>
    Promise.resolve({
      json: () => Promise.resolve(
        String(url).includes('/api/server/config')
          ? { mode: 'server', status: { connected: true, write_enabled: true } }
          : String(url).includes('/api/database/info')
            ? {
              backend: 'sqlite',
              telegram_count: 0,
              oldest_timestamp: null,
              newest_timestamp: null,
              size_bytes: 0,
              retention_days: null,
              supports_size_stats: false,
              supports_optimize: false,
              read_only: false,
            }
            : {},
      ),
    })) as unknown as typeof fetch);
  onTestFinished(() => {
    if (original) fetchMock.mockImplementation(original);
    localStorage.removeItem('spectrumknx-write-panel-rows');
  });

  render(<App />);
  const sendTab = await screen.findByRole('tab', { name: 'Send / read telegrams' });
  fireEvent.click(sendTab);
  expect(await screen.findByText('Write to bus')).toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  fireEvent.click(screen.getByRole('button', { name: 'Add row at top' }));
  fireEvent.change(screen.getAllByPlaceholderText('GA')[0], { target: { value: '4/5/6' } });
  expect(screen.getAllByPlaceholderText('GA')).toHaveLength(2);
  expect(screen.getAllByPlaceholderText('GA')[0]).toHaveValue('4/5/6');
  expect(screen.getAllByPlaceholderText('GA')[1]).toHaveValue('1/2/3');

  fireEvent.click(screen.getByRole('tab', { name: 'Monitor' }));
  const dockBtn = await screen.findByRole('button', { name: 'Send / read telegrams' });
  fireEvent.click(dockBtn);
  expect(await screen.findByText('Write to bus')).toBeInTheDocument();
  expect(screen.getAllByPlaceholderText('GA')).toHaveLength(2);
  expect(screen.getAllByPlaceholderText('GA')[0]).toHaveValue('4/5/6');
  expect(screen.getAllByPlaceholderText('GA')[1]).toHaveValue('1/2/3');

  fireEvent.click(sendTab);
  expect(await screen.findByText('Write to bus')).toBeInTheDocument();
  expect(screen.getAllByPlaceholderText('GA')).toHaveLength(2);
  expect(screen.getAllByPlaceholderText('GA')[0]).toHaveValue('4/5/6');
  expect(screen.getAllByPlaceholderText('GA')[1]).toHaveValue('1/2/3');
});

test('opening a shared view link leaves the stored plot and master switch alone', async () => {
  const before = localStorage.getItem(UI_STORAGE_KEY);
  saveUiState({
    ...DEFAULT_UI_STATE,
    filtersEnabled: false,
    focusVisualizedGas: ['1/1/1'],
    monitorCatalog: patchVisuView(DEFAULT_UI_STATE.monitorCatalog, FIXED_VISU_ID, v => ({ ...v, plot: ['1/1/1'] })),
  });
  window.history.replaceState(null, '', '/?view=viz&rel=1h&plot=2/2/2&tgt=2/2/2');
  onTestFinished(() => {
    window.history.replaceState(null, '', '/');
    if (before === null) localStorage.removeItem(UI_STORAGE_KEY);
    else localStorage.setItem(UI_STORAGE_KEY, before);
  });
  render(<App />);
  // Past the 500 ms debounce of the UI-state save.
  await act(() => new Promise<void>(r => setTimeout(r, 800)));
  const stored = loadUiState();
  // Catalog is SoT (A2); shared-link plot must not overwrite the stored visu.
  expect(findView(stored!.monitorCatalog, FIXED_VISU_ID)?.visu?.plot).toEqual(['1/1/1']);
  expect(stored?.filtersEnabled).toBe(false);
});
