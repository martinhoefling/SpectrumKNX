import { act, render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { RESPONSE_BTN_BORDER } from '../utils/buttonStyles';
import { SendGaCtrlProvider, SendToGaHost, SendToGaPopover } from './SendToGaPopover';
import { formatDatetimeDisplayLabel } from './TelegramWhenJump';
import { createTelegramFeed, TelegramFeedContext } from '../hooks/telegramFeed';

function mockFetch(routes: Record<string, unknown>) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [path, body] of Object.entries(routes)) {
      if (url.includes(path)) return { ok: true, json: async () => body } as Response;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

function gridAreasOf(el: HTMLElement): string {
  let node: HTMLElement | null = el;
  while (node && node.style.display !== 'grid') node = node.parentElement;
  return (node?.style.gridTemplateAreas ?? '').replace(/\s+/g, ' ');
}

beforeEach(() => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('opens on click, shows the last value and sends a DPT-1 boolean', async () => {
  const fetchMock = mockFetch({
    '/api/telegrams': { telegrams: [{ value_formatted: 'Off', unit: null, timestamp: '2026-07-17T09:00:00Z' }] },
    '/api/knx/send': { status: 'sent' },
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<SendToGaPopover address="16/0/1" name="SRV_Alive" dptMain={1} dptSub={11} />);

  // Popover is closed initially.
  expect(screen.queryByText(/last value/)).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));

  // Last value loads. DPT 1.011 (state) maps Off → inactive.
  await waitFor(() => expect(screen.getByText('inactive')).toBeInTheDocument());

  // Verify that the timestamp is also formatted and displayed (ISO literal parts, not local TZ).
  expect(screen.getByLabelText(formatDatetimeDisplayLabel('2026-07-17T09:00:00Z'))).toBeInTheDocument();
  // Without onGotoTelegram there is no jump button.
  expect(screen.queryByRole('button', { name: 'Go to telegram' })).not.toBeInTheDocument();

  expect(screen.queryByPlaceholderText(/Value/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Datapoint type')).toHaveValue('1.011');
  expect(screen.queryByText(/^DPT\s/)).not.toBeInTheDocument();

  // Last-value BusValueText is also a button named "inactive"; pick the Write controls.
  const inWrite = (el: HTMLElement) => el.parentElement?.style.gridArea === 'write';
  const inactive = screen.getAllByRole('button', { name: /^inactive$/i }).find(inWrite)!;
  const active = screen.getAllByRole('button', { name: /^active$/i }).find(inWrite)!;
  const read = screen.getByRole('button', { name: /^Read$/i });
  expect(inactive.compareDocumentPosition(active) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  // No value field: delay/every sit to the right of DPT; Read is on the write row.
  const send = inactive.parentElement as HTMLElement;
  expect(send.style.gridArea).toBe('write');
  expect(send.style.display).toBe('flex');
  expect(send.style.flexWrap).toBe('wrap');
  expect(send.style.width).toBe('max-content');
  expect(inactive.style.width).not.toBe('100%');
  expect((read.parentElement as HTMLElement).style.gridArea).toBe('read');
  expect((read.parentElement as HTMLElement).style.justifySelf).toBe('end');
  expect(send.style.justifySelf).toBe('start');
  const dpt = screen.getByLabelText('Datapoint type');
  const delay = screen.getByPlaceholderText('delay');
  const every = screen.getByPlaceholderText('every');
  expect(document.querySelectorAll('[data-duration-field]')).toHaveLength(2);
  const schedule = delay.closest('[data-duration-field]')!.parentElement!.parentElement as HTMLElement;
  expect(schedule).toBe(every.closest('[data-duration-field]')!.parentElement!.parentElement);
  expect(schedule.style.display).toBe('flex');
  expect(dpt.compareDocumentPosition(delay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(delay.compareDocumentPosition(every) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(every.compareDocumentPosition(send) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const areas = gridAreasOf(delay);
  expect(areas).toContain('"dpt sched"');
  expect(areas).toContain('"write read"');
  expect(send.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  fireEvent.click(active);

  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([u]) => String(u).includes('/api/knx/send'));
    expect(call).toBeTruthy();
    const body = JSON.parse((call![1] as RequestInit).body as string);
    expect(body).toMatchObject({ address: '16/0/1', payload: true, dpt: '1.011' });
  });
  await waitFor(() => {
    const status = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(status?.querySelector('.lucide-send')).toBeNull();
    expect(status?.getAttribute('aria-label') ?? '').toMatch(/written .+ to 16\/0\/1/i);
  });
});

test('jump button calls onGotoTelegram with the last telegram', async () => {
  const onGotoTelegram = vi.fn();
  const fetchMock = mockFetch({
    '/api/telegrams': {
      telegrams: [{
        value_formatted: 'Off',
        unit: null,
        timestamp: '2026-07-17T09:00:00Z',
        simplified_type: 'Write',
        telegram_type: 'GroupValueWrite',
        source_address: '1.1.1',
        target_address: '16/0/1',
      }],
    },
  });
  vi.stubGlobal('fetch', fetchMock);

  render(
    <SendToGaPopover
      address="16/0/1"
      name="SRV_Alive"
      dptMain={1}
      dptSub={11}
      onGotoTelegram={onGotoTelegram}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText('WRITE')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('button', { name: 'Go to telegram' }));
  expect(onGotoTelegram).toHaveBeenCalledWith(expect.objectContaining({
    timestamp: '2026-07-17T09:00:00Z',
    simplified_type: 'Write',
    target_address: '16/0/1',
  }));
  // Jump must not close the popover.
  expect(screen.getByText('16/0/1')).toBeInTheDocument();
  expect(screen.getByText(/last value/)).toBeInTheDocument();
});

test('open trigger stays accent-colored while the popover is open', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  render(<SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />);
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  expect(trigger).not.toHaveAttribute('data-send-popover-open');

  fireEvent.click(trigger);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  expect(trigger).toHaveAttribute('data-send-popover-open');
  expect(trigger.style.color).toBe('var(--accent-primary)');
});

test('restore-list jump returns scrollTop from when the popover opened', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table>
      <div data-telegram-scroll style={{ height: 80, overflow: 'auto' }}>
        <div style={{ height: 400 }} />
        <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
      </div>
    </div>,
  );
  const scrollEl = container.querySelector('[data-telegram-scroll]') as HTMLElement;
  scrollEl.scrollTop = 120;

  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  // Hidden while still at the open snapshot.
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();

  scrollEl.scrollTop = 40;
  fireEvent.scroll(scrollEl);
  const restoreBtn = screen.getByRole('button', { name: 'Restore list position' });
  expect(restoreBtn.querySelector('.lucide-chevron-left')).not.toBeNull();

  fireEvent.click(restoreBtn);
  expect(scrollEl.scrollTop).toBe(120);
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
});

test('dragging the popover shows restore and puts the card back on the row', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table>
      <div data-telegram-scroll style={{ height: 80, overflow: 'auto' }}>
        <div style={{ height: 400 }} />
        <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
      </div>
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  table.getBoundingClientRect = () => ({
    x: 0, y: 0, top: 0, left: 0, right: 800, bottom: 600, width: 800, height: 600,
    toJSON() { return this; },
  });
  const scrollEl = container.querySelector('[data-telegram-scroll]') as HTMLElement;
  scrollEl.scrollTop = 40;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 140, top: 140, left: 120, right: 144, bottom: 164, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const handle = await screen.findByTitle('Drag to move');
  const card = handle.parentElement as HTMLElement;
  const opened = { top: card.style.top, left: card.style.left };
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();

  fireEvent.pointerDown(handle, { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  fireEvent.pointerMove(handle, { button: 0, pointerId: 1, clientX: 48, clientY: 36 });
  fireEvent.pointerUp(handle, { button: 0, pointerId: 1, clientX: 48, clientY: 36 });
  expect(card.style.left).not.toBe(opened.left);

  expect(await screen.findByRole('button', { name: 'Restore list position' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Restore list position' }));
  await waitFor(() => {
    expect(card.style.top).toBe(opened.top);
    expect(card.style.left).toBe(opened.left);
  });
  expect(scrollEl.scrollTop).toBe(40);
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();
});

test('hosted restore-list jump uses capture/restore callbacks', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  const snap = { scrollTop: 90, key: 'k1', offset: 12 };
  const captureListScroll = vi.fn(() => snap);
  const restoreListScroll = vi.fn();

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 0, left: 0, width: 600, height: 400 }}>
      <div data-telegram-scroll style={{ height: 80, overflow: 'auto' }}>
        <div style={{ height: 400 }} />
      </div>
      <SendToGaHost captureListScroll={captureListScroll} restoreListScroll={restoreListScroll}>
        <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
      </SendToGaHost>
    </div>,
  );
  const scrollEl = container.querySelector('[data-telegram-scroll]') as HTMLElement;
  scrollEl.scrollTop = snap.scrollTop;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 140, top: 140, left: 120, right: 144, bottom: 164, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  expect(captureListScroll).toHaveBeenCalled();
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();

  scrollEl.scrollTop = 40;
  fireEvent.scroll(scrollEl);
  const restoreBtn = screen.getByRole('button', { name: 'Restore list position' });
  expect(restoreBtn.querySelector('.lucide-chevron-left')).not.toBeNull();
  fireEvent.click(restoreBtn);
  expect(restoreListScroll).toHaveBeenCalledWith(snap);
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
});

test('restore-list button stays hidden while list scroll matches the open snapshot', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table>
      <div data-telegram-scroll style={{ height: 80, overflow: 'auto' }}>
        <div style={{ height: 400 }} />
        <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
      </div>
    </div>,
  );
  const scrollEl = container.querySelector('[data-telegram-scroll]') as HTMLElement;
  scrollEl.scrollTop = 80;

  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  fireEvent.scroll(scrollEl);
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();

  scrollEl.scrollTop = 81;
  fireEvent.scroll(scrollEl);
  expect(screen.getByRole('button', { name: 'Restore list position' })).toBeInTheDocument();

  scrollEl.scrollTop = 80;
  fireEvent.scroll(scrollEl);
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();
});

test('hosted popover stays open after the row trigger unmounts', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  function Harness({ showTrigger }: { showTrigger: boolean }) {
    return (
      <div data-telegram-table style={{ position: 'fixed', top: 0, left: 0, width: 600, height: 400 }}>
        <SendToGaHost>
          {showTrigger ? <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} /> : null}
        </SendToGaHost>
      </div>
    );
  }

  const { rerender } = render(<Harness showTrigger />);
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 140, top: 140, left: 120, right: 144, bottom: 164, width: 24, height: 24,
    toJSON() { return this; },
  });
  fireEvent.click(trigger);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());

  rerender(<Harness showTrigger={false} />);
  expect(screen.queryByRole('button', { name: /Send to this GA/ })).not.toBeInTheDocument();
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
});

