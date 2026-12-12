import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi, beforeAll } from 'vitest';
import { format } from 'date-fns';
import { TelegramTable, type SortConfig } from './TelegramTable';
import { PANE_HEADER_H, QUICK_FILTER_BAR_H } from './ResizablePane';
import { makeTelegram } from '../test/telegramFactory';
import type { Telegram } from '../hooks/useWebSocket';
import { DEFAULT_FILTERS } from '../types/filters';
import { anchorKey } from '../utils/anchorKey';
import { installVirtualLayout } from '../test/virtualLayout';
import { tagListEdge } from '../utils/listEdge';

// The <input type="datetime-local"> quick-filter rows are interpreted as
// local time (matching the datetime-local semantics used elsewhere in the
// app, e.g. GotoTimeControl) — derive the input value from a telegram's own
// UTC timestamp so the test doesn't depend on the runner's timezone.
const localInputValue = (isoUtc: string) => format(new Date(isoUtc), "yyyy-MM-dd'T'HH:mm:ss");

// jsdom has no layout: give the virtualizer a viewport so it renders rows.
beforeAll(installVirtualLayout);

const visibleColumns = {
  time: true, delta: true, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

const sortConfig: SortConfig = [{ key: 'timestamp', direction: 'desc' }];

const TELEGRAMS: Telegram[] = [
  makeTelegram({ timestamp: '2024-01-01T10:00:03.000Z', target_address: '1/2/3', target_name: 'Licht Küche', raw_hex: '0x03' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:02.000Z', target_address: '1/2/4', target_name: 'Licht Flur', raw_hex: '0x02' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:01.000Z', target_address: '2/0/1', target_name: 'Jalousie Bad', raw_hex: '0x01' }),
];

const renderTable = (props: Partial<React.ComponentProps<typeof TelegramTable>> = {}) =>
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      {...props}
    />,
  );

const rowCount = (container: HTMLElement) => container.querySelectorAll('.log-row').length;

test('the focus frame draws its top while QF is closed or off, and its left while the SP filter is off', () => {
  const { container } = renderTable();
  const frame = container.querySelector('[data-telegram-focus-frame]') as HTMLElement;
  expect(frame).not.toHaveAttribute('data-seam-top');
  expect(frame).toHaveAttribute('data-seam-left');
  expect(frame).not.toHaveAttribute('data-seam-right');
  expect(container.querySelector('[data-telegram-table]')).toHaveClass('list-focus');

  const off = renderTable({ filtersEnabled: false });
  const offFrame = off.container.querySelector('[data-telegram-focus-frame]') as HTMLElement;
  expect(offFrame).not.toHaveAttribute('data-seam-top');
  expect(offFrame).not.toHaveAttribute('data-seam-left');
  expect(offFrame).not.toHaveAttribute('data-seam-right');

  const poweredOff = renderTable({ quickFilterOpen: true, quickFilterEnabled: false });
  expect(poweredOff.container.querySelector('[data-telegram-focus-frame]')).not.toHaveAttribute('data-seam-top');

  const filtering = renderTable({ quickFilterOpen: true, quickFilterEnabled: true });
  expect(filtering.container.querySelector('[data-telegram-focus-frame]')).toHaveAttribute('data-seam-top');
  expect(filtering.container.querySelector('[data-telegram-focus-frame]')).toHaveAttribute('data-seam-left');
});

test('expanding the quick filter bar and typing in the name row filters the rows (#271, #309)', () => {
  const { container } = renderTable();
  expect(rowCount(container)).toBe(3);
  expect(screen.queryByLabelText('Quick filter Target name')).not.toBeInTheDocument();

  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const nameInput = screen.getByLabelText('Quick filter Target name');

  fireEvent.change(nameInput, { target: { value: 'küche' } });
  expect(rowCount(container)).toBe(1);

  // Regex alternation on the name row.
  fireEvent.change(nameInput, { target: { value: 'regex:Küche|Flur' } });
  expect(rowCount(container)).toBe(2);
});

