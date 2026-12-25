import { useState } from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, vi } from 'vitest';
import { GaCombobox } from './GaCombobox';

const OPTIONS = [
  { address: '1/2/3', name: 'Living room light' },
  { address: '4/5/6', name: 'Blinds south' },
  { address: '12/0/0', name: 'Heating mode' },
];

test('the chevron toggles the suggestion list', () => {
  render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={['12/0/0']} />,
  );
  const chevron = screen.getByRole('button', { name: 'Toggle suggestions' });
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.click(chevron);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.click(chevron);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('hover on a filled field swaps the chevron for Clear and clears the value', () => {
  const onChange = vi.fn();
  render(
    <GaCombobox value="1/2/3" onChange={onChange} options={OPTIONS} />,
  );
  const shell = screen.getByRole('combobox').parentElement!;
  expect(screen.getByRole('button', { name: 'Toggle suggestions' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument();

  fireEvent.mouseEnter(shell);
  expect(screen.queryByRole('button', { name: 'Toggle suggestions' })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenCalledWith('');

  fireEvent.mouseLeave(shell);
});

test('Clear does not open the suggestion dropdown', () => {
  const onChange = vi.fn();
  render(
    <GaCombobox value="1/2/3" onChange={onChange} options={OPTIONS} recentAddresses={['12/0/0']} />,
  );
  const shell = screen.getByRole('combobox').parentElement!;
  fireEvent.mouseEnter(shell);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenCalledWith('');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('Clear also fires onCommit with empty text', () => {
  const onChange = vi.fn();
  const onCommit = vi.fn();
  render(
    <GaCombobox value="1/2/3" onChange={onChange} onCommit={onCommit} options={OPTIONS} />,
  );
  fireEvent.mouseEnter(screen.getByRole('combobox').parentElement!);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(onChange).toHaveBeenCalledWith('');
  expect(onCommit).toHaveBeenCalledWith('');
});

test('a click on the field shell opens the suggestion list', () => {
  render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={['12/0/0']} />,
  );
  const input = screen.getByRole('combobox');
  fireEvent.mouseDown(input.parentElement!);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

test('focusing the combobox selects its contents; list open does not re-select', async () => {
  render(
    <GaCombobox
      value="1/2/3"
      onChange={() => {}}
      options={[{ address: '1/2/3', name: 'A' }, { address: '4/5/6', name: 'B' }]}
      recentAddresses={['1/2/3', '4/5/6']}
    />,
  );
  const input = screen.getByRole('combobox') as HTMLInputElement;
  fireEvent.mouseDown(input);
  expect(input).toHaveFocus();
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(5);
  expect(await screen.findByRole('listbox')).toBeInTheDocument();
  // After focus, collapsing the caret must stick — Werthilfe must not re-select.
  input.setSelectionRange(5, 5);
  document.dispatchEvent(new Event('selectionchange'));
  expect(input.selectionStart).toBe(5);
  expect(input.selectionEnd).toBe(5);
});

test('empty input shows recents above Werthilfe, separated by a divider', () => {
  render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={['12/0/0', '4/5/6']} />
  );
  fireEvent.focus(screen.getByRole('combobox'));

  const items = screen.getAllByRole('option');
  // Recents first, then remaining project options (1/2/3) after the divider.
  expect(items).toHaveLength(3);
  expect(items[0]).toHaveTextContent('12/0/0');
  expect(items[1]).toHaveTextContent('4/5/6');
  expect(items[2]).toHaveTextContent('1/2/3');
  expect(screen.getByRole('separator')).toBeInTheDocument();
});

test('X on a recent row removes that address without picking it', () => {
  const removed: string[] = [];
  const picks: string[] = [];
  render(
    <GaCombobox
      value=""
      onChange={(_text, option) => { if (option) picks.push(option.address ?? ''); }}
      options={OPTIONS}
      recentAddresses={['12/0/0', '4/5/6']}
      onRemoveRecent={addr => removed.push(addr)}
    />,
  );
  fireEvent.focus(screen.getByRole('combobox'));
  const removeBtns = screen.getAllByRole('button', { name: 'Remove from recents' });
  expect(removeBtns).toHaveLength(2);
  fireEvent.mouseDown(removeBtns[0]);
  expect(removed).toEqual(['12/0/0']);
  expect(picks).toEqual([]);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

test('input size follows placeholder or value, not the browser default of 20', () => {
  const { rerender } = render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} placeholder="GA" />,
  );
  expect(screen.getByRole('combobox')).toHaveAttribute('size', '2');

  rerender(
    <GaCombobox value="31/7/255" onChange={() => {}} options={OPTIONS} placeholder="GA" />,
  );
  expect(screen.getByRole('combobox')).toHaveAttribute('size', '8');
});

test('input grows with the shell instead of clipping at Nch', () => {
  render(
    <div style={{ width: 320 }}>
      <GaCombobox
        display="name"
        value="CNT_MOS_BWM55_Tagmodus"
        onChange={() => {}}
        options={OPTIONS}
        placeholder="Group name"
        width="100%"
      />
    </div>,
  );
  const input = screen.getByRole('combobox');
  expect(input).toHaveAttribute('size', String('CNT_MOS_BWM55_Tagmodus'.length));
  expect(input.style.width).toBe('100%');
  expect(input.style.flex).toMatch(/1/);
});

test('group names are left-aligned and ellipsize on the right when overflowing', () => {
  render(
    <GaCombobox
      display="name"
      value="CNT_MOS_BWM55_Tagmodus"
      onChange={() => {}}
      options={OPTIONS}
      placeholder="Group name"
      width="100%"
    />,
  );
  const input = screen.getByRole('combobox');
  expect(input.style.textAlign).toBe('left');
  expect(input.style.textOverflow).toBe('ellipsis');
  expect(input.style.overflow).toBe('hidden');
});

test('suggestion list is portaled to document.body so it does not expand the field wrap', () => {
  const { container } = render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={['12/0/0']} />,
  );
  fireEvent.focus(screen.getByRole('combobox'));
  const list = screen.getByRole('listbox');
  expect(list.parentElement).toBe(document.body);
  expect(container.querySelector('[role="listbox"]')).toBeNull();
  expect(list).toHaveStyle({ position: 'fixed' });
});

test('shows Werthilfe on focus when there are no recents', () => {
  render(<GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={[]} />);
  fireEvent.focus(screen.getByRole('combobox'));
  const items = screen.getAllByRole('option');
  expect(items).toHaveLength(3);
  expect(screen.queryByRole('separator')).not.toBeInTheDocument();
});

test('Escape reverts the field to the focus-time value and closes the list', () => {
  function Harness() {
    const [value, setValue] = useState('1/2/3');
    return <GaCombobox value={value} onChange={setValue} options={OPTIONS} />;
  }
  render(<Harness />);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '9/9/9' } });
  expect(input).toHaveValue('9/9/9');
  fireEvent.keyDown(input, { key: 'Escape' });
  expect(input).toHaveValue('1/2/3');
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('clicking the field shell toggles the suggestion list', () => {
  render(
    <GaCombobox value="" onChange={() => {}} options={OPTIONS} recentAddresses={['12/0/0']} />,
  );
  const input = screen.getByRole('combobox');
  const shell = input.parentElement!;
  fireEvent.focus(input);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
  fireEvent.mouseDown(shell);
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  fireEvent.mouseDown(shell);
  expect(screen.getByRole('listbox')).toBeInTheDocument();
});

test('ranks the exact address match first and preselects it, ahead of infix matches (#217)', async () => {
  const picked: string[] = [];
  render(
    <GaCombobox
      value="2/4/1"
      onChange={(addr, option) => { if (option) picked.push(addr); }}
      options={[
        { address: '12/4/1', name: 'Waldi: Präsenz in den letzten 5 Minuten' },
        { address: '12/4/10', name: 'Waldi: Präsenz HKL' },
        { address: '2/4/1', name: 'Haus: Zeit' },
        { address: '2/4/10', name: 'Haus: Datum' },
      ]}
    />
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);

  const items = screen.getAllByRole('option');
  expect(items[0]).toHaveTextContent('2/4/1');
  // Prefix matches ("2/4/10") rank ahead of pure infix matches ("12/4/1").
  expect(items[1]).toHaveTextContent('2/4/10');

  // Enter picks the preselected exact match without arrowing down.
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(picked).toEqual(['2/4/1']);
  await vi.waitFor(() => expect(input).toHaveFocus());
  expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
});

test('ranks an exact name match first (#217)', () => {
  render(
    <GaCombobox
      value="blinds south"
      onChange={() => {}}
      options={[
        { address: '4/5/7', name: 'Blinds south west' },
        { address: '4/5/6', name: 'Blinds south' },
      ]}
    />
  );
  fireEvent.focus(screen.getByRole('combobox'));
  const items = screen.getAllByRole('option');
  expect(items[0]).toHaveTextContent('4/5/6');
});

test('name display lists the name before the address', () => {
  render(
    <GaCombobox
      display="name"
      value="blinds"
      onChange={() => {}}
      options={OPTIONS}
    />
  );
  fireEvent.focus(screen.getByRole('combobox'));
  const text = screen.getByRole('option').textContent ?? '';
  expect(text.indexOf('Blinds south')).toBeGreaterThanOrEqual(0);
  expect(text.indexOf('Blinds south')).toBeLessThan(text.indexOf('4/5/6'));
});

test('commits on blur and Enter, not on each keystroke', () => {
  const commits: string[] = [];
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <GaCombobox
        value={value}
        onChange={setValue}
        onCommit={text => commits.push(text)}
        options={OPTIONS}
      />
    );
  }
  render(<Harness />);
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: '9/9/9' } });
  expect(commits).toEqual([]);
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(commits).toEqual(['9/9/9']);
  fireEvent.blur(input);
  expect(commits).toEqual(['9/9/9', '9/9/9']);
});

