import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WriteToBusPanel } from './WriteToBusPanel';

// Editable DPT in the Send panel (#342).

const IDLE = { state: 'idle' };

// GA whose project DPT is 5.001 (0–100 %) — the #342 case: 128 is out of range
// there, so the user must be able to override to 5.010 (0–255).
const TARGETS = [{ address: '1/2/3', name: 'Dimmer', main: 5, sub: 1 }];

function mockSend(routes: Record<string, unknown> = {}) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    void init;
    if (url.includes('/api/knx/send/scheduled/status')) return { ok: true, json: async () => IDLE } as Response;
    for (const [path, body] of Object.entries(routes)) {
      if (url.includes(path)) return { ok: true, json: async () => body } as Response;
    }
    if (url.includes('/api/knx/send')) return { ok: true, json: async () => ({ status: 'sent' }) } as Response;
    throw new Error(`Unexpected fetch: ${url}`);
  });
}

const dptInput = (c: HTMLElement) => c.querySelector('input[aria-label="Datapoint type"]') as HTMLInputElement;

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('fetch', mockSend());
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('the DPT field stays closed until the row has a group address', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  expect(dptInput(container)).toBeDisabled();
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  expect(dptInput(container)).toBeEnabled();
});

test('clearing the group address closes the DPT suggestions and they stay closed', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  const address = screen.getByPlaceholderText('GA');
  fireEvent.change(address, { target: { value: '1/2/3' } });
  fireEvent.focus(dptInput(container));
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();

  fireEvent.change(address, { target: { value: '' } });
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();

  fireEvent.change(address, { target: { value: '1/2/3' } });
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
});

test('the DPT suggestions sit with the field and name each type', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  const shell = container.querySelector('[data-dpt-field]') as HTMLElement;
  fireEvent.focus(input);
  const list = screen.getByRole('listbox', { name: 'Datapoint types' });
  const option = screen.getByRole('option', { name: /5\.001/ });
  expect(option).toHaveTextContent('Percent (%)');
  expect(screen.getByRole('option', { name: /5\.010/ })).toBeInTheDocument();
  // Bare Haupttyp for this GA's main, but not other mains' subtypes.
  const bareMain = [...list.querySelectorAll('[role="option"]')]
    .find(el => (el.textContent ?? '').trim().startsWith('5 ') || (el.textContent ?? '').trim() === '5'
      || /^\s*5(?!\.)/.test(el.textContent ?? ''));
  expect(bareMain).toBeTruthy();
  expect(screen.queryByRole('option', { name: /1\.001/ })).not.toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /9\.001/ })).not.toBeInTheDocument();
  expect(list).toContainElement(option);
  const rect = shell.getBoundingClientRect();
  expect(list.style.position).toBe('fixed');
  expect(list.style.left).toBe(`${rect.left}px`);
  expect(Number.parseFloat(list.style.top)).toBeCloseTo(rect.bottom + 4, 0);
});

test('opening the DPT suggestions highlights and reveals the current value', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  expect(input).toHaveValue('5.001');
  fireEvent.focus(input);
  const current = screen.getByRole('option', { name: /5\.001/ });
  expect(current).toHaveAttribute('aria-selected', 'true');
});

test('a GA with no project DPT offers every known DPT', () => {
  const { container } = render(
    <WriteToBusPanel
      targets={[{ address: '0/7/0', name: '', main: null, sub: null }]}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '0/7/0' } });
  expect(dptInput(container)).toHaveValue('');
  fireEvent.focus(dptInput(container));
  // Full catalog — not constrained to one main (and ^ so 11.001 ≠ 1.001).
  expect(screen.getByRole('option', { name: /^1\.001/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /^5\.001/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /^9\.001/ })).toBeInTheDocument();
});

test('a GA with no project DPT keeps every main after a DPT is picked', async () => {
  const { container } = render(
    <WriteToBusPanel
      targets={[{ address: '0/7/0', name: '', main: null, sub: null }]}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '0/7/0' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  fireEvent.mouseDown(screen.getByRole('option', { name: /^5\.001/ }));
  expect(input).toHaveValue('5.001');
  await waitFor(() => expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument());
  fireEvent.focus(input);
  const list = screen.getByRole('listbox', { name: 'Datapoint types' });
  // Still the full catalog — picking a DPT must not lock to that main.
  expect(screen.getByRole('option', { name: /^1\.001/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /^5\.001/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /^9\.001/ })).toBeInTheDocument();
  const mains = new Set(
    [...list.querySelectorAll('[role="option"]')]
      .map(el => (el.textContent ?? '').trim().match(/^(\d+)/)?.[1])
      .filter(Boolean),
  );
  expect(mains.size).toBeGreaterThan(3);
  expect(mains.has('1')).toBe(true);
  expect(mains.has('5')).toBe(true);
  expect(mains.has('9')).toBe(true);
});

test('picking a DPT that needs a value field keeps DPT input focus without reopening', async () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  fireEvent.mouseDown(screen.getByRole('option', { name: /5\.010/ }));
  expect(input).toHaveValue('5.010');
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.getByRole('button', { name: 'Toggle datapoint type list' }).tabIndex).toBe(-1);
  expect(screen.getByPlaceholderText(/Value/)).not.toHaveFocus();
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
});

