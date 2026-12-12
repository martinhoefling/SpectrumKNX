import { useState } from 'react';
import { render, screen, fireEvent, within, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FilterPanel } from './FilterPanel';
import {
  DEFAULT_FILTERS,
  createFilterSet,
  filterSetsFromFilters,
  type ActiveFilters,
  type FilterOptions,
  type FilterSet,
} from '../types/filters';
import { getPref } from '../utils/prefs';
import { resetTargetColors, setTargetColor, TARGET_COLORS } from '../utils/targetColors';
const EMPTY_BUILDING = { status: 'ok', tree: [], unassigned_devices: [] };

function mockFetch(routes: Record<string, unknown> = {}) {
  const all = { '/api/building': EMPTY_BUILDING, ...routes };
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    for (const [path, body] of Object.entries(all)) {
      if (url.includes(path)) return { ok: true, json: async () => body } as Response;
    }
    return { ok: true, json: async () => ({}) } as Response;
  });
}

beforeEach(() => {
  localStorage.clear();
  resetTargetColors();
  vi.stubGlobal('fetch', mockFetch());
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTargetColors();
});

type ChromeCat = 'source' | 'target' | 'dpt';

/** Scope queries to one category's search / Compact / Verdichten bar. */
function categoryBar(id: ChromeCat) {
  openCategory(id === 'source' ? 'Source' : id === 'target' ? 'Target' : 'DPT');
  const el = document.querySelector(`[data-filter-category-bar="${id}"]`);
  if (!el) throw new Error(`missing category bar: ${id}`);
  return within(el as HTMLElement);
}

function categorySection(id: ChromeCat | 'type') {
  const el = document.querySelector(`[data-filter-category="${id}"]`);
  if (!el) throw new Error(`missing category: ${id}`);
  return within(el as HTMLElement);
}

/** Finish a category fold height transition so the body unmounts after close. */
function settleCategoryFold(id: string) {
  const fold = document.querySelector(`[data-filter-category-fold="${id}"]`) as HTMLElement | null;
  if (!fold) return;
  const ev = new Event('transitionend', { bubbles: true });
  Object.assign(ev, { propertyName: 'grid-template-rows' });
  fireEvent(fold, ev);
}

/** Unmount every category still mid-close (exclusive accordion / Ctrl+clear). */
function settleClosingCategoryFolds() {
  document.querySelectorAll('[data-filter-category-fold][data-collapse-phase="closing"]').forEach(el => {
    const ev = new Event('transitionend', { bubbles: true });
    Object.assign(ev, { propertyName: 'grid-template-rows' });
    fireEvent(el, ev);
  });
}

/** Exclusive accordion — open a category header if it is currently collapsed. */
function openCategory(name: 'Source' | 'Target' | 'Type' | 'DPT') {
  const btn = screen.getByRole('button', { name });
  if (btn.getAttribute('aria-expanded') === 'false') {
    fireEvent.click(btn);
  }
  expect(btn).toHaveAttribute('aria-expanded', 'true');
  // Sibling that just closed stays mounted for the height animation — settle it
  // so queries only see the open category.
  settleClosingCategoryFolds();
}

/** Flat leaf list: Source "Devices" / Target "Groups" (first view tab). */
function clickFlat(id: 'source' | 'target') {
  openCategory(id === 'source' ? 'Source' : 'Target');
  const name = id === 'source' ? 'Devices' : 'Groups';
  fireEvent.click(categorySection(id).getByRole('tab', { name }));
}

function clickSourceLines() {
  openCategory('Source');
  fireEvent.click(categorySection('source').getByRole('tab', { name: 'Lines' }));
}

/** Tree mid-node text — exclude category selection-count badges. */
function treeLabel(text: string) {
  const el = screen.getAllByText(text).find(node => !node.hasAttribute('data-category-selection-count'));
  if (!el) throw new Error(`missing tree label: ${text}`);
  return el;
}

function queryTreeLabel(text: string) {
  return screen.queryAllByText(text).find(node => !node.hasAttribute('data-category-selection-count')) ?? null;
}

function clickTargetHierarchy() {
  openCategory('Target');
  fireEvent.click(categorySection('target').getByRole('tab', { name: 'Hierarchy' }));
}

function clickVerdichten(id: ChromeCat) {
  openCategory(id === 'source' ? 'Source' : id === 'target' ? 'Target' : 'DPT');
  fireEvent.click(categoryBar(id).getByRole('button', { name: 'Verdichten' }));
}

function clickCompact(id: ChromeCat) {
  openCategory(id === 'source' ? 'Source' : id === 'target' ? 'Target' : 'DPT');
  fireEvent.click(categoryBar(id).getByRole('button', { name: 'Compact' }));
}

const EMPTY_OPTIONS: FilterOptions = {
  sources: [], targets: [], types: ['Write', 'Read', 'Response'], dpts: [],
  ga_group_names: {}, pa_line_names: {},
};

test('shows the no-project notice and CTA when no project is loaded', () => {
  const onUploadProject = vi.fn();
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded={false}
      onUploadProject={onUploadProject}
    />
  );

  expect(screen.getByText(/No ETS project loaded/i)).toBeInTheDocument();
  // Categories stay mounted even with empty option lists (Type alone used to show).
  for (const name of ['Source', 'Target', 'Type', 'DPT']) {
    expect(screen.getByRole('button', { name })).toBeInTheDocument();
  }

  fireEvent.click(screen.getByRole('button', { name: /Upload ETS project/i }));
  expect(onUploadProject).toHaveBeenCalledTimes(1);
});

test('each filter set always shows Source, Target, Type and DPT', () => {
  const sets = filterSetsFromFilters(DEFAULT_FILTERS, 'Set 1');
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      projectLoaded={false}
    />,
  );
  const setEl = document.querySelector(`[data-filter-set="${sets[0]!.id}"]`) as HTMLElement;
  for (const name of ['Source', 'Target', 'Type', 'DPT']) {
    expect(within(setEl).getByRole('button', { name })).toBeInTheDocument();
  }
});

test('without a project Source hides Lines/Locations/Trades and Association has no sub-views', () => {
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded={false}
    />,
  );
  openCategory('Source');
  const source = categorySection('source');
  expect(source.getByRole('tab', { name: 'Devices' })).toBeInTheDocument();
  expect(source.getByRole('tab', { name: 'Association' })).toBeInTheDocument();
  expect(source.queryByRole('tab', { name: 'Lines' })).not.toBeInTheDocument();
  expect(source.queryByRole('tab', { name: 'Locations' })).not.toBeInTheDocument();
  expect(source.queryByRole('tab', { name: 'Trades' })).not.toBeInTheDocument();
  fireEvent.click(source.getByRole('tab', { name: 'Association' }));
  expect(source.queryByRole('tab', { name: 'Groups' })).not.toBeInTheDocument();
  expect(source.queryByRole('tab', { name: 'Hierarchy' })).not.toBeInTheDocument();
  expect(source.queryByRole('tab', { name: 'Functions' })).not.toBeInTheDocument();
});

test('without a project Target hides Hierarchy/Functions and Association has no sub-views', () => {
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded={false}
    />,
  );
  openCategory('Target');
  const target = categorySection('target');
  expect(target.getByRole('tab', { name: 'Groups' })).toBeInTheDocument();
  expect(target.getByRole('tab', { name: 'Association' })).toBeInTheDocument();
  expect(target.queryByRole('tab', { name: 'Hierarchy' })).not.toBeInTheDocument();
  expect(target.queryByRole('tab', { name: 'Functions' })).not.toBeInTheDocument();
  fireEvent.click(target.getByRole('tab', { name: 'Association' }));
  expect(target.queryByRole('tab', { name: 'Devices' })).not.toBeInTheDocument();
  expect(target.queryByRole('tab', { name: 'Lines' })).not.toBeInTheDocument();
  expect(target.queryByRole('tab', { name: 'Locations' })).not.toBeInTheDocument();
});

test('without a project Devices and Groups list buffer PAs/GAs', () => {
  const telegrams = [
    {
      source_address: '1.1.9',
      target_address: '9/9/9',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded={false}
    />,
  );
  openCategory('Source');
  const sourceLeaf = categorySection('source').getByText('1.1.9').closest('[data-filter-leaf]') as HTMLElement;
  expect(sourceLeaf.querySelector('.tt-subtitle')).toBeNull();
  openCategory('Target');
  const targetLeaf = categorySection('target').getByText('9/9/9').closest('[data-filter-leaf]') as HTMLElement;
  expect(targetLeaf.querySelector('.tt-subtitle')).toBeNull();
});

test('without a project Source Association lists buffer sources of set-target GAs', () => {
  const onChange = vi.fn();
  const telegrams = [
    {
      source_address: '1.1.9',
      target_address: '9/9/9',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
    {
      source_address: '2.2.2',
      target_address: '8/8/8',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['9/9/9'] }}
      onFiltersChange={onChange}
      telegrams={telegrams}
      projectLoaded={false}
    />,
  );
  openCategory('Source');
  fireEvent.click(categorySection('source').getByRole('tab', { name: 'Association' }));
  expect(categorySection('source').getByText('9/9/9')).toBeInTheDocument();
  expect(categorySection('source').getByText('1.1.9')).toBeInTheDocument();
  expect(categorySection('source').queryByText('2.2.2')).not.toBeInTheDocument();
  expect(categorySection('source').getByText('1.1.9').closest('[data-filter-leaf]')!.querySelector('.tt-subtitle')).toBeNull();
  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.1.9' }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ sources: ['1.1.9'] }));
});

test('without a project Target Association lists buffer GAs of set-source PAs', () => {
  const onChange = vi.fn();
  const telegrams = [
    {
      source_address: '1.1.9',
      target_address: '9/9/9',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.1.9'] }}
      onFiltersChange={onChange}
      telegrams={telegrams}
      projectLoaded={false}
    />,
  );
  openCategory('Target');
  fireEvent.click(categorySection('target').getByRole('tab', { name: 'Association' }));
  expect(categorySection('target').getByText('1.1.9')).toBeInTheDocument();
  expect(categorySection('target').getByText('9/9/9')).toBeInTheDocument();
  fireEvent.click(categorySection('target').getByRole('checkbox', { name: '9/9/9' }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ targets: ['9/9/9'] }));
});

test('hides the notice while project status is unknown', () => {
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
    />
  );
  expect(screen.queryByText(/No ETS project loaded/i)).not.toBeInTheDocument();
});

test('Type Read nests unanswered / answered / by one|multiple behind a chevron', () => {
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={onFiltersChange}
      counts={{
        sources: {},
        targets: {},
        types: {
          Write: 1,
          Read: 3,
          Response: 0,
          'Read:unanswered': 1,
          'Read:answered:one': 1,
          'Read:answered:multi': 1,
        },
        directions: {},
        dpts: {},
      }}
      projectLoaded
    />,
  );

  openCategory('Type');
  expect(screen.queryByText('(unanswered)')).not.toBeInTheDocument();
  fireEvent.click(screen.getByTitle('Expand Read outcomes'));
  expect(screen.getByText('-')).toBeInTheDocument();
  expect(screen.getByText('(unanswered)')).toBeInTheDocument();
  expect(screen.getByText('answered')).toBeInTheDocument();
  expect(screen.queryByText('answered +')).not.toBeInTheDocument();
  expect(screen.getByText('+1')).toBeInTheDocument();
  expect(screen.getByText('(by one)')).toBeInTheDocument();
  expect(screen.getByText('+x')).toBeInTheDocument();
  expect(screen.getByText('(by multiple)')).toBeInTheDocument();

  fireEvent.click(screen.getByText('(unanswered)'));
  expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({
    types: ['Read:unanswered'],
  }));
});

test('toggles the direction filter (#194)', () => {
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={onFiltersChange}
      counts={{ sources: {}, targets: {}, types: {}, directions: { Incoming: 7, Outgoing: 2 }, dpts: {} }}
      projectLoaded={true}
    />
  );

  expect(screen.queryByRole('button', { name: 'Direction' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  openCategory('Type');
  fireEvent.click(screen.getByText('Outgoing'));
  // First selection turns Type Power on.
  expect(onFiltersChange).toHaveBeenCalledWith({
    ...DEFAULT_FILTERS,
    directions: ['Outgoing'],
    disabledCategories: ['sources', 'targets', 'dpts'],
    deltaContextEnabled: false,
  });
});

// ── Quick actions on filter leaf rows (#214) ─────────────────────────────────

const GA_OPTIONS: FilterOptions = {
  ...EMPTY_OPTIONS,
  sources: [{ address: '1.2.3', name: 'Taster EG' }],
  targets: [{ address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 }],
};
const ACTIVE = { ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2'] };

test('category titles show a text-color count of checked entries', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );
  const sourceCount = categorySection('source').getByText('1', { selector: '[data-category-selection-count]' });
  expect(sourceCount).toBeInTheDocument();
  expect(categorySection('target').getByText('1', { selector: '[data-category-selection-count]' })).toBeInTheDocument();
  // Empty Type has no badge.
  openCategory('Type');
  expect(categorySection('type').queryByText('', { selector: '[data-category-selection-count]' })).toBeNull();
  expect(document.querySelector('[data-filter-category="type"] [data-category-selection-count]')).toBeNull();
});

test('category headers align chevron with filter-set; count badge sits after a shared title column', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );
  const sourceHeader = screen.getByRole('button', { name: 'Source' });
  const sourceChevron = sourceHeader.querySelector('[data-category-chevron]') as HTMLElement;
  const sourceTitle = sourceHeader.querySelector('[data-category-title]') as HTMLElement;
  const sourceSlot = sourceHeader.querySelector('[data-category-selection-count-slot]') as HTMLElement;
  const sourceEnable = within(sourceHeader).getByRole('checkbox');
  expect(sourceHeader.firstElementChild).toBe(sourceChevron);
  expect(sourceChevron.style.width).toBe('18px');
  expect(sourceChevron.nextElementSibling).toBe(sourceEnable.parentElement);
  expect(sourceTitle.nextElementSibling).toBe(sourceSlot);
  expect(sourceTitle.style.width).toBe('4.5rem');
  expect(sourceSlot.querySelector('[data-category-selection-count]')?.textContent).toBe('1');
  expect(sourceSlot.style.justifyContent).toBe('flex-start');
  expect(sourceSlot.style.width).toBe('1.75rem');

  const targetHeader = screen.getByRole('button', { name: 'Target' });
  const targetTitle = targetHeader.querySelector('[data-category-title]') as HTMLElement;
  const targetSlot = targetHeader.querySelector('[data-category-selection-count-slot]') as HTMLElement;
  expect(targetTitle.style.width).toBe(sourceTitle.style.width);
  expect(targetSlot.style.width).toBe(sourceSlot.style.width);
});

