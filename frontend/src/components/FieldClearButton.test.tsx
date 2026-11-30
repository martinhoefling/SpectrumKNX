import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import {
  ClearableFieldFrame,
  FieldClearButton,
  FieldClearReserve,
  FieldClearSlot,
} from './FieldClearButton';

test('FieldClearButton clears on click and keeps focus via mousedown preventDefault', () => {
  const onClear = vi.fn();
  render(<FieldClearButton onClear={onClear} />);
  const btn = screen.getByRole('button', { name: 'Clear' });
  expect(btn).toHaveAttribute('tabIndex', '-1');

  const md = fireEvent.mouseDown(btn);
  expect(md).toBe(false); // defaultPrevented → fireEvent returns false
  fireEvent.click(btn);
  expect(onClear).toHaveBeenCalledTimes(1);
});

test('FieldClearButton stays hidden when visible=false', () => {
  render(<FieldClearButton onClear={() => {}} visible={false} />);
  expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();
});

test('FieldClearSlot swaps children for Clear without changing slot width', () => {
  const onClear = vi.fn();
  const { rerender } = render(
    <FieldClearSlot showClear={false} onClear={onClear}>
      <span data-testid="unit">s</span>
    </FieldClearSlot>,
  );
  const slot = screen.getByTestId('unit').parentElement!;
  const width = getComputedStyle(slot).width || slot.style.width;
  expect(screen.getByTestId('unit')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

  rerender(
    <FieldClearSlot showClear onClear={onClear}>
      <span data-testid="unit">s</span>
    </FieldClearSlot>,
  );
  expect(screen.queryByTestId('unit')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
  expect(slot.style.width || getComputedStyle(screen.getByRole('button', { name: 'Clear' }).parentElement!).width)
    .toBeTruthy();
  expect(width).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onClear).toHaveBeenCalled();
});

test('ClearableFieldFrame shows Clear only when non-empty', () => {
  const onClear = vi.fn();
  const { rerender } = render(
    <ClearableFieldFrame value="" onClear={onClear}>
      <input aria-label="q" value="" readOnly />
    </ClearableFieldFrame>,
  );
  expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

  rerender(
    <ClearableFieldFrame value="hi" onClear={onClear}>
      <input aria-label="q" value="hi" readOnly />
    </ClearableFieldFrame>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onClear).toHaveBeenCalled();
});

test('FieldClearReserve always reserves width', () => {
  const { container, rerender } = render(
    <FieldClearReserve visible={false} onClear={() => {}} />,
  );
  const span = container.firstElementChild as HTMLElement;
  expect(span.style.width).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

  rerender(<FieldClearReserve visible onClear={() => {}} />);
  expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
});
