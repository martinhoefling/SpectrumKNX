import { type ComponentProps, useState } from 'react';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, expect, test, vi } from 'vitest';
import { FocusList } from './FocusList';
import { badgeColumnWidth } from './BadgeColumn';
import { resetLastPaletteColorIndex } from '../utils/markColors';
import { resetTargetColors, TARGET_COLORS, useTargetColors } from '../utils/targetColors';

const ENTRIES = [
  { address: '0/1/2', name: 'Licht Küche' },
  { address: '1/0/1', name: 'Licht Flur' },
  { address: '2/0/1', name: 'Rollladen' },
  { address: '3/0/1', name: 'Heizung' },
];

// Every render of a row renders its AddressActions once; logging those shows
// which rows a change reached.
const rowRenders = vi.hoisted(() => [] as string[]);
vi.mock('./telegramCell', async importOriginal => {
  const actual = await importOriginal<typeof import('./telegramCell')>();
  const AddressActions = (props: ComponentProps<typeof actual.AddressActions>) => {
    rowRenders.push(props.address);
    return <actual.AddressActions {...props} />;
  };
  return { ...actual, AddressActions };
});

const row = (address: string) => document.querySelector(`[data-focus-address="${address}"]`) as HTMLElement;

beforeEach(() => {
  resetLastPaletteColorIndex();
  resetTargetColors();
  rowRenders.length = 0;
});

function renderListProps(overrides: Partial<ComponentProps<typeof FocusList>> = {}): ComponentProps<typeof FocusList> {
  return {
    mode: 'ga',
    entries: ENTRIES,
    focused: [],
    onFocusedChange: vi.fn(),
    search: '',
    onSearchChange: vi.fn(),
    compact: false,
    onCompactChange: vi.fn(),
    counts: { '0/1/2': 4, '1/0/1': 0, '3/0/1': 9 },
    ...overrides,
  };
}

function renderList(overrides: Partial<ComponentProps<typeof FocusList>> = {}) {
  const props = renderListProps(overrides);
  render(<FocusList {...props} />);
  return props;
}

test('shows telegram badges whose count is zero', () => {
  renderList();
  const badge = within(row('0/1/2')).getByTitle('Telegrams');
  expect(badge).toHaveTextContent('4');
  const badgeSlot = (address: string) => row(address).querySelector('[data-badge-slot]') as HTMLElement;
  expect(badgeSlot('0/1/2')).toContainElement(badge);
  const column = badgeColumnWidth(9);
  expect(badgeSlot('0/1/2').style.width).toBe(column);
  expect(badgeSlot('3/0/1').style.width).toBe(column);
  expect(badgeSlot('1/0/1').style.width).toBe(column);
  const addressLine = (address: string) => row(address).querySelector('[data-focus-address-line]') as HTMLElement;
  expect(addressLine('0/1/2').lastElementChild).toBe(badgeSlot('0/1/2'));
  expect(addressLine('0/1/2')).toContainElement(row('0/1/2').querySelector('[data-focus-actions]'));
  const name = row('0/1/2').querySelector('[data-focus-name]') as HTMLElement;
  expect(addressLine('0/1/2').nextElementSibling).toBe(name);
  expect(within(row('3/0/1')).getByTitle('Telegrams')).toHaveTextContent('9');
  expect(within(row('1/0/1')).getByTitle('Telegrams')).toHaveTextContent('0');
  expect(within(row('2/0/1')).getByTitle('Telegrams')).toHaveTextContent('0');
});

test('a zero badge uses the same pill as a positive count', () => {
  renderList({ focused: ['1/0/1'] });
  const zero = within(row('1/0/1')).getByTitle('Telegrams');
  const positive = within(row('0/1/2')).getByTitle('Telegrams');
  expect(zero).toHaveTextContent('0');
  expect(zero.style.color).toBe(positive.style.color);
  expect(zero.style.background).toBe(positive.style.background);
  expect(zero.style.border).toBe(positive.style.border);
  expect(within(row('2/0/1')).getByTitle('Telegrams')).toHaveTextContent('0');
  expect(row('1/0/1').style.width).toBe('100%');
});

test('highlights addresses that have telegrams in the unfiltered buffer', () => {
  renderList({ counts: { '0/1/2': 8, '1/0/1': 0, '2/0/1': 1 } });
  // Bold is the only mark; colour and base weight come from the leaf classes.
  expect(screen.getByText('0/1/2').style.fontWeight).toBe('700');
  expect(screen.getByText('2/0/1').style.fontWeight).toBe('700');
  expect(screen.getByText('1/0/1').style.fontWeight).toBe('');
  for (const address of ['0/1/2', '1/0/1']) expect(screen.getByText(address).style.color).toBe('');
});

