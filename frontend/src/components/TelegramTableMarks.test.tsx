import { render, fireEvent, screen } from '@testing-library/react';
import { expect, test, vi, beforeAll, beforeEach } from 'vitest';
import { TelegramTable, type SortConfig } from './TelegramTable';
import { makeTelegram } from '../test/telegramFactory';
import { anchorKey } from '../utils/anchorKey';
import type { Telegram } from '../hooks/useWebSocket';
import { DEFAULT_FILTERS } from '../types/filters';
import { installVirtualLayout } from '../test/virtualLayout';
import { CONTEXT_MARK_COLOR_HEX, resetLastPaletteColorIndex } from '../utils/markColors';
import { cssValue } from '../test/cssValue';

// jsdom has no layout: give the virtualizer a viewport so it renders rows.
beforeAll(installVirtualLayout);
beforeEach(() => {
  resetLastPaletteColorIndex();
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

test('wheel over the marks pill scrolls the port and does not activate a button', () => {
  const { container } = renderTable();
  fireEvent.click(rail(rows(container)[0]));
  fireEvent.click(rail(rows(container)[2]));
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);

  const port = container.querySelector('.custom-scrollbar') as HTMLElement;
  const scrollBy = vi.fn();
  port.scrollBy = scrollBy;
  const pill = container.querySelector('.marks-pill') as HTMLElement;
  fireEvent.wheel(pill, { deltaY: 80, deltaX: 0 });
  expect(scrollBy).toHaveBeenCalledWith({ top: 80, left: 0 });
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);

  scrollBy.mockClear();
  fireEvent.wheel(screen.getByTitle('Clear all marks'), { deltaY: -30, deltaX: 0 });
  expect(scrollBy).toHaveBeenCalledWith({ top: -30, left: 0 });
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);
  expect(screen.getByTitle('Clear all marks')).toBeInTheDocument();
});

test('marks pill counts selection ∪ rail marks and clear wipes both', () => {
  const { container } = renderTable();
  expect(screen.queryByTitle('Clear all marks')).not.toBeInTheDocument();

  // Selection alone shows the pill (implicit mark).
  fireEvent.click(rows(container)[0]);
  expect(screen.getByTitle('Clear all marks')).toHaveTextContent('Clear 1 mark');

  fireEvent.click(rows(container)[2], { ctrlKey: true });
  expect(screen.getByTitle('Clear all marks')).toHaveTextContent('Clear 2 marks');

  // Rail-marking a selected row marks the whole selection — still no double-count.
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container).filter(Boolean)).toHaveLength(2);
  expect(screen.getByTitle('Clear all marks')).toHaveTextContent('Clear 2 marks');

  // A rail mark outside the selection adds one.
  fireEvent.click(rail(rows(container)[4]));
  expect(screen.getByTitle('Clear all marks')).toHaveTextContent('Clear 3 marks');
  expect(railMarked(container).filter(Boolean)).toHaveLength(3);
  expect(selected(container)).toEqual([true, false, true, false, false]);

  fireEvent.click(screen.getByTitle('Clear all marks'));
  expect(railMarked(container).filter(Boolean)).toHaveLength(0);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  expect(screen.queryByTitle('Clear all marks')).not.toBeInTheDocument();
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
  fireEvent.click(screen.getByTitle('Clear all marks'));

  fireEvent.click(rail(rows(container)[1]));
  fireEvent.click(rail(rows(container)[3]));
  onListFollowChange.mockClear();

  fireEvent.click(screen.getByTitle('Jump to next mark'));
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);
  onListFollowChange.mockClear();
  fireEvent.click(screen.getByTitle('Jump to previous mark'));
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);

  // Jumping never changes rail marks or selection.
  expect(railMarked(container)).toEqual([false, true, false, true, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
});

test('the selected row becomes the scroll anchor while it is on screen (#435)', () => {
  const onListAnchorKeyChange = vi.fn();
  const { container } = renderTable({ listFollow: false, onListFollowChange: vi.fn(), onListAnchorKeyChange });

  fireEvent.click(rows(container)[2]);
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(rows(container)[2].getAttribute('data-akey'));

  // Deselecting it hands the anchor back to the top-most visible row.
  fireEvent.click(rows(container)[2], { ctrlKey: true });
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(rows(container)[0].getAttribute('data-akey'));
});

test('clicking a row at the live edge anchors that row, not the top one (#435)', () => {
  const onListAnchorKeyChange = vi.fn();
  const onListFollowChange = vi.fn();
  const { container } = renderTable({ listFollow: true, onListFollowChange, onListAnchorKeyChange });

  fireEvent.click(rows(container)[3]);
  expect(onListFollowChange).toHaveBeenLastCalledWith(false);
  expect(onListAnchorKeyChange).toHaveBeenLastCalledWith(rows(container)[3].getAttribute('data-akey'));
});

