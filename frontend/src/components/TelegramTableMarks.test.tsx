import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { expect, test, vi, beforeAll, beforeEach } from 'vitest';
import { TelegramTable, type SortConfig } from './TelegramTable';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from '../utils/anchorKey';
import type { Telegram } from '../hooks/useWebSocket';
import { DEFAULT_FILTERS } from '../types/filters';
import { installVirtualLayout } from '../test/virtualLayout';
import { CONTEXT_MARK_COLOR_HEX, GOTO_MARK_COLOR, GOTO_MARK_COLOR_HEX, MARK_COLOR_PALETTE, resetLastPaletteColorIndex } from '../utils/markColors';
import { resetTargetColors, setTargetColor } from '../utils/targetColors';
import { cssValue } from '../test/cssValue';

// jsdom has no layout: give the virtualizer a viewport so it renders rows.
beforeAll(installVirtualLayout);
beforeEach(() => {
  resetLastPaletteColorIndex();
  resetTargetColors();
});

const visibleColumns = {
  time: true, delta: true, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

const sortConfig: SortConfig = [{ key: 'timestamp', direction: 'desc' }];

// Five rows so range + additive semantics are unambiguous. Desc timestamp → the
// DOM row order matches this array order (newest first).
const TELEGRAMS: Telegram[] = [
  makeTelegram({ timestamp: '2024-01-01T10:00:05.000Z', target_address: '1/2/5', raw_hex: '0x05' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:04.000Z', target_address: '1/2/4', raw_hex: '0x04' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:03.000Z', target_address: '1/2/3', raw_hex: '0x03' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:02.000Z', target_address: '1/2/2', raw_hex: '0x02' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:01.000Z', target_address: '1/2/1', raw_hex: '0x01' }),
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

const rows = (container: HTMLElement) => Array.from(container.querySelectorAll('.log-row')) as HTMLElement[];
/** Mouse selection wash (`.marked` class on the row). */
const selected = (container: HTMLElement) => rows(container).map(r => r.classList.contains('marked'));
const latestIdx = (container: HTMLElement) => rows(container).findIndex(r => r.classList.contains('latest'));
const rail = (row: HTMLElement) => row.querySelector('[data-row-rail]') as HTMLElement;
const swatch = (row: HTMLElement) => row.querySelector('[data-row-color]') as HTMLButtonElement;
/** Icon-rail mark (`aria-pressed`), independent of selection. */
const railMarked = (container: HTMLElement) => rows(container).map(r => rail(r).getAttribute('aria-pressed') === 'true');

test('plain click selects only the clicked row and makes it the latest; a second click replaces', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[0]);
  expect(selected(container)).toEqual([true, false, false, false, false]);
  expect(latestIdx(container)).toBe(0);

  fireEvent.click(rows(container)[2]);
  expect(selected(container)).toEqual([false, false, true, false, false]);
  expect(latestIdx(container)).toBe(2);
});

test('Ctrl/Cmd+click adds without clearing, and toggles a selected row off', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[0]);
  fireEvent.click(rows(container)[3], { ctrlKey: true });
  expect(selected(container)).toEqual([true, false, false, true, false]);
  expect(latestIdx(container)).toBe(3);

  // Cmd (metaKey) toggles the same row off; the other selection stays.
  fireEvent.click(rows(container)[3], { metaKey: true });
  expect(selected(container)).toEqual([true, false, false, false, false]);
});

test('Shift+click selects the range from the last click to here, in visible order', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[1]);
  fireEvent.click(rows(container)[4], { shiftKey: true });
  expect(selected(container)).toEqual([false, true, true, true, true]);
  expect(latestIdx(container)).toBe(4);
});

test('Shift+click with no prior click selects only that row', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[2], { shiftKey: true });
  expect(selected(container)).toEqual([false, false, true, false, false]);
});

test('Ctrl/Cmd+Shift+click adds the range to existing selection', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[4]);
  fireEvent.click(rows(container)[0], { ctrlKey: true });
  fireEvent.click(rows(container)[1], { ctrlKey: true, shiftKey: true });
  expect(selected(container)).toEqual([true, true, false, false, true]);
});