test('the address pattern row (#309) matches by wildcard, independent of the name row', () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));

  fireEvent.change(screen.getByLabelText('Quick filter Target pattern'), { target: { value: '1/2/*' } });
  expect(rowCount(container)).toBe(2);

  fireEvent.change(screen.getByLabelText('Quick filter Target pattern'), { target: { value: '2/0/0-2/0/9' } });
  expect(rowCount(container)).toBe(1);
});

test('an invalid regex in the name row falls back to a literal substring match', () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const nameInput = screen.getByLabelText('Quick filter Target name');

  // "(" alone is an invalid regex — must not crash, matches nothing literally…
  fireEvent.change(nameInput, { target: { value: '(' } });
  expect(rowCount(container)).toBe(0);

  // …and a literal fragment of a name still matches.
  fireEvent.change(nameInput, { target: { value: 'jalousie' } });
  expect(rowCount(container)).toBe(1);
});

test('the toggle disables filtering without losing patterns; collapsing restores all rows', async () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const nameInput = screen.getByLabelText('Quick filter Target name');
  fireEvent.change(nameInput, { target: { value: 'küche' } });
  expect(rowCount(container)).toBe(1);

  // Disable via the QF master Power — patterns stay, rows come back.
  const master = screen.getByLabelText('Disable quick filter (keeps patterns)');
  expect(master).toHaveAttribute('data-power', 'on');
  fireEvent.click(master);
  expect(rowCount(container)).toBe(3);
  expect(screen.getByLabelText('Quick filter Target name')).toHaveValue('küche');
  expect(screen.getByLabelText('Enable quick filter')).toHaveAttribute('data-power', 'armed');

  // Re-enable — filtering resumes with the kept pattern.
  fireEvent.click(screen.getByLabelText('Enable quick filter'));
  expect(rowCount(container)).toBe(1);

  // Collapse — all rows visible again at once; the bar folds away (inert
  // meanwhile) and is gone once the fold has finished.
  fireEvent.click(screen.getByTitle('Hide quick filter bar'));
  expect(rowCount(container)).toBe(3);
  expect(screen.getByLabelText('Quick filter Target name').closest('[inert]')).not.toBeNull();
  await waitFor(() => expect(screen.queryByLabelText('Quick filter Target name')).not.toBeInTheDocument());
  expect(rowCount(container)).toBe(3);
});

test('QF master Power toggles on even with empty cells', () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  // Opening enables master; turn off, clear (already empty), turn on again.
  const on = screen.getByLabelText('Disable quick filter (keeps patterns)');
  fireEvent.click(on);
  const off = screen.getByLabelText('Enable quick filter');
  expect(off).not.toHaveAttribute('aria-disabled');
  expect(off).toHaveAttribute('data-power', 'off');
  fireEvent.click(off);
  expect(screen.getByLabelText('Disable quick filter (keeps patterns)')).toHaveAttribute('aria-pressed', 'true');
  // Empty patterns ⇒ no filtering yet.
  expect(rowCount(container)).toBe(3);
});

test('filters combine across columns (AND)', () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  fireEvent.change(screen.getByLabelText('Quick filter Target name'), { target: { value: 'licht' } });
  fireEvent.change(screen.getByLabelText('Quick filter Value from'), { target: { value: '0x02' } });
  expect(rowCount(container)).toBe(1);
});

test('the TYPE row is free text like source name (substring / regex / direction)', () => {
  const telegrams: Telegram[] = [
    makeTelegram({ simplified_type: 'Write', direction: 'Incoming' }),
    makeTelegram({ simplified_type: 'Read', direction: 'Incoming' }),
    makeTelegram({ simplified_type: 'Response', direction: 'Outgoing' }),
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
    />,
  );
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const typeInput = screen.getByLabelText('Quick filter Type');
  expect(typeInput).toHaveAttribute('placeholder', 'name regex…');

  fireEvent.change(typeInput, { target: { value: 're' } });
  expect(rowCount(container)).toBe(2); // Read + Response

  fireEvent.change(typeInput, { target: { value: 'regex:Write|Response' } });
  fireEvent.change(screen.getByLabelText('Quick filter Type direction'), { target: { value: 'Outgoing' } });
  expect(rowCount(container)).toBe(1); // Response/Outgoing
});

