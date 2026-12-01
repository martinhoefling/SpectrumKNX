import { act, fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { KnxAddressTree } from './KnxAddressTree';
import { SiblingSelectionProvider } from '../utils/siblingSelection';

const entries = [
  { address: '1.1.1', name: 'One' },
  { address: '1.1.2', name: 'Two' },
  { address: '2.1.1', name: 'Three' },
];

function renderTree(onToggle = vi.fn()) {
  render(
    <SiblingSelectionProvider>
      <KnxAddressTree
        entries={entries}
        selected={[]}
        groupNames={{}}
        separator="."
        searchQuery=""
        onToggle={onToggle}
      />
    </SiblingSelectionProvider>,
  );
  return onToggle;
}

function groupLabel(text: string) {
  const el = screen.getAllByText(text).find(node => !node.closest('[data-filter-leaf]'));
  if (!el) throw new Error(`missing group ${text}`);
  return el;
}

function leafRow(address: string) {
  const row = screen.getByRole('checkbox', { name: address }).closest('[data-filter-leaf]');
  if (!(row instanceof HTMLElement)) throw new Error(`missing leaf ${address}`);
  return row;
}

function openLines() {
  fireEvent.click(groupLabel('1.1'));
  fireEvent.click(groupLabel('2.1'), { ctrlKey: true });
}

describe('sibling leaf selection', () => {
  test('a click in another branch replaces the selection', () => {
    renderTree();
    openLines();
    fireEvent.click(leafRow('1.1.1'));
    expect(leafRow('1.1.1')).toHaveAttribute('data-leaf-selected');
    fireEvent.click(leafRow('2.1.1'));
    expect(leafRow('1.1.1')).not.toHaveAttribute('data-leaf-selected');
    expect(leafRow('2.1.1')).toHaveAttribute('data-leaf-selected');
  });

  test('Ctrl+A and Escape apply only to the focused list and leave the text selection alone', () => {
    const removeAllRanges = vi.fn();
    vi.spyOn(window, 'getSelection').mockReturnValue({ removeAllRanges } as unknown as Selection);
    renderTree();
    openLines();
    const list = document.querySelector('[data-sibling-list="1.1"]') as HTMLElement;
    expect(list.className).toContain('list-focus');

    fireEvent.mouseDown(leafRow('1.1.1'), { button: 0, shiftKey: true });
    expect(removeAllRanges).not.toHaveBeenCalled();

    list.focus();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(removeAllRanges).not.toHaveBeenCalled();
    expect(leafRow('1.1.1')).toHaveAttribute('data-leaf-selected');
    expect(leafRow('1.1.2')).toHaveAttribute('data-leaf-selected');
    expect(leafRow('2.1.1')).not.toHaveAttribute('data-leaf-selected');

    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    expect(removeAllRanges).not.toHaveBeenCalled();
    expect(leafRow('1.1.1')).not.toHaveAttribute('data-leaf-selected');

    list.blur();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', ctrlKey: true, bubbles: true, cancelable: true }));
    });
    expect(leafRow('1.1.1')).not.toHaveAttribute('data-leaf-selected');
    vi.restoreAllMocks();
  });

  test('a checkbox click does not select the row', () => {
    const onToggle = renderTree();
    openLines();
    fireEvent.click(screen.getByRole('checkbox', { name: '1.1.1' }));
    expect(onToggle).toHaveBeenCalled();
    expect(leafRow('1.1.1')).not.toHaveAttribute('data-leaf-selected');
  });
});

describe('address tree chevrons', () => {
  test('plain, Ctrl, Alt and Ctrl-Alt follow the clicked branch', () => {
    renderTree();
    fireEvent.click(groupLabel('1'));
    expect(screen.queryByText('1.1')).not.toBeInTheDocument();
    expect(screen.getByText('2.1')).toBeInTheDocument();

    fireEvent.click(groupLabel('1'));
    expect(screen.getByText('1.1')).toBeInTheDocument();
    expect(screen.queryByText('2.1')).not.toBeInTheDocument();

    fireEvent.click(groupLabel('2'), { ctrlKey: true });
    expect(screen.getByText('1.1')).toBeInTheDocument();
    expect(screen.getByText('2.1')).toBeInTheDocument();

    fireEvent.click(groupLabel('1'), { altKey: true, ctrlKey: true });
    expect(screen.queryByText('1.1')).not.toBeInTheDocument();
    expect(screen.getByText('2.1')).toBeInTheDocument();

    fireEvent.click(groupLabel('1'), { shiftKey: true });
    expect(screen.getByText('1.1')).toBeInTheDocument();
    expect(screen.getByText('2.1')).toBeInTheDocument();

    fireEvent.click(groupLabel('1'), { shiftKey: true });
    expect(screen.queryByText('1.1')).not.toBeInTheDocument();
    expect(screen.queryByText('2.1')).not.toBeInTheDocument();
  });
});
