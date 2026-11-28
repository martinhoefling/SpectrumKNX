import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { HistoryLoader } from './HistoryLoader';

let urls: string[];
beforeEach(() => {
  localStorage.clear();
  urls = [];
  vi.stubGlobal('fetch', vi.fn(async (u: RequestInfo | URL) => {
    urls.push(String(u));
    return { ok: true, json: async () => ({ telegrams: [], metadata: { total_count: 0, limit_reached: false } }) } as Response;
  }));
});
afterEach(() => vi.unstubAllGlobals());

const params = (u: string) => new URLSearchParams(u.split('?')[1]);

test('loads the window around a time point and asks to center on it (#566)', async () => {
  const onLoad = vi.fn();
  render(<HistoryLoader onClose={() => {}} onLoad={onLoad} limit={1000} mode="search" />);

  fireEvent.change(screen.getByLabelText('Time point'), { target: { value: '2026-11-20T14:03:27' } });
  // defaults: 1 hour before, 30 minutes after
  fireEvent.click(screen.getByText('Load Around Time Point'));

  await waitFor(() => expect(onLoad).toHaveBeenCalled());
  const point = new Date('2026-11-20T14:03:27').getTime();
  expect(Date.parse(params(urls[0]).get('start_time')!)).toBe(point - 3_600_000);
  expect(Date.parse(params(urls[0]).get('end_time')!)).toBe(point + 1_800_000);
  expect(onLoad.mock.calls[0][3]).toBe(point);
});

test('remembers the offsets for the next window', () => {
  const { unmount } = render(<HistoryLoader onClose={() => {}} limit={1000} mode="search" />);
  fireEvent.change(screen.getByLabelText('Before the time point'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Unit before'), { target: { value: 'seconds' } });
  unmount();

  render(<HistoryLoader onClose={() => {}} limit={1000} mode="search" />);
  expect(screen.getByLabelText('Before the time point')).toHaveValue(10);
  expect(screen.getByLabelText('Unit before')).toHaveValue('seconds');
});

test('asks for a time point when none is entered', () => {
  render(<HistoryLoader onClose={() => {}} limit={1000} mode="search" />);
  fireEvent.click(screen.getByText('Load Around Time Point'));
  expect(screen.getByText('Enter a time point.')).toBeInTheDocument();
  expect(urls).toHaveLength(0);
});

test('the group monitor loader has no time point section', () => {
  render(<HistoryLoader onClose={() => {}} limit={1000} mode="monitor" />);
  expect(screen.queryByLabelText('Time point')).not.toBeInTheDocument();
});