test('restore-list jump is absent outside the telegram table', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  render(<SendToGaPopover address="1/1/1" name="Kitchen" dptMain={1} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  expect(screen.getByText('Kitchen')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Restore list position' })).not.toBeInTheDocument();
});

test('triggers a GroupValueRead from the Read button', async () => {
  const fetchMock = mockFetch({
    '/api/telegrams': { telegrams: [] },
    '/api/knx/read': { status: 'ok' },
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));

  // Non-DPT-1 shows the free value field; no last-value row without a telegram.
  await waitFor(() => expect(screen.getByPlaceholderText(/Value/)).toBeInTheDocument());
  expect(screen.queryByText(/last value/)).not.toBeInTheDocument();
  expect(screen.getByLabelText('Datapoint type')).toHaveValue('9.004');
  const write = screen.getByRole('button', { name: /Write/ });
  const read = screen.getByRole('button', { name: /Read/ });
  expect(write.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect((write.parentElement as HTMLElement).style.gridArea).toBe('write');
  // Delay/every to the right of DPT, value on the next row, Read at the row's right edge.
  expect((read.parentElement as HTMLElement).style.gridArea).toBe('read');
  expect((read.parentElement as HTMLElement).style.justifySelf).toBe('end');
  expect((write.parentElement as HTMLElement).style.justifySelf).toBe('start');
  const value = screen.getByPlaceholderText(/Value/);
  const delay = screen.getByPlaceholderText('delay');
  const every = screen.getByPlaceholderText('every');
  const dpt = screen.getByLabelText('Datapoint type');
  expect(dpt.compareDocumentPosition(delay) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(every.compareDocumentPosition(value) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const areas = gridAreasOf(delay);
  expect(areas).toContain('"dpt sched"');
  expect(areas).toContain('"value value"');
  expect(areas).toContain('"write read"');
  expect(delay.closest('[data-duration-field]')!.parentElement!.parentElement)
    .toBe(every.closest('[data-duration-field]')!.parentElement!.parentElement);
  expect(value.compareDocumentPosition(write) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(write.compareDocumentPosition(read) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  fireEvent.click(read);

  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([u]) => String(u).includes('/api/knx/read'));
    expect(call).toBeTruthy();
    expect(JSON.parse((call![1] as RequestInit).body as string)).toMatchObject({ address: '1/1/97' });
  });
  // Status shows the read request. No radio and no Cancel — Clear dismisses it.
  await waitFor(() => {
    const status = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(status?.querySelector('.lucide-radio')).toBeNull();
    expect(status?.getAttribute('aria-label') ?? '').toMatch(/read request sent/i);
  });
  expect(screen.queryByRole('button', { name: /^Cancel$/ })).not.toBeInTheDocument();
  const readIcon = read.querySelector('.lucide-radio');
  expect(readIcon).not.toBeNull();
  expect((readIcon as HTMLElement).style.color).toBe('var(--accent-primary)');
  expect(screen.getByLabelText('Datapoint type')).toBeInTheDocument();
  expect(read).toHaveClass('wtb-read-btn');
  await waitFor(() => expect(screen.getByRole('button', { name: /^Read$/ })).toHaveFocus());
});

test('ctrl-click Read switches to Response mode so Write sends a response', async () => {
  const fetchMock = mockFetch({
    '/api/telegrams': { telegrams: [] },
    '/api/knx/send': { status: 'sent' },
    '/api/knx/read': { status: 'sent' },
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const value = await screen.findByPlaceholderText(/Value/);
  fireEvent.change(value, { target: { value: '50' } });

  fireEvent.click(screen.getByRole('button', { name: /^Read$/ }), { ctrlKey: true });
  const responseBtn = screen.getByRole('button', { name: /^Response$/ }) as HTMLButtonElement;
  expect(responseBtn.style.border).toBe(`1px solid ${RESPONSE_BTN_BORDER}`);
  const sentToBus = (url: string) =>
    (url.includes('/api/knx/send') && !url.includes('scheduled')) || url.includes('/api/knx/read');
  expect(fetchMock.mock.calls.some(([u]) => sentToBus(String(u)))).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: /^Response$/ }));
  expect(fetchMock.mock.calls.some(([u]) => sentToBus(String(u)))).toBe(false);

  fireEvent.click(screen.getByRole('button', { name: /Write/ }));
  await waitFor(() => {
    const call = fetchMock.mock.calls.find(([u]) => String(u).includes('/api/knx/send') && !String(u).includes('scheduled'));
    expect(JSON.parse((call![1] as RequestInit).body as string)).toMatchObject({
      address: '1/1/97',
      payload: 50,
      response: true,
    });
  });
  expect(fetchMock.mock.calls.some(([u]) => String(u).includes('/api/knx/read'))).toBe(false);
});

test('read wait ends only on Response; Write is ignored; close clears wait', async () => {
  const fetchMock = mockFetch({
    '/api/telegrams': {
      telegrams: [{
        value_formatted: '21.5', unit: '°C', timestamp: '2026-07-17T09:00:00Z',
        simplified_type: 'Write', target_address: '1/1/97',
      }],
    },
    '/api/knx/read': { status: 'ok' },
  });
  vi.stubGlobal('fetch', fetchMock);

  const { rerender } = render(
    <SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} latestTelegram={null} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText(/last value/)).toBeInTheDocument());
  expect(screen.getByText('21.5')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: /^Read$/ }));
  await waitFor(() => {
    const status = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(status?.getAttribute('aria-label') ?? '').toMatch(/read request sent/i);
  });
  expect(screen.getByText('21.5')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^Cancel$/ })).not.toBeInTheDocument();
  // Wait must not lock write controls (Write itself still needs a value).
  expect(screen.getByLabelText('Datapoint type')).not.toBeDisabled();
  expect(screen.getByLabelText('Value')).not.toBeDisabled();
  expect(screen.getByRole('button', { name: /^Read$/ })).not.toBeDisabled();
  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '10' } });
  expect(screen.getByRole('button', { name: /Write/ })).not.toBeDisabled();

  const writeTg = {
    timestamp: '2026-07-17T09:05:01Z',
    telegram_type: 'GroupValueWrite',
    simplified_type: 'Write',
    target_address: '1/1/97',
    value_formatted: '99',
  };
  rerender(
    <SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} latestTelegram={writeTg as never} />,
  );
  // Write updates last value/timestamp but must not end the wait.
  expect(
    (document.querySelector('[data-status-field]') as HTMLElement).getAttribute('aria-label') ?? '',
  ).toMatch(/read request sent/i);
  expect(screen.getByText('99')).toBeInTheDocument();
  expect(screen.queryByText('21.5')).not.toBeInTheDocument();
  expect(screen.getByLabelText(formatDatetimeDisplayLabel('2026-07-17T09:05:01Z'))).toBeInTheDocument();

  const response = {
    timestamp: '2026-07-17T09:05:02Z',
    telegram_type: 'GroupValueResponse',
    simplified_type: 'Response',
    target_address: '1/1/97',
    value_formatted: '22.3',
    unit: '°C',
  };
  rerender(
    <SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} latestTelegram={response as never} />,
  );
  await waitFor(() => {
    const status = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(status?.querySelector('.lucide-radio')).toBeNull();
    expect(status?.getAttribute('aria-label') ?? '').toMatch(/Response on /i);
    expect(status?.getAttribute('aria-label') ?? '').not.toMatch(/read request sent/i);
  });
  expect(screen.getByText('22.3')).toBeInTheDocument();
  expect(screen.getAllByText('RESPONSE').length).toBeGreaterThanOrEqual(1);

  // Close clears wait: reopen must not show leftover read-wait status.
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  expect(screen.queryByText(/last value/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText(/last value/)).toBeInTheDocument());
  expect(
    (document.querySelector('[data-status-field]') as HTMLElement | null)?.getAttribute('aria-label') ?? '',
  ).not.toMatch(/read request sent/i);

  // Escape during wait also clears.
  fireEvent.click(screen.getByRole('button', { name: /^Read$/ }));
  await waitFor(() => {
    expect(
      (document.querySelector('[data-status-field]') as HTMLElement).getAttribute('aria-label') ?? '',
    ).toMatch(/read request sent/i);
  });
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText(/last value/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText(/last value/)).toBeInTheDocument());
  expect(
    (document.querySelector('[data-status-field]') as HTMLElement | null)?.getAttribute('aria-label') ?? '',
  ).not.toMatch(/read request sent/i);
});