test('the TIME row restricts to a from/to range', () => {
  const { container } = renderTable();
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const boundary = localInputValue('2024-01-01T10:00:02.000Z'); // the middle telegram's own timestamp
  fireEvent.change(screen.getByLabelText('Quick filter Time from'), { target: { value: boundary } });
  expect(rowCount(container)).toBe(2);
  fireEvent.change(screen.getByLabelText('Quick filter Time to'), { target: { value: boundary } });
  expect(rowCount(container)).toBe(1);
});

test('collapsed Quick Filter context-power matches the open button and only toggles that power', () => {
  const onDeltaContextEnabledChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaBeforeMs: 1000,
    deltaAfterMs: 500,
    deltaContextEnabled: true,
    qfDeltaBeforeMs: 500,
    qfDeltaAfterMs: 250,
    qfDeltaContextEnabled: true,
  };
  const { unmount } = renderTable({
    activeFilters: filters,
    quickFilterOpen: false,
    onDeltaContextEnabledChange,
  });
  const collapsed = screen.getByRole('button', { name: 'Hide side-panel Time-Delta context' });
  expect(collapsed).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(collapsed);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(false);
  unmount();

  const { unmount: unmountOpen } = renderTable({
    activeFilters: filters,
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '1/2/*', bottom: '' } },
    onDeltaContextEnabledChange,
  });
  expect(screen.getByTitle(/Disable Time-Delta-Context window/)).toHaveAttribute('aria-pressed', 'true');
  unmountOpen();

  onDeltaContextEnabledChange.mockClear();
  renderTable({
    activeFilters: { ...filters, qfDeltaContextEnabled: false, deltaContextEnabled: true },
    quickFilterOpen: false,
    onDeltaContextEnabledChange,
  });
  const off = screen.getByRole('button', { name: 'Show side-panel Time-Delta context' });
  expect(off).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(off);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(true);
});

test('collapsed Quick Filter hides the context-power button when no side-panel context is possible', () => {
  renderTable({
    activeFilters: {
      ...DEFAULT_FILTERS,
      deltaBeforeMs: 1000,
      deltaAfterMs: 500,
      deltaContextEnabled: true,
    },
    quickFilterOpen: false,
  });
  expect(screen.queryByRole('button', { name: /side-panel Time-Delta context/ })).toBeNull();
});

test('DELTA TIME Power disables/enables the QF window without losing values (#318)', () => {
  const onDeltaContextChange = vi.fn();
  const onDeltaContextEnabledChange = vi.fn();
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        deltaBeforeMs: 1000,
        deltaAfterMs: 500,
        // SP category Power off must not hide or disable the QF window Power.
        deltaContextEnabled: false,
        qfDeltaBeforeMs: 500,
        qfDeltaAfterMs: 250,
        qfDeltaContextEnabled: true,
      }}
      // QF context Power is only active while QF actually filters.
      quickFilterOpen={true}
      quickFilterEnabled={true}
      quickPatterns={{ target: { top: '1/2/*', bottom: '' } }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onDeltaContextChange={onDeltaContextChange}
      onDeltaContextEnabledChange={onDeltaContextEnabledChange}
    />,
  );

  // QF values are shown (no SP filter → not capped by sidepanel max).
  expect(screen.getByLabelText('Time-Delta-Context before (ms)')).toHaveValue('500');
  expect(screen.getByLabelText('Time-Delta-Context after (ms)')).toHaveValue('250');

  // QF window on/off follows qfDeltaContextEnabled, not sidepanel Power.
  const power = screen.getByTitle(/Disable Time-Delta-Context window/);
  expect(power).not.toHaveStyle({ opacity: '0.45' });
  fireEvent.click(power);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(false);

  // Draft edits commit only on blur/Enter (QfDeltaMsField).
  const before = screen.getByLabelText('Time-Delta-Context before (ms)');
  fireEvent.focus(before);
  fireEvent.change(before, { target: { value: '750' } });
  expect(onDeltaContextChange).not.toHaveBeenCalled();
  fireEvent.blur(before);
  expect(onDeltaContextChange).toHaveBeenCalledWith(750, 250);

  fireEvent.focus(before);
  fireEvent.change(before, { target: { value: '1500' } });
  fireEvent.keyDown(before, { key: 'Enter' });
  expect(onDeltaContextChange).toHaveBeenCalledWith(1500, 250);
});