test('highlights no address until counts have loaded', () => {
  renderList({ counts: undefined });
  expect(screen.getByText('0/1/2').style.fontWeight).toBe('');
});

test('keeps every address fully visible — no ellipsis shrink', () => {
  renderList();
  const addr = screen.getByText('0/1/2');
  expect(addr.style.textOverflow).toBe('');
  expect(addr.style.overflow).toBe('');
  expect(addr.style.flexShrink).toBe('0');
  expect(addr.style.whiteSpace).toBe('nowrap');
  expect(addr.closest('[data-focus-addr-cluster]')).toBeTruthy();
});

test('rows take the leaf design of the filter pane: Target classes for group addresses, Source for devices', () => {
  const { unmount } = render(<FocusList {...renderListProps({ focused: ['0/1/2'] })} />);
  expect(screen.getByText('0/1/2')).toHaveClass('tt-addr', 'tt-addr-target');
  expect(row('0/1/2').querySelector('[data-focus-name]')).toHaveClass('tt-subtitle', 'tt-subtitle-target-name');
  expect(within(row('0/1/2')).getByRole('checkbox', { name: 'Focus 0/1/2' })).toHaveClass('tri-checkbox', 'tri-checkbox--on');
  expect(within(row('1/0/1')).getByRole('checkbox', { name: 'Focus 1/0/1' })).not.toHaveClass('tri-checkbox--on');
  unmount();

  render(<FocusList {...renderListProps({ mode: 'pa', entries: [{ address: '1.1.1', name: 'Taster' }, { address: '1.1.2' }], counts: {} })} />);
  expect(screen.getByText('1.1.1')).toHaveClass('tt-addr', 'tt-addr-source');
  const name = row('1.1.1').querySelector('[data-focus-name]') as HTMLElement;
  expect(name).toHaveClass('tt-subtitle');
  expect(name).not.toHaveClass('tt-subtitle-target-name');
  // A nameless entry keeps its second line, so every row is the same height.
  expect(row('1.1.2').querySelector('[data-focus-name]')?.textContent).toBe('\u00A0');
});

test('nameless buffer entries omit the name line', () => {
  render(<FocusList {...renderListProps({
    entries: [{ address: '0/1/2' }, { address: '1/0/1' }],
    counts: {},
  })} />);
  expect(row('0/1/2').querySelector('[data-focus-name]')).toBeNull();
  expect(row('1/0/1').querySelector('[data-focus-name]')).toBeNull();
});

test('a new tally renders only the rows whose count changed', () => {
  const props = renderListProps();
  const { rerender } = render(<FocusList {...props} />);
  expect(new Set(rowRenders)).toEqual(new Set(ENTRIES.map(entry => entry.address)));

  rowRenders.length = 0;
  // A new callback from the owner must not reach the rows either.
  rerender(<FocusList {...props} onFocusedChange={vi.fn()} counts={{ '0/1/2': 5, '1/0/1': 0, '3/0/1': 9 }} />);
  expect(within(row('0/1/2')).getByTitle('Telegrams')).toHaveTextContent('5');
  expect(rowRenders).toEqual(['0/1/2']);

  rowRenders.length = 0;
  // The same figures in a new object, as every tally delivers them.
  rerender(<FocusList {...props} counts={{ '0/1/2': 5, '1/0/1': 0, '3/0/1': 9 }} />);
  expect(rowRenders).toEqual([]);
});

test('limitTo lists only its addresses, focused or not', () => {
  const props = renderListProps({ focused: ['0/1/2', '2/0/1'], limitTo: ['2/0/1', '3/0/1'] });
  const { rerender } = render(<FocusList {...props} />);
  expect(row('2/0/1')).toBeInTheDocument();
  expect(row('3/0/1')).toBeInTheDocument();
  expect(row('0/1/2')).not.toBeInTheDocument();
  expect(row('1/0/1')).not.toBeInTheDocument();

  // Empty limit = active filter with no addresses for this tab (list none).
  rerender(<FocusList {...props} limitTo={[]} />);
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();
  expect(screen.queryByText('1/0/1')).not.toBeInTheDocument();
  expect(screen.getByText('No matches.')).toBeInTheDocument();

  // `undefined` restores the full project; prior focus selection is unchanged.
  rerender(<FocusList {...props} limitTo={undefined} />);
  expect(within(row('0/1/2')).getByRole('checkbox', { name: 'Focus 0/1/2' })).toHaveAttribute('aria-checked', 'true');
  expect(row('1/0/1')).toBeInTheDocument();
});