test('DPT suggestions include project catalog subtypes for the GA main', async () => {
  render(
    <SendToGaPopover
      address="14/5/1"
      name="Temp"
      dptMain={9}
      dptSub={1}
      dptCatalog={[
        { main: 9, sub: 1, label: '9.001 - Temperature' },
        { main: 9, sub: 5, label: '9.005 - Wind speed' },
        { main: 9, sub: 20, label: '9.020 - Humidity' },
        { main: 5, sub: 1, label: '5.001 - Percent' },
      ]}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByLabelText('Datapoint type')).toHaveValue('9.001'));

  fireEvent.click(screen.getByRole('button', { name: 'Toggle datapoint type list' }));
  const list = await screen.findByRole('listbox', { name: 'Datapoint types' });
  const options = [...list.querySelectorAll('[role="option"]')].map(o => o.textContent ?? '');
  expect(options.some(t => /^9(?!\.\d)/.test(t.trim()))).toBe(true);
  expect(options.some(t => t.includes('9.001'))).toBe(true);
  expect(options.some(t => t.includes('9.004'))).toBe(true); // COMMON
  expect(options.some(t => t.includes('9.005'))).toBe(true);
  expect(options.some(t => t.includes('9.020'))).toBe(true);
  expect(options.some(t => t.includes('5.001'))).toBe(false); // other main filtered out
  // Open jumps to the current draft value.
  expect(screen.getByRole('option', { name: /9\.001/ })).toHaveAttribute('aria-selected', 'true');
});

