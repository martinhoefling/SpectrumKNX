import { fireEvent, render, screen } from '@testing-library/react';
import { expect, test } from 'vitest';
import { DateTimeFacetPair } from './DateTimeFacetPair';
import { TT } from '../utils/telegramCellStyles';

const TS = '2026-10-21T12:19:46.210';

test('renders time above date; a click can blank a line (none facet)', () => {
  render(<DateTimeFacetPair value={TS} allowFocus />);
  const buttons = screen.getAllByRole('button');
  expect(buttons[0]).toHaveAccessibleName('12:19:46.21');
  expect(buttons[1]).toHaveAccessibleName('2026-10-21');
  expect(buttons[0].className).toContain(TT.time);
  expect(buttons[1].className).toContain(TT.timeDate);

  // With a blank facet available, the free next step is Hide — not a swap.
  fireEvent.click(buttons[0]);
  const after = screen.getAllByRole('button');
  expect(after[0]).toHaveAccessibleName('Hidden');
  expect(after[1]).toHaveAccessibleName('2026-10-21');
  // Empty facet reserves the width of the facet a click would show (time).
  expect(after[0].className).toContain('tt-facet-toggle-empty');
  expect(after[0].style.width).toBe('max-content');
  expect(after[0].querySelector('[aria-hidden]')?.textContent).toBe('12:19:46.21');
  expect(after[1].className).toContain('tt-facet-toggle');

  fireEvent.click(after[0]);
  const restored = screen.getAllByRole('button');
  expect(restored[0]).toHaveAccessibleName('12:19:46.21');
  expect(restored[1]).toHaveAccessibleName('2026-10-21');
  expect(restored[0].className).toContain(TT.time);
});

test('clicking the date row can blank it too', () => {
  render(<DateTimeFacetPair value={TS} allowFocus />);
  fireEvent.click(screen.getByRole('button', { name: '2026-10-21' }));
  const after = screen.getAllByRole('button');
  expect(after[0]).toHaveAccessibleName('12:19:46.21');
  expect(after[1]).toHaveAccessibleName('Hidden');
});

test('lines=1 cycles time ↔ date on a single row without a blank facet', () => {
  render(<DateTimeFacetPair value={TS} allowFocus lines={1} />);
  const only = screen.getByRole('button', { name: '12:19:46.21' });
  expect(screen.queryByRole('button', { name: '2026-10-21' })).toBeNull();
  expect(only.className).toContain(TT.time);

  fireEvent.click(only);
  const date = screen.getByRole('button', { name: '2026-10-21' });
  expect(date.className).toContain(TT.timeDate);
  expect(screen.queryByRole('button', { name: '12:19:46.21' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hidden' })).toBeNull();
});
