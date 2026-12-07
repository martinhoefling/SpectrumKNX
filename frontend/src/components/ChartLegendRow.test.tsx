/* eslint-disable react-hooks/refs -- test harness passes the selection root through */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ChartLegendRow, LegendActionRail } from './ChartLegendRow';
import { LEGEND_BUTTON_STRIP } from '../utils/chartGutter';
import { useLegendListSelection } from '../hooks/useLegendListSelection';
import type { LegendListActions } from './legendListActions';
import type { ToggleGesture } from '../utils/toggleClick';

function Rows({
  onFilter,
  onVisualize,
}: {
  onFilter: (addresses: readonly string[], gesture: ToggleGesture) => void;
  onVisualize: (addresses: readonly string[], gesture: ToggleGesture) => void;
}) {
  const sel = useLegendListSelection(['1/1/1', '1/1/2']);
  const actions: LegendListActions = {
    filterTargets: [],
    visualizedGas: ['1/1/1', '1/1/2'],
    onFilter,
    onVisualize,
  };
  return (
    <div ref={sel.rootRef} tabIndex={-1} onMouseDownCapture={sel.onMouseDownCapture}>
      {(['1/1/1', '1/1/2'] as const).map(address => (
        <ChartLegendRow
          key={address}
          address={address}
          name={address}
          color="#fff"
          value="1"
          selected={sel.selected.includes(address)}
          onSelect={e => sel.selectRow(address, e)}
          actions={actions}
          actionTargets={sel.targetsFor(address)}
        />
      ))}
    </div>
  );
}

function flyoutIn(scope: ParentNode = document): HTMLElement | null {
  return scope.querySelector('[data-legend-flyout]');
}