test('Escape closes the DPT Werthilfe before dismissing the popover', async () => {
  render(<SendToGaPopover address="14/5/1" name="Temp" dptMain={9} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const dpt = await screen.findByLabelText('Datapoint type');
  await waitFor(() => expect(dpt).toHaveValue('9.001'));

  fireEvent.focus(dpt);
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  expect(screen.getByText('14/5/1')).toBeInTheDocument();

  fireEvent.keyDown(dpt, { key: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
  expect(screen.getByText('14/5/1')).toBeInTheDocument();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText('14/5/1')).not.toBeInTheDocument();
});

test('Escape closes the value Werthilfe before dismissing the popover', async () => {
  localStorage.setItem('recent_val_ga_14/5/1', JSON.stringify(['21.5', '22']));
  render(<SendToGaPopover address="14/5/1" name="Temp" dptMain={9} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const value = await screen.findByPlaceholderText(/Value/);
  fireEvent.focus(value);
  expect(await screen.findByRole('listbox', { name: 'Recent values' })).toBeInTheDocument();
  expect(screen.getByText('14/5/1')).toBeInTheDocument();

  fireEvent.keyDown(value, { key: 'Escape' });
  expect(screen.queryByRole('listbox', { name: 'Recent values' })).not.toBeInTheDocument();
  expect(screen.getByText('14/5/1')).toBeInTheDocument();

  fireEvent.keyDown(window, { key: 'Escape' });
  expect(screen.queryByText('14/5/1')).not.toBeInTheDocument();
});

test('still opens when the trigger sits near the table edge', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div
      data-telegram-table
      style={{ position: 'fixed', top: 100, left: 100, width: 320, height: 240 }}
    >
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );

  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 420, bottom: 340, width: 320, height: 240,
    toJSON() { return this; },
  });
  trigger.getBoundingClientRect = () => ({
    // Near the bottom-right corner — must still open (no auto-dismiss).
    x: 360, y: 300, top: 300, left: 360, right: 384, bottom: 324, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
});

test('nudges the card away from the jump-to-live pill', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 100, left: 100, width: 520, height: 300 }}>
      <button
        data-jump-to-live-pill=""
        type="button"
        style={{ position: 'fixed', top: 160, left: 200, width: 160, height: 32 }}
      >
        newer telegrams
      </button>
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const pill = container.querySelector('[data-jump-to-live-pill]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 620, bottom: 400, width: 520, height: 300,
    toJSON() { return this; },
  });
  pill.getBoundingClientRect = () => ({
    x: 200, y: 160, top: 160, left: 200, right: 360, bottom: 192, width: 160, height: 32,
    toJSON() { return this; },
  });
  // Trigger top-aligned with the pill — naive placement would cover it.
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 160, top: 160, left: 120, right: 144, bottom: 184, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const card = await waitFor(() => {
    const el = screen.getByText('1/1/1').parentElement?.parentElement as HTMLElement | null;
    expect(el?.style.position).toBe('fixed');
    return el!;
  });
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 280 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 160 });
  fireEvent.resize(window);

  await waitFor(() => {
    const top = Number.parseFloat(card.style.top);
    const left = Number.parseFloat(card.style.left);
    const overlaps =
      !(left + 280 <= 200 || left >= 360 || top + 160 <= 160 || top >= 192);
    expect(overlaps).toBe(false);
  });
});

test('opens right-below the send button when space allows', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 100, left: 100, width: 520, height: 300 }}>
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 620, bottom: 400, width: 520, height: 300,
    toJSON() { return this; },
  });
  trigger.getBoundingClientRect = () => ({
    x: 140, y: 180, top: 180, left: 140, right: 164, bottom: 204, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const card = await waitFor(() => {
    const el = screen.getByText('1/1/1').parentElement?.parentElement as HTMLElement | null;
    expect(el?.style.position).toBe('fixed');
    return el!;
  });
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 280 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 160 });
  fireEvent.resize(window);

  await waitFor(() => {
    const left = Number.parseFloat(card.style.left);
    const top = Number.parseFloat(card.style.top);
    expect(left).toBe(170); // trigger.right + gap
    expect(top).toBe(210); // trigger.bottom + gap
  });
});

test('list scroll does not move the open popover when nothing overlaps', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 100, left: 100, width: 520, height: 300 }}>
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 620, bottom: 400, width: 520, height: 300,
    toJSON() { return this; },
  });
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 140, top: 140, left: 120, right: 144, bottom: 164, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const card = await waitFor(() => {
    const el = screen.getByText('1/1/1').parentElement?.parentElement as HTMLElement | null;
    expect(el?.style.position).toBe('fixed');
    return el!;
  });
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 280 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 160 });
  fireEvent.resize(window);
  await waitFor(() => expect(Number.parseFloat(card.style.left)).toBe(150));
  const top = card.style.top;
  const left = card.style.left;

  // Trigger moved with the list but stays clear of the card — freeze.
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 40, top: 40, left: 120, right: 144, bottom: 64, width: 24, height: 24,
    toJSON() { return this; },
  });
  fireEvent.scroll(window);
  fireEvent.scroll(table);

  expect(card.style.top).toBe(top);
  expect(card.style.left).toBe(left);
});

test('status-line growth nudges the card up inside the table boundary', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  let roCallback: ResizeObserverCallback | null = null;
  vi.stubGlobal('ResizeObserver', class {
    constructor(cb: ResizeObserverCallback) { roCallback = cb; }
    observe() {}
    unobserve() {}
    disconnect() {}
  });

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 100, left: 100, width: 520, height: 240 }}>
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 620, bottom: 340, width: 520, height: 240,
    toJSON() { return this; },
  });
  // Open near the bottom with room on the right; a taller card overflows bottom.
  trigger.getBoundingClientRect = () => ({
    x: 120, y: 250, top: 250, left: 120, right: 144, bottom: 274, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const card = await waitFor(() => {
    const el = screen.getByText('1/1/1').parentElement?.parentElement as HTMLElement | null;
    expect(el?.style.position).toBe('fixed');
    return el!;
  });
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 280 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 120 });
  fireEvent.resize(window);
  await waitFor(() => {
    expect(Number.parseFloat(card.style.left)).toBe(150); // right of trigger
  });
  const leftBefore = card.style.left;
  const topBefore = Number.parseFloat(card.style.top);

  // Status line grew the card past the table bottom; ResizeObserver → place('bounds').
  const grownHeight = 220;
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => grownHeight });
  expect(roCallback).toBeTruthy();
  roCallback!([], {} as ResizeObserver);

  await waitFor(() => {
    const top = Number.parseFloat(card.style.top);
    expect(top).toBeLessThan(topBefore);
    expect(top).toBeGreaterThanOrEqual(108); // bounds.top + pad
    expect(top + grownHeight).toBeLessThanOrEqual(332); // bounds.bottom - pad
    expect(card.style.left).toBe(leftBefore);
  });
});

test('value unit follows the selected DPT over the last telegram unit', async () => {
  const fetchMock = mockFetch({
    '/api/telegrams': {
      telegrams: [{ value_formatted: '21.5', unit: '°C', timestamp: '2026-07-17T09:00:00Z' }],
    },
  });
  vi.stubGlobal('fetch', fetchMock);

  render(<SendToGaPopover address="1/1/97" name="Helligkeit" dptMain={9} dptSub={4} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByLabelText('Datapoint type')).toHaveValue('9.004'));

  fireEvent.change(screen.getByLabelText('Value'), { target: { value: '100' } });
  const valueField = () => screen.getByLabelText('Value').closest('[data-value-field]') as HTMLElement;
  expect(valueField()).toHaveTextContent('lx');
  expect(valueField()).not.toHaveTextContent('°C');

  const dpt = screen.getByLabelText('Datapoint type');
  fireEvent.change(dpt, { target: { value: '9.001' } });
  fireEvent.blur(dpt);
  expect(dpt).toHaveValue('9.001');
  expect(valueField()).toHaveTextContent('°C');
  expect(valueField()).not.toHaveTextContent('lx');
});