// SP filters (types) with a side-panel window of 1000/500; only its Power differs.
const renderWithSpWindow = (deltaContextEnabled: boolean, onDeltaContextChange: () => void) =>
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        types: ['Write'],
        deltaBeforeMs: 1000,
        deltaAfterMs: 500,
        deltaContextEnabled,
        qfDeltaBeforeMs: 500,
        qfDeltaAfterMs: 250,
        qfDeltaContextEnabled: true,
      }}
      quickFilterOpen={true}
      quickFilterEnabled={true}
      quickPatterns={{ target: { top: '1/2/*', bottom: '' } }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onDeltaContextChange={onDeltaContextChange}
    />,
  );

test('DELTA TIME window clamps to the sidepanel max while SP filters with its Time-Delta Power on', () => {
  const onDeltaContextChange = vi.fn();
  renderWithSpWindow(true, onDeltaContextChange);
  const before = screen.getByLabelText('Time-Delta-Context before (ms)');
  expect(before).toHaveAttribute('title', 'Capped at 1000 ms by the side-panel Time-Delta-Context window');
  fireEvent.focus(before);
  fireEvent.change(before, { target: { value: '1500' } });
  fireEvent.blur(before);
  expect(onDeltaContextChange).toHaveBeenCalledWith(1000, 250);
});

test('DELTA TIME window is free while SP filters but its Time-Delta Power is off', () => {
  const onDeltaContextChange = vi.fn();
  renderWithSpWindow(false, onDeltaContextChange);
  const before = screen.getByLabelText('Time-Delta-Context before (ms)');
  expect(before.getAttribute('title') ?? '').not.toMatch(/Capped at/);
  fireEvent.focus(before);
  fireEvent.change(before, { target: { value: '1500' } });
  fireEvent.blur(before);
  expect(onDeltaContextChange).toHaveBeenCalledWith(1500, 250);
});

test('open Quick Filter that filters nothing dims context-power and still toggles it', () => {
  const onDeltaContextEnabledChange = vi.fn();
  const onQuickFilterEnabledChange = vi.fn();
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        deltaBeforeMs: 1000,
        deltaAfterMs: 500,
        qfDeltaBeforeMs: 500,
        qfDeltaAfterMs: 250,
        qfDeltaContextEnabled: false,
      }}
      quickFilterOpen={true}
      quickFilterEnabled={true}
      quickPatterns={{}}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onQuickFilterEnabledChange={onQuickFilterEnabledChange}
      onDeltaContextEnabledChange={onDeltaContextEnabledChange}
    />,
  );
  const power = screen.getByTitle(/inactive until a Quick Filter column is filtering/);
  expect(power).toHaveStyle({ opacity: '0.45' });
  expect(power).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(power);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(true);
  expect(onQuickFilterEnabledChange).not.toHaveBeenCalled();
});