test('arrow keys move through the suggestions and Enter selects the highlighted one', () => {
  const picks: string[] = [];
  render(
    <GaCombobox
      value="1"
      onChange={(_text, option) => { if (option) picks.push(option.address ?? ''); }}
      options={OPTIONS}
    />
  );
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  const items = () => screen.getAllByRole('option');
  expect(items()[0]).toHaveAttribute('data-active', 'true');
  expect(items()[1]).toHaveAttribute('data-active', 'false');

  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(items()[1]).toHaveAttribute('data-active', 'true');
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  expect(items()[1]).toHaveAttribute('data-active', 'true');
  fireEvent.keyDown(input, { key: 'ArrowUp' });
  expect(items()[0]).toHaveAttribute('data-active', 'true');

  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(picks).toEqual(['12/0/0']);
});

test('typing clears the suggestion highlight; blur keeps free text', () => {
  const picks: string[] = [];
  const commits: string[] = [];
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <GaCombobox
        value={value}
        onChange={(text, option) => { setValue(text); if (option) picks.push(option.address ?? ''); }}
        onCommit={text => commits.push(text)}
        options={OPTIONS}
      />
    );
  }
  render(<Harness />);
  const input = screen.getByRole('combobox');
  fireEvent.focus(input);
  fireEvent.change(input, { target: { value: '1' } });
  for (const opt of screen.getAllByRole('option')) {
    expect(opt).toHaveAttribute('data-active', 'false');
  }
  fireEvent.blur(input);
  expect(picks).toEqual([]);
  expect(commits).toEqual(['1']);
  expect(input).toHaveValue('1');
});

