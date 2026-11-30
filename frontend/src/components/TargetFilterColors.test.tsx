import { act, render, screen, fireEvent } from '@testing-library/react';
import { beforeAll, beforeEach, expect, test, vi } from 'vitest';
import { FilterPanel } from './FilterPanel';
import { TelegramTable, type SortConfig } from './TelegramTable';
import { DEFAULT_FILTERS, type FilterOptions } from '../types/filters';
import { resetLastPaletteColorIndex } from '../utils/markColors';
import { anchorKey } from '../utils/anchorKey';
import { TARGET_COLORS, resetTargetColors, setTargetColor } from '../utils/targetColors';
import type { Telegram } from '../hooks/useWebSocket';
import { makeTelegram } from '../test/telegramFactory';
import { installVirtualLayout } from '../test/virtualLayout';
import { cssValue } from '../test/cssValue';

/** GA / device colour sits on the zebra stripe, not on transparent. */
const cellWash = (color: string, base = 'var(--bg-subtle)') =>
  cssValue('background', `color-mix(in srgb, ${color} 9%, ${base})`);
/** Odd list rows use the panel stripe. */
const PANEL_STRIPE = 'var(--bg-panel)';
/** Rail row colour still washes the cells strip over transparent. */
const rowColorWash = (color: string) =>
  cssValue('background', `color-mix(in srgb, ${color} 9%, transparent)`);

// A colour chosen for a group address washes only the GA cell (#509).
// An explicit rail row colour still washes the whole cells strip.

const OPTIONS: FilterOptions = {
  sources: [{ address: '1.1.5', name: 'Taster' }],
  targets: [
    { address: '1/2/3', name: 'Licht Küche', main: 1, sub: 1 },
    { address: '1/2/4', name: 'Licht Flur', main: 1, sub: 1 },
  ],
  types: [],
  dpts: [],
  ga_group_names: {},
  pa_line_names: {},
};
const FILTERS = { ...DEFAULT_FILTERS, sources: ['1.1.5'], targets: ['1/2/3', '1/2/4'] };

const telegram = (second: number, target: string): Telegram =>
  makeTelegram({ timestamp: `2024-01-01T10:00:0${second}.000Z`, target_address: target, raw_hex: `0x0${second}` });

const TELEGRAMS = [telegram(3, '1/2/3'), telegram(2, '1/2/4'), telegram(1, '2/0/1')];
const SORT: SortConfig = [{ key: 'timestamp', direction: 'desc' }];
const COLUMNS = {
  time: true, delta: true, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

// jsdom has no layout: give the virtualizer a viewport so it renders rows.
beforeAll(installVirtualLayout);

const renderPanel = () => {
  render(<FilterPanel options={OPTIONS} activeFilters={FILTERS} onFiltersChange={vi.fn()} projectLoaded />);
};

const renderTable = (filters = FILTERS) =>
  render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={COLUMNS}
      sortConfig={SORT}
      onSort={vi.fn()}
      activeFilters={filters}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );

const rowOf = (container: HTMLElement, target: string) =>
  [...container.querySelectorAll<HTMLElement>('.log-row')].find(r => r.textContent?.includes(target))!;

/** Selection / rail row-colour wash lives on the cells pane, not the icon rail. */
const rowWash = (container: HTMLElement, target: string) =>
  rowOf(container, target).querySelector<HTMLElement>('[data-row-cells]')!;

const sourceCell = (container: HTMLElement, source: string) => {
  const cell = [...container.querySelectorAll<HTMLElement>('[data-source-cell]')]
    .find(el => el.textContent?.includes(source));
  if (!cell) throw new Error(`missing source cell ${source}`);
  return cell;
};

const targetCell = (container: HTMLElement, target: string) => {
  const cell = rowOf(container, target).querySelector<HTMLElement>('[data-target-cell]');
  if (!cell) throw new Error(`missing target cell ${target}`);
  return cell;
};

beforeEach(() => {
  localStorage.clear();
  resetLastPaletteColorIndex();
  resetTargetColors();
});

test('each target and device filter has a colour swatch; clicks walk the palette', () => {
  renderPanel();
  // Source is the category open by default.
  const device = screen.getByRole('button', { name: 'Colour of 1.1.5' });
  expect(device).toHaveAttribute('title', 'Mark telegrams from this device with a colour');

  fireEvent.click(screen.getByRole('button', { name: 'Target' }));
  const kitchen = screen.getByRole('button', { name: 'Colour of 1/2/3' });
  const hall = screen.getByRole('button', { name: 'Colour of 1/2/4' });
  expect(kitchen).toHaveAttribute('title', 'Mark telegrams to this address with a colour');

  fireEvent.click(kitchen);
  expect(kitchen).toHaveStyle({ backgroundColor: TARGET_COLORS[0] });
  // An empty swatch reuses the last colour set (app-wide), not the next free.
  fireEvent.click(hall);
  expect(hall).toHaveStyle({ backgroundColor: TARGET_COLORS[0] });

  fireEvent.click(kitchen);
  expect(kitchen).toHaveStyle({ backgroundColor: TARGET_COLORS[1] });
});

