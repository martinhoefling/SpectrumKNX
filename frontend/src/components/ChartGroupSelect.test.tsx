import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ChartGroupSelect } from './ChartGroupSelect';

describe('ChartGroupSelect', () => {
  test('plain choice applies only to this chart', () => {
    const onChange = vi.fn();
    render(<ChartGroupSelect value="none" onChange={onChange} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Chart grouping' }));
    fireEvent.click(screen.getByRole('option', { name: 'Location' }));
    expect(onChange).toHaveBeenCalledWith('location', undefined);
  });

  test('Ctrl on mousedown latches through a following plain choice (outer-group peers)', () => {
    const onChange = vi.fn();
    render(<ChartGroupSelect value="none" onChange={onChange} />);
    const sel = screen.getByRole('combobox', { name: 'Chart grouping' });
    fireEvent.mouseDown(sel, { ctrlKey: true });
    // A later non-Ctrl mousedown must not clear the latch (option pick).
    fireEvent.mouseDown(sel, { ctrlKey: false });
    fireEvent.click(screen.getByRole('option', { name: 'Function' }));
    expect(onChange).toHaveBeenCalledWith('function', { all: true });
  });

  test('Ctrl held after opening also latches via keydown', () => {
    const onChange = vi.fn();
    render(<ChartGroupSelect value="none" onChange={onChange} />);
    const sel = screen.getByRole('combobox', { name: 'Chart grouping' });
    fireEvent.mouseDown(sel);
    fireEvent.keyDown(window, { key: 'Control', ctrlKey: true });
    fireEvent.click(screen.getByRole('option', { name: 'Location' }));
    expect(onChange).toHaveBeenCalledWith('location', { all: true });
  });

  test('the click released under the open menu does not fold the parent', () => {
    const onFold = vi.fn();
    render(
      <div onClick={onFold}>
        <ChartGroupSelect value="none" onChange={() => {}} />
      </div>,
    );
    const sel = screen.getByRole('combobox', { name: 'Chart grouping' });
    fireEvent.mouseDown(sel);
    fireEvent.click(sel.parentElement!.parentElement!);
    expect(onFold).not.toHaveBeenCalled();
  });

  test('title mentions Ctrl applies to the outer group', () => {
    render(<ChartGroupSelect value="none" onChange={() => {}} />);
    expect(screen.getByRole('combobox', { name: 'Chart grouping' }).getAttribute('title') ?? '')
      .toContain('outer group');
  });

  test('the value list marks the current choice', () => {
    render(<ChartGroupSelect value="location" onChange={() => {}} />);
    fireEvent.mouseDown(screen.getByRole('combobox', { name: 'Chart grouping' }));
    expect(screen.getByRole('listbox', { name: 'Chart grouping' })).toBeTruthy();
    expect(screen.getByRole('option', { name: 'Location' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('option', { name: 'Source' })).toHaveAttribute('aria-selected', 'false');
  });
});