test('dimmed context-power does not turn a switched-off Quick Filter on', () => {
  const onDeltaContextEnabledChange = vi.fn();
  const onQuickFilterEnabledChange = vi.fn();
  const onQuickColumnEnabledChange = vi.fn();
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        qfDeltaBeforeMs: 500,
        qfDeltaAfterMs: 250,
        qfDeltaContextEnabled: true,
      }}
      quickFilterOpen
      quickFilterEnabled={false}
      quickColumnEnabled={{ time: false, delta: false, source: false, target: false, type: false, dpt: false, value: false }}
      quickPatterns={{ target: { top: '1/2/*', bottom: '' } }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onQuickFilterEnabledChange={onQuickFilterEnabledChange}
      onQuickColumnEnabledChange={onQuickColumnEnabledChange}
      onDeltaContextEnabledChange={onDeltaContextEnabledChange}
    />,
  );
  const power = screen.getByTitle(/inactive until a Quick Filter column is filtering/);
  expect(power).toHaveStyle({ opacity: '0.45' });
  expect(power).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(power);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(false);
  expect(onQuickFilterEnabledChange).not.toHaveBeenCalled();
  expect(onQuickColumnEnabledChange).not.toHaveBeenCalled();
});

test('dimmed context-power toggles while the patterned column is off', () => {
  const onDeltaContextEnabledChange = vi.fn();
  const onQuickFilterEnabledChange = vi.fn();
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={{
        ...DEFAULT_FILTERS,
        qfDeltaBeforeMs: 500,
        qfDeltaAfterMs: 250,
        qfDeltaContextEnabled: false,
      }}
      quickFilterOpen
      quickFilterEnabled
      quickColumnEnabled={{ target: false }}
      quickPatterns={{ target: { top: '1/2/*', bottom: '' } }}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      onQuickFilterEnabledChange={onQuickFilterEnabledChange}
      onDeltaContextEnabledChange={onDeltaContextEnabledChange}
    />,
  );
  const power = screen.getByTitle(/inactive until a Quick Filter column is filtering/);
  expect(power).toHaveStyle({ opacity: '0.45' });
  fireEvent.click(power);
  expect(onDeltaContextEnabledChange).toHaveBeenCalledWith(true);
  expect(onQuickFilterEnabledChange).not.toHaveBeenCalled();
});

/** Per-side Δt circle on a row (`data-context-side`). */
const sideButton = (row: Element, side: 'before' | 'after') =>
  row.querySelector(`button[data-context-side="${side}"]`) as HTMLButtonElement;
const sideOn = (row: Element, side: 'before' | 'after') =>
  sideButton(row, side)?.getAttribute('data-context-side-on') === 'true';

/** Header tristate for one Δt side (L1). */
const headerSide = (side: 'before' | 'after') =>
  screen.getByLabelText(new RegExp(`Time-Delta-Context ${side}:`));

/** Open QF with a Δt window so per-side controls are visible. */
const openQfWithDelta = (props: Partial<React.ComponentProps<typeof TelegramTable>> = {}) => {
  const result = renderTable({
    activeFilters: {
      ...DEFAULT_FILTERS,
      qfDeltaBeforeMs: 500,
      qfDeltaAfterMs: 250,
      qfDeltaContextEnabled: true,
    },
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '1/2/*', bottom: '' } },
    ...props,
  });
  return result;
};

test('plain click on a header side toggle switches that side between all and none (#319)', () => {
  const { container } = openQfWithDelta();
  const rows = () => [...container.querySelectorAll('.log-row')];

  // Default contextForAll: every visible row has both sides on.
  expect(rows().every(r => sideOn(r, 'before') && sideOn(r, 'after'))).toBe(true);
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'true');

  // all → none for the before side (after may stay materialized as explicit flags).
  fireEvent.click(headerSide('before'));
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'false');
  expect(rows().every(r => !sideOn(r, 'before'))).toBe(true);

  fireEvent.click(headerSide('before'));
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'true');
  expect(rows().every(r => sideOn(r, 'before'))).toBe(true);
});