test('a limit that matches no project address reads as no matches', () => {
  renderList({ limitTo: ['9/9/9'] });
  expect(screen.getByText('No matches.')).toBeInTheDocument();
});

test('Compact is not offered for a focus that the limit hides', () => {
  const props = renderListProps({ focused: ['0/1/2'], limitTo: ['3/0/1'], onCheckedOnlyChange: vi.fn() });
  const { rerender } = render(<FocusList {...props} />);
  expect(screen.getByRole('button', { name: 'Compact' })).toBeDisabled();
  rerender(<FocusList {...props} limitTo={['0/1/2', '3/0/1']} />);
  expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled();
});

test('a row acts on the selections of the latest render', () => {
  const onFocusedChange = vi.fn();
  const props = renderListProps({ onFocusedChange });
  const { rerender } = render(<FocusList {...props} />);
  // The row for 3/0/1 does not render for this change, yet its ctrl-click has
  // to add to the new selection rather than to the one it was rendered with.
  rowRenders.length = 0;
  rerender(<FocusList {...props} focused={['0/1/2']} />);
  expect(rowRenders).toEqual(['0/1/2']);
  fireEvent.click(within(row('3/0/1')).getByRole('checkbox', { name: 'Focus 3/0/1' }), { ctrlKey: true });
  expect(onFocusedChange).toHaveBeenLastCalledWith(['0/1/2', '3/0/1']);
});

test('shows row actions on focused rows and on hover, and quick filter toggles on its own', () => {
  renderList({ focused: ['0/1/2'] });
  const actions = (address: string) => row(address).querySelector('[data-focus-actions]') as HTMLElement;
  expect(actions('0/1/2').style.opacity).toBe('1');
  expect(actions('1/0/1').style.opacity).toBe('0');
  expect(actions('1/0/1').style.width).toBe('');
  expect(actions('1/0/1').style.pointerEvents).toBe('none');
  expect(actions('1/0/1').style.gap).toBe('0.125rem');
  // Focused leaf: action icons stay in the strip (inline CSS beats TT opacity:0).
  expect(actions('0/1/2').querySelector('.address-actions-inline')).toBeTruthy();
  expect(within(actions('0/1/2')).queryByRole('button', { name: 'Toggle focus' })).not.toBeInTheDocument();
  expect(within(actions('0/1/2')).getByRole('button', { name: 'Focus filter' })).toHaveAttribute('aria-pressed', 'false');
  expect(within(actions('0/1/2')).getByRole('button', { name: 'Visualize this GA' })).toHaveAttribute('aria-pressed', 'false');
  expect(within(actions('0/1/2')).getByRole('button', { name: 'Toggle target' })).toHaveAttribute('aria-pressed', 'false');
  expect(within(row('1/0/1')).queryByRole('button', { name: 'Toggle focus' })).not.toBeInTheDocument();
  expect(within(row('1/0/1')).getByRole('button', { name: 'Focus filter' })).toBeInTheDocument();
  expect(within(row('1/0/1')).getByRole('button', { name: 'Visualize this GA' })).toBeInTheDocument();
  expect(within(row('1/0/1')).getByRole('button', { name: 'Toggle target' })).toBeInTheDocument();

  fireEvent.mouseEnter(row('1/0/1'));
  expect(actions('1/0/1').style.opacity).toBe('1');
  expect(actions('1/0/1').style.pointerEvents).toBe('auto');

  const own = within(row('0/1/2')).getByRole('button', { name: 'Focus filter' });
  const other = within(row('1/0/1')).getByRole('button', { name: 'Focus filter' });
  expect(own).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(own);
  expect(own).toHaveAttribute('aria-pressed', 'true');
  expect(own).toHaveClass('active');
  expect(other).toHaveAttribute('aria-pressed', 'false');
  expect(other).not.toHaveClass('active');
  fireEvent.click(own);
  expect(own).toHaveAttribute('aria-pressed', 'false');

  const seen = within(row('0/1/2')).getByRole('button', { name: 'Toggle target' });
  expect(seen).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(seen);
  expect(seen).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(seen);
  expect(seen).toHaveAttribute('aria-pressed', 'false');
});