test('category badges count only that filter set’s own leaf arrays', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.2.3', '1.2.4'] }, 'Licht')[0]!;
  const b = {
    ...createFilterSet({
      id: 'fs-b',
      name: 'HVAC',
      filters: { ...DEFAULT_FILTERS, sources: ['1.2.3'] },
    }),
  };
  const view = render(
    <FilterPanel
      options={{
        ...GA_OPTIONS,
        sources: [
          { address: '1.2.3', name: 'A' },
          { address: '1.2.4', name: 'B' },
        ],
      }}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a, b]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  const licht = document.querySelector(`[data-filter-set="${a.id}"]`) as HTMLElement;
  expect(within(licht).getByText('2', { selector: '[data-category-selection-count]' })).toBeInTheDocument();

  view.rerender(
    <FilterPanel
      options={{
        ...GA_OPTIONS,
        sources: [
          { address: '1.2.3', name: 'A' },
          { address: '1.2.4', name: 'B' },
        ],
      }}
      activeFilters={b.filters}
      onFiltersChange={() => {}}
      filterSets={[a, b]}
      activeFilterSetId={b.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'HVAC' }));
  settleClosingCategoryFolds();
  document.querySelectorAll('[data-filter-set-body][data-collapse-phase="closing"]').forEach(el => {
    const ev = new Event('transitionend', { bubbles: true });
    Object.assign(ev, { propertyName: 'grid-template-rows' });
    fireEvent(el, ev);
  });
  const hvac = document.querySelector(`[data-filter-set="${b.id}"]`) as HTMLElement;
  expect(within(hvac).getByText('1', { selector: '[data-category-selection-count]' })).toBeInTheDocument();
});

test('device and target rows toggle focus, visualize and last seen, and offer a colour', () => {
  const onFocusChange = vi.fn();
  const onNavigateFocus = vi.fn();
  const onFocusFilterChange = vi.fn();
  const onFocusFilterNavigate = vi.fn();
  const onVisualizedChange = vi.fn();
  const onLastSeenChange = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded
      focusGas={[]}
      focusDevices={['1.2.3']}
      onFocusChange={onFocusChange}
      onNavigateFocus={onNavigateFocus}
      focusFilterDevices={['1.2.3']}
      focusFilterGas={[]}
      onFocusFilterChange={onFocusFilterChange}
      onFocusFilterNavigate={onFocusFilterNavigate}
      visualizedGas={[]}
      visualizedDevices={[]}
      onVisualizedChange={onVisualizedChange}
      lastSeenGas={[]}
      lastSeenDevices={[]}
      onLastSeenChange={onLastSeenChange}
    />,
  );

  clickFlat('source');
  const source = categorySection('source');
  const focus = source.getByRole('button', { name: 'Toggle focus' });
  expect(focus).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(focus);
  expect(onFocusChange).toHaveBeenCalledWith([], 'pa');
  expect(onNavigateFocus).not.toHaveBeenCalled();
  fireEvent.click(focus, { altKey: true });
  expect(onNavigateFocus).toHaveBeenCalledWith('pa');
  fireEvent.click(focus, { ctrlKey: true });
  expect(onNavigateFocus).toHaveBeenCalledTimes(1);

  const filter = source.getByRole('button', { name: 'Focus filter this device' });
  expect(filter.compareDocumentPosition(source.getByRole('button', { name: 'Visualize this device' }))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(filter).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(filter);
  expect(onFocusFilterChange).toHaveBeenCalledWith([], 'pa');
  expect(onFocusFilterNavigate).not.toHaveBeenCalled();
  // Alt is exclusive+navigate: sole member turns off, then opens with armed=false.
  fireEvent.click(filter, { altKey: true });
  expect(onFocusFilterNavigate).toHaveBeenCalledWith('pa', false);

  const visualize = source.getByRole('button', { name: 'Visualize this device' });
  expect(visualize).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(visualize);
  expect(onVisualizedChange).toHaveBeenCalledWith(['1.2.3'], 'pa');

  fireEvent.click(source.getByRole('button', { name: 'Toggle target' }));
  expect(onLastSeenChange).toHaveBeenCalledWith(['1.2.3'], 'pa');
  expect(source.getByRole('button', { name: 'Colour of 1.2.3' }))
    .toHaveAttribute('title', 'Mark telegrams from this device with a colour');

  clickFlat('target');
  const target = categorySection('target');
  expect(target.getByRole('button', { name: 'Toggle focus' })).toHaveAttribute('aria-pressed', 'false');
  expect(target.getByRole('button', { name: 'Focus filter this GA' })
    .compareDocumentPosition(target.getByRole('button', { name: 'Visualize this GA' }))
    & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(target.getByRole('button', { name: 'Visualize this GA' })).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(target.getByRole('button', { name: 'Toggle focus' }));
  expect(onFocusChange).toHaveBeenCalledWith(['0/1/2'], 'ga');
  expect(onNavigateFocus).toHaveBeenCalledTimes(1);
  fireEvent.click(target.getByRole('button', { name: 'Visualize this GA' }));
  expect(onVisualizedChange).toHaveBeenCalledWith(['0/1/2'], 'ga');
  expect(target.getByRole('button', { name: 'Colour of 0/1/2' }))
    .toHaveAttribute('title', 'Mark telegrams to this address with a colour');
});

test('line-view leaves offer the same focus, visualize, last-seen and colour controls', () => {
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded
      onFocusChange={() => {}}
      onFocusFilterChange={() => {}}
      onVisualizedChange={() => {}}
      onLastSeenChange={() => {}}
    />,
  );
  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  const source = categorySection('source');
  // Branches carry the same controls; assert the leaf's own strip.
  const leaf = source.getByRole('button', { name: 'Colour of 1.2.3' }).closest('[data-filter-leaf]') as HTMLElement;
  expect(within(leaf).getByRole('button', { name: 'Toggle focus' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Focus filter this device' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Visualize this device' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Toggle target' })).toBeInTheDocument();
  // Branch over 1.2: group titles, same button kinds.
  const branch = source.getAllByRole('button', { name: 'Colour of these devices' })[0]!
    .closest('[data-filter-branch]') as HTMLElement;
  expect(within(branch).getByRole('button', { name: 'Focus filter these devices' })).toBeInTheDocument();
  expect(within(branch).getByRole('button', { name: 'Visualize these devices' })).toBeInTheDocument();
});

test('compact target rows offer send-to-GA and last-seen actions (#214)', () => {
  const onQuickLastSeen = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded={true}
      writeEnabled={true}
      onQuickLastSeen={onQuickLastSeen}
    />
  );

  clickFlat('source');
  fireEvent.click(screen.getByTitle('Toggle target'));
  expect(onQuickLastSeen).toHaveBeenCalledWith('1.2.3', 'pa');

  clickFlat('target');
  expect(screen.getAllByTitle('Send to this GA')).toHaveLength(1);
  fireEvent.click(screen.getByTitle('Toggle target'));
  expect(onQuickLastSeen).toHaveBeenCalledWith('0/1/2', 'ga');
});

test('Alt-click on a Devices checkbox does not change the other leaves', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
      { address: '3.0.1', name: 'Third' },
    ],
  };
  function Harness() {
    const [filters, setFilters] = useState<ActiveFilters>({
      ...DEFAULT_FILTERS,
      sources: ['1.2.3', '3.0.1'],
    });
    return (
      <FilterPanel
        options={options}
        activeFilters={filters}
        onFiltersChange={setFilters}
        projectLoaded
      />
    );
  }
  render(<Harness />);
  clickFlat('source');
  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.2.3' }), { altKey: true });
  expect(categorySection('source').getByRole('checkbox', { name: '1.2.3' })).toHaveAttribute('aria-checked', 'true');
  expect(categorySection('source').getByRole('checkbox', { name: '2.0.1' })).toHaveAttribute('aria-checked', 'false');
  expect(categorySection('source').getByRole('checkbox', { name: '3.0.1' })).toHaveAttribute('aria-checked', 'true');
});

test('selected Devices / Groups leaves keep action icons visible without hover', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '0/2/1', name: 'Heizung', main: 9, sub: 1 },
    ],
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      projectLoaded
      writeEnabled
      onQuickLastSeen={() => {}}
    />,
  );

  clickFlat('source');
  const sourceActions = [...document.querySelectorAll('[data-filter-leaf-actions]')] as HTMLElement[];
  expect(sourceActions).toHaveLength(2);
  // Address order: selected 1.2.3, then unselected 2.0.1.
  expect(sourceActions[0]!.style.opacity).toBe('1');
  expect(sourceActions[1]!.style.opacity).toBe('0');

  clickFlat('target');
  const targetActions = [...document.querySelectorAll('[data-filter-leaf-actions]')] as HTMLElement[];
  expect(targetActions).toHaveLength(2);
  expect(targetActions[0]!.style.opacity).toBe('1');
  expect(targetActions[1]!.style.opacity).toBe('0');
});

test('hides the send action on compact rows when writes are disabled', () => {
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded={true}
      writeEnabled={false}
      onQuickLastSeen={() => {}}
    />
  );
  clickFlat('source');
  expect(screen.queryByTitle('Send to this GA')).not.toBeInTheDocument();
  expect(screen.getAllByTitle('Toggle target')).toHaveLength(1);
  clickFlat('target');
  expect(screen.queryByTitle('Send to this GA')).not.toBeInTheDocument();
  expect(screen.getAllByTitle('Toggle target')).toHaveLength(1);
});

test('opens the quick-send popover from a compact target row', async () => {
  vi.stubGlobal('fetch', mockFetch({
    '/api/telegrams/last': { telegrams: [] },
  }));
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded={true}
      writeEnabled={true}
    />
  );
  clickFlat('target');
  fireEvent.click(screen.getByTitle('Send to this GA'));
  expect(await screen.findByTitle(/Send a GroupValueRead/)).toBeInTheDocument();
  expect(screen.queryByText(/last value/)).not.toBeInTheDocument();
});

// ── Compact mode + all-AND + master toggle ───────────────────────────────────

test('has no Edit/Active tabs or AND/OR control; master Power has no count', () => {
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded={true}
      writeEnabled={true}
      onQuickLastSeen={() => {}}
      filtersEnabled
      onFiltersEnabledChange={() => {}}
    />
  );
  const header = screen.getByText('Filter').parentElement!;

  expect(screen.queryByRole('button', { name: 'Edit filters' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Active filters' })).not.toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  openCategory('Type');
  expect(screen.getByText('Outgoing')).toBeInTheDocument();
  const master = within(header).getByRole('button', { name: 'Disable all filters (keeps them)' });
  expect(master).toBeInTheDocument();
  expect(master).not.toHaveTextContent(/\d/);
  expect(screen.queryByText(/Combine as/i)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'OR' })).not.toBeInTheDocument();
});

test('master toggle flips filtersEnabled only (keeps set / category selections)', () => {
  const onFiltersEnabledChange = vi.fn();
  const onFiltersChange = vi.fn();
  const sets = filterSetsFromFilters(ACTIVE, 'Licht');
  const { rerender } = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={onFiltersChange}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      projectLoaded={true}
      filtersEnabled={true}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Disable all filters (keeps them)' }));
  expect(onFiltersChange).not.toHaveBeenCalled();
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(false);

  onFiltersEnabledChange.mockClear();
  rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={onFiltersChange}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      projectLoaded={true}
      filtersEnabled={false}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />
  );
  fireEvent.click(screen.getByRole('button', { name: 'Enable all filters' }));
  expect(onFiltersChange).not.toHaveBeenCalled();
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(true);

  rerender(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded={true} />
  );
  expect(screen.queryByRole('button', { name: 'Disable all filters (keeps them)' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Enable all filters' })).not.toBeInTheDocument();
});

test('master toggle shows Power icon without filter count', () => {
  const sets = filterSetsFromFilters(ACTIVE, 'Licht');
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={() => {}}
    />,
  );
  const master = screen.getByRole('button', { name: 'Disable all filters (keeps them)' });
  expect(master).toHaveAttribute('data-power', 'on');
  expect(master).not.toHaveTextContent(/\d/);
  expect(master.querySelector('svg')).toBeTruthy();
});

test('master Power is only on or off (independent of leaves / set checkboxes)', () => {
  const onFiltersEnabledChange = vi.fn();
  const onFiltersChange = vi.fn();
  const onFilterSetsChange = vi.fn();
  const onSets = filterSetsFromFilters(ACTIVE, 'Licht');
  const { rerender } = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={onFiltersChange}
      filterSets={onSets}
      activeFilterSetId={onSets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onFilterSetsChange}
      projectLoaded
      filtersEnabled={true}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  const onMaster = screen.getByRole('button', { name: 'Disable all filters (keeps them)' });
  expect(onMaster).toHaveAttribute('data-power', 'on');
  expect(onMaster.style.background).toBe('var(--accent-primary)');
  expect(onMaster.style.color).toBe('white');

  rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={onFiltersChange}
      filterSets={onSets}
      activeFilterSetId={onSets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onFilterSetsChange}
      projectLoaded
      filtersEnabled={false}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  const off = screen.getByRole('button', { name: 'Enable all filters' });
  expect(off).toHaveAttribute('data-power', 'off');
  expect(['transparent', 'none']).toContain(off.style.background);
  expect(off.style.color).toBe('var(--text-dim)');
  expect(off).not.toHaveAttribute('aria-disabled');

  // Empty leaves: still only on/off — never armed / locked.
  onFiltersEnabledChange.mockClear();
  rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={onFiltersChange}
      filterSets={filterSetsFromFilters(DEFAULT_FILTERS, 'Empty')}
      activeFilterSetId="fs-default"
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onFilterSetsChange}
      projectLoaded
      filtersEnabled={false}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  const emptyOff = screen.getByRole('button', { name: 'Enable all filters' });
  expect(emptyOff).toHaveAttribute('data-power', 'off');
  fireEvent.click(emptyOff);
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(true);
});

test('filter categories Source/Target/Type/DPT have an enable checkbox right of the chevron', () => {
  const onFiltersChange = vi.fn();
  const set = filterSetsFromFilters(
    { ...ACTIVE, types: ['Write'], dpts: ['1.001'], deltaBeforeMs: 100 },
    'Licht',
  )[0]!;
  render(
    <FilterPanel
      options={{ ...GA_OPTIONS, dpts: [{ main: 1, sub: 1, label: 'Switch' }] }}
      activeFilters={set.filters}
      onFiltersChange={onFiltersChange}
      filterSets={[set]}
      activeFilterSetId={set.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  // Chevron (filter-set column) → enable checkbox → title column → count badge.
  const sourceHeader = screen.getByRole('button', { name: 'Source' });
  const sourceChevron = sourceHeader.querySelector('[data-category-chevron]') as HTMLElement;
  const sourceTitle = sourceHeader.querySelector('[data-category-title]') as HTMLElement;
  const sourceSlot = sourceHeader.querySelector('[data-category-selection-count-slot]') as HTMLElement;
  expect(sourceHeader.firstElementChild).toBe(sourceChevron);
  expect(sourceTitle.nextElementSibling).toBe(sourceSlot);
  expect(sourceChevron.style.width).toBe('18px');
  expect(sourceChevron.querySelector('svg')?.getAttribute('class') ?? '').toContain('lucide-chevron');
  const setChevron = document.querySelector('[data-filter-set-chevron]') as HTMLElement;
  expect(setChevron.style.width).toBe(sourceChevron.style.width);

  const sourceEnable = screen.getByRole('checkbox', { name: /Disable Source filters/ });
  expect(sourceEnable).toHaveAttribute('aria-checked', 'true');
  expect(screen.getByRole('checkbox', { name: /Disable Target filters/ })).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /Disable Type filters/ })).toBeInTheDocument();
  expect(screen.getByRole('checkbox', { name: /Disable DPT filters/ })).toBeInTheDocument();
  // Time-Delta keeps its enable checkbox (window on/off).
  expect(screen.getByRole('checkbox', { name: /Time-Delta-Context max/ })).toBeInTheDocument();

  fireEvent.click(sourceEnable);
  expect(onFiltersChange).toHaveBeenCalledWith(expect.objectContaining({
    disabledCategories: expect.arrayContaining(['sources']),
  }));
});

