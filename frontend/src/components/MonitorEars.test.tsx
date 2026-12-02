import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { MonitorEars } from './MonitorEars';
import {
  addView,
  FIXED_LIST_ID,
  PROTECTED_LIST_ID,
  seedMonitorCatalog,
  type MonitorCatalog,
} from '../utils/monitorViews';

function catalogWithExtras(n: number): MonitorCatalog {
  let c = seedMonitorCatalog();
  for (let i = 0; i < n; i += 1) c = addView(c, 'list');
  // Fixed ear active; target on the protected core so no overflowable is force-pinned
  // unless a test overrides activeTargetId.
  return { ...c, activeViewId: FIXED_LIST_ID, activeTargetId: PROTECTED_LIST_ID };
}

async function flushPack() {
  await act(async () => {
    await new Promise<void>(resolve => {
      requestAnimationFrame(() => resolve());
    });
  });
}

function stubStripWidths(
  root: HTMLElement,
  tabsClientWidth: number,
  opts?: { scrollWidth?: number; extraWidth?: number },
) {
  const tabs = root.querySelector('[data-tt-panel-tabs]') as HTMLElement;
  Object.defineProperty(tabs, 'clientWidth', {
    configurable: true,
    get: () => tabsClientWidth,
  });
  Object.defineProperty(tabs, 'scrollWidth', {
    configurable: true,
    get: () => opts?.scrollWidth ?? tabsClientWidth,
  });
  const extraW = opts?.extraWidth ?? 90;
  // Fixed / add: modest widths; extras (incl. protected) wide so they need overflow.
  for (const el of root.querySelectorAll<HTMLElement>('[data-tt-ear], .tt-panel-tab, .tt-panel-tab-add')) {
    const kind = el.getAttribute('data-tt-ear')
      ?? (el.classList.contains('tt-panel-tab-add') ? 'add' : null);
    const w = kind === 'extra' || kind === 'core' ? extraW : 40;
    el.getBoundingClientRect = () => ({
      x: 0, y: 0, top: 0, left: 0, bottom: 24, right: w,
      width: w, height: 24, toJSON() { return {}; },
    });
  }
}