test('Focus icons: plain exclusive; Ctrl collects; Alt exclusive+opens list', () => {
  const onNavigateList = vi.fn();
  renderList({ onNavigateList });
  const filter = (address: string) => within(row(address)).getByRole('button', { name: 'Focus filter' });
  const viz = (address: string) => within(row(address)).getByRole('button', { name: /Visualize this/ });

  fireEvent.click(filter('0/1/2'));
  fireEvent.click(filter('1/0/1'));
  expect(filter('0/1/2')).toHaveAttribute('aria-pressed', 'false');
  expect(filter('1/0/1')).toHaveAttribute('aria-pressed', 'true');
  expect(onNavigateList).not.toHaveBeenCalled();

  fireEvent.click(filter('2/0/1'), { ctrlKey: true });
  expect(filter('0/1/2')).toHaveAttribute('aria-pressed', 'false');
  expect(filter('1/0/1')).toHaveAttribute('aria-pressed', 'true');
  expect(filter('2/0/1')).toHaveAttribute('aria-pressed', 'true');
  expect(onNavigateList).not.toHaveBeenCalled();

  fireEvent.click(viz('0/1/2'));
  fireEvent.click(filter('0/1/2'), { ctrlKey: true });
  expect(viz('0/1/2')).toHaveAttribute('aria-pressed', 'true');
  expect(filter('0/1/2')).toHaveAttribute('aria-pressed', 'true');
  expect(filter('1/0/1')).toHaveAttribute('aria-pressed', 'true');

  fireEvent.click(filter('2/0/1'), { altKey: true });
  expect(filter('2/0/1')).toHaveAttribute('aria-pressed', 'true');
  expect(onNavigateList).toHaveBeenCalledTimes(1);

  expect(filter('2/0/1').getAttribute('title') ?? '').toContain('Ctrl-click keeps the others');
  expect(filter('2/0/1').getAttribute('title') ?? '').toContain('Alt-click is exclusive and opens');
});

test('keeps a row’s icons visible while one of its toggles is on', () => {
  renderList();
  const actions = (address: string) => row(address).querySelector('[data-focus-actions]') as HTMLElement;
  expect(actions('1/0/1').style.opacity).toBe('0');

  fireEvent.mouseEnter(row('1/0/1'));
  fireEvent.click(within(row('1/0/1')).getByRole('button', { name: 'Focus filter' }));
  fireEvent.mouseLeave(row('1/0/1'));
  expect(actions('1/0/1').style.opacity).toBe('1');
  expect(actions('1/0/1').style.pointerEvents).toBe('auto');
  expect(actions('0/1/2').style.opacity).toBe('0');

  fireEvent.mouseEnter(row('1/0/1'));
  fireEvent.click(within(row('1/0/1')).getByRole('button', { name: 'Focus filter' }));
  fireEvent.click(within(row('1/0/1')).getByRole('button', { name: 'Toggle target' }));
  fireEvent.mouseLeave(row('1/0/1'));
  expect(actions('1/0/1').style.opacity).toBe('1');

  fireEvent.mouseEnter(row('1/0/1'));
  fireEvent.click(within(row('1/0/1')).getByRole('button', { name: 'Toggle target' }));
  fireEvent.mouseLeave(row('1/0/1'));
  expect(actions('1/0/1').style.opacity).toBe('0');
  expect(actions('1/0/1').style.pointerEvents).toBe('none');
});

test('keeps a row’s icons visible while it has a colour', () => {
  const { rerender } = render(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      targetColors={{ '1/0/1': TARGET_COLORS[0] }}
    />,
  );
  const actions = (address: string) => row(address).querySelector('[data-focus-actions]') as HTMLElement;
  expect(actions('1/0/1').style.opacity).toBe('1');
  expect(actions('1/0/1').style.pointerEvents).toBe('auto');
  expect(actions('0/1/2').style.opacity).toBe('0');

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      targetColors={{}}
    />,
  );
  expect(actions('1/0/1').style.opacity).toBe('0');
});

test('hides telegram badges until counts have loaded', () => {
  renderList({ counts: undefined });
  expect(screen.queryByTitle('Telegrams')).not.toBeInTheDocument();
});

test('Compact is disabled until an entry is focused, toggled, or coloured', () => {
  const onCheckedOnlyChange = vi.fn();
  const { rerender } = render(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly={false}
      onCheckedOnlyChange={onCheckedOnlyChange}
    />,
  );
  const button = screen.getByRole('button', { name: 'Compact' });
  expect(button).toBeDisabled();
  expect(button).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(button);
  expect(onCheckedOnlyChange).not.toHaveBeenCalled();
  expect(screen.getByText('2/0/1')).toBeInTheDocument();

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={['0/1/2']}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly
      onCheckedOnlyChange={onCheckedOnlyChange}
    />,
  );
  expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled();
  expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('2/0/1')).not.toBeInTheDocument();

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly
      onCheckedOnlyChange={onCheckedOnlyChange}
    />,
  );
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  expect(screen.queryByText('2/0/1')).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled();
});