test('picking a button-only DPT keeps DPT input focus without reopening', async () => {
  const { container } = render(
    <WriteToBusPanel
      targets={[{ address: '1/2/3', name: 'Switch', main: 1, sub: 1 }]}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  // Full catalog for main 1 — pick another boolean subtype.
  fireEvent.mouseDown(screen.getByRole('option', { name: /1\.002/ }));
  expect(input).toHaveValue('1.002');
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
});

test('focusing the DPT field selects the current value; Werthilfe open does not re-select', async () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  input.focus();
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(input.value.length);
  expect(await screen.findByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  // After focus, collapsing the caret must stick — Werthilfe must not re-select.
  input.setSelectionRange(input.value.length, input.value.length);
  document.dispatchEvent(new Event('selectionchange'));
  expect(input.selectionStart).toBe(input.value.length);
  expect(input.selectionEnd).toBe(input.value.length);
});

test('an exact DPT key does not filter the list until the user types while open', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  expect(input).toHaveValue('5.001');
  fireEvent.focus(input);
  const list = screen.getByRole('listbox', { name: 'Datapoint types' });
  // Full main-5 list is visible despite the exact draft.
  expect(screen.getByRole('option', { name: /5\.010/ })).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /5\.004/ })).toBeInTheDocument();
  fireEvent.change(input, { target: { value: '5.01' } });
  expect(list).toBeInTheDocument();
  expect(screen.getByRole('option', { name: /5\.010/ })).toBeInTheDocument();
  expect(screen.queryByRole('option', { name: /5\.004/ })).not.toBeInTheDocument();
});

test('the reset control sits inside the DPT field', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const shell = container.querySelector('[data-dpt-field]') as HTMLElement;
  expect(screen.queryByTitle(/Reset to project DPT/)).not.toBeInTheDocument();

  fireEvent.change(dptInput(container), { target: { value: '5.010' } });
  fireEvent.blur(dptInput(container));
  expect(screen.getByTitle('Reset to project DPT 5.001')).toBeInTheDocument();
  expect(shell.contains(screen.getByTitle('Reset to project DPT 5.001'))).toBe(true);
});

test('the DPT field shows the designation beside the key', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  expect(dptInput(container)).toHaveValue('5.001');
  const shell = container.querySelector('[data-dpt-field]') as HTMLElement;
  const designation = [...shell.querySelectorAll('span')].find(el => el.textContent === 'Percent (%)') as HTMLElement;
  expect(designation).toBeTruthy();
  expect(designation.style.textAlign).toBe('left');
  expect(designation.style.marginLeft).toBe('0.35rem');
});

test('DPT prefills from the project when a GA is chosen', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  expect(dptInput(container)).toHaveValue('5.001');
  // Not overridden yet → no reset affordance.
  expect(screen.queryByTitle(/Reset to project DPT/)).not.toBeInTheDocument();
});

test('overriding the DPT changes the effective DPT and shows a reset affordance', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });

  fireEvent.change(dptInput(container), { target: { value: '5.010' } });
  fireEvent.blur(dptInput(container));
  expect(dptInput(container)).toHaveValue('5.010');
  expect(screen.getByTitle('Reset to project DPT 5.001')).toBeInTheDocument();
});

test('the write widget follows the overridden DPT (main 5 → 1 renders On/Off)', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  // main 5 → free-value input
  expect(screen.getByPlaceholderText(/Value/)).toBeInTheDocument();

  fireEvent.change(dptInput(container), { target: { value: '1.001' } });
  fireEvent.blur(dptInput(container));
  // main 1 → On/Off buttons, free-value input gone
  expect(screen.getByRole('button', { name: /^on$/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /^off$/ })).toBeInTheDocument();
  expect(screen.queryByPlaceholderText(/Value/)).not.toBeInTheDocument();
});

test('changing the DPT main clears a stale value', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  fireEvent.change(screen.getByPlaceholderText(/Value/), { target: { value: '50' } });
  expect(screen.getByPlaceholderText(/Value/)).toHaveValue('50');

  // 5.001 → 9.001: main changes (5 → 9), still a free-value widget, value cleared.
  fireEvent.change(dptInput(container), { target: { value: '9.001' } });
  fireEvent.blur(dptInput(container));
  expect(screen.getByPlaceholderText(/Value/)).toHaveValue('');
});