test('Ctrl/Cmd+A with focus on the telegram table selects every visible row', () => {
  const { container } = renderTable();
  const table = container.querySelector('[data-telegram-table]') as HTMLElement;
  fireEvent.click(rows(container)[2]);
  expect(selected(container)).toEqual([false, false, true, false, false]);
  table.focus();
  fireEvent.keyDown(table, { key: 'a', ctrlKey: true });
  expect(selected(container)).toEqual([true, true, true, true, true]);
  expect(latestIdx(container)).toBe(2);
});

test('Ctrl/Cmd+A in a quick-filter field does not select telegrams', () => {
  const { container } = renderTable({
    quickFilterOpen: true,
    quickFilterEnabled: true,
    quickPatterns: { target: { top: '1/2/*', bottom: '' } },
  });
  const input = container.querySelector('.quick-filter-bar-input') as HTMLInputElement | null
    ?? container.querySelector('input') as HTMLInputElement;
  fireEvent.click(rows(container)[0]);
  fireEvent.keyDown(input, { key: 'a', ctrlKey: true });
  expect(selected(container).filter(Boolean)).toHaveLength(1);
});

test('Shift+mousedown on a row prevents native text selection', () => {
  const { container } = renderTable();
  const row = rows(container)[1];
  const ev = fireEvent.mouseDown(row, { shiftKey: true, button: 0 });
  expect(ev).toBe(false);
});

test('wheel over the marks pill scrolls the port and does not activate a button', () => {
  const { container } = renderTable();
  fireEvent.click(rail(rows(container)[0]));
  fireEvent.click(rail(rows(container)[2]));
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);

  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  // Five short rows sit inside the default 800px viewport; give the port room
  // so pill-wheel Y (applyWheelScrollY) can actually move.
  Object.defineProperty(port, 'clientHeight', { configurable: true, value: 200 });
  Object.defineProperty(port, 'scrollHeight', { configurable: true, value: 800 });
  port.scrollTop = 100;
  fireEvent.scroll(port);
  const pill = container.querySelector('.marks-pill') as HTMLElement;
  fireEvent.wheel(pill, { deltaY: 80, deltaX: 0 });
  expect(port.scrollTop).toBe(180);
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);

  fireEvent.wheel(screen.getByTitle('Alt clears all marks'), { deltaY: -30, deltaX: 0 });
  expect(port.scrollTop).toBe(150);
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);
  expect(screen.getByTitle('Alt clears all marks')).toBeInTheDocument();
});

test('marks pill counts selection ∪ rail marks and clear wipes both', () => {
  const { container } = renderTable();
  expect(screen.queryByTitle('Alt clears all marks')).not.toBeInTheDocument();

  // Selection alone shows the pill (implicit mark).
  fireEvent.click(rows(container)[0]);
  expect(screen.getByTitle('Alt clears all marks')).toHaveTextContent('Clear 1 mark');

  fireEvent.click(rows(container)[2], { ctrlKey: true });
  expect(screen.getByTitle('Alt clears all marks')).toHaveTextContent('Clear 2 marks');

  // Rail-marking a selected row marks the whole selection — still no double-count.
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);
  expect(screen.getByTitle('Alt clears all marks')).toHaveTextContent('Clear 2 marks');

  // A rail mark outside the selection adds one.
  fireEvent.click(rail(rows(container)[4]));
  expect(screen.getByTitle('Alt clears all marks')).toHaveTextContent('Clear 3 marks');
  expect(railMarked(container).filter(Boolean)).toHaveLength(3);
  expect(selected(container)).toEqual([true, false, true, false, false]);

  fireEvent.click(screen.getByTitle('Alt clears all marks'), { altKey: true });
  expect(railMarked(container).filter(Boolean)).toHaveLength(0);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  expect(screen.queryByTitle('Alt clears all marks')).not.toBeInTheDocument();
});

test('clicking a row still pauses live-following (#266) while selecting it', () => {
  const onListFollowChange = vi.fn();
  const { container } = renderTable({ listFollow: true, onListFollowChange });
  fireEvent.click(rows(container)[0]);
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  expect(selected(container)[0]).toBe(true);
});

