import { render, fireEvent } from '@testing-library/react';
import { expect, test, vi, beforeAll } from 'vitest';
import { TelegramTable, type SortConfig } from './TelegramTable';
import { DEFAULT_FILTERS } from '../types/filters';

beforeAll(() => {
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
});

const visibleColumns = {
  time: true, delta: false, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

const sortConfig: SortConfig = [{ key: 'timestamp', direction: 'desc' }];

function renderTable(onToggleColumn = vi.fn()) {
  const view = render(
    <TelegramTable
      telegrams={[]}
      visibleColumns={visibleColumns}
      onToggleColumn={onToggleColumn}
      sortConfig={sortConfig}
      onSort={vi.fn()}
      activeFilters={DEFAULT_FILTERS}
      onQuickFilter={vi.fn()}
      onQuickVisualize={vi.fn()}
    />,
  );
  return { ...view, onToggleColumn };
}

test('column-header middle row has a right-aligned settings gear', () => {
  const { container } = renderTable();
  const header = container.querySelector('[data-tt-col-header]');
  const rail = container.querySelector('[data-tt-col-header-settings]');
  expect(header).toBeTruthy();
  expect(rail?.parentElement).toBe(header);
  expect(rail).toHaveStyle({ right: '0px' });
  const gear = rail!.querySelector('[data-tt-column-settings]');
  expect(gear).toHaveAttribute('aria-label', 'Column settings');
  expect(gear).toHaveClass('tt-col-settings-float');
  expect(gear).toHaveStyle({ position: 'absolute', top: '50%', right: '0px' });
});

test('the gear opens the settings column list as a closable draggable dialog over the table', () => {
  const { container, onToggleColumn } = renderTable();
  const table = container.querySelector('[data-telegram-table]')!;

  fireEvent.click(container.querySelector('[aria-label="Column settings"]')!);
  const dialog = container.querySelector('[data-column-settings-dialog]');
  expect(dialog).toBeTruthy();
  expect(table.contains(dialog)).toBe(true);
  expect(dialog).toHaveAttribute('role', 'dialog');
  expect(dialog).toHaveTextContent('Table Columns');
  expect(dialog).toHaveTextContent('Source Name');
  expect(dialog).toHaveTextContent('DPT');
  expect(dialog).toHaveTextContent('Appearance');
  expect(dialog).toHaveTextContent('Column separators');
  expect(dialog).toHaveTextContent('Minimal content padding');
  expect(dialog).toHaveTextContent('Freeze through');
  expect(dialog).toHaveTextContent('Sort default');

  const findBtn = (label: string) =>
    Array.from(container.querySelectorAll('[data-column-settings-dialog] button')).find(b => b.textContent === label);
  expect(findBtn('Column separators')).toHaveAttribute('aria-pressed', 'true');
  expect(findBtn('Minimal content padding')).toHaveAttribute('aria-pressed', 'true');
  expect(container.querySelector('[data-telegram-table]')).toHaveAttribute('data-tt-col-sep');
  expect(container.querySelector('[data-telegram-table]')).toHaveAttribute('data-tt-content-pad');
  fireEvent.click(findBtn('Column separators')!);
  expect(findBtn('Column separators')).toHaveAttribute('aria-pressed', 'false');
  expect(container.querySelector('[data-telegram-table]')).not.toHaveAttribute('data-tt-col-sep');
  fireEvent.click(findBtn('Minimal content padding')!);
  expect(findBtn('Minimal content padding')).toHaveAttribute('aria-pressed', 'false');
  expect(container.querySelector('[data-telegram-table]')).not.toHaveAttribute('data-tt-content-pad');

  const delta = Array.from(dialog!.querySelectorAll('button')).find(b => b.textContent?.includes('Delta'));
  expect(delta).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(delta!);
  expect(onToggleColumn).toHaveBeenCalledWith('delta');

  const sortDefault = Array.from(dialog!.querySelectorAll('button')).find(b => b.textContent === 'Sort default');
  expect(sortDefault).toHaveAttribute('aria-pressed', 'true');
  // Visibility "Source" and freeze "Source" both exist — last "Source" is freeze.
  const sourceButtons = Array.from(dialog!.querySelectorAll('button')).filter(b => b.textContent === 'Source');
  expect(sourceButtons.length).toBeGreaterThanOrEqual(1);
  fireEvent.click(sourceButtons[sourceButtons.length - 1]);
  const dialogAfter = container.querySelector('[data-column-settings-dialog]')!;
  const sortDefaultAfter = Array.from(dialogAfter.querySelectorAll('button')).find(b => b.textContent === 'Sort default');
  const sourceFreezeAfter = Array.from(dialogAfter.querySelectorAll('button')).filter(b => b.textContent === 'Source').at(-1);
  expect(sourceFreezeAfter).toHaveAttribute('aria-pressed', 'true');
  expect(sortDefaultAfter).toHaveAttribute('aria-pressed', 'false');

  const drag = dialog!.querySelector('[data-column-settings-drag]') as HTMLElement;
  const before = Number.parseFloat((dialog as HTMLElement).style.left);
  fireEvent.pointerDown(drag, { button: 0, clientX: 40, clientY: 40 });
  fireEvent.pointerMove(window, { clientX: 80, clientY: 70 });
  fireEvent.pointerUp(window);
  const after = Number.parseFloat((dialog as HTMLElement).style.left);
  expect(after).toBeGreaterThan(before);

  fireEvent.click(container.querySelector('[aria-label="Close column settings"]')!);
  expect(container.querySelector('[data-column-settings-dialog]')).toBeNull();

  fireEvent.click(container.querySelector('[aria-label="Column settings"]')!);
  expect(container.querySelector('[data-column-settings-dialog]')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(container.querySelector('[data-column-settings-dialog]')).toBeNull();

  fireEvent.click(container.querySelector('[aria-label="Column settings"]')!);
  expect(container.querySelector('[data-column-settings-dialog]')).toBeTruthy();
  fireEvent.mouseDown(container.querySelector('.header-col')!);
  expect(container.querySelector('[data-column-settings-dialog]')).toBeNull();
});