test('a goto request selects the telegram when it is in the list and stops live-following', () => {
  const onListFollowChange = vi.fn();
  const onMouseSelectedKeysChange = vi.fn();
  const onLastSelectedKeyChange = vi.fn();
  const onMarkedKeysChange = vi.fn();
  renderTable({
    listFollow: true,
    onListFollowChange,
    onMouseSelectedKeysChange,
    onLastSelectedKeyChange,
    onMarkedKeysChange,
    gotoRequest: { id: 1, telegram: TELEGRAMS[2] },
  });

  const key = anchorKey(TELEGRAMS[2]);
  expect(onMouseSelectedKeysChange).toHaveBeenCalledWith([key]);
  expect(onLastSelectedKeyChange).toHaveBeenCalledWith(key);
  expect(onMarkedKeysChange).not.toHaveBeenCalled();
  expect(onListFollowChange).toHaveBeenCalledWith(false);
});

test('a goto request does not select a telegram the current list has filtered out', () => {
  const onMouseSelectedKeysChange = vi.fn();
  const onLastSelectedKeyChange = vi.fn();
  const onListFollowChange = vi.fn();
  const hidden = makeTelegram({
    timestamp: '2024-01-01T10:00:03.500Z',
    target_address: '9/9/9',
    raw_hex: '0x99',
  });
  renderTable({
    onMouseSelectedKeysChange,
    onLastSelectedKeyChange,
    onListFollowChange,
    gotoRequest: { id: 1, telegram: hidden },
  });

  expect(onMouseSelectedKeysChange).not.toHaveBeenCalled();
  expect(onLastSelectedKeyChange).not.toHaveBeenCalled();
  expect(onListFollowChange).toHaveBeenCalledWith(false);
});

test('a goto request with only a time moves to that time without marking (#566)', () => {
  const onMarkedKeysChange = vi.fn();
  const onListFollowChange = vi.fn();
  renderTable({
    listFollow: true,
    onMarkedKeysChange,
    onListFollowChange,
    gotoRequest: { id: 1, timeMs: Date.parse('2024-01-01T10:00:02.400Z') },
  });
  expect(onMarkedKeysChange).not.toHaveBeenCalled();
  expect(onListFollowChange).toHaveBeenCalledWith(false);
});

// ── Row icon rail (mark + colour) ────────────────────────────────────────────

test('rail click toggles the rail mark without selecting the row', () => {
  const { container } = renderTable();
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([true, false, false, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);
  // Marked without a colour → grey rail; swatch stays empty (no fill).
  expect(rail(rows(container)[0]).style.background).toBe(
    'color-mix(in srgb, var(--text-dim) 28%, transparent)',
  );
  expect(swatch(rows(container)[0]).style.backgroundColor).toBe('transparent');

  fireEvent.click(rail(rows(container)[2]));
  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([false, false, false, false, false]);

  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([false, false, true, false, false]);
  expect(rail(rows(container)[0]).style.background).toBe('');
});

test('mouse selection tints the rail like the cells wash when the row is not marked', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[1]);
  expect(selected(container)[1]).toBe(true);
  expect(railMarked(container)[1]).toBe(false);
  // Latest selected → stronger wash on the rail too.
  expect(rail(rows(container)[1]).style.background).toBe(
    'color-mix(in srgb, var(--accent-primary) 34%, transparent)',
  );

  fireEvent.click(rows(container)[3], { ctrlKey: true });
  expect(rail(rows(container)[1]).style.background).toBe(
    'color-mix(in srgb, var(--accent-primary) 16%, transparent)',
  );
  expect(rail(rows(container)[3]).style.background).toBe(
    'color-mix(in srgb, var(--accent-primary) 34%, transparent)',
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
    'color-mix(in srgb, var(--text-dim) 28%, transparent)',
  );
  expect(selected(container)[2]).toBe(true);
  expect(rail(rows(container)[2]).style.background).toBe(
    'color-mix(in srgb, var(--accent-primary) 34%, transparent)',
  );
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
  expect(rail(rows(container)[1]).style.background).toBe('');
});

test('rail mark on a selected row applies to the whole selection', () => {
  const { container } = renderTable();
  fireEvent.click(rows(container)[0]);
  fireEvent.click(rows(container)[2], { ctrlKey: true });
  fireEvent.click(rail(rows(container)[0]));
  expect(railMarked(container)).toEqual([true, false, true, false, false]);
  expect(selected(container)).toEqual([true, false, true, false, false]);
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