test('prev/next-mark arrows appear with rail marks or selection and stop live-following (#442)', () => {
  const onListFollowChange = vi.fn();
  const { container } = renderTable({ listFollow: true, onListFollowChange });
  expect(screen.queryByTitle('Jump to next mark')).not.toBeInTheDocument();
  expect(screen.queryByTitle('Jump to previous mark')).not.toBeInTheDocument();

  // Selection alone is enough for the jump arrows.
  fireEvent.click(rows(container)[1]);
  expect(screen.getByTitle('Jump to next mark')).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Alt clears all marks'), { altKey: true });

  fireEvent.click(rail(rows(container)[1]));
  fireEvent.click(rail(rows(container)[3]));
  onListFollowChange.mockClear();

  fireEvent.click(screen.getByTitle('Jump to next mark'));
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);
  expect(rows(container)[1].querySelector('[data-pin-outline]')).toBeTruthy();
  onListFollowChange.mockClear();
  fireEvent.click(screen.getByTitle('Jump to previous mark'));
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);
  expect(rows(container)[3].querySelector('[data-pin-outline]')).toBeTruthy();

  // Jumping never changes rail marks or selection.
  expect(railMarked(container)).toEqual([false, true, false, true, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
});

test('the selected row becomes the scroll anchor while it is on screen (#435)', () => {
  const onListAnchorKeyChange = vi.fn();
  const { container } = renderTable({ listFollow: false, onListFollowChange: vi.fn(), onListAnchorKeyChange });

  fireEvent.click(rows(container)[2]);
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(
    rows(container)[2].getAttribute('data-akey'),
    expect.any(Number),
  );

  // Deselecting it hands the anchor back to the top-most visible row.
  fireEvent.click(rows(container)[2], { ctrlKey: true });
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(
    rows(container)[0].getAttribute('data-akey'),
    expect.any(Number),
  );
});

test('clicking a row at the live edge anchors that row, not the top one (#435)', () => {
  const onListAnchorKeyChange = vi.fn();
  const onListFollowChange = vi.fn();
  const { container } = renderTable({ listFollow: true, onListFollowChange, onListAnchorKeyChange });

  fireEvent.click(rows(container)[3]);
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(
    rows(container)[3].getAttribute('data-akey'),
    expect.any(Number),
  );
});

test('a goto request rail-marks and paints the exclusive goto colour without changing selection', () => {
  const onListFollowChange = vi.fn();
  const onMouseSelectedKeysChange = vi.fn();
  const onLastSelectedKeyChange = vi.fn();
  const onMarkedKeysChange = vi.fn();
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({
    listFollow: true,
    onListFollowChange,
    onMouseSelectedKeysChange,
    onLastSelectedKeyChange,
    onMarkedKeysChange,
    onMarkColorIndicesChange,
    mouseSelectedKeys: [anchorKey(TELEGRAMS[0])],
    lastSelectedKey: anchorKey(TELEGRAMS[0]),
    gotoRequest: { id: 1, telegram: TELEGRAMS[2] },
  });

  const key = anchorKey(TELEGRAMS[2]);
  expect(onMouseSelectedKeysChange).not.toHaveBeenCalled();
  expect(onLastSelectedKeyChange).not.toHaveBeenCalled();
  expect(selected(container)).toEqual([true, false, false, false, false]);
  expect(onMarkedKeysChange).toHaveBeenCalledWith([key]);
  expect(onMarkColorIndicesChange).toHaveBeenCalledWith({ [key]: GOTO_MARK_COLOR });
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  expect(railMarked(container)[2]).toBe(true);
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
  expect(rows(container)[2].querySelector('[data-pin-outline]')).toBeTruthy();
  const cells = rows(container)[2].querySelector('[data-row-cells]') as HTMLElement;
  expect(cells.style.background).toBe(
    cssValue('background', `color-mix(in srgb, ${GOTO_MARK_COLOR_HEX} 9%, transparent)`),
  );
});

test('selection and context wash beat the goto wash', () => {
  const selectedKey = anchorKey(TELEGRAMS[1]);
  const contextKey = anchorKey(TELEGRAMS[2]);
  const { container } = renderTable({
    markedKeys: [selectedKey, contextKey],
    markColorIndices: { [selectedKey]: GOTO_MARK_COLOR, [contextKey]: GOTO_MARK_COLOR },
    mouseSelectedKeys: [selectedKey],
    lastSelectedKey: selectedKey,
    contextKeys: new Set([contextKey]),
  });
  const selectedCells = rows(container)[1].querySelector('[data-row-cells]') as HTMLElement;
  const contextCells = rows(container)[2].querySelector('[data-row-cells]') as HTMLElement;
  expect(selectedCells.style.background).toBe(
    cssValue('background', 'color-mix(in srgb, var(--accent-primary) 34%, transparent)'),
  );
  expect(contextCells.style.background).toBe(
    cssValue('background', 'color-mix(in srgb, var(--warning, #f59e0b) 12%, transparent)'),
  );
});