test('hosted same-GA click on another row moves the popover instead of closing', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  const captureListScroll = vi.fn(() => ({ scrollTop: 10, key: 'a', offset: 2 }));

  const rect = (top: number) => () => ({
    x: 120, y: top, top, left: 120, right: 144, bottom: top + 24, width: 24, height: 24,
    toJSON() { return this; },
  });

  render(
    <div data-telegram-table style={{ position: 'fixed', top: 0, left: 0, width: 600, height: 400 }}>
      <SendToGaHost captureListScroll={captureListScroll}>
        <SendToGaPopover address="1/1/1" dptMain={9} dptSub={1} triggerId="row-a" />
        <SendToGaPopover address="1/1/1" dptMain={9} dptSub={1} triggerId="row-b" />
      </SendToGaHost>
    </div>,
  );
  const triggers = screen.getAllByRole('button', { name: /Send to this GA/ });
  triggers[0].getBoundingClientRect = rect(100);
  triggers[1].getBoundingClientRect = rect(200);

  fireEvent.click(triggers[0]);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  expect(triggers[0]).toHaveAttribute('data-send-popover-open');
  expect(triggers[1]).toHaveAttribute('data-send-popover-open');
  expect(captureListScroll).toHaveBeenCalledTimes(1);

  fireEvent.click(triggers[1]);
  await waitFor(() => expect(screen.getByText('1/1/1')).toBeInTheDocument());
  expect(screen.getByText('1/1/1')).toBeInTheDocument();
  expect(captureListScroll).toHaveBeenCalledTimes(2);
  expect(triggers[0]).toHaveAttribute('data-send-popover-open');
  expect(triggers[1]).toHaveAttribute('data-send-popover-open');

  fireEvent.click(triggers[1]);
  await waitFor(() => expect(screen.queryByText('1/1/1')).not.toBeInTheDocument());
});

test('opens the free value field focused when possible', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  render(<SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByLabelText('Value')).toBeInTheDocument());
  expect(screen.getByLabelText('Value')).toHaveFocus();
});

test('alt-click on hosted trigger calls onAltSend and does not open the popover', () => {
  const onAltSend = vi.fn();
  render(
    <SendToGaHost>
      <SendToGaPopover
        address="2/3/4"
        name="Lamp"
        dptMain={1}
        dptSub={1}
        triggerId="t1"
        onAltSend={onAltSend}
      />
    </SendToGaHost>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }), { altKey: true });
  expect(onAltSend).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('2/3/4')).not.toBeInTheDocument();
});

test('ctrl-click on hosted trigger calls onCtrlSend and does not open the popover', () => {
  const onCtrlSend = vi.fn();
  render(
    <SendToGaHost>
      <SendToGaPopover
        address="2/3/4"
        name="Lamp"
        dptMain={1}
        dptSub={1}
        triggerId="t1"
        onCtrlSend={onCtrlSend}
      />
    </SendToGaHost>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }), { ctrlKey: true });
  expect(onCtrlSend).toHaveBeenCalledWith({
    address: '2/3/4',
    name: 'Lamp',
    dptMain: 1,
    dptSub: 1,
  });
  expect(screen.queryByText('2/3/4')).not.toBeInTheDocument();
});

test('ctrl-click and cmd-click on a trigger without onCtrlSend use the shared send action', () => {
  const onCtrlSend = vi.fn();
  render(
    <SendGaCtrlProvider onCtrlSend={onCtrlSend}>
      <SendToGaPopover address="2/3/4" name="Lamp" dptMain={1} dptSub={1} />
    </SendGaCtrlProvider>,
  );
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  fireEvent.click(trigger, { ctrlKey: true });
  fireEvent.click(trigger, { metaKey: true });
  expect(onCtrlSend).toHaveBeenCalledTimes(2);
  expect(onCtrlSend).toHaveBeenCalledWith({
    address: '2/3/4',
    name: 'Lamp',
    dptMain: 1,
    dptSub: 1,
  });
  expect(screen.queryByText('2/3/4')).not.toBeInTheDocument();
});

test('an explicit onCtrlSend wins over the shared send action', () => {
  const own = vi.fn();
  const shared = vi.fn();
  render(
    <SendGaCtrlProvider onCtrlSend={shared}>
      <SendToGaPopover address="2/3/4" name="Lamp" dptMain={1} dptSub={1} onCtrlSend={own} />
    </SendGaCtrlProvider>,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }), { ctrlKey: true });
  expect(own).toHaveBeenCalledTimes(1);
  expect(shared).not.toHaveBeenCalled();
});

test('opening a DPT-1 popover focuses the leftmost write button, not on or Read', async () => {
  render(<SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByRole('button', { name: /^off$/i })).toHaveFocus());
  expect(screen.getByRole('button', { name: /^on$/i })).not.toHaveFocus();
  expect(screen.getByRole('button', { name: /^Read$/i })).not.toHaveFocus();
});

test('panelMatched keeps the send icon blue via data-send-panel-match', () => {
  render(
    <SendToGaHost>
      <SendToGaPopover address="2/3/4" triggerId="t1" panelMatched />
    </SendToGaHost>,
  );
  const btn = screen.getByRole('button', { name: /Send to this GA/ });
  expect(btn).toHaveAttribute('data-send-panel-match');
  expect(btn.style.color).toBe('var(--accent-primary)');
});

test('live Write updates last value and timestamp while open', async () => {
  vi.stubGlobal('fetch', mockFetch({
    '/api/telegrams': {
      telegrams: [{
        value_formatted: '21.5', unit: '°C', timestamp: '2026-07-17T09:00:00Z',
        simplified_type: 'Write', target_address: '1/1/97',
      }],
    },
  }));
  const { rerender } = render(
    <SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} latestTelegram={null} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(screen.getByText('21.5')).toBeInTheDocument());

  const writeTg = {
    timestamp: '2026-07-17T09:10:00Z',
    telegram_type: 'GroupValueWrite',
    simplified_type: 'Write',
    direction: 'Outgoing',
    target_address: '1/1/97',
    value_formatted: '18.0',
    unit: '°C',
  };
  rerender(
    <SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} latestTelegram={writeTg as never} />,
  );
  expect(screen.getByText('18.0')).toBeInTheDocument();
  expect(screen.getByText('18.0').closest('[data-bus-pulse]')).toHaveAttribute('data-bus-pulse', 'Outgoing');
  expect(screen.getByLabelText(formatDatetimeDisplayLabel('2026-07-17T09:10:00Z'))).toBeInTheDocument();
});

test('late loadLast does not overwrite a newer live last value', async () => {
  let resolveFetch: ((body: unknown) => void) | null = null;
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/telegrams')) {
      const body = await new Promise<unknown>(resolve => { resolveFetch = resolve; });
      return { ok: true, json: async () => body } as Response;
    }
    throw new Error(`Unexpected fetch: ${url}`);
  });
  vi.stubGlobal('fetch', fetchMock);

  const { rerender } = render(
    <SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} latestTelegram={null} />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  await waitFor(() => expect(resolveFetch).toBeTruthy());

  const writeTg = {
    timestamp: '2026-07-17T09:10:00Z',
    telegram_type: 'GroupValueWrite',
    simplified_type: 'Write',
    target_address: '1/1/97',
    value_formatted: '18.0',
    unit: '°C',
  };
  rerender(
    <SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} latestTelegram={writeTg as never} />,
  );
  expect(screen.getByText('18.0')).toBeInTheDocument();

  resolveFetch?.({
    telegrams: [{
      value_formatted: '21.5', unit: '°C', timestamp: '2026-07-17T09:00:00Z',
      simplified_type: 'Write', target_address: '1/1/97',
    }],
  });
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  expect(screen.getByText('18.0')).toBeInTheDocument();
  expect(screen.queryByText('21.5')).not.toBeInTheDocument();
});

