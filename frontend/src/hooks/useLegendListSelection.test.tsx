/* eslint-disable react-hooks/refs -- test harness focuses the selection root */
import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test } from 'vitest';
import { useLegendListSelection } from './useLegendListSelection';

function Harness({ order }: { order: string[] }) {
  const sel = useLegendListSelection(order);
  return (
    <div
      ref={sel.rootRef}
      tabIndex={-1}
      data-testid="root"
      onMouseDownCapture={sel.onMouseDownCapture}
    >
      {order.map(id => (
        <button key={id} type="button" onClick={e => sel.selectRow(id, e)}>{id}</button>
      ))}
      <span data-testid="sel">{sel.selected.join(',')}</span>
    </div>
  );
}

describe('useLegendListSelection', () => {
  test('plain replaces, ctrl toggles, shift takes the range', () => {
    render(<Harness order={['a', 'b', 'c']} />);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    expect(screen.getByTestId('sel')).toHaveTextContent('a');

    fireEvent.click(screen.getByRole('button', { name: 'c' }), { ctrlKey: true });
    expect(screen.getByTestId('sel')).toHaveTextContent('a,c');

    fireEvent.click(screen.getByRole('button', { name: 'a' }), { shiftKey: true });
    expect(screen.getByTestId('sel')).toHaveTextContent('a,b,c');
  });

  test('escape clears and ctrl+a selects every address', () => {
    render(<Harness order={['a', 'b']} />);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    const root = screen.getByTestId('root');
    root.focus();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'Escape', bubbles: true, cancelable: true,
      }));
    });
    expect(screen.getByTestId('sel').textContent).toBe('');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', {
        key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true,
      }));
    });
    expect(screen.getByTestId('sel')).toHaveTextContent('a,b');
  });

  test('an address that leaves the legend drops out of the selection', () => {
    const view = render(<Harness order={['a', 'b', 'c']} />);
    fireEvent.click(screen.getByRole('button', { name: 'a' }));
    fireEvent.click(screen.getByRole('button', { name: 'b' }), { ctrlKey: true });
    view.rerender(<Harness order={['a', 'c']} />);
    expect(screen.getByTestId('sel')).toHaveTextContent('a');
  });
});