test('a goto leaves an already marked row colour alone', () => {
  const key = anchorKey(TELEGRAMS[2]);
  const onMarkColorIndicesChange = vi.fn();
  const onMarkedKeysChange = vi.fn();
  const { container } = renderTable({
    markedKeys: [key],
    markColorIndices: { [key]: 1 },
    onMarkColorIndicesChange,
    onMarkedKeysChange,
    gotoRequest: { id: 1, telegram: TELEGRAMS[2] },
  });
  expect(onMarkColorIndicesChange).not.toHaveBeenCalled();
  expect(onMarkedKeysChange).not.toHaveBeenCalled();
  expect(railMarked(container)[2]).toBe(true);
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', '#ef4444'));
  expect(rows(container)[2].querySelector('[data-pin-outline]')).toBeTruthy();
});

test('a goto on a colourless mark does not paint the goto colour', () => {
  const key = anchorKey(TELEGRAMS[2]);
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({
    markedKeys: [key],
    onMarkColorIndicesChange,
    gotoRequest: { id: 1, telegram: TELEGRAMS[2] },
  });
  expect(onMarkColorIndicesChange).not.toHaveBeenCalled();
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', 'transparent'));
  expect(rows(container)[2].querySelector('[data-pin-outline]')).toBeTruthy();
});