test('jobActive marks the send icon in Outgoing color', () => {
  render(
    <SendToGaHost>
      <SendToGaPopover address="2/3/4" triggerId="t1" jobActive />
    </SendToGaHost>,
  );
  const btn = screen.getByRole('button', { name: /Send to this GA/ });
  expect(btn).toHaveAttribute('data-send-job-active');
  expect(btn.style.color).toBe('var(--tt-outgoing)');
});

test('delay and every match the send-panel duration field chrome', async () => {
  render(<SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));

  const delay = await waitFor(() => screen.getByPlaceholderText('delay'));
  const every = screen.getByPlaceholderText('every');
  expect(document.querySelectorAll('[data-duration-field]')).toHaveLength(2);
  expect(screen.queryByText('s')).not.toBeInTheDocument();
  expect(delay).toHaveStyle({ textAlign: 'right' });
  expect(every).toHaveStyle({ textAlign: 'right' });

  fireEvent.change(delay, { target: { value: '2' } });
  fireEvent.change(every, { target: { value: '5' } });
  const units = screen.getAllByText('s');
  expect(units).toHaveLength(2);
  expect(delay.nextElementSibling).toContainElement(units[0]);
  expect(every.nextElementSibling).toContainElement(units[1]);
});

test('active GA job shows panel-like status below the controls with Cancel', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  const onCancelLinked = vi.fn();
  const jobStatus = {
    rowId: 'row-job-1',
    job: {
      id: 'job-1',
      state: 'waiting' as const,
      address: '2/3/4',
      next_send_at: new Date(Date.now() + 15_000).toISOString(),
      delay_seconds: 15,
    },
    feedback: null,
    busy: false,
    address: '2/3/4',
    name: 'Lamp',
    value: '1',
    dpt: '1.001',
  };

  render(
    <SendToGaHost
      gaJobStatuses={{ '2/3/4': jobStatus }}
      onCancelLinked={onCancelLinked}
    >
      <SendToGaPopover address="2/3/4" triggerId="t1" dptMain={9} dptSub={1} />
    </SendToGaHost>,
  );

  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const status = await waitFor(() => {
    const el = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(el).toBeTruthy();
    return el!;
  });
  expect(status.querySelector('.lucide-timer')).not.toBeNull();
  expect(status.querySelector('[data-status-metric="countdown"]')).not.toBeNull();
  for (const btn of document.querySelectorAll<HTMLButtonElement>('.wtb-write-btn, .wtb-read-btn')) {
    expect(btn).toBeDisabled();
  }
  expect(screen.getByPlaceholderText('delay')).toBeDisabled();
  expect(screen.getByPlaceholderText('every')).toBeDisabled();
  expect(screen.getByLabelText('Datapoint type')).toBeDisabled();
  expect(screen.getByLabelText('Value')).toBeDisabled();
  expect(screen.getByRole('button', { name: /^Cancel$/ })).toBeEnabled();
  const cancel = screen.getByRole('button', { name: /^Cancel$/ });
  fireEvent.click(cancel);
  expect(onCancelLinked).toHaveBeenCalledWith('row-job-1');
});

async function endSendWritePulse() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(420);
  });
}

test('Outgoing and Incoming bus events pulse the send icon in direction colors', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <SendToGaHost latestTelegram={null}>
        <SendToGaPopover address="2/3/4" triggerId="t1" latestTelegram={null} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn).not.toHaveAttribute('data-bus-pulse');

    const incoming = {
      timestamp: '2026-07-17T09:09:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Incoming',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={incoming as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" latestTelegram={incoming as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Incoming');
    expect(btn.style.color).toBe('var(--tt-incoming)');

    await endSendWritePulse();
    expect(btn).not.toHaveAttribute('data-bus-pulse');

    const outgoing = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Outgoing',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={outgoing as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" latestTelegram={outgoing as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Outgoing');
    expect(btn.style.color).toBe('var(--tt-outgoing)');

    await endSendWritePulse();
    expect(btn).not.toHaveAttribute('data-bus-pulse');
  } finally {
    vi.useRealTimers();
  }
});

test('send icons follow the bus feed: only the icon of the telegram\'s GA pulses', async () => {
  vi.useFakeTimers();
  try {
    const feed = createTelegramFeed();
    const onBus = (target: string, direction: 'Incoming' | 'Outgoing') => ({
      timestamp: '2026-07-17T09:09:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction,
      target_address: target,
      value_formatted: 'On',
    }) as never;
    const tree = (withLate: boolean) => (
      <TelegramFeedContext.Provider value={feed}>
        <SendToGaHost>
          <SendToGaPopover address="2/3/4" triggerId="mine" />
          <SendToGaPopover address="9/9/9" triggerId="other" />
          {withLate && <SendToGaPopover address="2/3/4" triggerId="late" />}
        </SendToGaHost>
      </TelegramFeedContext.Provider>
    );
    const { rerender } = render(tree(false));
    const [mine, other] = screen.getAllByRole('button', { name: /Send to this GA/ });
    expect(mine).not.toHaveAttribute('data-bus-pulse');

    act(() => feed.emit(onBus('2/3/4', 'Incoming')));
    expect(mine).toHaveAttribute('data-bus-pulse', 'Incoming');
    expect(mine.style.color).toBe('var(--tt-incoming)');
    expect(other).not.toHaveAttribute('data-bus-pulse');

    // An icon that appears while the telegram is still fresh (a row scrolled
    // into view, the list re-rendered) joins the pulse.
    rerender(tree(true));
    const late = screen.getAllByRole('button', { name: /Send to this GA/ })[2];
    expect(late).toHaveAttribute('data-bus-pulse', 'Incoming');

    await endSendWritePulse();
    expect(mine).not.toHaveAttribute('data-bus-pulse');
    expect(late).not.toHaveAttribute('data-bus-pulse');

    act(() => feed.emit(onBus('2/3/4', 'Outgoing')));
    expect(mine).toHaveAttribute('data-bus-pulse', 'Outgoing');
    expect(mine.style.color).toBe('var(--tt-outgoing)');
    expect(other).not.toHaveAttribute('data-bus-pulse');
    await endSendWritePulse();
    expect(mine).not.toHaveAttribute('data-bus-pulse');
  } finally {
    vi.useRealTimers();
  }
});

test('a send icon that appears long after the last telegram of its GA does not pulse', async () => {
  vi.useFakeTimers();
  try {
    const feed = createTelegramFeed();
    feed.emit({
      timestamp: '2026-07-17T09:09:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Incoming',
      target_address: '2/3/4',
      value_formatted: 'On',
    } as never);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    render(
      <TelegramFeedContext.Provider value={feed}>
        <SendToGaHost>
          <SendToGaPopover address="2/3/4" triggerId="t1" />
        </SendToGaHost>
      </TelegramFeedContext.Provider>,
    );
    expect(screen.getByRole('button', { name: /Send to this GA/ })).not.toHaveAttribute('data-bus-pulse');
  } finally {
    vi.useRealTimers();
  }
});