test('set checkbox toggles do not change the global master', () => {
  const onFiltersEnabledChange = vi.fn();
  const onFilterSetsChange = vi.fn();
  const a = filterSetsFromFilters(ACTIVE, 'Licht')[0]!;
  const b = { ...filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!, id: 'fs-b' };
  const { rerender } = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      filterSets={[a, b]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onFilterSetsChange}
      projectLoaded
      filtersEnabled={true}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: /Disable filter set Licht/ }), { ctrlKey: true });
  expect(onFilterSetsChange).toHaveBeenCalledWith([
    expect.objectContaining({ id: a.id, enabled: false }),
    expect.objectContaining({ id: b.id, enabled: true }),
  ]);
  expect(onFiltersEnabledChange).not.toHaveBeenCalled();

  onFilterSetsChange.mockClear();
  const offA = { ...a, enabled: false };
  const offB = { ...b, enabled: false };
  rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      filterSets={[offA, offB]}
      activeFilterSetId={offA.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onFilterSetsChange}
      projectLoaded
      filtersEnabled={false}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: /Enable filter set Licht/ }));
  expect(onFilterSetsChange).toHaveBeenCalledWith([
    expect.objectContaining({ id: a.id, enabled: true }),
    expect.objectContaining({ id: b.id, enabled: false }),
  ]);
  expect(onFiltersEnabledChange).not.toHaveBeenCalled();
});

test('Reset all clears the entire filter set (no Ctrl+Power)', () => {
  const onFiltersEnabledChange = vi.fn();
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...ACTIVE, qfDeltaBeforeMs: 320, qfDeltaAfterMs: 640 }}
      onFiltersChange={onFiltersChange}
      projectLoaded={true}
      filtersEnabled={true}
      onFiltersEnabledChange={onFiltersEnabledChange}
    />,
  );
  // Ctrl+Power only toggles — full wipe is the header Reset all button.
  fireEvent.click(screen.getByRole('button', { name: 'Disable all filters (keeps them)' }), { ctrlKey: true });
  expect(onFiltersChange).not.toHaveBeenCalled();
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(false);

  fireEvent.click(screen.getByRole('button', { name: 'Reset all' }), { altKey: true });
  expect(onFiltersChange).toHaveBeenCalledWith({
    ...DEFAULT_FILTERS,
    deltaBeforeMs: 1000,
    deltaAfterMs: 1000,
    qfDeltaBeforeMs: 320,
    qfDeltaAfterMs: 640,
    disabledCategories: ['sources', 'targets', 'types', 'dpts'],
  });
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(false);
});

test('Reset all also clears focus, visualize, last-seen and colours', () => {
  const onFocusChange = vi.fn();
  const onFocusFilterChange = vi.fn();
  const onVisualizedChange = vi.fn();
  const onLastSeenChange = vi.fn();
  setTargetColor('1.2.3', TARGET_COLORS[0]);
  setTargetColor('0/1/2', TARGET_COLORS[1]);
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={() => {}}
      focusDevices={['1.2.3']}
      focusGas={['0/1/2']}
      focusFilterDevices={['1.2.3']}
      focusFilterGas={['0/1/2']}
      visualizedDevices={['1.2.3']}
      lastSeenGas={['0/1/2']}
      onFocusChange={onFocusChange}
      onFocusFilterChange={onFocusFilterChange}
      onVisualizedChange={onVisualizedChange}
      onLastSeenChange={onLastSeenChange}
    />,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Reset all' }), { altKey: true });
  expect(onFocusChange).toHaveBeenCalledWith([], 'ga');
  expect(onFocusChange).toHaveBeenCalledWith([], 'pa');
  expect(onFocusFilterChange).toHaveBeenCalledWith([], 'ga');
  expect(onFocusFilterChange).toHaveBeenCalledWith([], 'pa');
  expect(onVisualizedChange).toHaveBeenCalledWith([], 'ga');
  expect(onVisualizedChange).toHaveBeenCalledWith([], 'pa');
  expect(onLastSeenChange).toHaveBeenCalledWith([], 'ga');
  expect(onLastSeenChange).toHaveBeenCalledWith([], 'pa');
  expect(JSON.parse(getPref('targetColors') ?? '{}')).toEqual({});
});

test('Reset all collapses every category and nested tree', () => {
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={ACTIVE}
      onFiltersChange={() => {}}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={() => {}}
    />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  openCategory('Type');
  expect(screen.getByText('Write')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Reset all' }), { altKey: true });
  settleClosingCategoryFolds();

  // Every collapsible category body is gone.
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  expect(screen.queryByText('Write')).not.toBeInTheDocument();

  // Reopen Source: nested branches stay collapsed (Devices default → switch to Lines).
  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  clickSourceLines();
  expect(treeLabel('1')).toBeInTheDocument();
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
});

test('Reset all resets every category chrome and clears search', async () => {
  const props = {
    options: GA_OPTIONS,
    activeFilters: ACTIVE,
    onFiltersChange: () => {},
    projectLoaded: true,
    filtersEnabled: true,
    onFiltersEnabledChange: () => {},
  };
  const { unmount } = render(<FilterPanel {...props} />);

  clickSourceLines();
  clickCompact('source');
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
  clickVerdichten('source');
  expect(categoryBar('source').getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.change(categoryBar('source').getByPlaceholderText('filter...'), { target: { value: 'licht' } });
  expect(categoryBar('source').getByPlaceholderText('filter...')).toHaveValue('licht');

  fireEvent.click(screen.getByRole('button', { name: 'Reset all' }), { altKey: true });
  // Sections collapse — reopen Source to inspect its reset chrome.
  const sourceTitle = () => screen.getByRole('button', { name: 'Source' });
  await waitFor(() => expect(sourceTitle()).toHaveAttribute('aria-expanded', 'false'));
  fireEvent.click(sourceTitle());
  await waitFor(() => expect(document.querySelector('[data-filter-category-bar="source"]')).toBeTruthy());
  expect(categorySection('source').getByRole('tab', { name: 'Devices' })).toHaveAttribute('aria-selected', 'true');
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
  expect(categoryBar('source').getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'false');
  expect(categoryBar('source').getByPlaceholderText('filter...')).toHaveValue('');

  // The reset is persisted: a remounted pane keeps Source open (we reopened it) with reset chrome.
  unmount();
  render(<FilterPanel {...props} />);
  await waitFor(() => expect(document.querySelector('[data-filter-category-bar="source"]')).toBeTruthy());
  expect(categorySection('source').getByRole('tab', { name: 'Devices' })).toHaveAttribute('aria-selected', 'true');
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
  expect(categoryBar('source').getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'false');
  expect(categoryBar('source').getByPlaceholderText('filter...')).toHaveValue('');
});

test('Ctrl+click on a category title clears that category\'s checkboxes', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...ACTIVE,
    types: ['Write'],
    directions: ['Incoming'],
    dpts: ['1.001'],
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
  };
  render(
    <FilterPanel
      options={{ ...GA_OPTIONS, dpts: [{ main: 1, sub: 1, label: 'Switch' }] }}
      activeFilters={filters}
      onFiltersChange={onFiltersChange}
      projectLoaded
    />,
  );

  fireEvent.click(screen.getByRole('button', { name: 'Source' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters, sources: [], disabledCategories: ['sources'],
  });

  fireEvent.click(screen.getByRole('button', { name: 'Target' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters, targets: [], disabledCategories: ['targets'],
  });

  fireEvent.click(screen.getByRole('button', { name: 'Type' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters, types: [], directions: [], disabledCategories: ['types'],
  });

  fireEvent.click(screen.getByRole('button', { name: 'DPT' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters, dpts: [], disabledCategories: ['dpts'],
  });

  fireEvent.click(screen.getByRole('checkbox', { name: 'Disable Time-Delta-Context max (keeps values)' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    deltaBeforeMs: 0,
    deltaAfterMs: 0,
    qfDeltaBeforeMs: 0,
    qfDeltaAfterMs: 0,
    deltaContextEnabled: false,
    qfDeltaContextEnabled: false,
  });
});

test('Ctrl+clear on a category also collapses the section and nested trees', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Source' }), { ctrlKey: true });
  settleCategoryFold('source');
  // Section body gone (collapsed).
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();

  // Reopen: nested branches stay collapsed (same as manual section collapse).
  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  clickSourceLines();
  expect(treeLabel('1')).toBeInTheDocument();
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
});

test('hides the notice when a project is loaded', () => {
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded={true}
    />
  );
  expect(screen.queryByText(/No ETS project loaded/i)).not.toBeInTheDocument();
});

test('history mode shows count bubbles when counts are supplied (#446)', () => {
  const counts = { sources: {}, targets: {}, types: { Write: 41, Read: 3 }, directions: {}, dpts: {} };
  const { rerender } = render(
    <FilterPanel options={EMPTY_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} counts={counts} />
  );
  openCategory('Type');
  expect(screen.getByText('41')).toBeInTheDocument();
  expect(screen.getByText('3')).toBeInTheDocument();
  // Leaf badges keep a loaded 0 (Response and both directions).
  expect(screen.getAllByText('0').length).toBeGreaterThan(0);
  // Empty slots stay reserved so text/icons do not shift.
  expect(document.querySelectorAll('[data-badge-slot]').length).toBeGreaterThanOrEqual(3);

  rerender(
    <FilterPanel options={EMPTY_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} />
  );
  openCategory('Type');
  expect(screen.queryByText('41')).not.toBeInTheDocument();
  expect(screen.queryByText('0')).not.toBeInTheDocument();
});

test('category header shows the summed telegram count of marked leaves on the right', () => {
  const counts = {
    sources: { '1.2.3': 10, '2.0.1': 5 },
    targets: { '0/1/2': 7 },
    types: { Write: 41, Read: 3 },
    directions: {},
    dpts: {},
  };
  const filters = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3', '2.0.1'],
    targets: ['0/1/2'],
    types: ['Write'],
  };
  const { rerender } = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={filters}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  const sourceHeader = screen.getByRole('button', { name: 'Source' });
  const sourceTelegram = sourceHeader.querySelector('[data-category-telegram-count]') as HTMLElement;
  expect(sourceTelegram).toBeTruthy();
  expect(sourceHeader.lastElementChild).toBe(sourceTelegram);
  // Same inset as leaf/tree row right pad (body already has 0.75rem).
  expect(sourceTelegram.style.marginRight).toBe('0.25rem');
  // Single y = sum of marked leaf facet counts.
  expect(sourceTelegram.textContent?.trim()).toBe('15');

  const targetTelegram = screen.getByRole('button', { name: 'Target' })
    .querySelector('[data-category-telegram-count]') as HTMLElement;
  expect(targetTelegram.textContent?.trim()).toBe('7');

  const typeTelegram = screen.getByRole('button', { name: 'Type' })
    .querySelector('[data-category-telegram-count]') as HTMLElement;
  expect(typeTelegram.textContent?.trim()).toBe('41');

  // No counts payload → no telegram sum slot.
  rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={filters}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );
  expect(screen.getByRole('button', { name: 'Source' })
    .querySelector('[data-category-telegram-count]')).toBeNull();
});

test('leaf and header facet y use this set’s other active categories', () => {
  const tg = (
    source_address: string,
    target_address: string,
    simplified_type: string,
  ) => ({
    source_address,
    target_address,
    simplified_type,
    direction: 'Incoming' as const,
    dpt_main: null,
    dpt_sub: null,
  });
  const telegrams = [
    tg('1.2.3', '0/1/2', 'Write'),
    tg('1.2.3', '0/1/2', 'Read'),
    tg('2.0.1', '0/1/2', 'Write'),
    tg('9.9.9', '0/9/9', 'Write'),
  ];
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'A' },
      { address: '2.0.1', name: 'B' },
      { address: '9.9.9', name: 'C' },
    ],
  };
  const filters = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3', '2.0.1'],
    types: ['Write'],
    // Type active; Target/DPT off. Master off must not blank the facet.
    disabledCategories: ['targets', 'dpts'] as const,
  };
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={filters}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      filtersEnabled={false}
      projectLoaded
    />,
  );
  clickFlat('source');
  const sourceBody = () => document.querySelector('[data-filter-category-body="source"]')!;
  // Source facet = active Type Write → 1 Write each on leaves.
  expect([...sourceBody().querySelectorAll('[data-badge-slot]')].map(el => el.textContent))
    .toEqual(['1', '1', '1']);
  // Header = marked leaves’ unfiltered buffer sum (1.2.3 has Write+Read → 2, + 2.0.1 → 3).
  expect(screen.getByRole('button', { name: 'Source' })
    .querySelector('[data-category-telegram-count]')?.textContent?.trim()).toBe('3');

  // Type Power off → leaf badges rise to full buffer; header sum unchanged.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...filters, disabledCategories: ['types', 'targets', 'dpts'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      filtersEnabled={false}
      projectLoaded
    />,
  );
  expect([...sourceBody().querySelectorAll('[data-badge-slot]')].map(el => el.textContent))
    .toEqual(['2', '1', '1']);
  expect(screen.getByRole('button', { name: 'Source' })
    .querySelector('[data-category-telegram-count]')?.textContent?.trim()).toBe('3');
});

test('zero-count leaf badges stay visible, including a selected leaf', () => {
  const counts = {
    sources: {},
    targets: {},
    types: { Write: 0, Read: 3, Response: 0 },
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'] }}
      onFiltersChange={() => {}}
      counts={counts}
    />,
  );
  openCategory('Type');
  expect(screen.getByText('3')).toBeInTheDocument();
  // Write (selected) and Response are 0; Incoming and Outgoing have no tally.
  const typeBody = document.querySelector('[data-filter-category-body="type"]')!;
  const badges = [...typeBody.querySelectorAll('[data-badge-slot]')].map(el => el.textContent);
  expect(badges.filter(t => t === '0')).toHaveLength(4);
  expect(badges).toContain('3');
  // Write/Read/Response + directions (Read outcomes stay behind the chevron).
  expect(typeBody.querySelectorAll('[data-badge-slot]')).toHaveLength(5);
});

test('leaf badges show single facet y (no x/y dual)', () => {
  const options: FilterOptions = {
    ...EMPTY_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'A' },
      { address: '2.0.1', name: 'B' },
    ],
  };
  // Facet counts already leave-one-category-out (caller responsibility).
  const counts = {
    sources: { '1.2.3': 4, '2.0.1': 3 },
    targets: {},
    types: { Write: 8, Read: 5 },
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, types: ['Write'] }}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );
  clickFlat('source');
  const sourceBadges = [...document.querySelectorAll('[data-badge-slot]')].map(el => el.textContent);
  expect(sourceBadges).toContain('4');
  expect(sourceBadges).toContain('3');
  expect(sourceBadges.filter(t => t?.includes('/'))).toEqual([]);

  openCategory('Type');
  const typeBadges = [...document.querySelectorAll('[data-badge-slot]')].map(el => el.textContent);
  expect(typeBadges).toContain('8');
  expect(typeBadges).toContain('5');
  expect(typeBadges.filter(t => t?.includes('/'))).toEqual([]);
});