test('Compact shows only focused rows, including those without telegrams', () => {
  renderList({ checkedOnly: true, focused: ['1/0/1'] });
  expect([...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'))).toEqual(['1/0/1']);
  expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute(
    'title',
    'Show focused entries, active toggles and coloured entries — Ctrl-click refreshes (drops unselected)',
  );
});

test('Compact keeps leaf order when a focused entry is unchecked', () => {
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const { rerender } = render(
    <FocusList
      {...renderListProps({ checkedOnly: true, focused: ['0/1/2', '1/0/1'] })}
    />,
  );
  expect(shown()).toEqual(['0/1/2', '1/0/1']);
  // Without Compact, unfocusing 0/1/2 would float 1/0/1 above it via the pin split.
  rerender(<FocusList {...renderListProps({ checkedOnly: true, focused: ['1/0/1'] })} />);
  expect(shown()).toEqual(['0/1/2', '1/0/1']);
});

test('Compact keeps rows that leave the live set until Ctrl-click or Compact is toggled', () => {
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const without = ENTRIES.filter(e => e.address !== '0/1/2');
  const { rerender } = render(
    <FocusList {...renderListProps({ checkedOnly: true, focused: ['0/1/2'], entries: ENTRIES })} />,
  );
  expect(shown()).toEqual(['0/1/2']);
  rerender(<FocusList {...renderListProps({ checkedOnly: true, focused: ['0/1/2'], entries: without })} />);
  expect(shown()).toEqual(['0/1/2']);
  fireEvent.click(screen.getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(shown()).toEqual([]);

  rerender(<FocusList {...renderListProps({ checkedOnly: true, focused: ['0/1/2'], entries: ENTRIES })} />);
  expect(shown()).toEqual(['0/1/2']);
  rerender(<FocusList {...renderListProps({ checkedOnly: true, focused: ['0/1/2'], entries: without })} />);
  expect(shown()).toEqual(['0/1/2']);
  rerender(<FocusList {...renderListProps({ checkedOnly: false, focused: ['0/1/2'], entries: without })} />);
  expect(shown()).not.toContain('0/1/2');
  rerender(<FocusList {...renderListProps({ checkedOnly: true, focused: ['0/1/2'], entries: without })} />);
  expect(shown()).toEqual([]);
});

test('Ctrl-click Compact refreshes sticky list and drops unselected leaves', () => {
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  function Harness() {
    const [focused, setFocused] = useState(['0/1/2', '1/0/1']);
    return (
      <FocusList
        {...renderListProps({ checkedOnly: true, focused, onFocusedChange: setFocused })}
      />
    );
  }
  render(<Harness />);
  expect(shown()).toEqual(['0/1/2', '1/0/1']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 0/1/2' }));
  expect(shown()).toEqual(['0/1/2', '1/0/1']);
  fireEvent.click(screen.getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(shown()).toEqual(['1/0/1']);
});

test('an empty Compact list turns Compact off', () => {
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  function Harness() {
    const [checkedOnly, setCheckedOnly] = useState(true);
    const [focused, setFocused] = useState(['0/1/2']);
    return (
      <FocusList
        {...renderListProps({
          checkedOnly,
          onCheckedOnlyChange: setCheckedOnly,
          focused,
          onFocusedChange: setFocused,
        })}
      />
    );
  }
  render(<Harness />);
  expect(shown()).toEqual(['0/1/2']);
  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 0/1/2' }));
  expect(shown()).toEqual(['0/1/2']);
  fireEvent.click(screen.getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(screen.getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
  expect(shown()).toEqual(['0/1/2', '1/0/1', '2/0/1', '3/0/1']);
});

test('Compact ignores checkboxes, toggles and colours that belong to the other list', () => {
  renderList({
    focused: ['9.9.9'],
    quickFilter: ['8.8.8'],
    onQuickFilterChange: vi.fn(),
    lastSeen: ['7.7.7'],
    onLastSeenChange: vi.fn(),
    targetColors: { '1.1.1': TARGET_COLORS[1] },
  });
  expect(screen.getByRole('button', { name: 'Compact' })).toBeDisabled();
});

test('Compact is available for an active toggle or a colour and shows those rows', () => {
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const { rerender } = render(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly={false}
      quickFilter={['2/0/1']}
      onQuickFilterChange={vi.fn()}
      lastSeen={['0/1/2']}
      onLastSeenChange={vi.fn()}
      targetColors={{ '1/0/1': TARGET_COLORS[0] }}
    />,
  );
  expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled();

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly
      quickFilter={['2/0/1']}
      onQuickFilterChange={vi.fn()}
      lastSeen={['0/1/2']}
      onLastSeenChange={vi.fn()}
      targetColors={{ '1/0/1': TARGET_COLORS[0] }}
    />,
  );
  expect(shown()).toEqual(['0/1/2', '1/0/1', '2/0/1']);

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      checkedOnly
      quickFilter={[]}
      onQuickFilterChange={vi.fn()}
      lastSeen={[]}
      onLastSeenChange={vi.fn()}
      targetColors={{}}
    />,
  );
  expect(shown()).toEqual(['0/1/2', '1/0/1', '2/0/1']);
});

test('Verdichten hides entries with no telegram in the buffer, including checked ones', () => {
  const view = (focused: string[], counts: Record<string, number> = { '0/1/2': 4, '1/0/1': 0, '3/0/1': 9 }) => (
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={focused}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact
      onCompactChange={vi.fn()}
      counts={counts}
    />
  );
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const { rerender } = render(view(['1/0/1', '0/1/2']));
  expect(shown()).toEqual(['0/1/2', '3/0/1']);
  expect(screen.getByRole('button', { name: 'Verdichten' })).toHaveAttribute('title', 'Hide entries with no telegrams');

  rerender(view([], { '0/1/2': 0, '1/0/1': 0, '3/0/1': 9 }));
  expect(shown()).toEqual(['0/1/2', '1/0/1', '3/0/1']);
});

test('Verdichten keeps an entry while a toggle on it is on', () => {
  function Harness() {
    const [compact, setCompact] = useState(false);
    return (
      <FocusList
        mode="ga"
        entries={ENTRIES}
        focused={[]}
        onFocusedChange={vi.fn()}
        search=""
        onSearchChange={vi.fn()}
        compact={compact}
        onCompactChange={setCompact}
        counts={{ '0/1/2': 0, '1/0/1': 0, '2/0/1': 0, '3/0/1': 9 }}
      />
    );
  }
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const { rerender } = render(<Harness />);

  fireEvent.click(within(row('2/0/1')).getByRole('button', { name: 'Focus filter' }));
  fireEvent.click(within(row('2/0/1')).getByRole('button', { name: 'Toggle target' }));
  fireEvent.click(screen.getByRole('button', { name: 'Verdichten' }));
  expect(shown()).toEqual(['2/0/1', '3/0/1']);

  fireEvent.click(within(row('2/0/1')).getByRole('button', { name: 'Focus filter' }), { ctrlKey: true });
  expect(shown()).toEqual(['2/0/1', '3/0/1']);
  fireEvent.click(within(row('2/0/1')).getByRole('button', { name: 'Toggle target' }));
  expect(shown()).toEqual(['3/0/1']);

  rerender(
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact
      onCompactChange={vi.fn()}
      counts={{ '0/1/2': 0, '1/0/1': 0, '3/0/1': 9 }}
      lastSeen={['1/0/1']}
      onLastSeenChange={vi.fn()}
    />,
  );
  expect(shown()).toEqual(['1/0/1', '3/0/1']);
});

test('a device colour keeps the row under Verdichten and under Compact', () => {
  const entries = [
    { address: '1.1.1', name: 'Taster' },
    { address: '1.1.2', name: 'Aktor' },
  ];
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const list = (props: Partial<ComponentProps<typeof FocusList>>) => (
    <FocusList
      mode="pa"
      entries={entries}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={false}
      onCompactChange={vi.fn()}
      counts={{ '1.1.1': 0, '1.1.2': 3 }}
      targetColors={{ '1.1.1': TARGET_COLORS[1] }}
      {...props}
    />
  );
  const { rerender } = render(list({ compact: true }));
  expect(shown()).toEqual(['1.1.1', '1.1.2']);
  expect(screen.getByRole('button', { name: 'Colour of 1.1.1' })).toHaveAttribute(
    'title',
    'Telegrams from this device are marked in this colour - click for the next colour, ctrl-click clears it',
  );
  const actions = row('1.1.1').querySelector('[data-focus-actions]') as HTMLElement;
  expect(actions.style.opacity).toBe('1');

  rerender(list({ compact: true, targetColors: {} }));
  expect(shown()).toEqual(['1.1.1', '1.1.2']);

  rerender(list({ compact: false, checkedOnly: true, targetColors: { '1.1.1': TARGET_COLORS[1] } }));
  expect(shown()).toEqual(['1.1.1']);
  expect(screen.getByRole('button', { name: 'Compact' })).toBeEnabled();
});

test('Verdichten keeps an entry after its colour is removed', () => {
  const counts = { '0/1/2': 0, '1/0/1': 0, '2/0/1': 0, '3/0/1': 9 };
  const shown = () => [...document.querySelectorAll('[data-focus-address]')].map(el => el.getAttribute('data-focus-address'));
  const list = (compact: boolean, targetColors: Record<string, string>) => (
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={vi.fn()}
      search=""
      onSearchChange={vi.fn()}
      compact={compact}
      onCompactChange={vi.fn()}
      counts={counts}
      targetColors={targetColors}
    />
  );
  const { rerender } = render(list(true, { '1/0/1': TARGET_COLORS[2] }));
  expect(shown()).toEqual(['1/0/1', '3/0/1']);

  rerender(list(true, {}));
  expect(shown()).toEqual(['1/0/1', '3/0/1']);

  rerender(list(false, {}));
  rerender(list(true, {}));
  expect(shown()).toEqual(['3/0/1']);
});

test('hovering a row highlights it the way filter rows do', () => {
  renderList();
  // jsdom may serialize CSS `transparent` as `none`.
  expect(['transparent', 'none']).toContain(row('0/1/2').style.background);
  fireEvent.mouseEnter(row('0/1/2'));
  expect(row('0/1/2').style.background).toBe('var(--bg-hover)');
  fireEvent.mouseLeave(row('0/1/2'));
  expect(['transparent', 'none']).toContain(row('0/1/2').style.background);
});

test('Ctrl+A selects every visible row when the list has focus', () => {
  renderList();
  fireEvent.click(row('0/1/2'));
  const list = row('0/1/2').closest('[tabindex="-1"]') as HTMLElement;
  expect(list).toBeTruthy();
  list.focus();
  // An existing text selection stays. Ctrl+A selects rows and does not clear it.
  const range = document.createRange();
  range.selectNodeContents(row('0/1/2'));
  window.getSelection()?.removeAllRanges();
  window.getSelection()?.addRange(range);
  expect(window.getSelection()?.rangeCount).toBeGreaterThan(0);
  // Native capture listener (not React onKeyDown) — dispatch on window.
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true,
    }));
  });
  expect(ENTRIES.map(e => row(e.address).getAttribute('aria-selected'))).toEqual([
    'true', 'true', 'true', 'true',
  ]);
  expect(window.getSelection()?.rangeCount ?? 0).toBeGreaterThan(0);
});