test('a later telegram for another GA still restores the send icon when the pulse ends', async () => {
  vi.useFakeTimers();
  try {
    const matching = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Outgoing',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    const { rerender } = render(
      <SendToGaHost latestTelegram={matching as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" latestTelegram={matching as never} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn).toHaveAttribute('data-bus-pulse', 'Outgoing');
    expect(btn.querySelector('svg')).toBeTruthy();

    const other = {
      timestamp: '2026-07-17T09:10:00.200Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Incoming',
      target_address: '9/9/9',
      value_formatted: 'Off',
    };
    rerender(
      <SendToGaHost latestTelegram={other as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" latestTelegram={other as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Outgoing');
    btn.style.filter = 'brightness(1.85)';
    btn.style.transform = 'scale(1.18)';
    btn.style.animation = 'bus-pulse 0.42s ease-out forwards';

    await endSendWritePulse();
    expect(btn).not.toHaveAttribute('data-bus-pulse');
    expect(btn.style.color).toBe('var(--text-dim)');
    expect(btn.style.filter).toBe('');
    expect(btn.style.transform).toBe('');
    expect(btn.style.animation).toBe('');
    expect(btn.querySelector('svg')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('after a bus pulse, panel-matched icons stay blue with pulse styles cleared', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <SendToGaHost latestTelegram={null}>
        <SendToGaPopover address="2/3/4" triggerId="t1" panelMatched latestTelegram={null} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn).toHaveAttribute('data-send-panel-match');
    expect(btn.style.color).toBe('var(--accent-primary)');

    const tg = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Outgoing',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={tg as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" panelMatched latestTelegram={tg as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Outgoing');
    btn.style.filter = 'brightness(1.85)';
    btn.style.transform = 'scale(1.18)';
    btn.style.animation = 'bus-pulse 0.42s ease-out forwards';

    await endSendWritePulse();
    expect(btn).not.toHaveAttribute('data-bus-pulse');
    expect(btn).toHaveAttribute('data-send-panel-match');
    expect(btn.style.color).toBe('var(--accent-primary)');
    expect(btn.style.filter).toBe('');
    expect(btn.style.transform).toBe('');
    expect(btn.style.animation).toBe('');
  } finally {
    vi.useRealTimers();
  }
});

test('after a bus pulse, job-active icons restore Outgoing color with styles cleared', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <SendToGaHost latestTelegram={null}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={null} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn.style.color).toBe('var(--tt-outgoing)');

    const tg = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Incoming',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={tg as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={tg as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Incoming');
    expect(btn.style.color).toBe('var(--tt-incoming)');
    btn.style.filter = 'brightness(1.5)';
    btn.style.transform = 'scale(1.1)';

    await endSendWritePulse();
    expect(btn).not.toHaveAttribute('data-bus-pulse');
    expect(btn).toHaveAttribute('data-send-job-active');
    expect(btn.style.color).toBe('var(--tt-outgoing)');
    expect(btn.style.filter).toBe('');
    expect(btn.style.transform).toBe('');
    expect(btn.style.animation).toBe('');
  } finally {
    vi.useRealTimers();
  }
});

test('outgoing pulse keeps job-active icons in Outgoing color', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <SendToGaHost latestTelegram={null}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={null} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn.style.color).toBe('var(--tt-outgoing)');

    const tg = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Outgoing',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={tg as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={tg as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Outgoing');
    expect(btn).toHaveAttribute('data-send-job-active');
    expect(btn.style.color).toBe('var(--tt-outgoing)');
  } finally {
    vi.useRealTimers();
  }
});

test('incoming pulse uses Incoming color even while a job is active', async () => {
  vi.useFakeTimers();
  try {
    const { rerender } = render(
      <SendToGaHost latestTelegram={null}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={null} />
      </SendToGaHost>,
    );
    const btn = screen.getByRole('button', { name: /Send to this GA/ });
    expect(btn.style.color).toBe('var(--tt-outgoing)');

    const tg = {
      timestamp: '2026-07-17T09:10:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      direction: 'Incoming',
      target_address: '2/3/4',
      value_formatted: 'On',
    };
    rerender(
      <SendToGaHost latestTelegram={tg as never}>
        <SendToGaPopover address="2/3/4" triggerId="t1" jobActive latestTelegram={tg as never} />
      </SendToGaHost>,
    );
    expect(btn).toHaveAttribute('data-bus-pulse', 'Incoming');
    expect(btn.style.color).toBe('var(--tt-incoming)');
  } finally {
    vi.useRealTimers();
  }
});

test('header drag may leave the table strip into the TT workspace (filter/focus)', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-tt-workspace="" style={{ position: 'fixed', top: 100, left: 0, width: 900, height: 300 }}>
      <div data-telegram-table style={{ position: 'fixed', top: 100, left: 280, width: 400, height: 300 }}>
        <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
      </div>
    </div>,
  );
  const workspace = container.querySelector('[data-tt-workspace]') as HTMLElement;
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  workspace.getBoundingClientRect = () => ({
    x: 0, y: 100, top: 100, left: 0, right: 900, bottom: 400, width: 900, height: 300,
    toJSON() { return this; },
  });
  table.getBoundingClientRect = () => ({
    x: 280, y: 100, top: 100, left: 280, right: 680, bottom: 400, width: 400, height: 300,
    toJSON() { return this; },
  });
  trigger.getBoundingClientRect = () => ({
    x: 320, y: 180, top: 180, left: 320, right: 344, bottom: 204, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const handle = await screen.findByTitle('Drag to move');
  const card = handle.parentElement as HTMLElement;
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 200 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 120 });
  fireEvent.resize(window);

  // Drag left into the filter pane strip (still inside the workspace).
  fireEvent.pointerDown(handle, { button: 0, clientX: 400, clientY: 220, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 80, clientY: 220, pointerId: 1 });
  fireEvent.pointerUp(handle, { pointerId: 1 });

  await waitFor(() => {
    const left = Number.parseFloat(card.style.left);
    expect(left).toBeLessThan(280); // past the table's left edge
    expect(left).toBeGreaterThanOrEqual(8); // still inside workspace pad
  });
});