test('Verdichten uses badge y only — checkboxes do not matter', () => {
  const options: FilterOptions = {
    ...EMPTY_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'A' },
      { address: '2.0.1', name: 'B' },
      { address: '3.0.1', name: 'C' },
    ],
  };
  // y: A and B have facet hits; C has none.
  const counts = {
    sources: { '1.2.3': 10, '2.0.1': 3, '3.0.1': 0 },
    targets: {},
    types: {},
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['2.0.1', '3.0.1'], types: ['Write'] }}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );
  clickFlat('source');
  clickVerdichten('source');
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
  // Checked + y=0 hidden — Verdichten ignores the checkbox.
  expect(screen.queryByText('3.0.1')).not.toBeInTheDocument();
});

test('tree group rows show the summed leaf count badge', () => {
  const options: FilterOptions = {
    ...EMPTY_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'A' },
      { address: '1.2.4', name: 'B' },
      { address: '2.0.1', name: 'C' },
    ],
    pa_line_names: { '1': 'Area 1', '1.2': 'Line 1.2' },
  };
  const counts = {
    sources: { '1.2.3': 4, '1.2.4': 5, '2.0.1': 1 },
    targets: {},
    types: {},
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  clickSourceLines();
  // Area "1" and its open mid-node "1.2" both show the summed leaf count.
  expect(screen.getAllByText('9').length).toBeGreaterThanOrEqual(2);
  // Line/area "2" (single-group) shows the leaf count 1.
  const badges = [...document.querySelectorAll('[data-badge-slot]')].map(el => el.textContent);
  expect(badges).toContain('1');

  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('4')).toBeInTheDocument();
  expect(screen.getByText('5')).toBeInTheDocument();
  expect(screen.getAllByText('9').length).toBeGreaterThanOrEqual(2);
});

/** Leaf addresses in flat Devices/Groups order (checkbox aria-labels). */
function flatLeafOrder(id: 'source' | 'target') {
  const root = document.querySelector(`[data-filter-category="${id}"]`);
  if (!root) throw new Error(`missing category: ${id}`);
  return [...root.querySelectorAll('[role="checkbox"]')]
    .map(el => el.getAttribute('aria-label') ?? '')
    .filter(label => /^\d+[./]\d+[./]\d+$/.test(label));
}

test('Compact shows only marked leaves and keeps them after uncheck', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
  };
  const onFiltersChange = vi.fn();
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={onFiltersChange}
      projectLoaded
    />,
  );

  const compactBtn = categoryBar('source').getByRole('button', { name: 'Compact' });
  expect(compactBtn).toBeEnabled();
  clickFlat('source');
  fireEvent.click(compactBtn);
  expect(compactBtn).toHaveAttribute('aria-pressed', 'true');
  expect(compactBtn).toHaveAttribute(
    'title',
    'Show marked entries — Ctrl-click refreshes (drops unselected)',
  );
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.queryByText('2.0.1')).not.toBeInTheDocument();
  // Other categories stay — Compact is autarkic to Source.
  expect(screen.getByRole('button', { name: 'Source' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Target' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  expect(screen.getByText('Time-Delta Context')).toBeInTheDocument();

  // Unchecking does not drop the leaf from the Compact view.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={onFiltersChange}
      projectLoaded
    />,
  );
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.queryByText('2.0.1')).not.toBeInTheDocument();
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByRole('button', { name: 'Target' })).toBeInTheDocument();

  // Turning Source Compact off restores unmarked Source leaves.
  clickCompact('source');
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Source' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Target' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  expect(screen.getByText('Time-Delta Context')).toBeInTheDocument();
});

test('Devices / Groups keep address order when a leaf is selected', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '0/2/1', name: 'Heizung', main: 9, sub: 1 },
    ],
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['2.0.1'], targets: ['0/2/1'] }}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );

  clickFlat('source');
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);
  expect(document.querySelectorAll('[data-pin-divider="true"]')).toHaveLength(0);

  clickFlat('target');
  expect(flatLeafOrder('target')).toEqual(['0/1/2', '0/2/1']);
  expect(document.querySelectorAll('[data-pin-divider="true"]')).toHaveLength(0);
});

test('Compact keeps leaf order when a marked Devices entry is unchecked', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
  };
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3', '2.0.1'] }}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );
  clickFlat('source');
  clickCompact('source');
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);
  expect(document.querySelectorAll('[data-pin-divider="true"]')).toHaveLength(0);

  // Unchecking keeps address order.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['2.0.1'] }}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);
});

test('Compact keeps a Devices leaf after its buffer telegram is gone', () => {
  const telegram = {
    source_address: '9.9.9',
    target_address: '9/9/9',
    simplified_type: 'Write',
    direction: 'Incoming',
    dpt_main: 1,
    dpt_sub: 1,
  };
  const { rerender } = render(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['9.9.9'] }}
      onFiltersChange={() => {}}
      telegrams={[telegram]}
      projectLoaded={false}
    />,
  );
  openCategory('Source');
  clickCompact('source');
  expect(categorySection('source').getByText('9.9.9')).toBeInTheDocument();

  rerender(
    <FilterPanel
      options={EMPTY_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      telegrams={[]}
      projectLoaded={false}
    />,
  );
  expect(categorySection('source').getByText('9.9.9')).toBeInTheDocument();

  fireEvent.click(categoryBar('source').getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(categorySection('source').queryByText('9.9.9')).not.toBeInTheDocument();
});

test('Ctrl-click Compact refreshes sticky Devices list and drops unselected leaves', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
  };
  function Harness() {
    const [filters, setFilters] = useState<ActiveFilters>({ ...DEFAULT_FILTERS, sources: ['1.2.3', '2.0.1'] });
    return (
      <FilterPanel
        options={options}
        activeFilters={filters}
        onFiltersChange={setFilters}
        projectLoaded
      />
    );
  }
  render(<Harness />);
  clickFlat('source');
  clickCompact('source');
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);

  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.2.3' }));
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);

  fireEvent.click(categoryBar('source').getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(flatLeafOrder('source')).toEqual(['1.2.3']);
});

test('an empty Compact list turns Compact off', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
  };
  function Harness() {
    const [filters, setFilters] = useState<ActiveFilters>({ ...DEFAULT_FILTERS, sources: ['1.2.3'] });
    return (
      <FilterPanel
        options={options}
        activeFilters={filters}
        onFiltersChange={setFilters}
        projectLoaded
      />
    );
  }
  render(<Harness />);
  clickFlat('source');
  clickCompact('source');
  expect(flatLeafOrder('source')).toEqual(['1.2.3']);
  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.2.3' }));
  expect(flatLeafOrder('source')).toEqual(['1.2.3']);
  fireEvent.click(categoryBar('source').getByRole('button', { name: 'Compact' }), { ctrlKey: true });
  expect(categoryBar('source').getByRole('button', { name: 'Compact' })).toHaveAttribute('aria-pressed', 'false');
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);
});

test('search does not hide categories when Compact is off', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );

  fireEvent.change(categoryBar('source').getByPlaceholderText('filter...'), { target: { value: '16/0/1' } });
  expect(screen.getByText('Time-Delta Context')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Source' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Target' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'DPT' })).toBeInTheDocument();
  // Source leaves follow Source search; category headers stay (exclusive accordion).
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  openCategory('Target');
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
});

test('Compact is disabled until an entry is marked', () => {
  render(
    <FilterPanel
      options={{ ...GA_OPTIONS, dpts: [{ main: 1, sub: 1, label: 'Switch' }] }}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );
  for (const id of ['source', 'target'] as const) {
    const compactBtn = categoryBar(id).getByRole('button', { name: 'Compact' });
    expect(compactBtn).toBeDisabled();
    expect(compactBtn).toHaveAttribute('title', 'Mark an entry to compact the list');
  }
  fireEvent.click(screen.getByRole('button', { name: 'DPT' }));
  expect(categoryBar('dpt').getByRole('button', { name: 'Compact' })).toBeDisabled();
  expect(document.querySelector('[data-filter-category-bar="type"]')).toBeNull();
  // Flat is a Source/Target view — DPT has no Flat tab.
  expect(categorySection('dpt').queryByRole('tab', { name: 'Devices' })).not.toBeInTheDocument();
  expect(categorySection('dpt').queryByRole('tab', { name: 'Groups' })).not.toBeInTheDocument();
});

test('Verdichten sits next to Compact and hides zero-count leaves', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '0/2/1', name: 'Heizung', main: 9, sub: 1 },
    ],
  };
  const counts = {
    sources: { '1.2.3': 4, '2.0.1': 0 },
    targets: { '0/1/2': 0, '0/2/1': 9 },
    types: { Write: 2, Read: 0, Response: 0 },
    directions: { Incoming: 1, Outgoing: 0 },
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  const verdichten = categoryBar('source').getByRole('button', { name: 'Verdichten' });
  expect(verdichten).toHaveAttribute('title', 'Hide entries with no telegrams');
  expect(verdichten).toHaveAttribute('aria-pressed', 'false');

  clickFlat('source');
  clickVerdichten('source');
  expect(categoryBar('source').getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.queryByText('2.0.1')).not.toBeInTheDocument();

  clickFlat('target');
  clickVerdichten('target');
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();
  expect(screen.getByText('0/2/1')).toBeInTheDocument();

  // Type has no Verdichten — zero-count type/direction leaves stay visible.
  openCategory('Type');
  expect(screen.getByText('Write')).toBeInTheDocument();
  expect(screen.getByText('Read')).toBeInTheDocument();
  expect(screen.getByText('Incoming')).toBeInTheDocument();
  expect(screen.getByText('Outgoing')).toBeInTheDocument();
});

test('Verdichten only filters leaves inside its own category', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  // Only the source has telegrams; target, type/direction and DPT are all at 0.
  const counts = {
    sources: { '1.2.3': 4 },
    targets: { '0/1/2': 0 },
    types: { Write: 0, Read: 0, Response: 0 },
    directions: { Incoming: 0, Outgoing: 0 },
    dpts: { '1.001': 0 },
  };
  const category = (name: string) => screen.queryByRole('button', { name });
  render(
    <FilterPanel options={options} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} counts={counts} projectLoaded />,
  );
  for (const name of ['Source', 'Target', 'Type', 'DPT']) expect(category(name)).toBeInTheDocument();

  clickFlat('source');
  clickVerdichten('source');
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  clickFlat('target');
  clickVerdichten('target');
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();

  clickVerdichten('dpt');
  expect(category('DPT')).toBeInTheDocument();
  expect(document.querySelector('[data-filter-category-bar="type"]')).toBeNull();

  openCategory('Type');
  expect(screen.getByText('Write')).toBeInTheDocument();

  // Source search is autonomous: no Source leaf matches; headers stay.
  fireEvent.change(categoryBar('source').getByPlaceholderText('filter...'), { target: { value: 'Incoming' } });
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  expect(category('Source')).toBeInTheDocument();
  expect(category('Type')).toBeInTheDocument();

  // Verdichten off on Target restores its zero-count leaf.
  clickVerdichten('target');
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
});

test('Verdichten hides checked zero-count leaves too and remembers the mode', () => {
  const counts = {
    sources: { '1.2.3': 0 },
    targets: { '0/1/2': 0 },
    types: {},
    directions: {},
    dpts: {},
  };
  const { unmount } = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  clickFlat('source');
  clickFlat('target');
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  clickVerdichten('source');
  clickVerdichten('target');
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();

  unmount();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );
  expect(categoryBar('target').getByRole('button', { name: 'Verdichten' })).toHaveAttribute('aria-pressed', 'true');
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();
});

test('Verdichten hides a checked leaf with badge y=0 and the branches left without a leaf', () => {
  const options: FilterOptions = {
    ...EMPTY_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Checked, no telegrams' },
      { address: '1.2.4', name: 'Also quiet' },
      { address: '2.0.1', name: 'Busy' },
    ],
    pa_line_names: { '1': 'Area 1', '1.2': 'Line 1.2', '2': 'Area 2' },
  };
  const counts = {
    sources: { '1.2.3': 0, '1.2.4': 0, '2.0.1': 7 },
    targets: {},
    types: { Write: 7, Read: 7 },
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3', '2.0.1'], types: ['Write'] }}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  clickVerdichten('source');
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.4')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(queryTreeLabel('1')).toBeNull();
  expect(treeLabel('2')).toBeInTheDocument();
  expect(screen.getByText('2.0')).toBeInTheDocument();
  // Type has no Verdichten — zero-count Read stays listed.
  openCategory('Type');
  expect(screen.getByText('Write')).toBeInTheDocument();
  expect(screen.getByText('Read')).toBeInTheDocument();
});

test('Verdichten hides empty tree branches that only had zero-count unmarked leaves', () => {
  const options: FilterOptions = {
    ...EMPTY_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Quiet' },
      { address: '1.2.4', name: 'Also quiet' },
      { address: '2.0.1', name: 'Busy' },
    ],
    pa_line_names: { '1': 'Area 1', '1.2': 'Line 1.2', '2': 'Area 2' },
  };
  const counts = {
    sources: { '1.2.3': 0, '1.2.4': 0, '2.0.1': 7 },
    targets: {},
    types: {},
    directions: {},
    dpts: {},
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      counts={counts}
      projectLoaded
    />,
  );

  clickSourceLines();
  clickVerdichten('source');
  expect(queryTreeLabel('1')).toBeNull();
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(treeLabel('2')).toBeInTheDocument();
  expect(screen.getByText('2.0')).toBeInTheDocument();
  expect(screen.getAllByText('7').length).toBeGreaterThanOrEqual(2);

  fireEvent.click(screen.getByText('2.0'));
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
});

test('compact leaf checkbox toggles selection in and out of the filter set', () => {
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={onFiltersChange} projectLoaded={true} />
  );
  clickFlat('target');

  // Unticking a selected leaf removes it from the query selection and turns Power off.
  fireEvent.click(screen.getByRole('checkbox', { name: '0/1/2' }));
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...ACTIVE,
    targets: [],
    disabledCategories: ['targets', 'types', 'dpts'],
    deltaContextEnabled: false,
  });
});