describe('MonitorEars', () => {
  test('shows Plus when nothing overflows', async () => {
    const catalog = seedMonitorCatalog();
    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).toBeNull();
  });

  test('chevron menu pick becomes target and pins into the strip', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    // Target is protected list; pick a non-target extra from the menu.
    const hidden = extras.find(v => v.id !== catalog.activeTargetId);
    expect(hidden).toBeTruthy();

    const onSelect = vi.fn();
    const onSetTarget = vi.fn();
    const props = {
      onSelect,
      onAdd: vi.fn(),
      onRename: vi.fn(),
      onSetTarget,
    };
    const { container, rerender } = render(
      <MonitorEars catalog={catalog} {...props} />,
    );

    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(screen.queryByRole('tab', { name: hidden!.name })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    fireEvent.click(screen.getByRole('menuitem', { name: hidden!.name }));
    expect(onSetTarget).toHaveBeenCalledWith(hidden!.id);
    expect(onSelect).toHaveBeenCalledWith(hidden!.id);

    // Optimistic pin: tab + target chrome before App catalog catches up.
    stubStripWidths(container, 220);
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: hidden!.name })).toBeInTheDocument();
    });
    expect(container.querySelector(`[data-tt-ear-target][aria-label="${hidden!.name}"]`)).not.toBeNull();

    // App updates activeTargetId — pin stays after optimistic state clears.
    catalog = { ...catalog, activeTargetId: hidden!.id, activeViewId: hidden!.id };
    rerender(<MonitorEars catalog={catalog} {...props} />);
    stubStripWidths(container, 220);
    await flushPack();
    expect(screen.getByRole('tab', { name: hidden!.name })).toBeInTheDocument();
    expect(container.querySelector(`[data-tt-ear-target][aria-label="${hidden!.name}"]`)).not.toBeNull();
  });

  test('chevron New … pins as target and focuses the name field', async () => {
    let catalog = catalogWithExtras(3);
    let pendingRenameId: string | null = null;
    const onAdd = vi.fn((type: 'list' | 'visualizer') => {
      const next = addView(catalog, type);
      const added = next.views[next.views.length - 1]!;
      catalog = {
        ...next,
        activeViewId: added.id,
        activeTargetId: added.id,
      };
      pendingRenameId = added.id;
    });
    const onPendingRenameConsumed = vi.fn(() => { pendingRenameId = null; });
    const props = {
      onSelect: vi.fn(),
      onAdd,
      onRename: vi.fn(),
      onSetTarget: vi.fn(),
      onPendingRenameConsumed,
    };
    const { container, rerender } = render(
      <MonitorEars catalog={catalog} pendingRenameId={null} {...props} />,
    );

    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'New Telegram List' }));
    expect(onAdd).toHaveBeenCalledWith('list');
    expect(pendingRenameId).toBeTruthy();

    const added = catalog.views.find(v => v.id === pendingRenameId)!;
    rerender(
      <MonitorEars
        catalog={catalog}
        pendingRenameId={pendingRenameId}
        {...props}
      />,
    );
    stubStripWidths(container, 220);
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('tab', { name: added.name })).toBeInTheDocument();
    });
    expect(container.querySelector(`[data-tt-ear-target][aria-label="${added.name}"]`)).not.toBeNull();
    const input = await screen.findByRole('textbox', { name: `Rename ${added.name}` });
    expect(input).toHaveFocus();
  });

  test('chevron mode always keeps the active target ear in the strip', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const target = extras[extras.length - 1]!;
    catalog = { ...catalog, activeTargetId: target.id };

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: target.name })).toBeInTheDocument();
    expect(container.querySelector(`[data-tt-ear-target][aria-label="${target.name}"]`)).not.toBeNull();
  });

  test('chevron mode hides every non-target extra (including protected) in the menu', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const target = extras[extras.length - 1]!;
    const other = extras.find(v => v.id !== target.id)!;
    catalog = { ...catalog, activeTargetId: target.id };

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 320);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: target.name })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: other.name })).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    expect(screen.getByRole('menuitem', { name: other.name })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'New Telegram List' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'New Visualization' })).toBeInTheDocument();
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
  });

  test('scrollWidth overflow forces chevron even when measured extras look small', async () => {
    let catalog = catalogWithExtras(2);
    const extras = catalog.views.filter(v => !v.fixed);
    const target = extras[0]!;
    catalog = { ...catalog, activeTargetId: target.id };

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 500, { scrollWidth: 560, extraWidth: 20 });
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
  });

  test('header budget forces chevron when tabs.clientWidth grew with content', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    catalog = { ...catalog, activeTargetId: extras[0]!.id };

    const { container } = render(
      <div data-tt-header="" style={{ width: 280, display: 'flex' }}>
        <div data-tt-header-leading="" style={{ flex: 1, minWidth: 0, display: 'flex' }}>
          <div data-tt-header-leading-content="" style={{ display: 'flex', width: '100%', minWidth: 0 }}>
            <MonitorEars
              catalog={catalog}
              onSelect={vi.fn()}
              onAdd={vi.fn()}
              onRename={vi.fn()}
              onSetTarget={vi.fn()}
            />
          </div>
        </div>
        <div data-tt-header-trailing="" style={{ flex: '0 0 auto', width: 120 }} />
      </div>,
    );
    const tabs = container.querySelector('[data-tt-panel-tabs]') as HTMLElement;
    Object.defineProperty(tabs, 'clientWidth', { configurable: true, get: () => 400 });
    Object.defineProperty(tabs, 'scrollWidth', { configurable: true, get: () => 400 });
    const header = container.querySelector('[data-tt-header]') as HTMLElement;
    Object.defineProperty(header, 'clientWidth', { configurable: true, get: () => 280 });
    const trailing = container.querySelector('[data-tt-header-trailing]') as HTMLElement;
    trailing.getBoundingClientRect = () => ({
      x: 160, y: 0, top: 0, left: 160, bottom: 24, right: 280,
      width: 120, height: 24, toJSON() { return {}; },
    });
    for (const el of container.querySelectorAll<HTMLElement>('[data-tt-ear], .tt-panel-tab, .tt-panel-tab-add')) {
      const kind = el.getAttribute('data-tt-ear')
        ?? (el.classList.contains('tt-panel-tab-add') ? 'add' : null);
      const w = kind === 'extra' || kind === 'core' ? 90 : 40;
      el.getBoundingClientRect = () => ({
        x: 0, y: 0, top: 0, left: 0, bottom: 24, right: w,
        width: w, height: 24, toJSON() { return {}; },
      });
    }
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
  });

  test('Plus menu also offers New Telegram List / New Visualization', async () => {
    const catalog = seedMonitorCatalog();
    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 800);
    await flushPack();
    fireEvent.click(screen.getByRole('button', { name: 'Add view' }));
    expect(screen.getByRole('menuitem', { name: 'New Telegram List' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'New Visualization' })).toBeInTheDocument();
  });

  test('Ctrl-click + forces chevron only with ≥2 extras; reverse only when not width-forced', async () => {
    // Seed alone = 1 extra (protected) → manual chevron blocked.
    const { container: oneExtraRoot, unmount: unmountOne } = render(
      <MonitorEars
        catalog={seedMonitorCatalog()}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(oneExtraRoot, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    await flushPack();
    expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();
    expect(oneExtraRoot.querySelector('[data-tt-ear-overflow="true"]')).toBeNull();
    unmountOne();

    // catalogWithExtras(1) → protected + 1 = 2 extras → manual chevron allowed.
    let catalog = catalogWithExtras(1);
    const extras = catalog.views.filter(v => !v.fixed);
    expect(extras.length).toBeGreaterThanOrEqual(2);
    catalog = { ...catalog, activeTargetId: extras[0]!.id };

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();

    // Manual chevron (width still allows +) → Ctrl clears it.
    fireEvent.click(screen.getByRole('button', { name: 'More views' }), { ctrlKey: true });
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();
    });

    // Width-forced chevron cannot be Ctrl-cleared.
    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole('button', { name: 'More views' }), { ctrlKey: true });
    await flushPack();
    expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
  });

  test('chevron menu offers Alt-delete on non-target extras', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const target = extras[extras.length - 1]!;
    const deletable = extras.find(v => v.id !== target.id && !v.protected)!;
    expect(deletable).toBeTruthy();
    catalog = { ...catalog, activeTargetId: target.id };
    const onDelete = vi.fn();

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
        onDelete={onDelete}
      />,
    );
    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    const del = screen.getByRole('button', { name: `Delete ${deletable!.name}` });
    expect(del).toBeInTheDocument();
    // Target row has no trash.
    expect(screen.queryByRole('button', { name: `Delete ${target.name}` })).toBeNull();

    fireEvent.click(del);
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(del, { altKey: true });
    expect(onDelete).toHaveBeenCalledWith(deletable!.id);
    // Menu stays open; chevron mode is pinned so a roomier pack cannot flip to +.
    expect(screen.getByRole('menu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
  });

  test('name click renames only when the extra ear is already active', async () => {
    let catalog = catalogWithExtras(1);
    const extra = catalog.views.find(v => !v.fixed && !v.protected)!;
    expect(extra).toBeTruthy();
    const onSelect = vi.fn((id: string) => {
      catalog = { ...catalog, activeViewId: id };
    });

    const { container, rerender } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    const name = container.querySelector(
      `[data-tt-ear="extra"] .tt-panel-tab-name`,
    ) as HTMLElement;
    expect(name).toBeTruthy();
    expect(name.textContent).toBe(extra!.name);

    // Inactive: name click activates, does not open rename.
    fireEvent.click(name);
    expect(onSelect).toHaveBeenCalledWith(extra!.id);
    expect(screen.queryByRole('textbox', { name: `Rename ${extra!.name}` })).toBeNull();

    rerender(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
      />,
    );

    const activeName = container.querySelector(
      `[data-tt-ear="extra"][aria-selected="true"] .tt-panel-tab-name`,
    ) as HTMLElement;
    expect(activeName).toBeTruthy();
    fireEvent.click(activeName);
    expect(await screen.findByRole('textbox', { name: `Rename ${extra!.name}` })).toBeInTheDocument();
  });

  test('all extras including Last Seen drag-reorder', async () => {
    const catalog = catalogWithExtras(2);
    const extras = catalog.views.filter(v => !v.fixed);
    expect(extras.length).toBe(3);
    const [first, a, b] = extras;
    const onReorder = vi.fn();

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={vi.fn()}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
        onReorder={onReorder}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    const lastSeen = screen.getByRole('tab', { name: first!.name });
    expect(lastSeen.getAttribute('draggable')).toBe('true');
    expect(lastSeen.classList.contains('tt-panel-tab-movable')).toBe(true);

    const earA = screen.getByRole('tab', { name: a!.name });
    const earB = screen.getByRole('tab', { name: b!.name });
    expect(earA.getAttribute('draggable')).toBe('true');
    expect(earB.classList.contains('tt-panel-tab-movable')).toBe(true);

    const dt = { setData: vi.fn(), effectAllowed: 'move', dropEffect: 'move' };
    const stubRect = (el: HTMLElement) => {
      Object.defineProperty(el, 'getBoundingClientRect', {
        configurable: true,
        value: () => ({
          x: 0, y: 0, top: 0, left: 0, bottom: 24, right: 100,
          width: 100, height: 24, toJSON() { return {}; },
        }),
      });
    };

    const dispatchDrag = (type: 'dragOver' | 'drop', el: HTMLElement, clientX: number) => {
      const ev = new Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(ev, 'clientX', { value: clientX });
      Object.defineProperty(ev, 'dataTransfer', { value: dt });
      fireEvent(el, ev);
    };

    // Drag Last Seen onto A (left half → before) — first extra may move.
    fireEvent.dragStart(lastSeen, { dataTransfer: dt });
    await flushPack();
    const dropA = screen.getByRole('tab', { name: a!.name });
    stubRect(dropA);
    dispatchDrag('dragOver', dropA, 10);
    dispatchDrag('drop', dropA, 10);
    expect(onReorder).toHaveBeenCalledWith(first!.id, a!.id, 'before');

    onReorder.mockClear();
    fireEvent.dragStart(screen.getByRole('tab', { name: b!.name }), { dataTransfer: dt });
    await flushPack();
    const dropA2 = screen.getByRole('tab', { name: a!.name });
    stubRect(dropA2);
    // Right half → after.
    dispatchDrag('dragOver', dropA2, 80);
    dispatchDrag('drop', dropA2, 80);
    expect(onReorder).toHaveBeenCalledWith(b!.id, a!.id, 'after');
  });
});
