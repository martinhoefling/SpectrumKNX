import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { MonitorEars, resetMonitorEarsStickyUiForTests } from './MonitorEars';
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
  beforeEach(() => {
    resetMonitorEarsStickyUiForTests();
  });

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

  test('chevron menu pick selects, targets, and moves first after Visualization', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const first = extras[0]!;
    // Target is protected list; pick a non-target extra from the menu.
    const hidden = extras.find(v => v.id !== catalog.activeTargetId && v.id !== first.id)
      ?? extras.find(v => v.id !== catalog.activeTargetId);
    expect(hidden).toBeTruthy();

    const onSelect = vi.fn();
    const onSetTarget = vi.fn();
    const onReorder = vi.fn();
    const props = {
      onSelect,
      onAdd: vi.fn(),
      onRename: vi.fn(),
      onSetTarget,
      onReorder,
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
    expect(onReorder).toHaveBeenCalledWith(hidden!.id, first.id, 'before');

    // Optimistic pin: tab + target chrome before App catalog catches up.
    stubStripWidths(container, 220);
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: hidden!.name })).toBeInTheDocument();
    });
    expect(container.querySelector(`[data-tt-ear-target][aria-label="${hidden!.name}"]`)).not.toBeNull();

    // App updates activeTargetId / order — pin stays after optimistic state clears.
    catalog = {
      ...catalog,
      activeTargetId: hidden!.id,
      activeViewId: hidden!.id,
      views: [
        ...catalog.views.filter(v => v.fixed),
        hidden!,
        ...extras.filter(v => v.id !== hidden!.id),
      ],
    };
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

  test('auto chevron from width selects the target and moves it first', async () => {
    let catalog = catalogWithExtras(2);
    const extras = catalog.views.filter(v => !v.fixed);
    const [first, target] = [extras[0]!, extras[extras.length - 1]!];
    expect(first.id).not.toBe(target.id);
    catalog = { ...catalog, activeViewId: FIXED_LIST_ID, activeTargetId: target.id };
    const onSelect = vi.fn();
    const onReorder = vi.fn();

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={vi.fn()}
        onReorder={onReorder}
      />,
    );
    // Start wide (+), then shrink so pack enters chevron.
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();

    stubStripWidths(container, 220);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await act(async () => {
      await Promise.resolve(); // queueMicrotask from enter-chevron ritual
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(onSelect).toHaveBeenCalledWith(target.id);
    expect(onReorder).toHaveBeenCalledWith(target.id, first.id, 'before');
  });

  test('chevron mode keeps first + target in strip; menu lists the rest', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const first = extras[0]!;
    const target = extras[extras.length - 1]!;
    const middling = extras.filter(v => v.id !== first.id && v.id !== target.id);
    expect(middling.length).toBeGreaterThan(0);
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
    expect(screen.getByRole('tab', { name: first.name })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: target.name })).toBeInTheDocument();
    for (const v of middling) {
      expect(screen.queryByRole('tab', { name: v.name })).toBeNull();
    }

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    for (const v of middling) {
      expect(screen.getByRole('menuitem', { name: v.name })).toBeInTheDocument();
    }
    expect(screen.queryByRole('menuitem', { name: first.name })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: target.name })).toBeNull();
    expect(screen.getByRole('menuitem', { name: 'New Telegram List' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'New Visualization' })).toBeInTheDocument();
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
  });

  test('chevron mode keeps a selected non-target extra in the strip', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const first = extras[0]!;
    const selected = extras[1]!;
    const target = extras[extras.length - 1]!;
    expect(selected.id).not.toBe(first.id);
    expect(selected.id).not.toBe(target.id);
    catalog = {
      ...catalog,
      activeViewId: selected.id,
      activeTargetId: target.id,
    };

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
    expect(screen.getByRole('tab', { name: first.name })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: selected.name })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: target.name })).toBeInTheDocument();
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
    const target = extras[0]!;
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
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: other.name })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(container.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
    // Manual chevron: first (undeletable) + target stay; other extras overflow.
    expect(screen.getByRole('tab', { name: target.name })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: other.name })).toBeNull();

    // Manual chevron (width still allows +) → Ctrl clears it.
    fireEvent.click(screen.getByRole('button', { name: 'More views' }), { ctrlKey: true });
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Add view' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: other.name })).toBeInTheDocument();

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

  test('chevron menu pick keeps chevron mode after remount', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const hidden = extras.find(v => v.id !== catalog.activeTargetId)!;
    const onSelect = vi.fn((id: string) => {
      catalog = { ...catalog, activeViewId: id, activeTargetId: id };
    });
    const props = {
      onSelect,
      onAdd: vi.fn(),
      onRename: vi.fn(),
      onSetTarget: vi.fn(),
      onReorder: vi.fn(),
    };
    const { container, unmount } = render(
      <MonitorEars catalog={catalog} {...props} />,
    );
    // Wide strip: auto-chevron off until menu pick sticks manual mode.
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    // Force chevron via Ctrl so the menu lists overflow extras.
    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: 'More views' }));
    fireEvent.click(screen.getByRole('menuitem', { name: hidden.name }));
    expect(onSelect).toHaveBeenCalledWith(hidden.id);

    unmount();
    const { container: next } = render(
      <MonitorEars catalog={catalog} {...props} />,
    );
    stubStripWidths(next, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(next.querySelector('[data-tt-ear-overflow="true"]')).not.toBeNull();
  });

  test('manual chevron survives remount after selecting the target', async () => {
    let catalog = catalogWithExtras(1);
    const extras = catalog.views.filter(v => !v.fixed);
    const [a, b] = extras;
    expect(a && b).toBeTruthy();
    catalog = { ...catalog, activeViewId: FIXED_LIST_ID, activeTargetId: b!.id };
    const onSelect = vi.fn((id: string) => {
      catalog = { ...catalog, activeViewId: id };
    });
    const onReorder = vi.fn((dragId: string, _overId: string, _side: string) => {
      // App parks the target first after Visualization — keep catalog in sync.
      const rest = catalog.views.filter(v => !v.fixed && v.id !== dragId);
      const moved = catalog.views.find(v => v.id === dragId)!;
      catalog = {
        ...catalog,
        views: [...catalog.views.filter(v => v.fixed), moved, ...rest],
      };
    });

    const props = {
      onSelect,
      onAdd: vi.fn(),
      onRename: vi.fn(),
      onSetTarget: vi.fn(),
      onReorder,
    };
    const { container, unmount } = render(
      <MonitorEars catalog={catalog} {...props} />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    expect(onSelect).toHaveBeenCalledWith(b!.id);
    expect(onReorder).toHaveBeenCalledWith(b!.id, a!.id, 'before');

    // Simulate TelegramTable key remount (headerLeading remounts ears).
    unmount();
    const { container: next } = render(
      <MonitorEars catalog={catalog} {...props} />,
    );
    stubStripWidths(next, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: b!.name })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: a!.name })).toBeNull();
  });

  test('manual chevron selects the target and moves it first after Visualization', async () => {
    let catalog = catalogWithExtras(1);
    const extras = catalog.views.filter(v => !v.fixed);
    const [a, b] = extras;
    expect(a && b).toBeTruthy();
    // Selected is fixed list; target is B (not first) — Ctrl-chevron selects B
    // and reorders it before A (first extra after Visualization).
    catalog = { ...catalog, activeViewId: FIXED_LIST_ID, activeTargetId: b!.id };
    const onSelect = vi.fn();
    const onSetTarget = vi.fn();
    const onReorder = vi.fn();

    const { container, rerender } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={onSetTarget}
        onReorder={onReorder}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    fireEvent.click(screen.getByRole('button', { name: 'Add view' }), { ctrlKey: true });
    expect(onSelect).toHaveBeenCalledWith(b!.id);
    expect(onSetTarget).not.toHaveBeenCalled();
    expect(onReorder).toHaveBeenCalledWith(b!.id, a!.id, 'before');

    catalog = {
      ...catalog,
      activeViewId: b!.id,
      views: [
        ...catalog.views.filter(v => v.fixed),
        b!,
        a!,
      ],
    };
    rerender(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={onSetTarget}
        onReorder={onReorder}
      />,
    );
    await flushPack();
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'More views' })).toBeInTheDocument();
    });
    expect(screen.getByRole('tab', { name: b!.name })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: a!.name })).toBeNull();
  });

  test('chevron menu offers Alt-delete on every non-New overflow ear', async () => {
    let catalog = catalogWithExtras(3);
    const extras = catalog.views.filter(v => !v.fixed);
    const first = extras[0]!;
    const target = extras[extras.length - 1]!;
    const overflow = extras.filter(v => v.id !== first.id && v.id !== target.id);
    expect(overflow.length).toBeGreaterThan(0);
    const deletable = overflow[0]!;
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
    // First + target stay in the strip; every overflow (non-New) row has trash.
    expect(screen.queryByRole('menuitem', { name: first.name })).toBeNull();
    expect(screen.queryByRole('menuitem', { name: target.name })).toBeNull();
    for (const v of overflow) {
      expect(screen.getByRole('menuitem', { name: v.name })).toBeInTheDocument();
      expect(screen.getByRole('button', { name: `Delete ${v.name}` })).toBeInTheDocument();
    }

    const del = screen.getByRole('button', { name: `Delete ${deletable.name}` });
    fireEvent.click(del);
    expect(onDelete).not.toHaveBeenCalled();
    fireEvent.click(del, { altKey: true });
    expect(onDelete).toHaveBeenCalledWith(deletable.id);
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

  test('click on already-active target selects that ear', async () => {
    let catalog = catalogWithExtras(1);
    const extras = catalog.views.filter(v => !v.fixed);
    const [core, extra] = extras;
    expect(core && extra).toBeTruthy();
    // Fixed ear shown; extra is the target (not selected).
    catalog = {
      ...catalog,
      activeViewId: FIXED_LIST_ID,
      activeTargetId: extra!.id,
    };
    const onSelect = vi.fn();
    const onSetTarget = vi.fn();

    const { container } = render(
      <MonitorEars
        catalog={catalog}
        onSelect={onSelect}
        onAdd={vi.fn()}
        onRename={vi.fn()}
        onSetTarget={onSetTarget}
      />,
    );
    stubStripWidths(container, 800);
    window.dispatchEvent(new Event('resize'));
    await flushPack();

    fireEvent.click(screen.getByRole('button', { name: `Set ${extra!.name} as target` }));
    expect(onSelect).toHaveBeenCalledWith(extra!.id);
    expect(onSetTarget).not.toHaveBeenCalled();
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