test('filter-set accordion nests categories; switching sets selects the set', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
  const b: FilterSet = { ...filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!, id: 'fs-b' };
  const onActive = vi.fn();
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a, b]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onFilterSetsChange={() => {}}
      onAddFilterSet={onAdd}
      onRemoveFilterSet={onRemove}
      projectLoaded
    />,
  );

  expect(screen.queryByRole('tablist', { name: 'Filter sets' })).not.toBeInTheDocument();
  const licht = document.querySelector('[data-filter-set="fs-default"]') as HTMLElement;
  expect(within(licht).getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'true');
  const lichtBody = licht.querySelector('[data-filter-set-body]') as HTMLElement;
  expect(lichtBody).toHaveClass('collapse');
  const search = categoryBar('source').getByPlaceholderText('filter...');
  expect(licht.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

  fireEvent.click(screen.getByRole('button', { name: 'HVAC' }));
  expect(onActive).toHaveBeenCalledWith('fs-b');
  expect(screen.getByRole('button', { name: 'HVAC' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'false');
  // Closing set stays mounted for the height animation.
  expect(lichtBody).toHaveAttribute('data-collapse-phase', 'closing');
  expect(lichtBody).toHaveAttribute('data-collapsed');
  const hvac = document.querySelector('[data-filter-set="fs-b"]') as HTMLElement;
  expect(hvac.querySelector('[data-filter-set-body]')).toHaveAttribute('data-collapse-phase', 'opening');
  expect(screen.getAllByRole('button', { name: /Remove filter set/ })).toHaveLength(1);
  expect(screen.getByRole('button', { name: 'Reset filter set Licht' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Add filter set below Licht' }));
  expect(onAdd).toHaveBeenCalledWith({ afterId: a.id });
});

test('header Reset all and Plus align with filter-set ± (Write-to-bus parity)', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
  const b = { ...filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!, id: 'fs-b' };
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  const onFilterSetsChange = vi.fn();
  const onFiltersChange = vi.fn();
  const onActive = vi.fn();
  const onFiltersEnabledChange = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={a.filters}
      onFiltersChange={onFiltersChange}
      filterSets={[a, b]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onFilterSetsChange={onFilterSetsChange}
      onAddFilterSet={onAdd}
      onRemoveFilterSet={onRemove}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={onFiltersEnabledChange}
      omitHeaderTitle
    />,
  );

  const actions = document.querySelector('[data-filter-header-actions]') as HTMLElement;
  expect(actions).toBeTruthy();
  expect(actions.style.marginLeft).toBe('auto');

  const reset = within(actions).getByRole('button', { name: 'Reset all' });
  expect(within(actions).queryByRole('button', { name: 'Add filter set' })).not.toBeInTheDocument();
  expect(reset.style.width).toBe('22px');
  expect(reset.style.height).toBe('22px');

  // Same footprint as the set-row Plus.
  const setPlus = screen.getByRole('button', { name: 'Add filter set below Licht' });
  expect(setPlus.style.width).toBe('22px');

  fireEvent.click(setPlus);
  expect(onAdd).toHaveBeenCalledWith({ afterId: a.id });
  fireEvent.click(setPlus, { ctrlKey: true });
  expect(onAdd).toHaveBeenLastCalledWith({ afterId: a.id });

  // Ctrl+Minus initializes the pinned set (keeps id/name). Alt does not remove it.
  fireEvent.click(screen.getByRole('button', { name: 'Reset filter set Licht' }), { ctrlKey: true });
  expect(onFilterSetsChange).toHaveBeenCalledWith([
    expect.objectContaining({
      id: a.id,
      name: 'Licht',
      enabled: false,
      filters: expect.objectContaining({ sources: [], targets: [] }),
    }),
    expect.objectContaining({ id: b.id }),
  ]);
  expect(onRemove).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Reset filter set Licht' }), { altKey: true });
  expect(onRemove).not.toHaveBeenCalled();

  fireEvent.click(reset, { altKey: true });
  // Alt drops every set and recreates the initial sole "Default" set.
  expect(onFilterSetsChange).toHaveBeenCalledWith([
    expect.objectContaining({
      id: 'fs-default',
      name: 'Default',
      filters: expect.objectContaining({ sources: [], targets: [], types: [], dpts: [] }),
    }),
  ]);
  expect(onFilterSetsChange.mock.calls.at(-1)![0]).toHaveLength(1);
  expect(onActive).toHaveBeenCalledWith('fs-default');
  expect(onFiltersChange).toHaveBeenCalled();
  expect(onFiltersEnabledChange).toHaveBeenCalledWith(false);
});

test('switching the selected filter set collapses categories on both sets', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
  const b: FilterSet = { ...filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!, id: 'fs-b' };
  const onActive = vi.fn();
  const props = {
    options: GA_OPTIONS,
    activeFilters: a.filters,
    onFiltersChange: () => {},
    filterSets: [a, b],
    activeFilterSetId: a.id,
    onActiveFilterSetIdChange: onActive,
    onFilterSetsChange: () => {},
    onAddFilterSet: () => {},
    onRemoveFilterSet: () => {},
    projectLoaded: true,
  };
  const view = render(<FilterPanel {...props} />);

  openCategory('Source');
  expect(screen.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-expanded', 'true');

  fireEvent.click(screen.getByRole('button', { name: 'HVAC' }));
  expect(onActive).toHaveBeenCalledWith('fs-b');
  settleClosingCategoryFolds();
  // Finish the previous set's body fold so its category headers leave the DOM.
  document.querySelectorAll('[data-filter-set-body][data-collapse-phase="closing"]').forEach(el => {
    const ev = new Event('transitionend', { bubbles: true });
    Object.assign(ev, { propertyName: 'grid-template-rows' });
    fireEvent(el, ev);
  });

  const hvac = document.querySelector('[data-filter-set="fs-b"]') as HTMLElement;
  expect(within(hvac).getByRole('button', { name: 'Source' })).toHaveAttribute('aria-expanded', 'false');
  expect(within(hvac).getByRole('button', { name: 'Target' })).toHaveAttribute('aria-expanded', 'false');
  expect(within(hvac).getByRole('button', { name: 'Type' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('[data-filter-category-body="source"]')).toBeNull();

  // Parent reflects the new selection; open a category, then select Licht via checkbox.
  view.rerender(<FilterPanel {...props} activeFilterSetId={b.id} activeFilters={b.filters} />);
  openCategory('Target');
  expect(within(hvac).getByRole('button', { name: 'Target' })).toHaveAttribute('aria-expanded', 'true');
  const licht = document.querySelector(`[data-filter-set="${a.id}"]`) as HTMLElement;
  fireEvent.click(within(licht).getByRole('checkbox', { name: /filter set Licht/i }));
  expect(onActive).toHaveBeenCalledWith(a.id);
  settleClosingCategoryFolds();
  expect(within(hvac).getByRole('button', { name: 'Target' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('[data-filter-category-body="target"]')).toBeNull();
});

test('adding a filter set opens and selects the new set', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
  const onActive = vi.fn();
  const view = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  expect(screen.getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'true');

  const added = createFilterSet({ id: 'fs-new', name: 'Set 2' });
  view.rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={added.filters}
      onFiltersChange={() => {}}
      filterSets={[a, added]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  expect(screen.getByRole('button', { name: 'Set 2' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'false');
  expect(onActive).toHaveBeenCalledWith('fs-new');
});

test('new empty filter set does not show another set’s checked source leaves', () => {
  // Reproduces: badge reads set.filters (empty) while leaf checks used to follow a
  // stale activeFilters prop still pointing at Set 1.
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.2.3'] }, 'Licht')[0]!;
  const added = createFilterSet({ id: 'fs-new', name: 'Set 2' });
  expect(added.filters.sources).toEqual([]);

  const view = render(
    <FilterPanel
      options={{
        ...GA_OPTIONS,
        sources: [
          { address: '1.2.3', name: 'A' },
          { address: '1.2.4', name: 'B' },
        ],
      }}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );

  view.rerender(
    <FilterPanel
      options={{
        ...GA_OPTIONS,
        sources: [
          { address: '1.2.3', name: 'A' },
          { address: '1.2.4', name: 'B' },
        ],
      }}
      // Stale: parent still feeds Set 1’s filters while Set 2 is open.
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a, added]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={() => {}}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );

  document.querySelectorAll('[data-filter-set-body][data-collapse-phase="closing"]').forEach(el => {
    const ev = new Event('transitionend', { bubbles: true });
    Object.assign(ev, { propertyName: 'grid-template-rows' });
    fireEvent(el, ev);
  });

  const set2 = document.querySelector(`[data-filter-set="${added.id}"]`) as HTMLElement;
  expect(set2).toBeTruthy();
  expect(within(set2).queryByText('1', { selector: '[data-category-selection-count]' })).toBeNull();

  fireEvent.click(within(set2).getByRole('button', { name: 'Source' }));
  settleClosingCategoryFolds();
  fireEvent.click(within(set2).getByRole('tab', { name: 'Devices' }));

  const sourceLeaf = within(set2).getByRole('checkbox', { name: /1\.2\.3/ });
  expect(sourceLeaf).toHaveAttribute('aria-checked', 'false');
});

test('single filter set still shows set header; minus dimmed; plus in header', () => {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  const sets = filterSetsFromFilters(DEFAULT_FILTERS, 'Licht');
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onAddFilterSet={onAdd}
      onRemoveFilterSet={onRemove}
      projectLoaded
    />,
  );
  expect(screen.getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'true');
  const minus = screen.getByRole('button', { name: 'Reset filter set Licht' });
  expect(minus).toHaveAttribute('aria-disabled', 'true');
  fireEvent.click(minus);
  expect(onRemove).not.toHaveBeenCalled();
  expect(document.querySelector('[data-filter-set-add]')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Add filter set below Licht' }));
  expect(onAdd).toHaveBeenCalledWith({ afterId: sets[0]!.id });
  expect(document.querySelector('[data-filter-category="source"]')).toBeInTheDocument();
  const delta = document.querySelector('[data-filter-category="delta"]')!;
  const setEl = document.querySelector(`[data-filter-set="${sets[0]!.id}"]`)!;
  expect(setEl.compareDocumentPosition(delta) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

test('open filter set stays content-sized (shrink-only) so later sets / delta stay attached', () => {
  const sets = filterSetsFromFilters(DEFAULT_FILTERS, 'Licht');
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId={sets[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onAddFilterSet={() => {}}
      projectLoaded
    />,
  );
  const setEl = document.querySelector(`[data-filter-set="${sets[0]!.id}"]`) as HTMLElement;

  openCategory('Source');
  // No flex-grow: next filter set / Time-Delta sit on this set's bottom edge.
  expect(setEl.style.flexGrow).toBe('0');
  expect(setEl.style.flexShrink).toBe('1');
  expect(setEl.style.minHeight).toBe('0px');

  // Collapse Source — all categories closed ⇒ plain content height again.
  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  expect(document.querySelector('[data-filter-category-fold="source"]')).toHaveAttribute('data-collapse-phase', 'closing');
  settleCategoryFold('source');
  expect(document.querySelector('[data-filter-category-body="source"]')).toBeNull();
  expect(setEl.style.flexGrow).toBe('');
  expect(setEl.style.flexShrink).toBe('0');
});

test('filter set checkbox is only checked/unchecked — operable without leaves', () => {
  const emptySole = filterSetsFromFilters(DEFAULT_FILTERS, 'Empty');
  const onChange = vi.fn();
  const view = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={emptySole}
      activeFilterSetId={emptySole[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onChange}
      onAddFilterSet={() => {}}
      projectLoaded
    />,
  );
  const emptyCheck = screen.getByRole('checkbox', { name: /Disable filter set Empty/i });
  expect(emptyCheck).toHaveAttribute('aria-checked', 'true');
  expect(emptyCheck).not.toHaveAttribute('aria-disabled');
  fireEvent.click(emptyCheck);
  expect(onChange).toHaveBeenCalledWith([
    expect.objectContaining({ id: emptySole[0]!.id, enabled: false }),
  ]);

  onChange.mockClear();
  const offEmpty = [{ ...emptySole[0]!, enabled: false }];
  view.rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={offEmpty}
      activeFilterSetId={offEmpty[0]!.id}
      onActiveFilterSetIdChange={() => {}}
      onFilterSetsChange={onChange}
      onAddFilterSet={() => {}}
      projectLoaded
    />,
  );
  const enableEmpty = screen.getByRole('checkbox', { name: /Enable filter set Empty/i });
  expect(enableEmpty).toHaveAttribute('aria-checked', 'false');
  fireEvent.click(enableEmpty);
  expect(onChange).toHaveBeenCalledWith([
    expect.objectContaining({ id: offEmpty[0]!.id, enabled: true }),
  ]);
});

test('filter-set name input renames; Power toggles set.enabled', () => {
  const a = filterSetsFromFilters({ ...DEFAULT_FILTERS, sources: ['1.1.1'] }, 'Licht')[0]!;
  const b = { ...filterSetsFromFilters({ ...DEFAULT_FILTERS, targets: ['0/1/2'] }, 'HVAC')[0]!, id: 'fs-b' };
  const onFilterSetsChange = vi.fn();
  const onActive = vi.fn();
  const view = render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={[a, b]}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onFilterSetsChange={onFilterSetsChange}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  const setEl = document.querySelector(`[data-filter-set="${a.id}"]`) as HTMLElement;
  expect(within(setEl).getByRole('button', { name: 'Licht' })).toHaveAttribute('aria-expanded', 'true');
  // Open set: accent on top, bottom and the left edge down through the categories.
  expect(setEl.style.borderTop).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderBottom).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderLeft).toBe('1px solid var(--accent-primary)');
  const setHeader = within(setEl).getByRole('button', { name: 'Licht' });
  expect(setHeader.style.background).toContain('accent-primary');
  expect(setHeader.style.borderBottom).toBe('1px solid var(--border-color)');
  // Press drops the accent frame; release starts the collapse.
  fireEvent.mouseDown(setHeader);
  expect(setHeader).toHaveAttribute('aria-expanded', 'true');
  expect(setEl.style.borderTop).toBe('1px solid transparent');
  expect(setEl.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(setEl.style.borderLeft).toBe('1px solid transparent');
  expect(setHeader.style.background).toContain('accent-primary');
  fireEvent.mouseUp(setHeader);
  expect(setHeader).toHaveAttribute('aria-expanded', 'false');
  expect(setEl.style.borderTop).toBe('1px solid transparent');
  expect(setEl.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(setEl.style.borderLeft).toBe('1px solid transparent');
  fireEvent.click(within(setEl).getByRole('button', { name: 'Licht' }));
  expect(setEl.style.borderTop).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderBottom).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderLeft).toBe('1px solid var(--accent-primary)');
  // Real clicks deliver the click in a later task, after release re-rendered.
  // That click must not undo the fold.
  fireEvent.pointerDown(setHeader, { button: 0 });
  fireEvent.pointerUp(setHeader, { button: 0 });
  expect(setHeader).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(setHeader, { detail: 1 });
  expect(setHeader).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(setHeader);
  expect(setHeader).toHaveAttribute('aria-expanded', 'true');
  const hvacEl = document.querySelector(`[data-filter-set="${b.id}"]`) as HTMLElement;
  const hvacHeader = within(hvacEl).getByRole('button', { name: 'HVAC' });
  fireEvent.mouseDown(hvacHeader);
  expect(setHeader).toHaveAttribute('aria-expanded', 'true');
  expect(hvacHeader).toHaveAttribute('aria-expanded', 'false');
  expect(setEl.style.borderLeft).toBe('1px solid transparent');
  expect(hvacEl.style.borderTop).toBe('1px solid var(--accent-primary)');
  expect(hvacEl.style.borderLeft).toBe('1px solid var(--accent-primary)');
  fireEvent.mouseUp(hvacHeader);
  expect(hvacHeader).toHaveAttribute('aria-expanded', 'true');
  expect(setHeader).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(setHeader);
  expect(setHeader).toHaveAttribute('aria-expanded', 'true');
  const nameWrap = setEl.querySelector('[data-filter-set-name]') as HTMLElement;
  expect(within(nameWrap).queryByRole('textbox')).not.toBeInTheDocument();
  const pinnedName = within(nameWrap).getByLabelText('Filter set name Licht');
  expect(pinnedName.tagName).toBe('SPAN');
  expect(pinnedName.style.border).toBe('1px solid var(--border-color)');
  expect(nameWrap.style.gridTemplateColumns).toBe('max-content');
  expect(nameWrap.style.flexGrow).toBe('0');
  expect(nameWrap.style.flexShrink).toBe('1');
  expect(nameWrap.style.minWidth).toBe('0px');
  expect(within(nameWrap).getByText('Licht', { selector: '[aria-hidden]' })).toBeInTheDocument();
  const setActions = setEl.querySelector('[data-filter-set-actions]') as HTMLElement;
  expect(setActions.style.flexShrink).toBe('0');
  expect(setActions.style.marginLeft).toBe('auto');
  // Collapse → plain bottom separator, no accent edges.
  fireEvent.click(setHeader);
  expect(setEl.style.borderTop).toBe('1px solid transparent');
  expect(setEl.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(setEl.style.borderLeft).toBe('1px solid transparent');
  fireEvent.click(within(setEl).getByRole('button', { name: 'Licht' }));
  expect(setEl.style.borderTop).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderBottom).toBe('1px solid var(--accent-primary)');
  expect(setEl.style.borderLeft).toBe('1px solid var(--accent-primary)');
  const source = document.querySelector('[data-filter-category="source"]')!;
  expect(setEl.contains(source)).toBe(true);
  const name = within(hvacEl).getByPlaceholderText('Set 1');
  expect(name).toHaveValue('HVAC');
  fireEvent.change(name, { target: { value: 'Renamed' } });
  expect(onFilterSetsChange).toHaveBeenCalledWith([
    expect.objectContaining({ id: a.id, name: 'Licht' }),
    expect.objectContaining({ id: b.id, name: 'Renamed' }),
  ]);
  const emptyName = [a, { ...b, name: '' }];
  view.rerender(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={a.filters}
      onFiltersChange={() => {}}
      filterSets={emptyName}
      activeFilterSetId={a.id}
      onActiveFilterSetIdChange={onActive}
      onFilterSetsChange={onFilterSetsChange}
      onAddFilterSet={() => {}}
      onRemoveFilterSet={() => {}}
      projectLoaded
    />,
  );
  fireEvent.blur(within(hvacEl).getByPlaceholderText('Set 1'));
  expect(onFilterSetsChange).toHaveBeenLastCalledWith([
    expect.objectContaining({ id: a.id, name: 'Licht' }),
    expect.objectContaining({ id: b.id, name: 'Set 1' }),
  ]);

  const setCheck = within(setEl).getByRole('checkbox', { name: /Disable filter set Licht|Disable filter set Set 1/ });
  fireEvent.click(setCheck, { ctrlKey: true });
  expect(onFilterSetsChange).toHaveBeenLastCalledWith([
    expect.objectContaining({ id: a.id, enabled: false }),
    expect.objectContaining({ id: b.id }),
  ]);
});

test('falls back to the first filter set when active id is missing', () => {
  const sets = filterSetsFromFilters(DEFAULT_FILTERS, 'Licht');
  const onActive = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId="missing-id"
      onActiveFilterSetIdChange={onActive}
      projectLoaded
    />,
  );
  // Sole set still shows its header; categories resolve to the first set.
  expect(screen.getByRole('button', { name: 'Licht' })).toBeInTheDocument();
  expect(document.querySelector('[data-filter-category="source"]')).toBeInTheDocument();
  expect(onActive).toHaveBeenCalledWith(sets[0]!.id);
});

test('edits the time-delta context window from the pane, after the filter categories', () => {
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  // DPT is omitted when options.dpts is empty; global Time-Delta stays below the accordion.
  const order = ['source', 'target', 'type', 'delta'] as const;
  const els = order.map(id => document.querySelector(`[data-filter-category="${id}"]`));
  for (const el of els) expect(el).toBeTruthy();
  for (let i = 0; i < els.length - 1; i++) {
    expect(els[i]!.compareDocumentPosition(els[i + 1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  }

  // Time-Delta is filter-set style: expandable; open by default.
  expect(screen.getByRole('button', { name: 'Time-Delta Context' })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.queryByText('Window enabled')).not.toBeInTheDocument();
  const emptyCats = ['sources', 'targets', 'types', 'dpts'] as const;
  const before = screen.getByLabelText('Time-Delta-Context max before (ms)');
  fireEvent.change(before, { target: { value: '500' } });
  expect(onFiltersChange).not.toHaveBeenCalled();
  fireEvent.blur(before);
  // First window value arms Time-Delta Power (independent of SP filters).
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...DEFAULT_FILTERS,
    deltaBeforeMs: 500,
    disabledCategories: [...emptyCats],
    deltaContextEnabled: true,
  });
  const after = screen.getByLabelText('Time-Delta-Context max after (ms)');
  fireEvent.change(after, { target: { value: '250' } });
  fireEvent.blur(after);
  // Parent mock does not re-render — commit still starts from DEFAULT_FILTERS.
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...DEFAULT_FILTERS,
    deltaAfterMs: 250,
    disabledCategories: [...emptyCats],
    deltaContextEnabled: true,
  });
});

test('Time-Delta Power arms when a window is first set (no SP filter required)', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    disabledCategories: ['sources', 'targets', 'types', 'dpts'] as const,
    deltaContextEnabled: false,
  };
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={filters} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  const before = screen.getByLabelText('Time-Delta-Context max before (ms)');
  fireEvent.change(before, { target: { value: '500' } });
  fireEvent.blur(before);
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    deltaBeforeMs: 500,
    deltaContextEnabled: true,
  });
});

test('Time-Delta checkbox is disabled while no window is set', () => {
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{
        ...DEFAULT_FILTERS,
        disabledCategories: ['sources', 'targets', 'types', 'dpts'],
        deltaContextEnabled: false,
      }}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );
  const box = screen.getByRole('checkbox', {
    name: 'Enable Time-Delta-Context max (set a before/after window first)',
  });
  expect(box).toHaveAttribute('aria-checked', 'false');
  expect(box).toHaveAttribute('aria-disabled', 'true');
});

test('enabling an SP filter does not auto-arm Time-Delta', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
    disabledCategories: ['sources', 'targets', 'types', 'dpts'] as const,
    deltaContextEnabled: false,
  };
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={filters} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  openCategory('Type');
  fireEvent.click(screen.getByText('Write'));
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    types: ['Write'],
    disabledCategories: ['sources', 'targets', 'dpts'],
    deltaContextEnabled: false,
  });
});