test('sending uses the overridden DPT (the #342 case: 128 as 5.010)', async () => {
  const fetchMock = mockSend({ '/api/knx/send': { status: 'sent' } });
  vi.stubGlobal('fetch', fetchMock);

  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  fireEvent.change(dptInput(container), { target: { value: '5.010' } });
  fireEvent.blur(dptInput(container));
  fireEvent.change(screen.getByPlaceholderText(/Value/), { target: { value: '128' } });
  fireEvent.click(screen.getByRole('button', { name: /Write/ }));

  await waitFor(() => expect(screen.getByLabelText(/written '128' to 1\/2\/3/)).toBeInTheDocument());
  const sendCall = fetchMock.mock.calls.find(
    ([u]) => String(u).includes('/api/knx/send') && !String(u).includes('scheduled'),
  );
  const body = JSON.parse((sendCall![1] as RequestInit).body as string);
  expect(body).toMatchObject({ address: '1/2/3', payload: 128, dpt: '5.010' });
});

test('an invalid DPT is discarded on blur and the project DPT stays', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.change(input, { target: { value: '5.999' } });
  fireEvent.blur(input);
  expect(input).toHaveValue('5.001');
  expect(screen.queryByTitle(/Reset to project DPT/)).not.toBeInTheDocument();
});

test('reset restores the project DPT and drops the override', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  fireEvent.change(dptInput(container), { target: { value: '5.010' } });
  fireEvent.blur(dptInput(container));

  fireEvent.click(screen.getByTitle('Reset to project DPT 5.001'));
  expect(dptInput(container)).toHaveValue('5.001');
  expect(screen.queryByTitle(/Reset to project DPT/)).not.toBeInTheDocument();
});

test('reset to project DPT closes an open DPT Werthilfe like a committed Eingabe', async () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.change(input, { target: { value: '5.010' } });
  fireEvent.blur(input);
  fireEvent.focus(input);
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  // Typed filter still open — reset must discard it and apply the project DPT.
  fireEvent.change(input, { target: { value: '5.01' } });
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Reset to project DPT 5.001'));
  expect(input).toHaveValue('5.001');
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
  await waitFor(() => expect(input).toHaveFocus());
});

test('a free send value shows the DPT unit beside the value when known', () => {
  const { container } = render(
    <WriteToBusPanel
      targets={[{ address: '1/2/3', name: 'Temp', main: 9, sub: 1 }]}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  expect(dptInput(container)).toHaveValue('9.001');
  expect(screen.queryByText('°C')).not.toBeInTheDocument();

  fireEvent.change(screen.getByPlaceholderText(/Value/), { target: { value: '21.5' } });
  const valueField = container.querySelector('[data-value-field]') as HTMLElement;
  const unit = screen.getByText('°C');
  expect(valueField).toContainElement(unit);
  // Unit sits in the clear-slot sibling after the input (hover swaps unit ↔ clear).
  const valueInput = valueField.querySelector('input') as HTMLInputElement;
  expect(valueInput.nextElementSibling).toContainElement(unit);
  expect(valueInput).toHaveStyle({ textAlign: 'right' });
  expect(valueField).toHaveStyle({ width: '100%' });
});

test('a click anywhere in the DPT field opens the list', () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  fireEvent.blur(input);
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();

  fireEvent.mouseDown(screen.getByText('Percent (%)'));
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  expect(input).toHaveFocus();
});

test('Enter with the DPT list closed commits a bare main', () => {
  const { container } = render(
    <WriteToBusPanel
      targets={[{ address: '1/2/3', name: 'Switch', main: 1, sub: 1 }]}
      onClose={() => {}}
    />,
  );
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  expect(screen.getByRole('button', { name: /^on$/ })).toBeInTheDocument();

  const input = dptInput(container);
  // Typing clears the highlight so Enter commits free text (Esc would revert).
  fireEvent.change(input, { target: { value: '1' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input).toHaveValue('1');
  expect(screen.getByPlaceholderText('Value')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: /Write/ })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^on$/ })).not.toBeInTheDocument();
});

test('Enter with an open DPT list picks the highlighted entry', async () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  expect(screen.getByRole('listbox', { name: 'Datapoint types' })).toBeInTheDocument();
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input).toHaveValue('5.001');
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.getByPlaceholderText(/Value/)).not.toHaveFocus();
});

test('arrow keys move the DPT highlight without committing; Enter picks', async () => {
  const { container } = render(<WriteToBusPanel targets={TARGETS} onClose={() => {}} />);
  fireEvent.change(screen.getByPlaceholderText('GA'), { target: { value: '1/2/3' } });
  const input = dptInput(container);
  fireEvent.focus(input);
  const dptList = screen.getByRole('listbox', { name: 'Datapoint types' });
  expect(dptList.querySelector('[data-value="5.001"]')).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(input).toHaveValue('5.001');
  expect(input).toHaveFocus();
  expect(dptList.querySelector('[data-value="5.004"]')).toHaveAttribute('aria-selected', 'true');
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(input).toHaveValue('5.004');
  expect(screen.queryByRole('listbox', { name: 'Datapoint types' })).not.toBeInTheDocument();
  // Confirming the pick keeps DPT input focus (chevron is not focusable).
  await waitFor(() => expect(input).toHaveFocus());
  expect(screen.getByRole('button', { name: 'Toggle datapoint type list' }).tabIndex).toBe(-1);
  expect(screen.getByPlaceholderText(/Value/)).not.toHaveFocus();
});
