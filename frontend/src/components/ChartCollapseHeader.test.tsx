import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { ChartCollapseHeader } from './ChartCollapseHeader';
import { ChartOuterGroup } from './ChartOuterGroup';
import { ChartSectionLabel } from './ChartSectionLabel';

describe('chart fold modifiers', () => {
  test('chart header Alt-click folds this open branch down to the leaves', () => {
    const onToggle = vi.fn();
    render(<ChartCollapseHeader title="Metrics" collapsed={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Metrics' }), { altKey: true });
    expect(onToggle).toHaveBeenCalledWith({ open: false, siblings: 'none', deep: true });
  });

  test('chart header Ctrl-click toggles only this branch', () => {
    const onToggle = vi.fn();
    render(<ChartCollapseHeader title="Metrics" collapsed={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Metrics' }), { ctrlKey: true });
    expect(onToggle).toHaveBeenCalledWith({ open: false, siblings: 'none', deep: false });
  });

  test('outer group Alt-click folds down to the leaves', () => {
    const onToggle = vi.fn();
    render(
      <ChartOuterGroup label="Living" groupBy="location" collapsed={false} onToggle={onToggle}>
        <div />
      </ChartOuterGroup>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Location: Living' }), { altKey: true });
    expect(onToggle).toHaveBeenCalledWith({ open: false, siblings: 'none', deep: true });
  });

  test('section label Alt-click folds down to the leaves', () => {
    const onToggle = vi.fn();
    render(<ChartSectionLabel label="Floor 1" collapsed={false} onToggle={onToggle} />);
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Floor 1' }), { altKey: true });
    expect(onToggle).toHaveBeenCalledWith({ open: false, siblings: 'none', deep: true });
  });
});