test('Time-Delta Power: switching it on clamps the Quick-Filter window, off leaves it free', () => {
  const onFiltersChange = vi.fn();
  const off = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    disabledCategories: ['sources', 'targets', 'dpts'] as const,
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
    qfDeltaBeforeMs: 2000,
    qfDeltaAfterMs: 1000,
    deltaContextEnabled: false,
  };
  const { rerender } = render(
    <FilterPanel options={GA_OPTIONS} activeFilters={off} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Enable Time-Delta-Context max' }));
  const on = { ...off, deltaContextEnabled: true, qfDeltaBeforeMs: 500, qfDeltaAfterMs: 250 };
  expect(onFiltersChange).toHaveBeenLastCalledWith(on);

  rerender(
    <FilterPanel options={GA_OPTIONS} activeFilters={on} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Disable Time-Delta-Context max (keeps values)' }));
  expect(onFiltersChange).toHaveBeenLastCalledWith({ ...on, deltaContextEnabled: false });
});

test('Time-Delta Power stays on with a window even when the SP filter leaves no telegrams', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3'],
    disabledCategories: ['targets', 'types', 'dpts'] as const,
    deltaBeforeMs: 500,
    deltaContextEnabled: true,
  };
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={filters}
      onFiltersChange={onFiltersChange}
      counts={{ sources: { '2.0.1': 9 }, targets: {}, types: {}, directions: {}, dpts: {} }}
      projectLoaded
    />,
  );
  fireEvent.click(screen.getByRole('checkbox', { name: 'Disable Time-Delta-Context max (keeps values)' }));
  expect(onFiltersChange).toHaveBeenLastCalledWith({ ...filters, deltaContextEnabled: false });
});

test('shrinking the sidepanel max clamps the Quick-Filter window only while SP filters', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    types: ['Write'],
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
    qfDeltaBeforeMs: 400,
    qfDeltaAfterMs: 200,
    deltaContextEnabled: true,
  };
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={filters} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  const before = screen.getByLabelText('Time-Delta-Context max before (ms)');
  fireEvent.change(before, { target: { value: '100' } });
  fireEvent.blur(before);
  const emptyCats = ['sources', 'targets', 'dpts'] as const;
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    deltaBeforeMs: 100,
    qfDeltaBeforeMs: 100,
    disabledCategories: [...emptyCats],
  });
  // Panel still holds the initial props (parent mock does not re-render).
  const after = screen.getByLabelText('Time-Delta-Context max after (ms)');
  fireEvent.change(after, { target: { value: '50' } });
  fireEvent.blur(after);
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    deltaAfterMs: 50,
    qfDeltaAfterMs: 50,
    disabledCategories: [...emptyCats],
  });
});

test('shrinking the sidepanel max leaves QF window alone when SP does not filter', () => {
  const onFiltersChange = vi.fn();
  const filters = {
    ...DEFAULT_FILTERS,
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
    qfDeltaBeforeMs: 400,
    qfDeltaAfterMs: 200,
    deltaContextEnabled: true,
  };
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={filters} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  const emptyCats = ['sources', 'targets', 'types', 'dpts'] as const;
  const before = screen.getByLabelText('Time-Delta-Context max before (ms)');
  fireEvent.change(before, { target: { value: '100' } });
  fireEvent.blur(before);
  // No SP filter ⇒ spCapsQfDelta is false ⇒ QF values stay free; Power stays on (window set).
  expect(onFiltersChange).toHaveBeenLastCalledWith({
    ...filters,
    deltaBeforeMs: 100,
    qfDeltaBeforeMs: 400,
    disabledCategories: [...emptyCats],
    deltaContextEnabled: true,
  });
});

test('Time-Delta keeps an enable checkbox; clearing last SP selection syncs disabledCategories', () => {
  const onFiltersChange = vi.fn();
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  const filters = {
    ...ACTIVE,
    types: ['Write'],
    dpts: ['1.001'],
    deltaBeforeMs: 100,
    deltaContextEnabled: true,
  };
  render(
    <FilterPanel options={options} activeFilters={filters} onFiltersChange={onFiltersChange} projectLoaded />,
  );

  fireEvent.click(screen.getByRole('checkbox', { name: 'Disable Time-Delta-Context max (keeps values)' }));
  expect(onFiltersChange).toHaveBeenLastCalledWith({ ...filters, deltaContextEnabled: false });

  fireEvent.click(screen.getByRole('button', { name: 'Source' }), { ctrlKey: true });
  expect(onFiltersChange).toHaveBeenLastCalledWith(expect.objectContaining({
    sources: [],
    disabledCategories: expect.arrayContaining(['sources']),
  }));
});

test('clearing the last selection via compact list syncs disabledCategories', () => {
  const onFiltersChange = vi.fn();
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={onFiltersChange}
      projectLoaded
    />,
  );
  clickFlat('source');
  fireEvent.click(screen.getByRole('checkbox', { name: '1.2.3' }));
  expect(onFiltersChange).toHaveBeenLastCalledWith(expect.objectContaining({
    sources: [],
    disabledCategories: expect.arrayContaining(['sources']),
  }));
});

test('Time-Delta stays editable but section is dimmed when SP is not filtering', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  const armed = {
    ...ACTIVE,
    deltaBeforeMs: 500,
    deltaAfterMs: 250,
    disabledCategories: ['sources', 'targets', 'types', 'dpts'],
    deltaContextEnabled: false,
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={armed}
      onFiltersChange={() => {}}
      projectLoaded
      filtersEnabled={false}
      onFiltersEnabledChange={() => {}}
      contextPossible={false}
    />,
  );
  expect(screen.queryByRole('button', { name: /Source filters/ })).not.toBeInTheDocument();
  // Window is set → checkbox operable; whole section dimmed while SP does not filter.
  const deltaCheck = screen.getByRole('checkbox', {
    name: 'Enable Time-Delta-Context max (inactive: SP is not filtering)',
  });
  expect(deltaCheck).toHaveAttribute('aria-checked', 'false');
  expect(deltaCheck).not.toHaveAttribute('aria-disabled');
  const deltaSection = document.querySelector('[data-filter-category="delta"]') as HTMLElement;
  expect(deltaSection).toHaveAttribute('data-appearance-dimmed');
  expect(deltaSection.style.opacity).toBe('0.55');
});

test('Time-Delta undimmed only while master on and an applied set filters', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  const withWindow = {
    ...ACTIVE,
    deltaBeforeMs: 500,
    deltaAfterMs: 0,
    deltaContextEnabled: true,
  };
  const sets: FilterSet[] = [{
    id: 's1',
    name: 'A',
    enabled: false,
    filters: { ...ACTIVE, sources: ['1.1.1'] },
  }];
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={withWindow}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId="s1"
      onFilterSetsChange={() => {}}
      projectLoaded
      filtersEnabled={false}
      onFiltersEnabledChange={() => {}}
    />,
  );
  const delta = () => document.querySelector('[data-filter-category="delta"]') as HTMLElement;
  expect(delta()).toHaveAttribute('data-appearance-dimmed');

  // Master on alone is not enough — set still disabled → still dimmed.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={withWindow}
      onFiltersChange={() => {}}
      filterSets={sets}
      activeFilterSetId="s1"
      onFilterSetsChange={() => {}}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={() => {}}
    />,
  );
  expect(delta()).toHaveAttribute('data-appearance-dimmed');

  // Set enabled with a selection → undimmed.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...withWindow, sources: ['1.1.1'] }}
      onFiltersChange={() => {}}
      filterSets={[{ ...sets[0]!, enabled: true, filters: { ...ACTIVE, sources: ['1.1.1'] } }]}
      activeFilterSetId="s1"
      onFilterSetsChange={() => {}}
      projectLoaded
      filtersEnabled
      onFiltersEnabledChange={() => {}}
    />,
  );
  expect(delta()).not.toHaveAttribute('data-appearance-dimmed');
  expect(delta().style.opacity).toBe('1');
});

test('remembers per-category Flat view, option search, and which trees are open', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  const { unmount } = render(
    <FilterPanel options={options} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'DPT' }));
  fireEvent.click(screen.getByText('DPT 1'));
  expect(screen.getByText('Switch')).toBeInTheDocument();
  fireEvent.change(categoryBar('target').getByPlaceholderText('filter...'), { target: { value: 'licht' } });
  clickFlat('source');
  clickFlat('target');

  unmount();
  render(
    <FilterPanel options={options} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );

  openCategory('Source');
  expect(categorySection('source').getByRole('tab', { name: 'Devices' })).toHaveAttribute('aria-selected', 'true');
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();

  openCategory('Target');
  expect(categorySection('target').getByRole('tab', { name: 'Groups' })).toHaveAttribute('aria-selected', 'true');
  const search = categoryBar('target').getByPlaceholderText('filter...');
  expect(search).toHaveValue('licht');
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  expect(screen.getByText('Licht Küche')).toBeInTheDocument();

  // Leaving Source for Target collapses Source trees; Lines reopens folded.
  clickSourceLines();
  fireEvent.click(treeLabel('1'));
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  fireEvent.change(categoryBar('target').getByPlaceholderText('filter...'), { target: { value: '' } });
  expect(categoryBar('target').getByPlaceholderText('filter...')).toHaveValue('');

  openCategory('DPT');
  if (!screen.queryByText('Switch')) {
    fireEvent.click(screen.getByText('DPT 1'));
  }
  expect(screen.getByText('Switch')).toBeInTheDocument();
});

test('Flat view shows leafs without tree mid-nodes; search is per category', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.0.1', name: 'Other' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '0/2/1', name: 'Heizung', main: 9, sub: 1 },
    ],
  };
  render(
    <FilterPanel
      options={options}
      activeFilters={{ ...ACTIVE, sources: ['2.0.1'], targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      projectLoaded
    />,
  );

  clickFlat('source');
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
  expect(flatLeafOrder('source')).toEqual(['1.2.3', '2.0.1']);
  expect(document.querySelectorAll('[data-pin-divider="true"]')).toHaveLength(0);

  clickFlat('target');
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  expect(flatLeafOrder('target')).toEqual(['0/1/2', '0/2/1']);
  expect(document.querySelectorAll('[data-pin-divider="true"]')).toHaveLength(0);

  // Target search only — non-matching Target leaf drops; Source chrome is closed.
  fireEvent.change(categoryBar('target').getByPlaceholderText('filter...'), { target: { value: 'licht' } });
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  expect(screen.queryByText('0/2/1')).not.toBeInTheDocument();
  openCategory('Source');
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
});