test('Ctrl+A in the search field does not select rows', () => {
  renderList();
  fireEvent.click(row('0/1/2'));
  const search = screen.getByLabelText('Search group addresses');
  search.focus();
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'a', code: 'KeyA', ctrlKey: true, bubbles: true, cancelable: true,
    }));
  });
  expect(row('0/1/2')).toHaveAttribute('aria-selected', 'true');
  expect(row('1/0/1')).toHaveAttribute('aria-selected', 'false');
});

test('Escape clears the mouse selection', () => {
  renderList();
  fireEvent.click(row('0/1/2'));
  fireEvent.click(row('2/0/1'), { ctrlKey: true });
  const list = row('0/1/2').closest('[tabindex="-1"]') as HTMLElement;
  list.focus();
  act(() => {
    window.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'Escape', bubbles: true, cancelable: true,
    }));
  });
  expect(ENTRIES.map(e => row(e.address).getAttribute('aria-selected'))).toEqual([
    'false', 'false', 'false', 'false',
  ]);
});

test('row click selects; Ctrl adds; Shift ranges; icon on a selected row fans out', () => {
  const onFocusedChange = vi.fn();
  renderList({ onFocusedChange });

  fireEvent.click(row('0/1/2'));
  expect(row('0/1/2')).toHaveAttribute('aria-selected', 'true');
  expect(row('1/0/1')).toHaveAttribute('aria-selected', 'false');

  fireEvent.click(row('2/0/1'), { ctrlKey: true });
  expect(row('0/1/2')).toHaveAttribute('aria-selected', 'true');
  expect(row('2/0/1')).toHaveAttribute('aria-selected', 'true');

  fireEvent.click(row('0/1/2'));
  fireEvent.click(row('3/0/1'), { shiftKey: true });
  // Address order: 0/1/2, 1/0/1, 2/0/1, 3/0/1 — range covers all four.
  expect(ENTRIES.map(e => row(e.address).getAttribute('aria-selected'))).toEqual([
    'true', 'true', 'true', 'true',
  ]);
  expect(onFocusedChange).not.toHaveBeenCalled();

  const quick = (address: string) => within(row(address)).getByRole('button', { name: 'Focus filter' });
  // Unselected row → only that row.
  fireEvent.click(row('2/0/1')); // sole selection
  fireEvent.click(quick('2/0/1'));
  expect(ENTRIES.map(entry => quick(entry.address).getAttribute('aria-pressed'))).toEqual([
    'false', 'false', 'true', 'false',
  ]);

  // Multi-select then icon click → all selected.
  fireEvent.click(within(row('2/0/1')).getByRole('button', { name: 'Focus filter' })); // off again
  fireEvent.click(row('0/1/2'));
  fireEvent.click(row('2/0/1'), { ctrlKey: true });
  fireEvent.click(quick('0/1/2'));
  expect(ENTRIES.map(entry => quick(entry.address).getAttribute('aria-pressed'))).toEqual([
    'true', 'false', 'true', 'false',
  ]);
});