test('blur of an incomplete value adopts a highlighted suggestion', () => {
  const picks: string[] = [];
  const commits: string[] = [];
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <GaCombobox
        value={value}
        onChange={(text, option) => { setValue(text); if (option) picks.push(option.address ?? ''); }}
        onCommit={text => commits.push(text)}
        options={OPTIONS}
      />
    );
  }
  render(<Harness />);
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: '1' } });
  fireEvent.keyDown(input, { key: 'ArrowDown' });
  fireEvent.blur(input);
  expect(picks).toEqual(['1/2/3']);
  expect(commits).toEqual([]);
  expect(input).toHaveValue('1/2/3');
});

test('Enter after typing commits free text instead of a suggestion', () => {
  const picks: string[] = [];
  const commits: string[] = [];
  function Harness() {
    const [value, setValue] = useState('');
    return (
      <GaCombobox
        value={value}
        onChange={(text, option) => { setValue(text); if (option) picks.push(option.address ?? ''); }}
        onCommit={text => commits.push(text)}
        options={OPTIONS}
      />
    );
  }
  render(<Harness />);
  const input = screen.getByRole('combobox');
  fireEvent.change(input, { target: { value: '9/9/9' } });
  fireEvent.keyDown(input, { key: 'Enter' });
  expect(picks).toEqual([]);
  expect(commits).toEqual(['9/9/9']);
});

test('filters recents and Werthilfe together from the first typed character', () => {
  render(
    <GaCombobox
      value="1"
      onChange={() => {}}
      options={OPTIONS}
      recentAddresses={['12/0/0', '4/5/6']}
    />,
  );
  fireEvent.focus(screen.getByRole('combobox'));

  const items = screen.getAllByRole('option');
  // Recent 12/0/0 matches "1"; 4/5/6 does not. Help adds 1/2/3 (12/0/0 already in recents).
  expect(items[0]).toHaveTextContent('12/0/0');
  expect(items[1]).toHaveTextContent('1/2/3');
  expect(items).toHaveLength(2);
  expect(screen.getByRole('separator')).toBeInTheDocument();
});
