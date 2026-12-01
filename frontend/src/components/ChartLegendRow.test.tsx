/* eslint-disable react-hooks/refs -- test harness passes the selection root through */
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ChartLegendRow } from './ChartLegendRow';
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

describe('ChartLegendRow actions', () => {
  test('the strip shows on hover or selection, and an icon click does not select', () => {
    const onFilter = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={vi.fn()} />);
    const row = screen.getByText('1/1/1').closest('[data-legend-row]')!;
    expect(row.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');

    fireEvent.mouseEnter(row);
    expect(row.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '1');

    fireEvent.click(screen.getByText('1/1/1'));
    expect(row).toHaveAttribute('aria-selected', 'true');

    fireEvent.click(screen.getAllByRole('button', { name: 'Toggle target filter (Visualization)' })[0]);
    expect(onFilter).toHaveBeenCalledWith(
      ['1/1/1'],
      { kind: 'toggle', exclusive: true, navigate: false },
    );
    expect(row).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('1/1/2').closest('[data-legend-row]')).toHaveAttribute('aria-selected', 'false');
  });

  test('alt-click on the name selects the row and does not filter', () => {
    const onFilter = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={vi.fn()} />);
    fireEvent.click(screen.getByText('1/1/1'), { altKey: true });
    expect(screen.getByText('1/1/1').closest('[data-legend-row]')).toHaveAttribute('aria-selected', 'true');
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
    expect(first.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '1');
    expect(screen.getByText('1/1/2').closest('[data-legend-row]')!
      .querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '0');

    Object.defineProperty(document, 'elementFromPoint', {
      configurable: true,
      writable: true,
      value: () => document.querySelector('[data-legend-row="1/1/2"]'),
    });
    rerender(<List addresses={['1/1/2']} />);
    const slid = screen.getByText('1/1/2').closest('[data-legend-row]')!;
    expect(slid.querySelector('[data-legend-actions]')).toHaveAttribute('data-legend-actions', '1');
    expect(slid).toHaveAttribute('data-legend-highlight', '1');
    expect(onHoverChange).toHaveBeenLastCalledWith(true);
    Reflect.deleteProperty(document, 'elementFromPoint');
    fireEvent.pointerOut(window, { relatedTarget: null });
  });

  test('a filter or visualize click on a selected row passes the whole selection', () => {
    const onFilter = vi.fn();
    const onVisualize = vi.fn();
    render(<Rows onFilter={onFilter} onVisualize={onVisualize} />);
    fireEvent.click(screen.getByText('1/1/1'));
    fireEvent.click(screen.getByText('1/1/2'), { ctrlKey: true });

    fireEvent.click(screen.getAllByRole('button', { name: 'Toggle target filter (Visualization)' })[1]);
    expect(onFilter).toHaveBeenCalledWith(
      ['1/1/1', '1/1/2'],
      { kind: 'toggle', exclusive: true, navigate: false },
    );

    fireEvent.click(screen.getAllByRole('button', { name: 'Visualize this GA' })[0], { ctrlKey: true });
    expect(onVisualize).toHaveBeenCalledWith(
      ['1/1/1', '1/1/2'],
      { kind: 'toggle', exclusive: false, navigate: false },
    );
  });
});