test('header drag moves the popover inside the TT and clears the marks pill', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));

  const { container } = render(
    <div data-telegram-table style={{ position: 'fixed', top: 100, left: 100, width: 520, height: 300 }}>
      <div
        data-marks-pill=""
        style={{ position: 'fixed', top: 120, left: 480, width: 100, height: 36 }}
      />
      <SendToGaPopover address="1/1/1" dptMain={1} dptSub={1} />
    </div>,
  );
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  const marks = container.querySelector('[data-marks-pill]') as HTMLElement;
  const trigger = screen.getByRole('button', { name: /Send to this GA/ });
  table.getBoundingClientRect = () => ({
    x: 100, y: 100, top: 100, left: 100, right: 620, bottom: 400, width: 520, height: 300,
    toJSON() { return this; },
  });
  marks.getBoundingClientRect = () => ({
    x: 480, y: 120, top: 120, left: 480, right: 580, bottom: 156, width: 100, height: 36,
    toJSON() { return this; },
  });
  trigger.getBoundingClientRect = () => ({
    x: 140, y: 180, top: 180, left: 140, right: 164, bottom: 204, width: 24, height: 24,
    toJSON() { return this; },
  });

  fireEvent.click(trigger);
  const card = await waitFor(() => {
    const el = screen.getByText('1/1/1').parentElement?.parentElement as HTMLElement | null;
    expect(el?.style.position).toBe('fixed');
    return el!;
  });
  Object.defineProperty(card, 'offsetWidth', { configurable: true, get: () => 200 });
  Object.defineProperty(card, 'offsetHeight', { configurable: true, get: () => 120 });
  fireEvent.resize(window);

  const handle = card.querySelector('[data-send-popover-drag-handle]') as HTMLElement;
  expect(handle).toBeTruthy();

  // Drag toward the marks pill (top-right); clamp + clear must keep us clear of it.
  fireEvent.pointerDown(handle, { button: 0, clientX: 200, clientY: 220, pointerId: 1 });
  fireEvent.pointerMove(handle, { clientX: 500, clientY: 130, pointerId: 1 });
  fireEvent.pointerUp(handle, { pointerId: 1 });

  await waitFor(() => {
    const top = Number.parseFloat(card.style.top);
    const left = Number.parseFloat(card.style.left);
    const overlaps =
      !(left + 200 <= 480 || left >= 580 || top + 120 <= 120 || top >= 156);
    expect(overlaps).toBe(false);
    expect(left).toBeGreaterThanOrEqual(108);
    expect(left + 200).toBeLessThanOrEqual(612);
    expect(top).toBeGreaterThanOrEqual(108);
    expect(top + 120).toBeLessThanOrEqual(392);
  });
});

test('a delayed Read is handed to the linked send-panel row', async () => {
  const onReadWithSchedule = vi.fn();
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  render(
    <SendToGaPopover
      address="1/2/3"
      dptMain={9}
      dptSub={1}
      onReadWithSchedule={onReadWithSchedule}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const delay = await screen.findByPlaceholderText('delay');
  fireEvent.change(delay, { target: { value: '5' } });
  fireEvent.click(screen.getByRole('button', { name: /^Read$/ }));
  expect(onReadWithSchedule).toHaveBeenCalledWith(expect.objectContaining({
    address: '1/2/3',
    delay: '5',
    every: '',
  }));
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/api/knx/read'))).toBe(false);
});

test('a delay commit does not create a send-panel row until Write starts the job', async () => {
  const onScheduleCommit = vi.fn();
  const onWriteWithSchedule = vi.fn();
  vi.stubGlobal('fetch', mockFetch({
    '/api/telegrams': { telegrams: [] },
    '/api/knx/send': { status: 'sent' },
  }));
  render(
    <SendToGaPopover
      address="16/0/1"
      dptMain={1}
      dptSub={11}
      onScheduleCommit={onScheduleCommit}
      onWriteWithSchedule={onWriteWithSchedule}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const delay = await screen.findByPlaceholderText('delay');
  fireEvent.change(delay, { target: { value: '5' } });
  fireEvent.blur(delay);
  fireEvent.keyDown(delay, { key: 'Enter' });
  expect(onScheduleCommit).not.toHaveBeenCalled();
  expect(onWriteWithSchedule).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: /^active$/i }));
  expect(onWriteWithSchedule).toHaveBeenCalledWith(
    expect.objectContaining({ address: '16/0/1', delay: '5', every: '' }),
    true,
    undefined,
  );
  expect(vi.mocked(fetch).mock.calls.some(([url]) => String(url).includes('/api/knx/send'))).toBe(false);
});

test('an immediate Write stays in the popover and does not create a send-panel row', async () => {
  const onWriteWithSchedule = vi.fn();
  const fetchMock = mockFetch({
    '/api/telegrams': { telegrams: [] },
    '/api/knx/send': { status: 'sent' },
  });
  vi.stubGlobal('fetch', fetchMock);
  render(
    <SendToGaPopover
      address="16/0/1"
      dptMain={1}
      dptSub={11}
      onWriteWithSchedule={onWriteWithSchedule}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^active$/i }));
  expect(onWriteWithSchedule).not.toHaveBeenCalled();
  await waitFor(() => {
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/api/knx/send'))).toBe(true);
  });
});

test('clearing delay and every drops the send-panel link', async () => {
  const onScheduleCommit = vi.fn();
  render(
    <SendToGaPopover
      address="16/0/1"
      dptMain={1}
      dptSub={11}
      onScheduleCommit={onScheduleCommit}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const delay = await screen.findByPlaceholderText('delay');
  fireEvent.change(delay, { target: { value: '5' } });
  fireEvent.blur(delay);
  expect(onScheduleCommit).not.toHaveBeenCalled();
  fireEvent.change(delay, { target: { value: '' } });
  fireEvent.blur(delay);
  expect(onScheduleCommit).toHaveBeenCalledWith(expect.objectContaining({
    address: '16/0/1',
    delay: '',
    every: '',
  }));
});

test('Clear empties a local read status in the popover', async () => {
  vi.stubGlobal('fetch', mockFetch({
    '/api/telegrams': { telegrams: [] },
    '/api/knx/read': { status: 'ok' },
  }));
  render(<SendToGaPopover address="1/1/97" dptMain={9} dptSub={1} />);
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  fireEvent.click(await screen.findByRole('button', { name: /^Read$/ }));
  const status = await waitFor(() => {
    const el = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(el?.getAttribute('aria-label') ?? '').toMatch(/read request sent/i);
    return el!;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear status' }));
  expect(status.getAttribute('aria-label') ?? '').toBe('');
  expect(screen.queryByRole('button', { name: 'Clear status' })).not.toBeInTheDocument();
});

test('Clear empties a mirrored send-panel status and clears that row', async () => {
  const onClearLinked = vi.fn();
  vi.stubGlobal('fetch', mockFetch({ '/api/telegrams': { telegrams: [] } }));
  const linkedStatus = {
    rowId: 'row-1',
    job: null,
    feedback: { ok: true, msg: 'Sent On to 1/1/1' },
    busy: false,
    statusTelegram: {
      timestamp: '2026-07-17T09:00:00Z',
      telegram_type: 'GroupValueWrite',
      simplified_type: 'Write',
      target_address: '1/1/1',
      value_formatted: 'On',
    },
    address: '1/1/1',
    name: 'Lamp',
    value: 'On',
    dpt: '1.001',
  };
  render(
    <SendToGaPopover
      address="1/1/1"
      dptMain={1}
      dptSub={1}
      linkedStatus={linkedStatus as never}
      onClearLinked={onClearLinked}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: /Send to this GA/ }));
  const status = await waitFor(() => {
    const el = document.querySelector('[data-status-field]') as HTMLElement | null;
    expect(el?.getAttribute('aria-label') ?? '').toMatch(/written/i);
    return el!;
  });
  fireEvent.click(screen.getByRole('button', { name: 'Clear status' }));
  expect(onClearLinked).toHaveBeenCalledWith('row-1');
  expect(status.getAttribute('aria-label') ?? '').toBe('');
  expect(screen.queryByRole('button', { name: 'Clear status' })).not.toBeInTheDocument();
  expect(screen.queryByText('WRITE')).not.toBeInTheDocument();
});