test('the visualize toggle stays independent of the focus checkbox', () => {
  const onFocusedChange = vi.fn();
  renderList({ focused: ['0/1/2'], onFocusedChange });
  const chart = within(row('0/1/2')).getByRole('button', { name: 'Visualize this GA' });
  expect(chart).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(chart);
  expect(chart).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('checkbox', { name: 'Focus 0/1/2' })).toHaveAttribute('aria-checked', 'true');
  expect(onFocusedChange).not.toHaveBeenCalled();
  fireEvent.click(chart);
  expect(chart).toHaveAttribute('aria-pressed', 'false');
  expect(onFocusedChange).not.toHaveBeenCalled();
});

test('checking or unchecking a checkbox leaves the other checkboxes as they are', () => {
  const onFocusedChange = vi.fn();
  renderList({ focused: ['0/1/2', '2/0/1'], onFocusedChange });

  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 1/0/1' }));
  expect(onFocusedChange).toHaveBeenLastCalledWith(['0/1/2', '2/0/1', '1/0/1']);

  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 0/1/2' }));
  expect(onFocusedChange).toHaveBeenLastCalledWith(['2/0/1']);
});

test('a checkbox Ctrl-click keeps the others; Alt and Shift do nothing', () => {
  const onFocusedChange = vi.fn();
  const onNavigateFocus = vi.fn();
  renderList({ focused: ['0/1/2'], onFocusedChange, onNavigateFocus });

  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 1/0/1' }), { ctrlKey: true });
  expect(onFocusedChange).toHaveBeenCalledWith(['0/1/2', '1/0/1']);
  expect(onNavigateFocus).not.toHaveBeenCalled();

  onFocusedChange.mockClear();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 3/0/1' }), { shiftKey: true });
  expect(onFocusedChange).not.toHaveBeenCalled();
  expect(onNavigateFocus).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('checkbox', { name: 'Focus 0/1/2' }), { altKey: true });
  expect(onFocusedChange).not.toHaveBeenCalled();
  expect(onNavigateFocus).not.toHaveBeenCalled();
});