test('a second goto drops the previous jump mark', () => {
  const first = TELEGRAMS[2];
  const second = TELEGRAMS[4];
  const { container, rerender } = renderTable({ gotoRequest: { id: 1, telegram: first } });
  rerender(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      gotoRequest={{ id: 2, telegram: second }}
    />,
  );
  expect(railMarked(container)[2]).toBe(false);
  expect(railMarked(container)[4]).toBe(true);
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', 'transparent'));
  expect(swatch(rows(container)[4]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
});

test('a plain swatch click replaces the goto colour with a palette colour', () => {
  const { container } = renderTable({ gotoRequest: { id: 1, telegram: TELEGRAMS[1] } });
  expect(swatch(rows(container)[1]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
  fireEvent.click(swatch(rows(container)[1]));
  expect(swatch(rows(container)[1]).style.background).not.toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
  expect(swatch(rows(container)[1]).style.background).not.toBe(cssValue('background', 'transparent'));
  expect(railMarked(container)[1]).toBe(true);
});

test('a goto scrolls once a force-included mark row appears in the list', async () => {
  const target = TELEGRAMS[4];
  const key = anchorKey(target);
  const without = TELEGRAMS.filter(t => anchorKey(t) !== key);
  const { container, rerender } = renderTable({
    telegrams: without,
    readPhaseTelegrams: TELEGRAMS,
    gotoRequest: { id: 1, telegram: target },
  });
  expect(rows(container)).toHaveLength(without.length);
  expect(rows(container).some(r => r.querySelector('[data-pin-outline]'))).toBe(false);

  rerender(
    <TelegramTable
      telegrams={TELEGRAMS}
      readPhaseTelegrams={TELEGRAMS}
      visibleColumns={visibleColumns}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      markedKeys={[key]}
      gotoRequest={{ id: 1, telegram: target }}
    />,
  );
  const idx = TELEGRAMS.findIndex(t => anchorKey(t) === key);
  await waitFor(() => {
    expect(rows(container)[idx].querySelector('[data-pin-outline]')).toBeTruthy();
  });
  expect(railMarked(container)[idx]).toBe(true);
  expect(swatch(rows(container)[idx]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
});

test('a goto request marks a telegram the current list has filtered out without selecting it yet', () => {
  const onMouseSelectedKeysChange = vi.fn();
  const onLastSelectedKeyChange = vi.fn();
  const onMarkedKeysChange = vi.fn();
  const onListFollowChange = vi.fn();
  const hidden = makeTelegram({
    timestamp: '2024-01-01T10:00:03.500Z',
    target_address: '9/9/9',
    raw_hex: '0x99',
  });
  renderTable({
    onMouseSelectedKeysChange,
    onLastSelectedKeyChange,
    onMarkedKeysChange,
    onListFollowChange,
    gotoRequest: { id: 1, telegram: hidden },
  });

  expect(onMarkedKeysChange).toHaveBeenCalledWith([anchorKey(hidden)]);
  expect(onMouseSelectedKeysChange).not.toHaveBeenCalled();
  expect(onLastSelectedKeyChange).not.toHaveBeenCalled();
  expect(onListFollowChange).toHaveBeenCalledWith(false);
});

test('a goto time jumps to the telegram against the time sort', () => {
  const onMarkedKeysChange = vi.fn();
  const onMarkColorIndicesChange = vi.fn();
  const onMouseSelectedKeysChange = vi.fn();
  const onListFollowChange = vi.fn();
  // Newest-first. 02.400 sits between 03 and 02; against desc is 03, not the nearer 02.
  const { container } = renderTable({
    listFollow: true,
    onMarkedKeysChange,
    onMarkColorIndicesChange,
    onMouseSelectedKeysChange,
    onListFollowChange,
    gotoRequest: { id: 1, timeMs: Date.parse('2024-01-01T10:00:02.400Z') },
  });
  const key = anchorKey(TELEGRAMS[2]);
  expect(onMouseSelectedKeysChange).not.toHaveBeenCalled();
  expect(onMarkedKeysChange).toHaveBeenCalledWith([key]);
  expect(onMarkColorIndicesChange).toHaveBeenCalledWith({ [key]: GOTO_MARK_COLOR });
  expect(onListFollowChange).toHaveBeenCalledWith(false);
  expect(railMarked(container)[2]).toBe(true);
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
  expect(rows(container)[2].querySelector('[data-pin-outline]')).toBeTruthy();
});

test('ctrl-click on go to time flashes the last jumped row again without a new colour', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({
    onMarkColorIndicesChange,
    gotoRequest: { id: 1, telegram: TELEGRAMS[2] },
  });
  expect(rows(container)[2].querySelector('[data-pin-outline]')?.getAttribute('data-pin-outline')).toBe('1');
  onMarkColorIndicesChange.mockClear();

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }), { ctrlKey: true });

  expect(screen.queryByRole('dialog', { name: 'Date and time picker' })).not.toBeInTheDocument();
  expect(onMarkColorIndicesChange).not.toHaveBeenCalled();
  expect(rows(container)[2].querySelector('[data-pin-outline]')?.getAttribute('data-pin-outline')).toBe('2');
  expect(swatch(rows(container)[2]).style.background).toBe(cssValue('background', GOTO_MARK_COLOR_HEX));
});

test('a goto time on an oldest-first list jumps toward the older side', () => {
  const onMarkColorIndicesChange = vi.fn();
  const ascending = [...TELEGRAMS].reverse();
  renderTable({
    telegrams: ascending,
    sortConfig: [{ key: 'timestamp', direction: 'asc' }],
    onMarkColorIndicesChange,
    gotoRequest: { id: 1, timeMs: Date.parse('2024-01-01T10:00:02.400Z') },
  });
  expect(onMarkColorIndicesChange).toHaveBeenCalledWith({
    [anchorKey(TELEGRAMS[3])]: GOTO_MARK_COLOR,
  });
});

// ── Row icon rail (mark + colour) ────────────────────────────────────────────

/** Sticky rail paints wash over opaque `--bg-dark` (see opaqueFreezeBackground). */
const freezeRailBg = (wash?: string | null) => (
  !wash || wash === 'transparent'
    ? 'var(--bg-dark)'
    : `linear-gradient(${wash}, ${wash}), var(--bg-dark)`
);

test('rail click toggles the rail mark without selecting the row', () => {
  const { container } = renderTable();
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([true, false, false, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  // Marked without a colour → grey rail; swatch stays empty (no fill).
  expect(rail(rows(container)[0]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--text-dim) 28%, transparent)'),
  );
  expect(swatch(rows(container)[0]).style.backgroundColor).toBe('transparent');

  fireEvent.click(rail(rows(container)[2]));
  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);

  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([false, false, true, false, false]);
  expect(rail(rows(container)[0]).style.background).toBe(freezeRailBg());
});

test('mouse selection tints the rail like the cells wash when the row is not marked', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[1]);
  expect(selected(container)[1]).toBe(true);
  expect(railMarked(container)[1]).toBe(false);
  // Latest selected → stronger wash on the rail too.
  expect(rail(rows(container)[1]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--accent-primary) 34%, transparent)'),
  );

  fireEvent.click(rows(container)[3], { ctrlKey: true });
  expect(rail(rows(container)[1]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--accent-primary) 16%, transparent)'),
  );
  expect(rail(rows(container)[3]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--accent-primary) 34%, transparent)'),
  );
  // Selection change does not create rail marks.
  expect(railMarked(container)).toEqual([false, false, false, false, false]);
});

