import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { CommitNumberInput } from './CommitNumberInput';

test('commits on blur and Enter, not on each keystroke', () => {
  const onCommit = vi.fn();
  render(<CommitNumberInput value={100} onCommit={onCommit} aria-label="ms" />);
  const input = screen.getByLabelText('ms');

  fireEvent.change(input, { target: { value: '250' } });
  expect(onCommit).not.toHaveBeenCalled();
  expect(input).toHaveValue('250');

  fireEvent.blur(input);
  expect(onCommit).toHaveBeenCalledWith(250);

  onCommit.mockClear();
  fireEvent.change(input, { target: { value: '400' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(onCommit).toHaveBeenCalledWith(400);
});

test('clamps to max on commit and skips no-op commits', () => {
  const onCommit = vi.fn();
  render(<CommitNumberInput value={100} max={200} onCommit={onCommit} aria-label="ms" />);
  const input = screen.getByLabelText('ms');

  fireEvent.change(input, { target: { value: '900' } });
  fireEvent.blur(input);
  expect(onCommit).toHaveBeenCalledWith(200);

  onCommit.mockClear();
  fireEvent.blur(input);
  expect(onCommit).not.toHaveBeenCalled();
});

test('right-edge Clear empties a filled field without recentKey (C-pattern)', () => {
  const onCommit = vi.fn();
  render(<CommitNumberInput value={42} onCommit={onCommit} aria-label="ms" />);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onCommit).toHaveBeenCalledWith(0);
  expect(screen.getByLabelText('ms')).toHaveValue('');
});

test('hover swaps the recents chevron for Clear (A-pattern)', () => {
  localStorage.setItem('qf-delta-recent', JSON.stringify(['10', '20']));
  const onCommit = vi.fn();
  render(
    <CommitNumberInput value={10} onCommit={onCommit} recentKey="qf-delta-recent" aria-label="ms" />,
  );
  const shell = screen.getByLabelText('ms').parentElement!;
  expect(screen.getByRole('button', { name: 'Toggle recent values' })).toBeInTheDocument();

  fireEvent.mouseEnter(shell);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onCommit).toHaveBeenCalledWith(0);
  expect(screen.getByLabelText('ms')).toHaveValue('');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('click on a focused field toggles the recents dropdown', () => {
  localStorage.setItem('qf-delta-recent', JSON.stringify(['10', '20']));
  render(
    <CommitNumberInput value={0} onCommit={() => {}} recentKey="qf-delta-recent" aria-label="ms" />,
  );
  const input = screen.getByLabelText('ms');
  const shell = input.parentElement!;
  fireEvent.focus(input);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.mouseDown(shell);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.mouseDown(shell);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});