test('plain collapse of a parent keeps nested open-state for reopen', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  fireEvent.click(treeLabel('1'));
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();

  // Reopen: mid-node was left open — leaf is visible again without another click.
  fireEvent.click(treeLabel('1'));
  expect(screen.getByText('1.2')).toBeInTheDocument();
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
});

test('ctrl-click toggles only the clicked branch', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.1.1', name: 'A' },
      { address: '1.2.3', name: 'B' },
      { address: '2.0.1', name: 'C' },
    ],
    pa_line_names: { '1': 'Area 1', '1.1': 'Line 1', '1.2': 'Line 2', '2': 'Area 2', '2.0': 'Line 0' },
  };
  render(
    <FilterPanel options={options} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  // Mid-level lines start collapsed.
  expect(screen.queryByText('1.1.1')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();

  // Ctrl-click one line → only that line opens.
  fireEvent.click(screen.getByText('1.1', { exact: true }), { ctrlKey: true });
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  expect(screen.queryByText('2.0.1')).not.toBeInTheDocument();

  fireEvent.click(screen.getByText('1.1', { exact: true }), { ctrlKey: true });
  expect(screen.queryByText('1.1.1')).not.toBeInTheDocument();
});

test('alt-click expands a branch and every nested sub-branch', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.1.1', name: 'A' },
      { address: '1.2.3', name: 'B' },
      { address: '2.0.1', name: 'C' },
    ],
    pa_line_names: { '1': 'Area 1', '1.1': 'Line 1', '1.2': 'Line 2', '2': 'Area 2', '2.0': 'Line 0' },
  };
  render(
    <FilterPanel options={options} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  // Sibling line open, so its leaf state can survive the exclusive close.
  fireEvent.click(screen.getByText('2.0', { exact: true }), { ctrlKey: true });
  expect(screen.getByText('2.0.1')).toBeInTheDocument();

  // Collapse the area first (starts open) so Alt can expand deep.
  fireEvent.click(screen.getByText('1', { exact: true }));
  expect(screen.queryByText('1.1')).not.toBeInTheDocument();
  expect(screen.getByText('2.0.1')).toBeInTheDocument();

  // Alt-click area → area + every line under it open. Sibling area closes.
  fireEvent.click(screen.getByText('1', { exact: true }), { altKey: true });
  expect(screen.getByText('1.1', { exact: true })).toBeInTheDocument();
  expect(screen.getByText('1.2', { exact: true })).toBeInTheDocument();
  expect(screen.getByText('1.1.1')).toBeInTheDocument();
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
  expect(screen.queryByText('2.0', { exact: true })).not.toBeInTheDocument();

  // Sibling line stayed open under the closed area.
  fireEvent.click(screen.getByText('2', { exact: true }));
  expect(screen.getByText('2.0.1')).toBeInTheDocument();
  expect(screen.queryByText('1.1')).not.toBeInTheDocument();

  // Plain open keeps the deep state from Alt.
  fireEvent.click(screen.getByText('1', { exact: true }));
  expect(screen.getByText('1.1.1')).toBeInTheDocument();

  // Alt-close folds every nested sub-branch; plain reopen stays folded.
  fireEvent.click(screen.getByText('1', { exact: true }), { altKey: true });
  fireEvent.click(screen.getByText('1', { exact: true }));
  expect(screen.getByText('1.1', { exact: true })).toBeInTheDocument();
  expect(screen.queryByText('1.1.1')).not.toBeInTheDocument();
});

test('collapsing a category section collapses every tree level on reopen', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={ACTIVE} onFiltersChange={() => {}} projectLoaded />,
  );

  clickSourceLines();
  fireEvent.click(screen.getByText('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  settleCategoryFold('source');
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole('button', { name: 'Source' }));
  clickSourceLines();
  expect(screen.queryByText('1.2')).not.toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
  expect(treeLabel('1')).toBeInTheDocument();

  fireEvent.click(treeLabel('1'));
  expect(screen.getByText('1.2')).toBeInTheDocument();
  expect(screen.queryByText('1.2.3')).not.toBeInTheDocument();
});

test('accordion: open category highlights header, leading chevron, body scrolls', () => {
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );

  const sourceBtn = screen.getByRole('button', { name: 'Source' });
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  expect(sourceBtn.style.background).toBe('var(--bg-tag)');
  // Open category: gray inset frame. Layout borders stay the closed size.
  const source = document.querySelector('[data-filter-category="source"]') as HTMLElement;
  expect(source.style.position).toBe('relative');
  expect(source.style.borderTop).toBe('');
  expect(source.style.borderRight).toBe('');
  expect(source.style.borderBottom).toBe('1px solid var(--border-color)');
  const sourceFrame = source.querySelector('[data-filter-category-frame]') as HTMLElement;
  expect(sourceFrame.style.position).toBe('absolute');
  expect(sourceFrame.style.pointerEvents).toBe('none');
  expect(sourceFrame.style.top).toBe('0px');
  expect(sourceFrame.style.right).toBe('0px');
  expect(sourceFrame.style.bottom).toBe('-1px');
  expect(sourceFrame.style.left).toBe('0px');
  expect(sourceFrame.style.borderTop).toBe('2px solid var(--border-hover)');
  expect(sourceFrame.style.borderRight).toBe('2px solid var(--border-hover)');
  expect(sourceFrame.style.borderBottom).toBe('2px solid var(--border-hover)');
  expect(sourceFrame.style.borderLeft).toBe('');
  const closedTarget = document.querySelector('[data-filter-category="target"]') as HTMLElement;
  expect(closedTarget.style.borderTop).toBe('');
  expect(closedTarget.style.borderRight).toBe('');
  expect(closedTarget.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(closedTarget.querySelector('[data-filter-category-frame]')).toBeNull();
  const deltaSection = document.querySelector('[data-filter-category="delta"]') as HTMLElement;
  expect(deltaSection.style.borderTop).toBe('1px solid var(--border-color)');
  expect(deltaSection.style.borderRight).toBe('');
  expect(deltaSection.style.borderBottom).not.toContain('border-hover');

  // Chevron leftmost (filter-set column); count slot immediately after the title column.
  const titleEl = sourceBtn.querySelector('[data-category-title]') as HTMLElement | null;
  const countSlot = sourceBtn.querySelector('[data-category-selection-count-slot]') as HTMLElement | null;
  const chevronSlot = sourceBtn.querySelector('[data-category-chevron]') as HTMLElement | null;
  const chevron = chevronSlot?.querySelector('svg');
  expect(titleEl).toBeTruthy();
  expect(countSlot).toBeTruthy();
  expect(chevron).toBeTruthy();
  expect(chevron?.getAttribute('class') ?? '').toContain('lucide-chevron-down');
  expect(sourceBtn.firstElementChild).toBe(chevronSlot);
  expect(titleEl!.nextElementSibling).toBe(countSlot);
  expect(chevronSlot!.style.width).toBe('18px');
  // Title / row background toggles the same way as the chevron.
  fireEvent.click(titleEl!);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(sourceBtn);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');

  const chrome = document.querySelector('[data-filter-category-chrome="source"]') as HTMLElement | null;
  const body = document.querySelector('[data-filter-category-body="source"]') as HTMLElement | null;
  expect(chrome).toBeTruthy();
  expect(body).toBeTruthy();
  // View tabs → search row live in fixed chrome; only the list body scrolls.
  expect(chrome!.compareDocumentPosition(body!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  const devicesTab = within(chrome!).getByRole('tab', { name: 'Devices' });
  const search = within(chrome!).getByPlaceholderText('filter...');
  expect(devicesTab.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(within(body!).queryByPlaceholderText('filter...')).toBeNull();
  // Floating overlay scrollport — native bar never reserves layout gutter.
  expect(body!.querySelector('.overlay-scroll-port')).toBeTruthy();
  // Content-sized (no flex-grow): unfold max = content height; shrink when taller than pane.
  expect(body!.style.flexGrow).toBe('0');
  expect(body!.style.flexShrink).toBe('1');
  expect(body!.style.minHeight).toBe('0px');

  // Time-Delta is independently collapsible; header columns match filter-set
  // (chevron → checkbox → title — no SP count/indent slot).
  const deltaBtn = screen.getByRole('button', { name: 'Time-Delta Context' });
  expect(deltaBtn).toHaveAttribute('aria-expanded', 'true');
  const deltaChevron = deltaBtn.querySelector('[data-category-chevron]') as HTMLElement;
  const deltaCheck = within(deltaBtn).getByRole('checkbox');
  expect(deltaBtn.firstElementChild).toBe(deltaChevron);
  expect(deltaChevron.nextElementSibling).toBe(deltaCheck.parentElement);
  expect(deltaBtn.querySelector('[data-category-selection-count-slot]')).toBeNull();
  // Same expand-chevron column width as filter-set headers (FILTER_SET_CHEVRON_COL_PX).
  expect(deltaChevron.style.width).toBe('18px');
  const deltaBody = document.querySelector('[data-filter-category-body="delta"]') as HTMLElement;
  expect(deltaBody.style.overflowY).toBe('');
  expect(document.querySelector('[data-filter-category-fold="delta"]')).toHaveClass('collapse');
  fireEvent.click(deltaBtn);
  expect(deltaBtn).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('[data-filter-category-fold="delta"]')).toHaveAttribute('data-collapse-phase', 'closing');
  settleCategoryFold('delta');
  expect(document.querySelector('[data-filter-category-body="delta"]')).toBeNull();
  fireEvent.click(deltaBtn);
  expect(deltaBtn).toHaveAttribute('aria-expanded', 'true');

  fireEvent.mouseDown(sourceBtn);
  // Frame leaves on press; the fold waits for release.
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  expect(source.querySelector('[data-filter-category-frame]')).toBeNull();
  expect(document.querySelector('[data-filter-category-fold="source"]')).not.toHaveAttribute('data-collapse-phase', 'closing');
  fireEvent.mouseUp(sourceBtn);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'false');
  expect(sourceBtn.style.background).not.toBe('var(--bg-tag)');
  expect(source.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(source.querySelector('[data-filter-category-frame]')).toBeNull();
  expect(document.querySelector('[data-filter-category-fold="source"]')).toHaveAttribute('data-collapsed');
  settleCategoryFold('source');
  expect(source.style.borderTop).toBe('');
  expect(source.style.borderRight).toBe('');
  expect(source.style.borderBottom).toBe('1px solid var(--border-color)');
  expect(document.querySelector('[data-filter-category-body="source"]')).toBeNull();
  expect(document.querySelector('[data-filter-category-chrome="source"]')).toBeNull();
  const closedChevron = sourceBtn.querySelector('[data-category-chevron] svg');
  expect(closedChevron?.getAttribute('class') ?? '').toContain('lucide-chevron-right');

  // Other category headers remain visible while Source is collapsed.
  expect(screen.getByRole('button', { name: 'Target' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Type' })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Time-Delta Context' })).toBeInTheDocument();

  fireEvent.pointerDown(sourceBtn, { button: 0 });
  fireEvent.pointerUp(sourceBtn, { button: 0 });
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(sourceBtn, { detail: 1 });
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  fireEvent.click(sourceBtn);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(sourceBtn);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  expect(document.querySelector('[data-filter-category-body="source"]')).toBeTruthy();

  // Exclusive: mousedown moves the frame, mouseup starts both folds.
  const targetBtn = screen.getByRole('button', { name: 'Target' });
  fireEvent.mouseDown(targetBtn);
  expect(sourceBtn).toHaveAttribute('aria-expanded', 'true');
  expect(targetBtn).toHaveAttribute('aria-expanded', 'false');
  expect(source.querySelector('[data-filter-category-frame]')).toBeNull();
  expect(document.querySelector('[data-filter-category="target"] [data-filter-category-frame]')).toBeTruthy();
  expect(document.querySelector('[data-filter-category-fold="source"]')).not.toHaveAttribute('data-collapse-phase', 'closing');
  fireEvent.mouseUp(targetBtn);
  expect(screen.getByRole('button', { name: 'Source' })).toHaveAttribute('aria-expanded', 'false');
  expect(document.querySelector('[data-filter-category-fold="source"]')).toHaveAttribute('data-collapse-phase', 'closing');
  expect(document.querySelector('[data-filter-category-fold="target"]')).toHaveAttribute('data-collapse-phase', 'opening');
  settleCategoryFold('source');
  expect(document.querySelector('[data-filter-category-body="source"]')).toBeNull();
  expect(document.querySelector('[data-filter-category-body="target"]')).toBeTruthy();
});

test('collapsing Target and DPT categories also collapses nested branches', () => {
  const options: FilterOptions = {
    ...GA_OPTIONS,
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '0/1/3', name: 'Licht Flur', main: 1, sub: 1 },
    ],
    ga_group_names: { '0': 'Zentral', '0/1': 'Licht' },
    dpts: [{ main: 1, sub: 1, label: 'Switch' }],
  };
  const active = { ...ACTIVE, dpts: ['1.001'] };
  render(
    <FilterPanel options={options} activeFilters={active} onFiltersChange={() => {}} projectLoaded />,
  );

  clickTargetHierarchy();
  fireEvent.click(screen.getByText('0/1', { exact: true }));
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Target' }));
  settleCategoryFold('target');
  fireEvent.click(screen.getByRole('button', { name: 'Target' }));
  clickTargetHierarchy();
  expect(screen.queryByText('0/1', { exact: true })).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('0', { exact: true }));
  expect(screen.getByText('0/1', { exact: true })).toBeInTheDocument();
  expect(screen.queryByText('0/1/2')).not.toBeInTheDocument();

  openCategory('DPT');
  expect(screen.getByText('DPT 1')).toBeInTheDocument();
  // Selected subtype stays listed; expand if the main node starts collapsed.
  if (!screen.queryByText('Switch')) {
    fireEvent.click(screen.getByText('DPT 1'));
  }
  expect(screen.getByText('Switch')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'DPT' }));
  settleCategoryFold('dpt');
  fireEvent.click(screen.getByRole('button', { name: 'DPT' }));
  expect(screen.getByText('DPT 1')).toBeInTheDocument();
  expect(screen.queryByText('Switch')).not.toBeInTheDocument();
});

// ── Dual trees: Source Lines/Locations + Target Groups/Functions/Devices ─────

const DUAL_BUILDING = {
  status: 'ok',
  unassigned_devices: [],
  tree: [
    {
      kind: 'space',
      type: 'Building',
      name: 'Haus',
      spaces: [],
      devices: [
        {
          address: '1.2.3',
          name: 'Taster EG',
          manufacturer: '',
          hardware: '',
          channels: [],
          kos: [
            {
              number: 1,
              name: 'Schalten',
              text: '',
              function_text: '',
              dpts: [],
              group_addresses: [{ address: '0/1/2', name: 'Schalten' }],
            },
          ],
        },
      ],
      functions: [
        {
          id: 'Func-1',
          name: 'Küche Licht',
          type: 'FT-1',
          type_name: 'Licht schalten',
          group_addresses: [{ address: '0/1/2', name: 'Schalten' }],
        },
      ],
    },
  ],
  trades: [
    {
      kind: 'trade',
      id: 'T-1',
      name: 'Lighting',
      number: '1',
      devices: ['1.2.3'],
      trades: [],
    },
  ],
};