function ColorList() {
  const targetColors = useTargetColors();
  return (
    <FocusList
      mode="ga"
      entries={ENTRIES}
      focused={[]}
      onFocusedChange={() => {}}
      search=""
      onSearchChange={() => {}}
      compact={false}
      onCompactChange={() => {}}
      targetColors={targetColors}
    />
  );
}

test('a colour click on a selected row paints every selected row', () => {
  render(<ColorList />);
  fireEvent.click(row('0/1/2'));
  fireEvent.click(row('2/0/1'), { ctrlKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'Colour of 0/1/2' }));

  const swatch = (address: string) => screen.getByRole('button', { name: `Colour of ${address}` });
  const painted = 'rgb(59, 130, 246)'; // TARGET_COLORS[0], serialised by the DOM
  expect(TARGET_COLORS[0]).toBe('#3b82f6');
  expect(swatch('0/1/2').style.backgroundColor).toBe(painted);
  expect(swatch('2/0/1').style.backgroundColor).toBe(painted);
  expect(swatch('1/0/1').style.backgroundColor).toBe('transparent');
});

test('ctrl-click on a colour clears every selected row', () => {
  render(<ColorList />);
  fireEvent.click(screen.getByRole('button', { name: 'Colour of 0/1/2' }));
  fireEvent.click(screen.getByRole('button', { name: 'Colour of 1/0/1' }));

  const swatch = (address: string) => screen.getByRole('button', { name: `Colour of ${address}` });
  fireEvent.click(swatch('1/0/1'), { ctrlKey: true });
  expect(swatch('1/0/1').style.backgroundColor).toBe('transparent');
  expect(swatch('0/1/2').style.backgroundColor).not.toBe('transparent');

  fireEvent.click(swatch('0/1/2'), { metaKey: true });
  expect(swatch('0/1/2').style.backgroundColor).toBe('transparent');
});