test('a click on the swatch does not switch the filter off', () => {
  const onFiltersChange = vi.fn();
  render(<FilterPanel options={OPTIONS} activeFilters={FILTERS} onFiltersChange={onFiltersChange} projectLoaded />);
  fireEvent.click(screen.getByRole('button', { name: 'Target' }));
  fireEvent.click(screen.getByRole('button', { name: 'Colour of 1/2/3' }));
  expect(onFiltersChange).not.toHaveBeenCalled();
});

test('telegrams to a coloured target wash only the GA cell', () => {
  setTargetColor('1/2/3', TARGET_COLORS[3]);
  const { container } = renderTable();

  expect(targetCell(container, '1/2/3').style.background).toBe(cellWash(TARGET_COLORS[3]));
  expect(rowWash(container, '1/2/3').style.background).not.toContain('color-mix');
  expect(targetCell(container, '1/2/4').style.background).not.toBe(cellWash(TARGET_COLORS[3]));
  expect(rowWash(container, '2/0/1').style.background).not.toContain('color-mix');
});

test('the list follows a colour set while it is shown', () => {
  const { container } = renderTable();
  expect(targetCell(container, '1/2/4').style.background).toBe('');
  act(() => setTargetColor('1/2/4', TARGET_COLORS[0]));
  expect(targetCell(container, '1/2/4').style.background).toBe(cellWash(TARGET_COLORS[0], PANEL_STRIPE));
  expect(rowWash(container, '1/2/4').style.background).not.toContain('color-mix');
});

test('a group-address colour washes its GA cell even when the address is not in the target filter', () => {
  setTargetColor('1/2/3', TARGET_COLORS[0]);
  const { container } = renderTable({ ...DEFAULT_FILTERS, targets: ['1/2/4'] });
  expect(targetCell(container, '1/2/3').style.background).toBe(cellWash(TARGET_COLORS[0]));
  expect(rowWash(container, '1/2/3').style.background).not.toContain('color-mix');
  expect(targetCell(container, '1/2/4').style.background).toBe('');
});

test('a rail row colour washes the cells strip while the GA cell keeps its own wash', () => {
  setTargetColor('1/2/3', TARGET_COLORS[0]);
  const telegram = TELEGRAMS[0]!;
  const { container } = render(
    <TelegramTable
      telegrams={TELEGRAMS}
      visibleColumns={COLUMNS}
      sortConfig={SORT}
      onSort={vi.fn()}
      activeFilters={FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
      markColorIndices={{ [anchorKey(telegram)]: 3 }}
    />,
  );
  expect(rowWash(container, '1/2/3').style.background).toBe(rowColorWash(TARGET_COLORS[3]));
  expect(targetCell(container, '1/2/3').style.background).toBe(cellWash(TARGET_COLORS[0]));
});

test('a switched-off filter keeps marking its GA cell', () => {
  setTargetColor('1/2/3', TARGET_COLORS[0]);
  const { container } = renderTable({ ...FILTERS, disabled: ['targets:1/2/3'] });
  expect(targetCell(container, '1/2/3').style.background).toBe(cellWash(TARGET_COLORS[0]));
  expect(rowWash(container, '1/2/3').style.background).not.toContain('color-mix');
});

test('a device colour washes only the source cell; GA colour washes only the target cell', () => {
  setTargetColor('1.1.5', TARGET_COLORS[2]);
  setTargetColor('9/9/9', TARGET_COLORS[0]);
  const { container } = render(
    <TelegramTable
      telegrams={[makeTelegram({
        source_address: '1.1.5',
        target_address: '9/9/9',
        raw_hex: '0x11',
        timestamp: '2024-01-01T10:00:01.000Z',
      })]}
      visibleColumns={COLUMNS}
      sortConfig={SORT}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(sourceCell(container, '1.1.5').style.background).toBe(cellWash(TARGET_COLORS[2]));
  expect(targetCell(container, '9/9/9').style.background).toBe(cellWash(TARGET_COLORS[0]));
  expect(rowWash(container, '9/9/9').style.background).not.toContain('color-mix');
});

test('a source cell without a device colour stays clear while the GA cell is washed', () => {
  setTargetColor('9/9/9', TARGET_COLORS[0]);
  const { container } = render(
    <TelegramTable
      telegrams={[makeTelegram({
        source_address: '1.1.5',
        target_address: '9/9/9',
        raw_hex: '0x11',
        timestamp: '2024-01-01T10:00:01.000Z',
      })]}
      visibleColumns={COLUMNS}
      sortConfig={SORT}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  expect(sourceCell(container, '1.1.5').style.background).toBe('');
  expect(targetCell(container, '9/9/9').style.background).toBe(cellWash(TARGET_COLORS[0]));
  expect(rowWash(container, '9/9/9').style.background).not.toContain('color-mix');
});