test('existing rail marks keep their tint when the selection moves', () => {
  const { container } = renderTable();
  fireEvent.click(rail(rows(container)[0])); // grey mark
  fireEvent.click(rows(container)[2]); // select another row
  expect(railMarked(container)[0]).toBe(true);
  expect(rail(rows(container)[0]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--text-dim) 28%, transparent)'),
  );
  expect(selected(container)[2]).toBe(true);
  expect(rail(rows(container)[2]).style.background).toBe(
    freezeRailBg('color-mix(in srgb, var(--accent-primary) 34%, transparent)'),
  );
});

test('row-colour wash does not blend into source/target cells that have their own colours', () => {
  const row = TELEGRAMS[1]!;
  const sourceHex = MARK_COLOR_PALETTE[1];
  const targetHex = MARK_COLOR_PALETTE[2];
  setTargetColor(row.source_address, sourceHex);
  setTargetColor(row.target_address, targetHex);

  const { container } = renderTable({
    markedKeys: [anchorKey(row)],
    markColorIndices: { [anchorKey(row)]: 0 },
  });
  const el = rows(container)[1]!;
  const cells = el.querySelector('[data-row-cells]') as HTMLElement;
  const source = el.querySelector('[data-source-cell]') as HTMLElement;
  const target = el.querySelector('[data-target-cell]') as HTMLElement;
  const rowWash = cssValue('background', `color-mix(in srgb, ${MARK_COLOR_PALETTE[0]} 9%, transparent)`);

  // Strip carries the row colour; address cells cover it with their own wash on the zebra base.
  expect(cells.style.background).toBe(rowWash);
  expect(source.style.background).toContain(sourceHex);
  expect(source.style.background).toMatch(/var\(--bg-(subtle|panel)\)/);
  expect(source.style.background).not.toContain('transparent');
  expect(source.style.background).not.toContain(MARK_COLOR_PALETTE[0]);
  expect(target.style.background).toContain(targetHex);
  expect(target.style.background).toMatch(/var\(--bg-(subtle|panel)\)/);
  expect(target.style.background).not.toContain('transparent');
  expect(target.style.background).not.toContain(MARK_COLOR_PALETTE[0]);
});

test('explicit mark tint wins over the selection wash', () => {
  const { container } = renderTable();
  fireEvent.click(swatch(rows(container)[1])); // colour + mark
  fireEvent.click(rows(container)[1]); // also select
  expect(railMarked(container)[1]).toBe(true);
  expect(selected(container)[1]).toBe(true);
  expect(rail(rows(container)[1]).style.background).toContain('34%');
  expect(rail(rows(container)[1]).style.background).not.toContain('accent-primary');
});

test('rail tint uses the row colour only while marked; colour alone does not tint', () => {
  const { container } = renderTable();
  fireEvent.click(swatch(rows(container)[1])); // colour + mark
  expect(railMarked(container)[1]).toBe(true);
  expect(rail(rows(container)[1]).style.background).toMatch(/color-mix/);
  expect(rail(rows(container)[1]).style.background).toContain('34%');

  fireEvent.click(rail(rows(container)[1])); // unmark, colour stays
  expect(railMarked(container)[1]).toBe(false);
  expect(swatch(rows(container)[1]).style.backgroundColor).not.toBe('transparent');
  expect(rail(rows(container)[1]).style.background).toBe(freezeRailBg());
});

test('rail mark on a selected row applies to the whole selection', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[0]);
  fireEvent.click(rows(container)[2], { ctrlKey: true });
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([true, false, true, false, false]);
});

test('swatch colour on a selected row applies to the whole selection', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({ onMarkColorIndicesChange });
  const key0 = anchorKey(TELEGRAMS[0]);
  const key2 = anchorKey(TELEGRAMS[2]);

  fireEvent.click(rows(container)[0]);
  fireEvent.click(rows(container)[2], { ctrlKey: true });
  fireEvent.click(swatch(rows(container)[0]));

  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([true, false, true, false, false]);
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 0, [key2]: 0 });
  expect(swatch(rows(container)[0]).style.backgroundColor).not.toBe('transparent');
  expect(swatch(rows(container)[2]).style.backgroundColor).not.toBe('transparent');
});