test('flagging a single row limits the before-side context to that message (#319)', () => {
  // Uncontrolled flags (no flagged*Keys props) so clicks update internal state.
  const { container } = openQfWithDelta({ contextForAllMatches: false });

  const rows = [...container.querySelectorAll('.log-row')];
  const row = rows.find(r => r.textContent?.includes('Licht Flur'))!;
  expect(sideOn(row, 'before')).toBe(false);
  fireEvent.click(sideButton(row, 'before'));

  expect(headerSide('before')).toHaveAttribute('aria-checked', 'mixed');
  expect(rows.filter(r => sideOn(r, 'before'))).toEqual([row]);
  // ± must not select the row (with or without modifier).
  expect(row.classList.contains('marked')).toBe(false);
});

test('switching one row off while all are on keeps the before-side around the others (#319)', () => {
  const { container } = openQfWithDelta();
  const rows = [...container.querySelectorAll('.log-row')];

  fireEvent.click(sideButton(rows[0], 'before'));

  expect(headerSide('before')).toHaveAttribute('aria-checked', 'mixed');
  expect(rows.map(r => sideOn(r, 'before'))).toEqual([false, ...rows.slice(1).map(() => true)]);
  expect(rows[0].classList.contains('marked')).toBe(false);
});

test('header mixed: plain click → all, Ctrl/Cmd-click → none (SP checkbox map)', () => {
  const { container } = openQfWithDelta();
  const rows = () => [...container.querySelectorAll('.log-row')];

  fireEvent.click(sideButton(rows()[0], 'before'));
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'mixed');

  fireEvent.click(headerSide('before'));
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'true');
  expect(rows().every(r => sideOn(r, 'before'))).toBe(true);

  fireEvent.click(sideButton(rows()[0], 'before'));
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'mixed');

  fireEvent.click(headerSide('before'), { ctrlKey: true });
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'false');
  expect(headerSide('after')).toHaveAttribute('aria-checked', 'false');
  expect(rows().every(r => !sideOn(r, 'before') && !sideOn(r, 'after'))).toBe(true);
});

test('ctrl-click on a header side toggle applies that action to the other side', () => {
  const { container } = openQfWithDelta();
  const rows = () => [...container.querySelectorAll('.log-row')];
  expect(rows().every(r => sideOn(r, 'before') && sideOn(r, 'after'))).toBe(true);

  fireEvent.click(headerSide('before'), { ctrlKey: true });
  expect(headerSide('before')).toHaveAttribute('aria-checked', 'false');
  expect(headerSide('after')).toHaveAttribute('aria-checked', 'false');
  expect(rows().every(r => !sideOn(r, 'before') && !sideOn(r, 'after'))).toBe(true);

  fireEvent.click(headerSide('after'), { ctrlKey: true });
  expect(rows().every(r => sideOn(r, 'before') && sideOn(r, 'after'))).toBe(true);
});

test("ctrl/cmd-click on a row's side flag applies its new state to every marked row (#319)", () => {
  // Pattern 1/2/* → two visible rows; select both then ctrl-click the first ±.
  // Uncontrolled flags so the click sticks.
  const { container } = openQfWithDelta({ contextForAllMatches: false });
  const rows = [...container.querySelectorAll('.log-row')];
  expect(rows.length).toBeGreaterThanOrEqual(2);

  fireEvent.click(rows[0]);
  fireEvent.click(rows[1], { ctrlKey: true });
  expect(rows[0].classList.contains('marked')).toBe(true);
  expect(rows[1].classList.contains('marked')).toBe(true);

  fireEvent.click(sideButton(rows[0], 'before'), { ctrlKey: true });

  // Ctrl toggles both sides for every selected row — selection itself stays.
  expect(rows.every(r => sideOn(r, 'before') && sideOn(r, 'after'))).toBe(true);
  expect(rows[0].classList.contains('marked')).toBe(true);
  expect(rows[1].classList.contains('marked')).toBe(true);
});