test('shows Source Devices/Lines/… and Target Groups/Hierarchy/… switchers with a project', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );

  openCategory('Source');
  const source = categorySection('source');
  expect(await source.findByRole('tab', { name: 'Devices' })).toHaveAttribute('aria-selected', 'true');
  expect(source.getByRole('tab', { name: 'Lines' })).toBeInTheDocument();
  expect(source.getByRole('tab', { name: 'Locations' })).toBeInTheDocument();
  expect(source.getByRole('tab', { name: 'Trades' })).toBeInTheDocument();
  expect(source.getByRole('tab', { name: 'Association' })).toBeInTheDocument();

  openCategory('Target');
  const target = categorySection('target');
  expect(target.getByRole('tab', { name: 'Groups' })).toHaveAttribute('aria-selected', 'true');
  expect(target.getByRole('tab', { name: 'Hierarchy' })).toBeInTheDocument();
  expect(target.getByRole('tab', { name: 'Functions' })).toBeInTheDocument();
  expect(target.getByRole('tab', { name: 'Association' })).toBeInTheDocument();
  // Target Devices removed — covered by Association (Destination of).
  expect(target.queryByRole('tab', { name: 'Devices' })).not.toBeInTheDocument();
});

test('Source Association Groups: set-target GA with buffer device leaf toggles sources', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onChange = vi.fn();
  const telegrams = [
    {
      source_address: '1.2.3',
      target_address: '0/1/2',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['0/1/2'] }}
      onFiltersChange={onChange}
      telegrams={telegrams}
      projectLoaded
    />,
  );

  openCategory('Source');
  fireEvent.click(await categorySection('source').findByRole('tab', { name: 'Association' }));
  expect(categorySection('source').getByRole('tab', { name: 'Groups' })).toBeInTheDocument();
  expect(categorySection('source').getByRole('tab', { name: 'Hierarchy' })).toBeInTheDocument();
  expect(categorySection('source').getByRole('tab', { name: 'Functions' })).toBeInTheDocument();
  // Set target GA → device leaf from buffer telegram.
  expect(await categorySection('source').findByText('0/1/2')).toBeInTheDocument();
  expect(await categorySection('source').findByText('1.2.3')).toBeInTheDocument();
  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.2.3' }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ sources: ['1.2.3'] }));
});

test('Source Association Groups render GA branches with the shared target stack and send icon', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const telegrams = [
    {
      source_address: '1.2.3',
      target_address: '0/1/2',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
      writeEnabled
    />,
  );

  openCategory('Source');
  fireEvent.click(await categorySection('source').findByRole('tab', { name: 'Association' }));
  const gaBranch = (await categorySection('source').findByText('0/1/2')).closest('[data-filter-branch]') as HTMLElement;
  expect(gaBranch).toHaveAttribute('data-assoc-address', '0/1/2');
  expect(within(gaBranch).getByText('0/1/2')).toHaveClass('tt-addr', 'tt-addr-target');
  expect(within(gaBranch).getByText('Licht Küche')).toHaveClass('tt-subtitle', 'tt-subtitle-target-name');
  expect(within(gaBranch).getByTitle('Send to this GA')).toBeInTheDocument();
  const paLeaf = categorySection('source').getByText('1.2.3').closest('[data-filter-leaf]') as HTMLElement;
  expect(within(paLeaf).getByText('1.2.3')).toHaveClass('tt-addr', 'tt-addr-source');
  expect(within(paLeaf).queryByTitle('Send to this GA')).not.toBeInTheDocument();
  // Filter addresses stay fully visible — no ellipsis shrink.
  for (const el of [within(gaBranch).getByText('0/1/2'), within(paLeaf).getByText('1.2.3')]) {
    expect(el.style.textOverflow).not.toBe('ellipsis');
    expect(el.style.overflow).not.toBe('hidden');
  }
});

test('Source Association GAs = set targets ∪ buffer GAs of selected set sources', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.2.2', name: 'Other PA' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '9/9/9', name: 'From source', main: 1, sub: 1 },
      { address: '8/8/8', name: 'Other source GA', main: 1, sub: 1 },
    ],
  };
  const telegrams = [
    {
      source_address: '1.2.3',
      target_address: '9/9/9',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
    {
      source_address: '2.2.2',
      target_address: '8/8/8',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  // Neither set targets nor set sources → empty (not project / not full buffer).
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  openCategory('Source');
  fireEvent.click(await categorySection('source').findByRole('tab', { name: 'Association' }));
  expect(categorySection('source').getByText('No GA–device associations')).toBeInTheDocument();

  // Set target alone.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('source').findByText('0/1/2')).toBeInTheDocument();
  expect(categorySection('source').queryByText('9/9/9')).not.toBeInTheDocument();

  // Selected set source → only GAs from that source’s buffer telegrams.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('source').findByText('9/9/9')).toBeInTheDocument();
  expect(categorySection('source').queryByText('8/8/8')).not.toBeInTheDocument();
  expect(categorySection('source').queryByText('0/1/2')).not.toBeInTheDocument();

  // Union: set target + buffer GAs of selected source.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['0/1/2'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('source').findByText('0/1/2')).toBeInTheDocument();
  expect(categorySection('source').getByText('9/9/9')).toBeInTheDocument();
  expect(categorySection('source').queryByText('8/8/8')).not.toBeInTheDocument();
});

test('Target Association Devices: set-source device with GA leaf toggles targets', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onChange = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={onChange}
      projectLoaded
    />,
  );

  openCategory('Target');
  fireEvent.click(await categorySection('target').findByRole('tab', { name: 'Association' }));
  expect(categorySection('target').getByRole('tab', { name: 'Devices' })).toBeInTheDocument();
  expect(categorySection('target').getByRole('tab', { name: 'Lines' })).toBeInTheDocument();
  expect(categorySection('target').getByRole('tab', { name: 'Locations' })).toBeInTheDocument();
  expect(await categorySection('target').findByText('1.2.3')).toBeInTheDocument();
  expect(await categorySection('target').findByText('0/1/2')).toBeInTheDocument();
  fireEvent.click(categorySection('target').getByRole('checkbox', { name: '0/1/2' }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ targets: ['0/1/2'] }));
});

test('Target Association devices = set sources ∪ buffer devices of selected set targets', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const options: FilterOptions = {
    ...GA_OPTIONS,
    sources: [
      { address: '1.2.3', name: 'Taster EG' },
      { address: '2.2.2', name: 'Other PA' },
      { address: '9.9.9', name: 'Buffer PA' },
    ],
    targets: [
      { address: '0/1/2', name: 'Licht Küche', main: 1, sub: 1 },
      { address: '5/5/5', name: 'Buffer GA', main: 1, sub: 1 },
      { address: '8/8/8', name: 'Only on bus', main: 1, sub: 1 },
    ],
  };
  const telegrams = [
    {
      source_address: '1.2.3',
      target_address: '5/5/5',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
    {
      source_address: '9.9.9',
      target_address: '8/8/8',
      simplified_type: 'Write',
      direction: 'Incoming',
      dpt_main: 1,
      dpt_sub: 1,
    },
  ];
  // Neither set sources nor set targets → empty.
  const { rerender } = render(
    <FilterPanel
      options={options}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  openCategory('Target');
  fireEvent.click(await categorySection('target').findByRole('tab', { name: 'Association' }));
  expect(categorySection('target').getByText('No device–GA associations')).toBeInTheDocument();

  // Set source alone → device with KO (+ buffer) GAs.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('target').findByText('1.2.3')).toBeInTheDocument();
  expect(categorySection('target').getByText('0/1/2')).toBeInTheDocument();
  expect(categorySection('target').getByText('5/5/5')).toBeInTheDocument();
  expect(categorySection('target').queryByText('9.9.9')).not.toBeInTheDocument();

  // Selected set target → only devices from buffer telegrams to that GA.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, targets: ['8/8/8'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('target').findByText('9.9.9')).toBeInTheDocument();
  expect(categorySection('target').getByText('8/8/8')).toBeInTheDocument();
  expect(categorySection('target').queryByText('1.2.3')).not.toBeInTheDocument();

  // Union: set source + buffer devices of selected target.
  rerender(
    <FilterPanel
      options={options}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'], targets: ['8/8/8'] }}
      onFiltersChange={() => {}}
      telegrams={telegrams}
      projectLoaded
    />,
  );
  expect(await categorySection('target').findByText('1.2.3')).toBeInTheDocument();
  expect(categorySection('target').getByText('9.9.9')).toBeInTheDocument();
});

test('Source Trades view nests trades and toggles device PAs (#420)', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onFiltersChange = vi.fn();
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={onFiltersChange} projectLoaded />,
  );

  openCategory('Source');
  fireEvent.click(await categorySection('source').findByRole('tab', { name: 'Trades' }));
  expect(await categorySection('source').findByText('Lighting')).toBeInTheDocument();
  expect(categorySection('source').getByText('1.2.3')).toBeInTheDocument();
  fireEvent.click(categorySection('source').getByRole('checkbox', { name: '1.2.3' }));
  expect(onFiltersChange).toHaveBeenCalledWith({
    ...DEFAULT_FILTERS,
    sources: ['1.2.3'],
    disabledCategories: ['targets', 'types', 'dpts'],
    deltaContextEnabled: false,
  });
});

test('Source Trades shows empty placeholder when the project has no trades', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': { ...DUAL_BUILDING, trades: [] } }));
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );

  openCategory('Source');
  fireEvent.click(await categorySection('source').findByRole('tab', { name: 'Trades' }));
  expect(await categorySection('source').findByText('No trades in project')).toBeInTheDocument();
});

test('Target Association Trades shows GA leaves under trade devices (#420)', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onChange = vi.fn();
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={{ ...DEFAULT_FILTERS, sources: ['1.2.3'] }}
      onFiltersChange={onChange}
      projectLoaded
    />,
  );

  openCategory('Target');
  fireEvent.click(await categorySection('target').findByRole('tab', { name: 'Association' }));
  fireEvent.click(categorySection('target').getByRole('tab', { name: 'Trades' }));
  expect(await categorySection('target').findByText('Lighting')).toBeInTheDocument();
  // Trade root is open; the device association branch starts collapsed.
  fireEvent.click(await categorySection('target').findByText('1.2.3'));
  expect(await categorySection('target').findByText('0/1/2')).toBeInTheDocument();
  fireEvent.click(categorySection('target').getByRole('checkbox', { name: '0/1/2' }));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ targets: ['0/1/2'] }));
});

test('Source Devices and Target Groups are the default leftmost views', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={() => {}} projectLoaded />,
  );
  openCategory('Source');
  await categorySection('source').findByRole('tab', { name: 'Devices' });

  expect(categorySection('source').getByRole('tab', { name: 'Devices' })).toHaveAttribute('aria-selected', 'true');
  expect(categorySection('source').getByRole('tab', { name: 'Lines' })).toBeInTheDocument();
  openCategory('Target');
  expect(categorySection('target').getByRole('tab', { name: 'Groups' })).toHaveAttribute('aria-selected', 'true');
  expect(categorySection('target').getByRole('tab', { name: 'Hierarchy' })).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Show compact flat list' })).not.toBeInTheDocument();
});

test('Locations selection stays selected when switching back to Lines', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onFiltersChange = vi.fn();
  const { rerender } = render(
    <FilterPanel options={GA_OPTIONS} activeFilters={DEFAULT_FILTERS} onFiltersChange={onFiltersChange} projectLoaded />,
  );

  fireEvent.click(await screen.findByRole('tab', { name: 'Locations' }));
  await waitFor(() => expect(screen.getByText('1.2.3')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('checkbox', { name: '1.2.3' }));
  expect(onFiltersChange).toHaveBeenCalledWith({
    ...DEFAULT_FILTERS,
    sources: ['1.2.3'],
    disabledCategories: ['targets', 'types', 'dpts'],
    deltaContextEnabled: false,
  });

  const selected = {
    ...DEFAULT_FILTERS,
    sources: ['1.2.3'],
    disabledCategories: ['targets', 'types', 'dpts'],
    deltaContextEnabled: false,
  };
  rerender(
    <FilterPanel options={GA_OPTIONS} activeFilters={selected} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  clickSourceLines();
  // Area root opens by default; expand the line mid-node.
  fireEvent.click(screen.getByTitle('1.2'));
  expect(screen.getByText('1.2.3')).toBeInTheDocument();
});

test('location leaves offer focus, visualize, last seen and a colour', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  render(
    <FilterPanel
      options={GA_OPTIONS}
      activeFilters={DEFAULT_FILTERS}
      onFiltersChange={() => {}}
      projectLoaded
      onFocusChange={() => {}}
      onFocusFilterChange={() => {}}
      onVisualizedChange={() => {}}
      onLastSeenChange={() => {}}
    />,
  );
  fireEvent.click(await screen.findByRole('tab', { name: 'Locations' }));
  const colour = await screen.findByRole('button', { name: 'Colour of 1.2.3' });
  const leaf = colour.closest('[data-filter-leaf]') as HTMLElement;
  expect(within(leaf).getByRole('button', { name: 'Toggle focus' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Focus filter this device' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Visualize this device' })).toBeInTheDocument();
  expect(within(leaf).getByRole('button', { name: 'Toggle target' })).toBeInTheDocument();
});

test('Functions selection stays selected when switching back to Hierarchy', async () => {
  vi.stubGlobal('fetch', mockFetch({ '/api/building': DUAL_BUILDING }));
  const onFiltersChange = vi.fn();
  const options: FilterOptions = {
    ...GA_OPTIONS,
    ga_group_names: { '0': 'Zentral', '0/1': 'Licht' },
  };
  const { rerender } = render(
    <FilterPanel options={options} activeFilters={DEFAULT_FILTERS} onFiltersChange={onFiltersChange} projectLoaded />,
  );

  openCategory('Target');
  fireEvent.click(await categorySection('target').findByRole('tab', { name: 'Functions' }));
  // Functions sit under the location root (open by default); expand the function for GA leaves.
  await waitFor(() => expect(screen.getByText('Küche Licht')).toBeInTheDocument());
  fireEvent.click(screen.getByText('Küche Licht'));
  await waitFor(() => expect(screen.getByText('0/1/2')).toBeInTheDocument());
  fireEvent.click(screen.getByRole('checkbox', { name: '0/1/2' }));
  expect(onFiltersChange).toHaveBeenCalledWith({
    ...DEFAULT_FILTERS,
    targets: ['0/1/2'],
    disabledCategories: ['sources', 'types', 'dpts'],
    deltaContextEnabled: false,
  });

  const selected = {
    ...DEFAULT_FILTERS,
    targets: ['0/1/2'],
    disabledCategories: ['sources', 'types', 'dpts'],
    deltaContextEnabled: false,
  };
  rerender(
    <FilterPanel options={options} activeFilters={selected} onFiltersChange={onFiltersChange} projectLoaded />,
  );
  clickTargetHierarchy();
  const midNode = screen.getAllByText('0/1', { exact: true }).find(el => el.tagName === 'DIV');
  expect(midNode).toBeTruthy();
  fireEvent.click(midNode!);
  expect(screen.getByText('0/1/2')).toBeInTheDocument();
});