test('rail mark can be removed while the colour stays; selection stays untouched', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({ onMarkColorIndicesChange });
  const key = anchorKey(TELEGRAMS[1]);

  fireEvent.click(swatch(rows(container)[1])); // colour + rail mark
  expect(railMarked(container)).toEqual([false, true, false, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key]: 0 });

  fireEvent.click(rail(rows(container)[1])); // unmark only
  expect(railMarked(container)).toEqual([false, false, false, false, false]);
  expect(swatch(rows(container)[1]).style.backgroundColor).not.toBe('transparent');
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key]: 0 });
});

test('swatch assign sets rail mark; Ctrl-click clears colour and rail mark', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({ onMarkColorIndicesChange });
  const key = anchorKey(TELEGRAMS[1]);

  fireEvent.click(swatch(rows(container)[1]));
  expect(railMarked(container)).toEqual([false, true, false, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key]: 0 });

  fireEvent.click(swatch(rows(container)[1]));
  expect(railMarked(container)).toEqual([false, true, false, false, false]);
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key]: 1 });

  fireEvent.click(swatch(rows(container)[1]), { ctrlKey: true });
  expect(railMarked(container)).toEqual([false, false, false, false, false]);
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({});
});

test('Ctrl-clicking the swatch when no colour is set is a no-op', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({ onMarkColorIndicesChange });
  fireEvent.click(rows(container)[0]);
  fireEvent.click(rows(container)[3], { ctrlKey: true });
  fireEvent.click(swatch(rows(container)[3]), { ctrlKey: true });
  expect(onMarkColorIndicesChange).not.toHaveBeenCalled();
  expect(selected(container)).toEqual([true, false, false, true, false]);
  expect(railMarked(container)).toEqual([false, false, false, false, false]);
});

test('an empty swatch reuses the last colour and sets the rail mark only', () => {
  const onMarkColorIndicesChange = vi.fn();
  const { container } = renderTable({ onMarkColorIndicesChange });
  const key0 = anchorKey(TELEGRAMS[0]);
  const key2 = anchorKey(TELEGRAMS[2]);

  fireEvent.click(swatch(rows(container)[0]));
  fireEvent.click(swatch(rows(container)[0]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 1 });
  expect(railMarked(container)[0]).toBe(true);
  expect(selected(container)[0]).toBe(false);

  fireEvent.click(swatch(rows(container)[2]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 1, [key2]: 1 });
  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
});

test('empty swatch on a context row takes the context colour without remembering it', () => {
  const onMarkColorIndicesChange = vi.fn();
  const key0 = anchorKey(TELEGRAMS[0]);
  const key1 = anchorKey(TELEGRAMS[1]);
  const key2 = anchorKey(TELEGRAMS[2]);
  const { container } = renderTable({
    onMarkColorIndicesChange,
    contextKeys: new Set([key1]),
  });

  // Pick palette colour 1 on a normal row and remember it.
  fireEvent.click(swatch(rows(container)[0]));
  fireEvent.click(swatch(rows(container)[0]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 1 });

  fireEvent.click(swatch(rows(container)[1]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 1, [key1]: 'context' });
  expect(swatch(rows(container)[1]).style.background).toBe(
    cssValue('background', CONTEXT_MARK_COLOR_HEX),
  );
  expect(railMarked(container)[1]).toBe(true);

  // Empty non-context swatch reuses the remembered palette colour, not context.
  fireEvent.click(swatch(rows(container)[2]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 1, [key1]: 'context', [key2]: 1 });
});

test('advancing a palette colour updates the remembered colour for empty non-context rows', () => {
  const onMarkColorIndicesChange = vi.fn();
  const key0 = anchorKey(TELEGRAMS[0]);
  const key2 = anchorKey(TELEGRAMS[2]);
  const { container } = renderTable({ onMarkColorIndicesChange });

  fireEvent.click(swatch(rows(container)[0])); // → 0
  fireEvent.click(swatch(rows(container)[0])); // → 1 (remembered)
  fireEvent.click(swatch(rows(container)[0])); // → 2 (remembered)
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 2 });

  fireEvent.click(swatch(rows(container)[2]));
  expect(onMarkColorIndicesChange).toHaveBeenLastCalledWith({ [key0]: 2, [key2]: 2 });
});