describe('ChartLegendRow actions', () => {
  test('the strip shows on hover, over the chart, and an icon click does not select', () => {
    const onFilter = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={vi.fn()} />);
    const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
    expect(row.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');

    fireEvent.mouseEnter(row);
    const flyout = flyoutIn()!;
    expect(flyout).toBeTruthy();
    expect(flyout.parentElement).toBe(document.body);
    expect(row.contains(flyout)).toBe(false);

    // The strip covers the name. That click still selects the row.
    fireEvent.click(flyout);
    expect(row).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getAllByRole('button', { name: 'Toggle target filter (Visualization)' })[0]);
    expect(onFilter).toHaveBeenCalledWith(
      ['1/1/1'],
      { kind: 'toggle', exclusive: true, navigate: false },
    );
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('1/1/2').closest('[data-legend-row]')).toHaveAttribute('aria-selected', 'false');
  });

  test('a selected GA keeps its action buttons after the pointer leaves', () => {
    render(<Rows onFilter={vi.fn()} onVisualize={vi.fn()} />);
    const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
    const other = screen.getByText('1/1/2').closest('[data-legend-row]')!;
    fireEvent.click(row.querySelector('[data-legend-name]')!);
    fireEvent.mouseLeave(row);
    expect(flyoutIn()).toBeTruthy();
    expect(other.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');
  });

  test('a wheel over the hover strip scrolls the legend instead of stopping', () => {
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    const { container } = render(
      <div data-chart-scroll="" style={{ overflowY: 'auto', height: 40 }}>
        <ChartLegendRow address="1/1/1" name="1/1/1" color="#fff" value="1" actions={actions} />
      </div>,
    );
    const port = container.firstElementChild as HTMLElement;
    Object.defineProperty(port, 'scrollHeight', { configurable: true, value: 400 });
    Object.defineProperty(port, 'clientHeight', { configurable: true, value: 40 });
    fireEvent.mouseEnter(screen.getByText('1/1/1').closest('[data-legend-row]')!);
    const flyout = flyoutIn() as HTMLElement;
    flyout.dispatchEvent(new WheelEvent('wheel', { deltaY: 50, bubbles: true, cancelable: true }));
    expect(port.scrollTop).toBe(50);
  });

  test('a wheel over the hover strip pages the visu stack when the legend is spent', () => {
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    const page = document.createElement('div');
    page.setAttribute('data-testid', 'visualization-chart-area');
    page.style.overflowY = 'auto';
    Object.defineProperty(page, 'scrollHeight', { configurable: true, value: 800 });
    Object.defineProperty(page, 'clientHeight', { configurable: true, value: 200 });
    document.body.appendChild(page);

    const { container } = render(
      <div data-chart-scroll="" style={{ overflowY: 'auto', height: 40 }}>
        <ChartLegendRow address="1/1/1" name="1/1/1" color="#fff" value="1" actions={actions} />
      </div>,
    );
    const port = container.firstElementChild as HTMLElement;
    Object.defineProperty(port, 'scrollHeight', { configurable: true, value: 100 });
    Object.defineProperty(port, 'clientHeight', { configurable: true, value: 40 });
    port.scrollTop = 60; // already at the end
    fireEvent.mouseEnter(screen.getByText('1/1/1').closest('[data-legend-row]')!);
    const flyout = flyoutIn() as HTMLElement;
    flyout.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, cancelable: true }));
    expect(port.scrollTop).toBe(60);
    expect(page.scrollTop).toBe(40);
    page.remove();
  });

  test('alt-click on the name selects the row and does not filter', () => {
    const onFilter = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={vi.fn()} />);
    fireEvent.click(screen.getByText('1/1/1'), { altKey: true });
    expect(document.querySelector('[data-legend-name]')?.closest('[data-legend-row]')).toHaveAttribute('aria-selected', 'true');
    expect(onFilter).not.toHaveBeenCalled();
  });

  test('a GA that slides under the pointer shows its icons without a new hover', () => {
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1', '1/1/2'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    const onHoverChange = vi.fn();
    function List({ addresses }: { addresses: readonly string[] }) {
      const listKey = addresses.join('\0');
      return (
        <>
          {addresses.map(address => (
            <ChartLegendRow
              key={address}
              address={address}
              name={address}
              color="#fff"
              value="1"
              actions={actions}
              listKey={listKey}
              onHoverChange={onHoverChange}
            />
          ))}
        </>
      );
    }
    const { rerender } = render(<List addresses={['1/1/1', '1/1/2']} />);
    fireEvent.pointerMove(window, { clientX: 12, clientY: 12 });
    const first = screen.getByText('1/1/1').closest('[data-legend-row]')!;
    fireEvent.mouseEnter(first);
    expect(flyoutIn()?.getAttribute('data-legend-flyout')).toBe('1/1/1');
    expect(screen.getByText('1/1/2').closest('[data-legend-row]')!
      .querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');

    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: () => document.querySelector('[data-legend-row="1/1/2"]'),
    });
    rerender(<List addresses={['1/1/2']} />);
    const slid = document.querySelector('[data-legend-row="1/1/2"]')!;
    expect(flyoutIn()?.getAttribute('data-legend-flyout')).toBe('1/1/2');
    expect(slid).toHaveAttribute('data-legend-highlight', '1');
    expect(onHoverChange).toHaveBeenLastCalledWith(true);
    Reflect.deleteProperty(document, 'elementFromPoint');
    fireEvent.pointerOut(window, { relatedTarget: null });
  });

  test('a filter or visualize click on a selected row passes the whole selection', () => {
    const onFilter = vi.fn();
    const onVisualize = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={onVisualize} />);
    const row1 = screen.getByText('1/1/1').closest('[data-legend-row]')!;
    const row2 = screen.getByText('1/1/2').closest('[data-legend-row]')!;
    fireEvent.click(row1.querySelector('[data-legend-name]')!);
    fireEvent.click(row2.querySelector('[data-legend-name]')!, { ctrlKey: true });

    fireEvent.mouseEnter(row2);
    fireEvent.click(flyoutIn()!.querySelector('button[aria-label="Toggle target filter (Visualization)"]')!);
    expect(onFilter).toHaveBeenCalledWith(
      ['1/1/1', '1/1/2'],
      { kind: 'toggle', exclusive: true, navigate: false },
    );

    fireEvent.mouseEnter(row1);
    fireEvent.click(flyoutIn()!.querySelector('button[aria-label="Visualize this GA"]')!, { ctrlKey: true });
    expect(onVisualize).toHaveBeenCalledWith(
      ['1/1/1', '1/1/2'],
      { kind: 'toggle', exclusive: false, navigate: false },
    );
  });

  test('selected GAs keep their icons on the gutter edge when the name still fits', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left, bottom: 4, width: 0, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-legend-name-text') ? 40 : 0;
    });
    try {
      render(<Rows onFilter={vi.fn()} onVisualize={vi.fn()} />);
      const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
      fireEvent.mouseEnter(row);
      const hoveredDock = row.querySelector('[data-legend-actions-dock]') as HTMLElement;
      expect(hoveredDock).toBeTruthy();
      expect(hoveredDock.style.right).toBe('8px');
      expect(flyoutIn()).toBeNull();
      fireEvent.mouseLeave(row);
      expect(row.querySelector('[data-legend-actions-dock]')).toBeNull();
      fireEvent.click(row.querySelector('[data-legend-name]')!);
      fireEvent.mouseLeave(row);
      const dock = row.querySelector('[data-legend-actions-dock]') as HTMLElement;
      expect(dock).toBeTruthy();
      expect(dock.style.right).toBe('0px');
      expect(dock.style.justifyContent).toBe('flex-end');
      expect(dock.style.background).toContain('var(--bg-dark)');
      const name = row.querySelector('[data-legend-name]') as HTMLElement;
      expect(name.style.paddingRight).toBe('');
      expect(flyoutIn()).toBeNull();
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  test('selected icons sit on the placeholder seam and cover the GA name to the left', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left, bottom: 4, width: 0, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(400);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-legend-name-text') ? 40 : 0;
    });
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    try {
      render(
        <ChartLegendRow
          address="1/1/1"
          name="1/1/1"
          color="#fff"
          value="1"
          selected
          actions={actions}
          actionSeamPx={72}
        />,
      );
      const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
      const dock = row.querySelector('[data-legend-actions-dock]') as HTMLElement;
      const name = row.querySelector('[data-legend-name]') as HTMLElement;
      expect(dock).toHaveAttribute('data-legend-actions-cover');
      expect(dock.style.background).toContain('var(--bg-dark)');
      expect(dock.style.right).toBe('72px');
      expect(dock.style.justifyContent).toBe('flex-end');
      expect(dock.style.width).toBe(`${LEGEND_BUTTON_STRIP}px`);
      // The name runs up to the seam. The strip hangs left from there and covers it.
      expect(name.style.paddingRight).toBe('72px');
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  test('a tight divider draws the GA and its icons over the chart', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left + 20, bottom: 19, width: 20, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(160);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-legend-name-text') ? 80 : 0;
    });
    try {
      render(<Rows onFilter={vi.fn()} onVisualize={vi.fn()} />);
      const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
      const name = row.querySelector('[data-legend-name]') as HTMLElement;
      expect(row.querySelector('[data-legend-actions-dock]')).toBeNull();
      expect(name.style.paddingRight).toBe('');
      fireEvent.mouseEnter(row);
      const cover = document.querySelector('[data-legend-cover]') as HTMLElement;
      expect(cover).toBeTruthy();
      expect(cover.parentElement).toBe(document.body);
      expect(row.querySelector('[data-legend-actions-dock]')).toBeNull();
      expect(cover.textContent).toContain('1/1/1');
      expect(cover.querySelector('button')).toBeTruthy();
      expect(flyoutIn()).toBeNull();
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  test('a plot-line highlight shows a truncated GA name in full without icon padding', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left + 20, bottom: 19, width: 20, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(160);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-legend-name-text') ? 200 : 0;
    });
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    try {
      render(
        <ChartLegendRow
          address="1/1/1"
          name="much-longer-ga-name"
          color="#fff"
          value="1"
          highlighted
          actions={actions}
        />,
      );
      const row = document.querySelector('[data-legend-row]') as HTMLElement;
      const name = row.querySelector('[data-legend-name]') as HTMLElement;
      expect(row).toHaveAttribute('data-legend-highlight', '1');
      expect(name.style.paddingRight).toBe('');
      expect(row.querySelector('[data-legend-actions-dock]')).toBeNull();
      const over = document.querySelector('[data-legend-name-over]') as HTMLElement;
      expect(over).toBeTruthy();
      expect(over.textContent).toBe('much-longer-ga-name');
      expect(over.style.pointerEvents).toBe('none');
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  test('a shortened name hovers as the full name followed by the buttons', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left + 20, bottom: 19, width: 20, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(160);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      return this.hasAttribute('data-legend-name-text') ? 200 : 0;
    });
    try {
      render(<Rows onFilter={vi.fn()} onVisualize={vi.fn()} />);
      const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
      expect(row.querySelector('[data-legend-actions-dock]')).toBeNull();
      expect(row.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');
      fireEvent.mouseEnter(row);
      const cover = document.querySelector('[data-legend-cover]') as HTMLElement;
      expect(cover).toBeTruthy();
      expect(cover.style.left).toBe('28px');
      const name = cover.querySelector('span')!;
      expect(name.textContent).toBe('1/1/1');
      expect(name.compareDocumentPosition(cover.querySelector('button')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      fireEvent.mouseEnter(row.querySelector('[data-legend-name]')!);
      const over = document.querySelector('[data-legend-name-over]') as HTMLElement;
      expect(over).toBeTruthy();
      expect(over.textContent).toBe('1/1/1');
      expect(over.style.position).toBe('fixed');
      expect(over.style.left).toBe('28px');
      expect(document.querySelector('[data-legend-cover]')).toBeNull();
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });

  test('a selected name keeps its icons and hovers the full name over them', () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const left = this.hasAttribute('data-legend-name-text') ? 28 : 0;
      return { left, top: 4, right: left + 20, bottom: 19, width: 20, height: 15, x: left, y: 4, toJSON() { return {}; } } as DOMRect;
    });
    const client = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(100);
    const scroll = vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockImplementation(function (this: HTMLElement) {
      if (!this.hasAttribute('data-legend-name-text')) return 0;
      return (this.textContent ?? '').length > 8 ? 200 : 40;
    });
    const actions: LegendListActions = {
      filterTargets: [],
      visualizedGas: ['1/1/1', '1/1/2'],
      onFilter: vi.fn(),
      onVisualize: vi.fn(),
    };
    try {
      render(
        <LegendActionRail>
          <ChartLegendRow address="1/1/1" name="short" color="#fff" value="1" selected actions={actions} />
          <ChartLegendRow address="1/1/2" name="much-longer-name" color="#fff" value="1" selected actions={actions} />
        </LegendActionRail>,
      );
      const docks = [...document.querySelectorAll('[data-legend-actions-dock]')] as HTMLElement[];
      expect(docks).toHaveLength(2);
      expect(docks.every(dock => dock.style.right === '0px')).toBe(true);
      expect(docks.every(dock => dock.style.background.includes('var(--bg-dark)'))).toBe(true);
      expect(document.querySelector('[data-legend-cover]')).toBeNull();
      const name = screen.getByText('much-longer-name').closest('[data-legend-name]')!;
      fireEvent.mouseEnter(name);
      const over = document.querySelector('[data-legend-name-over]') as HTMLElement;
      expect(over).toBeTruthy();
      expect(over.textContent).toBe('much-longer-name');
      expect(over.style.left).toBe('28px');
      expect(document.querySelectorAll('[data-legend-actions-dock]')).toHaveLength(2);
    } finally {
      rect.mockRestore();
      client.mockRestore();
      scroll.mockRestore();
    }
  });
});
