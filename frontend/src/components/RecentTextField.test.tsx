import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { RecentTextField } from './RecentTextField';

beforeEach(() => {
  localStorage.clear();
});

test('whitespace-only value shows Clear on hover', () => {
  render(
    <RecentTextField value="   " onChange={() => {}} recentKey="qf-test" aria-label="src" />,
  );
  fireEvent.mouseEnter(screen.getByLabelText('src').parentElement!);
  expect(screen.getByRole('button', { name: 'Clear' })).toBeInTheDocument();
});

test('click on a focused field toggles the recents dropdown', () => {
  localStorage.setItem('qf-test', JSON.stringify(['alpha', 'beta']));
  render(
    <RecentTextField value="" onChange={() => {}} recentKey="qf-test" aria-label="src" />,
  );
  const input = screen.getByLabelText('src');
  const shell = input.parentElement!;

  fireEvent.focus(input);
  expect(screen.getByRole('listbox')).toBeInTheDocument();

  fireEvent.mouseDown(shell);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();

  fireEvent.mouseDown(shell);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

test('Clear empties blanks without reopening recents', () => {
  localStorage.setItem('qf-test', JSON.stringify(['alpha']));
  const onChange = vi.fn();
  render(
    <RecentTextField value="  " onChange={onChange} recentKey="qf-test" aria-label="src" />,
  );
  const shell = screen.getByLabelText('src').parentElement!;
  fireEvent.mouseEnter(shell);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenCalledWith('');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});