test('plain ± click does not change an existing selection', () => {
  const { container } = openQfWithDelta({ contextForAllMatches: false });
  const rows = [...container.querySelectorAll('.log-row')];
  fireEvent.click(rows[1]);
  expect(rows[1].classList.contains('marked')).toBe(true);

  fireEvent.click(sideButton(rows[0], 'before'));

  expect(sideOn(rows[0], 'before')).toBe(true);
  expect(rows[0].classList.contains('marked')).toBe(false);
  expect(rows[1].classList.contains('marked')).toBe(true);
});

test('context rows passed in by the parent survive the quick filter (#520)', () => {
  const contextKey = anchorKey(TELEGRAMS[2]);
  const { container } = renderTable({
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '', bottom: 'küche' } },
    contextKeys: new Set([contextKey]),
  });
  // 'Licht Küche' matches; 'Jalousie Bad' is a context row and stays; 'Licht Flur' goes.
  expect(rowCount(container)).toBe(2);
  expect(screen.getByText('Jalousie Bad')).toBeInTheDocument();
  expect(screen.queryByText('Licht Flur')).not.toBeInTheDocument();
});

test('a live prepend under an active quick filter only adds the matching row and re-links the deltas', () => {
  const quick = {
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '', bottom: 'licht' } },
  };
  const table = (telegrams: Telegram[]) => (
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      {...quick}
    />
  );
  const { container, rerender } = render(table(TELEGRAMS));
  const rowTexts = () => [...container.querySelectorAll('.log-row')].map(r => r.textContent ?? '');
  expect(rowTexts()).toHaveLength(2);
  expect(rowTexts()[0]).toContain('Licht Küche');
  expect(rowTexts()[0]).not.toContain('00:02.000');

  // The buffer publishes the next list as a tagged edit: two arrivals on top.
  const matching = makeTelegram({ timestamp: '2024-01-01T10:00:05.000Z', target_address: '1/2/5', target_name: 'Licht Bad', raw_hex: '0x05' });
  const hidden = makeTelegram({ timestamp: '2024-01-01T10:00:04.000Z', target_address: '2/0/2', target_name: 'Jalousie Flur', raw_hex: '0x04' });
  rerender(table(tagListEdge([matching, hidden, ...TELEGRAMS], TELEGRAMS, 0, 2, TELEGRAMS.length)));

  const after = rowTexts();
  expect(after).toHaveLength(3);
  expect(after[0]).toContain('Licht Bad');
  expect(after[1]).toContain('Licht Küche');
  expect(after[2]).toContain('Licht Flur');
  expect(screen.queryByText('Jalousie Flur')).not.toBeInTheDocument();
  // 'Licht Küche' now follows the 10:00:05 arrival: 2 s apart, the hidden row does not count.
  expect(after[1]).toContain('00:02.000');
});

