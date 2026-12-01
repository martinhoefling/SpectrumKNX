import { render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { format } from 'date-fns';
import { GotoTimeControl } from './GotoTimeControl';
import { GOTO_TIME_RECENT_KEY } from '../utils/recentList';

afterEach(() => {
  vi.restoreAllMocks();
  document.body.querySelector('[data-tt-col-header]')?.remove();
  localStorage.removeItem(GOTO_TIME_RECENT_KEY);
});

const seed = new Date('2026-07-20T14:30:15').getTime();

function renderInHeader() {
  const header = document.createElement('div');
  header.setAttribute('data-tt-col-header', '');
  header.getBoundingClientRect = () => ({
    top: 100, height: 62, left: 0, right: 400, bottom: 162, width: 400, x: 0, y: 100, toJSON() { return {}; },
  });
  document.body.appendChild(header);
  const view = render(<GotoTimeControl seedMs={seed} onGoto={() => {}} />, { container: header });
  const btn = screen.getByRole('button', { name: 'Go to time' });
  btn.getBoundingClientRect = () => ({
    top: 120, height: 20, left: 39, right: 59, bottom: 140, width: 20, x: 39, y: 120, toJSON() { return {}; },
  });
  return view;
}

test('click opens a centered time field together with the date picker', () => {
  renderInHeader();

  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));

  const field = document.querySelector('[data-goto-time-field]') as HTMLElement;
  const input = screen.getByLabelText('Target time');
  expect(input).toHaveClass('quick-filter-bar-input');
  expect(input).toHaveAttribute('placeholder', 'YYYY-MM-DD HH:mm:ss');
  // Header 100 + (62 - 24) / 2, just to the right of the button.
  expect(field.style.top).toBe('119px');
  expect(field.style.left).toBe('65px');
  expect(field.style.background).toBe('var(--bg-dark)');
  expect(input.style.background).toBe('var(--bg-dark)');
  const dialog = screen.getByRole('dialog', { name: 'Date and time picker' });
  expect(dialog.style.background).toBe('var(--bg-dark)');
  expect(dialog.style.backdropFilter).toBe('none');
});

test('OK submits the seeded time and closes the field', () => {
  const onGoto = vi.fn();
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  const dialog = screen.getByRole('dialog', { name: 'Date and time picker' });
  const spin = (key: string) => dialog.querySelector(`[data-time-spin="${key}"]`)?.textContent ?? '';
  expect(spin('h')).toContain(format(seed, 'HH'));
  fireEvent.click(within(dialog).getByRole('button', { name: 'OK' }));

  expect(onGoto).toHaveBeenCalledTimes(1);
  expect(onGoto).toHaveBeenCalledWith(seed);
  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Date and time picker' })).not.toBeInTheDocument();
});

test('the picker lists recent goto times and choosing one jumps', () => {
  const onGoto = vi.fn();
  const recent = '2026-07-01T08:00:00';
  localStorage.setItem(GOTO_TIME_RECENT_KEY, JSON.stringify([recent]));
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  const dialog = screen.getByRole('dialog', { name: 'Date and time picker' });
  fireEvent.click(within(dialog).getByRole('option', { name: 'Use recent 2026-07-01 08:00:00' }));

  expect(onGoto).toHaveBeenCalledWith(new Date(recent).getTime());
  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
});

test('confirming a time remembers it for the next open', () => {
  render(<GotoTimeControl seedMs={seed} onGoto={() => {}} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  fireEvent.click(screen.getByRole('button', { name: 'OK' }));
  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));

  const dialog = screen.getByRole('dialog', { name: 'Date and time picker' });
  expect(within(dialog).getByRole('option', { name: `Use recent ${format(seed, 'yyyy-MM-dd HH:mm:ss')}` })).toBeInTheDocument();
});

test('Clear in the picker hides the field without submitting', () => {
  const onGoto = vi.fn();
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  const dialog = screen.getByRole('dialog', { name: 'Date and time picker' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Clear' }));

  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
  expect(screen.queryByRole('dialog', { name: 'Date and time picker' })).not.toBeInTheDocument();
  expect(onGoto).not.toHaveBeenCalled();
});

test('the field X hides the field without submitting', () => {
  const onGoto = vi.fn();
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  const input = screen.getByLabelText('Target time');
  fireEvent.mouseEnter(input.parentElement!);
  fireEvent.click(within(input.parentElement as HTMLElement).getByRole('button', { name: 'Clear' }));

  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
  expect(onGoto).not.toHaveBeenCalled();
});

test('Escape closes the field without submitting', () => {
  const onGoto = vi.fn();
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }));
  fireEvent.keyDown(screen.getByLabelText('Target time'), { key: 'Escape' });

  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
  expect(onGoto).not.toHaveBeenCalled();
});

test('Ctrl-click recalls the last jump instead of opening the field', () => {
  const onGoto = vi.fn();
  const onRecall = vi.fn();
  render(<GotoTimeControl seedMs={seed} onGoto={onGoto} onRecall={onRecall} />);

  fireEvent.click(screen.getByRole('button', { name: 'Go to time' }), { ctrlKey: true });

  expect(onRecall).toHaveBeenCalledTimes(1);
  expect(onGoto).not.toHaveBeenCalled();
  expect(screen.queryByLabelText('Target time')).not.toBeInTheDocument();
});