test('with QF off, an active Focus filter paints the orange status rule under the column header and lifts the SP seam', () => {
  const onSeam = vi.fn();
  const telegrams = [
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: '0x01' }),
    makeTelegram({ source_address: '1.1.2', target_address: '1/1/2', raw_hex: '0x02' }),
  ];
  const { container, rerender } = renderTable({
    telegrams,
    focusSourceAddresses: ['1.1.1'],
    onFilterStatusSeamTopChange: onSeam,
  });

  expect(rowCount(container)).toBe(1);
  const colHeader = container.querySelector('[data-tt-col-header]');
  expect(colHeader).toHaveAttribute('data-col-header-status', 'filtering');
  const colWide = colHeader?.querySelector('[data-tt-h-wide]') as HTMLElement;
  expect(colWide).toHaveClass('tt-col-header-status', 'filtering');
  // In-flow border stays structural; orange hard edge + wash are the floating
  // data-status-rule-fade overlay — geometry-stable.
  expect(colWide.style.borderBottom).toContain('var(--border-color)');
  expect(container.querySelector('[data-status-rule-fade]')).toBeTruthy();
  // jsdom rects share one box; Focus ownership still reports below the pane header.
  expect(onSeam).toHaveBeenCalled();
  expect(onSeam.mock.calls.at(-1)?.[0]).toBeGreaterThan(PANE_HEADER_H);

  // Turning the Focus power off drops the status rule and seam back to the header.
  fireEvent.click(screen.getByLabelText('Filter list by focused sources'));
  expect(rowCount(container)).toBe(2);
  expect(container.querySelector('[data-tt-col-header]')).not.toHaveAttribute('data-col-header-status');
  expect(onSeam.mock.calls.at(-1)?.[0]).toBe(PANE_HEADER_H);

  // QF open + power on owns the rule. Focus power is off, so an empty Quick
  // Filter stays gray and the column header stays structural.
  onSeam.mockClear();
  rerender(
    <TelegramTable
      telegrams={telegrams}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      focusSourceAddresses={['1.1.1']}
      sourceFocusOn={false}
      quickFilterOpen
      quickFilterEnabled
      onFilterStatusSeamTopChange={onSeam}
    />,
  );
  expect(container.querySelector('[data-tt-col-header]')).not.toHaveAttribute('data-col-header-status');
  expect(container.querySelector('[data-qf-bar-status]')).toHaveAttribute('data-qf-bar-status', 'idle');
});

test('ctrl-click on a column focus filter clears that side’s toggles and turns the filter off', () => {
  const onFocusSourceAddressesChange = vi.fn();
  const onFocusTargetAddressesChange = vi.fn();
  const onSourceFocusOnChange = vi.fn();
  const onTargetFocusOnChange = vi.fn();
  renderTable({
    telegrams: [
      makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: '0x01' }),
      makeTelegram({ source_address: '1.1.2', target_address: '1/1/2', raw_hex: '0x02' }),
    ],
    focusSourceAddresses: ['1.1.1', '1.1.2'],
    focusTargetAddresses: ['1/1/1'],
    sourceFocusOn: true,
    targetFocusOn: true,
    onSourceFocusOnChange,
    onTargetFocusOnChange,
    onFocusSourceAddressesChange,
    onFocusTargetAddressesChange,
  });

  fireEvent.click(screen.getByLabelText('Filter list by focused sources'), { ctrlKey: true });
  expect(onFocusSourceAddressesChange).toHaveBeenCalledWith([]);
  expect(onSourceFocusOnChange).toHaveBeenCalledWith(false);
  expect(onFocusTargetAddressesChange).not.toHaveBeenCalled();
  expect(onTargetFocusOnChange).not.toHaveBeenCalled();

  fireEvent.click(screen.getByLabelText('Filter list by focused targets'), { metaKey: true });
  expect(onFocusTargetAddressesChange).toHaveBeenCalledWith([]);
  expect(onTargetFocusOnChange).toHaveBeenCalledWith(false);
  expect(onFocusSourceAddressesChange).toHaveBeenCalledTimes(1);
});

test('an open Quick Filter with no pattern is orange while Focus is filtering', () => {
  const { container } = renderTable({
    telegrams: [
      makeTelegram({ source_address: '1.1.1', raw_hex: '0x01' }),
      makeTelegram({ source_address: '1.1.2', raw_hex: '0x02' }),
    ],
    focusSourceAddresses: ['1.1.1'],
    sourceFocusOn: true,
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: {},
  });
  expect(container.querySelector('[data-tt-col-header]')).not.toHaveAttribute('data-col-header-status');
  const qfBar = container.querySelector('[data-qf-bar-status]');
  expect(qfBar).toHaveAttribute('data-qf-bar-status', 'filtering');
  expect(qfBar).toHaveClass('filtering');
  // Orange is overlay-only; bar height is pinned (filter power cannot resize it).
  expect(container.querySelector('[data-status-rule-fade]')).toBeTruthy();
  expect((qfBar as HTMLElement).style.height).toBe(`${QUICK_FILTER_BAR_H}px`);
});
