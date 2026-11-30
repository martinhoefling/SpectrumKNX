import { render, screen, fireEvent, act } from '@testing-library/react';
import { expect, test, vi, beforeAll } from 'vitest';
import { useState } from 'react';
import { TelegramTable } from './TelegramTable';
import { Visualizer } from './Visualizer';
import { StatisticsOverlay } from './StatisticsOverlay';
import { BuildingOverlay } from './BuildingOverlay';
import { LastSeenOverlay } from './LastSeenOverlay';
import { makeTelegram } from '../test/telegramFactory';
import { DEFAULT_FILTERS } from '../types/filters';
import { installVirtualLayout } from '../test/virtualLayout';
import { anchorKey } from '../utils/anchorKey';

// ── Mock heavy/chart components to avoid uPlot/canvas errors in JSDOM ──
vi.mock('./TimelineChart', () => ({
  TimelineChart: () => <div data-testid="timeline-chart" />
}));

vi.mock('./MixedChart', () => ({
  MixedChart: () => <div data-testid="mixed-chart" />
}));

vi.mock('./TimeBrush', () => ({
  TimeBrush: ({ value, onChange }: { value: [number, number] | null; onChange: (val: [number, number] | null) => void }) => (
    <input
      data-testid="zoom-range-mock-element"
      value={value ? value.join(',') : ''}
      onChange={(e) => {
        const parts = e.target.value.split(',').map(Number);
        onChange([parts[0], parts[1]]);
      }}
    />
  ),
}));

beforeAll(() => {
  installVirtualLayout();

  vi.stubGlobal('fetch', vi.fn().mockImplementation(() =>
    Promise.resolve({
      json: () => Promise.resolve({ telegrams: [] }),
    })
  ));
});

const visibleColumns = {
  time: true, delta: true, source: true, sourceName: true,
  target: true, targetName: true, type: true, dpt: true, data: true, value: true,
};

// ── TelegramTable persistence ──
test('TelegramTable quick-filter and follow/anchor survive unmount/remount', () => {
  const telegrams = [makeTelegram({ target_address: '1/1/1', raw_hex: '0x01' })];

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [open, setOpen] = useState(false);
    const [enabled, setEnabled] = useState(false);
    const [patterns, setPatterns] = useState({});
    const [follow, setFollow] = useState(true);
    const [anchor, setAnchor] = useState<string | null>(null);

    return (
      <div>
        <button onClick={() => setShow(!show)}>Toggle Table</button>
        {show && (
          <TelegramTable
            telegrams={telegrams}
            visibleColumns={visibleColumns}
            sortConfig={[{ key: 'timestamp', direction: 'desc' }]}
            onSort={vi.fn()}
            activeFilters={DEFAULT_FILTERS}
            onQuickFilter={vi.fn()}
            onQuickVisualize={vi.fn()}
            quickFilterOpen={open}
            onQuickFilterOpenChange={setOpen}
            quickFilterEnabled={enabled}
            onQuickFilterEnabledChange={setEnabled}
            quickPatterns={patterns}
            onQuickPatternsChange={setPatterns}
            listFollow={follow}
            onListFollowChange={setFollow}
            listAnchorKey={anchor}
            onListAnchorKeyChange={setAnchor}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);

  // Open filter bar and type
  fireEvent.click(screen.getByTitle('Show quick filter bar'));
  const input = screen.getByLabelText('Quick filter Target pattern');
  fireEvent.change(input, { target: { value: '1/1/1' } });

  // Unmount
  fireEvent.click(screen.getByText('Toggle Table'));
  expect(screen.queryByLabelText('Quick filter Target pattern')).not.toBeInTheDocument();

  // Remount
  fireEvent.click(screen.getByText('Toggle Table'));
  expect(screen.getByLabelText('Quick filter Target pattern')).toHaveValue('1/1/1');
});

test('TelegramTable viewport offset survives unmount/remount', () => {
  const telegrams = Array.from({ length: 8 }, (_, i) =>
    makeTelegram({
      timestamp: new Date(Date.UTC(2024, 0, 1, 10, 0, 8 - i)).toISOString(),
      raw_hex: `0x${8 - i}`,
    }),
  );

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [follow, setFollow] = useState(false);
    const [anchor, setAnchor] = useState<string | null>(anchorKey(telegrams[3]!));
    const [offset, setOffset] = useState(28);

    return (
      <div>
        <button onClick={() => setShow(s => !s)}>Toggle Table</button>
        <span data-testid="saved-offset">{offset}</span>
        <span data-testid="saved-anchor">{anchor}</span>
        {show && (
          <TelegramTable
            telegrams={telegrams}
            visibleColumns={visibleColumns}
            sortConfig={[{ key: 'timestamp', direction: 'desc' }]}
            onSort={vi.fn()}
            activeFilters={DEFAULT_FILTERS}
            onQuickFilter={vi.fn()}
            onQuickVisualize={vi.fn()}
            listFollow={follow}
            onListFollowChange={setFollow}
            listAnchorKey={anchor}
            listAnchorOffset={offset}
            onListAnchorKeyChange={(key, nextOffset) => {
              setAnchor(key);
              if (nextOffset !== undefined) setOffset(nextOffset);
            }}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);
  expect(screen.getByTestId('saved-offset')).toHaveTextContent('28');

  fireEvent.click(screen.getByText('Toggle Table'));
  // Unmount flushes the live anchor; flat jsdom rects report offset 0.
  expect(screen.getByTestId('saved-anchor')).toHaveTextContent(anchorKey(telegrams[3]!));

  fireEvent.click(screen.getByText('Toggle Table'));
  // Remount keeps the lifted key so the same row is re-pinned.
  expect(screen.getByTestId('saved-anchor')).toHaveTextContent(anchorKey(telegrams[3]!));
});

test('TelegramTable remount falls back to last selection when anchor row is gone', async () => {
  const all = Array.from({ length: 6 }, (_, i) =>
    makeTelegram({
      timestamp: new Date(Date.UTC(2024, 0, 1, 10, 0, 6 - i)).toISOString(),
      target_address: `1/1/${6 - i}`,
      raw_hex: `0x${6 - i}`,
    }),
  );
  const gone = all[2]!;
  const selected = all[4]!;
  const remaining = all.filter(t => t !== gone);

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [rows, setRows] = useState(all);
    const [follow, setFollow] = useState(false);
    const [anchor, setAnchor] = useState<string | null>(anchorKey(gone));
    const [offset, setOffset] = useState(12);
    const [lastSelected] = useState(anchorKey(selected));
    const [mouseKeys] = useState([anchorKey(selected)]);

    return (
      <div>
        <button onClick={() => setShow(s => !s)}>Toggle Table</button>
        <button onClick={() => setRows(remaining)}>Drop anchor row</button>
        <span data-testid="saved-anchor">{anchor ?? ''}</span>
        {show && (
          <TelegramTable
            telegrams={rows}
            visibleColumns={visibleColumns}
            sortConfig={[{ key: 'timestamp', direction: 'desc' }]}
            onSort={vi.fn()}
            activeFilters={DEFAULT_FILTERS}
            onQuickFilter={vi.fn()}
            onQuickVisualize={vi.fn()}
            listFollow={follow}
            onListFollowChange={setFollow}
            listAnchorKey={anchor}
            listAnchorOffset={offset}
            onListAnchorKeyChange={(key, nextOffset) => {
              setAnchor(key);
              if (nextOffset !== undefined) setOffset(nextOffset);
            }}
            lastSelectedKey={lastSelected}
            mouseSelectedKeys={mouseKeys}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);
  fireEvent.click(screen.getByText('Toggle Table'));
  fireEvent.click(screen.getByText('Drop anchor row'));
  fireEvent.click(screen.getByText('Toggle Table'));
  await act(async () => {
    for (let i = 0; i < 3; i++) await new Promise<void>(r => requestAnimationFrame(() => r()));
  });

  // Anchor key was filtered out while away; remount pins last selection instead.
  expect(screen.getByTestId('saved-anchor')).toHaveTextContent(anchorKey(selected));
});

test('TelegramTable column-header Focus-filter power survives unmount/remount (incl. armed)', () => {
  const telegrams = [
    makeTelegram({ source_address: '1.1.1', target_address: '1/1/1', raw_hex: '0x01' }),
    makeTelegram({ source_address: '1.1.2', target_address: '1/1/2', raw_hex: '0x02' }),
  ];

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [focusDevices] = useState(['1.1.1']);
    const [sourceOn, setSourceOn] = useState(true);

    return (
      <div>
        <button onClick={() => setShow(s => !s)}>Toggle Table</button>
        {show && (
          <TelegramTable
            telegrams={telegrams}
            visibleColumns={visibleColumns}
            sortConfig={[{ key: 'timestamp', direction: 'desc' }]}
            onSort={vi.fn()}
            activeFilters={DEFAULT_FILTERS}
            onQuickFilter={vi.fn()}
            onQuickVisualize={vi.fn()}
            focusSourceAddresses={focusDevices}
            sourceFocusOn={sourceOn}
            onSourceFocusOnChange={setSourceOn}
          />
        )}
      </div>
    );
  }

  const { container } = render(<TestWrapper />);
  const rows = () => container.querySelectorAll('.log-row').length;

  expect(rows()).toBe(1);
  const power = () => screen.getByLabelText('Filter list by focused sources');
  expect(power()).toHaveAttribute('data-power', 'on');

  // Arm off — list shows everything; power must stay armed across remount.
  fireEvent.click(power());
  expect(rows()).toBe(2);
  expect(power()).toHaveAttribute('data-power', 'armed');

  fireEvent.click(screen.getByText('Toggle Table'));
  expect(screen.queryByLabelText('Filter list by focused sources')).not.toBeInTheDocument();

  fireEvent.click(screen.getByText('Toggle Table'));
  expect(power()).toHaveAttribute('data-power', 'armed');
  expect(rows()).toBe(2);
});

// ── Visualizer zoom persistence ──
test('Visualizer zoom survives remount and auto-follow state behaves correctly', () => {
  const telegrams = [
    makeTelegram({ timestamp: '2024-01-01T10:00:00.000Z', target_address: '1/1/1' }),
    makeTelegram({ timestamp: '2024-01-01T10:00:10.000Z', target_address: '1/1/1' }),
  ];

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [zoom, setZoom] = useState<[number, number] | null>(null);

    return (
      <div>
        <button onClick={() => setShow(!show)}>Toggle Visualizer</button>
        {show && (
          <Visualizer
            telegrams={telegrams}
            selectedTargets={['1/1/1']}
            zoomRange={zoom}
            onZoomRangeChange={setZoom}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);

  // Mock a zoom change
  const brushInput = screen.getByTestId('zoom-range-mock-element');
  fireEvent.change(brushInput, { target: { value: '1704103202000,1704103208000' } });

  // Unmount
  fireEvent.click(screen.getByText('Toggle Visualizer'));
  expect(screen.queryByTestId('zoom-range-mock-element')).not.toBeInTheDocument();

  // Remount
  fireEvent.click(screen.getByText('Toggle Visualizer'));
  expect(screen.getByTestId('zoom-range-mock-element')).toHaveValue('1704103202000,1704103208000');
});

// ── Statistics & Building search persistence ──
test('Statistics and Building search queries survive remount', () => {
  const filterOptions = {
    sources: [],
    targets: [],
    types: [],
    dpts: [],
  };

  function TestWrapper() {
    const [showStats, setShowStats] = useState(true);
    const [showBuilding, setShowBuilding] = useState(true);
    const [statsQuery, setStatsQuery] = useState('');
    const [buildingQuery, setBuildingQuery] = useState('');

    return (
      <div>
        <button onClick={() => setShowStats(!showStats)}>Toggle Stats</button>
        <button onClick={() => setShowBuilding(!showBuilding)}>Toggle Building</button>
        {showStats && (
          <StatisticsOverlay
            filterOptions={filterOptions}
            onClose={vi.fn()}
            searchQuery={statsQuery}
            onSearchQueryChange={setStatsQuery}
          />
        )}
        {showBuilding && (
          <BuildingOverlay
            onClose={vi.fn()}
            onFilterDevice={vi.fn()}
            onFilterGAs={vi.fn()}
            onLastSeen={vi.fn()}
            onDeviceStatus={vi.fn()}
            searchQuery={buildingQuery}
            onSearchQueryChange={setBuildingQuery}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);

  // Locate the input for stats using the header title
  const statsTitle = screen.getByText('Traffic Statistics');
  const statsInput = statsTitle.closest('div')?.parentElement?.querySelector('input[placeholder="filter..."]');
  expect(statsInput).toBeTruthy();
  fireEvent.change(statsInput!, { target: { value: 'stats-query' } });

  // Locate the input for building using its header title
  const buildingTitle = screen.getByText('Building Structure');
  const buildingInput = buildingTitle.closest('div')?.querySelector('input[placeholder="filter..."]');
  expect(buildingInput).toBeTruthy();
  fireEvent.change(buildingInput!, { target: { value: 'building-query' } });

  // Unmount Stats
  fireEvent.click(screen.getByText('Toggle Stats'));
  expect(screen.queryByText('Traffic Statistics')).not.toBeInTheDocument();

  // Remount Stats
  fireEvent.click(screen.getByText('Toggle Stats'));
  const remountedStatsTitle = screen.getByText('Traffic Statistics');
  const remountedStatsInput = remountedStatsTitle.closest('div')?.parentElement?.querySelector('input[placeholder="filter..."]');
  expect(remountedStatsInput).toHaveValue('stats-query');

  // Unmount Building
  fireEvent.click(screen.getByText('Toggle Building'));
  expect(screen.queryByText('Building Structure')).not.toBeInTheDocument();

  // Remount Building
  fireEvent.click(screen.getByText('Toggle Building'));
  const remountedBuildingTitle = screen.getByText('Building Structure');
  const remountedBuildingInput = remountedBuildingTitle.closest('div')?.querySelector('input[placeholder="filter..."]');
  expect(remountedBuildingInput).toHaveValue('building-query');
});

// ── LastSeenOverlay live state ──
test('LastSeenOverlay live state survives remount', () => {
  const filterOptions = {
    sources: [{ address: '1.1.1', name: 'Device 1' }],
    targets: [{ address: '1/1/1', name: 'GA 1' }],
    types: [],
    dpts: [],
  };

  function TestWrapper() {
    const [show, setShow] = useState(true);
    const [limit, setLimit] = useState(20);
    const [live, setLive] = useState(false);
    const [addresses, setAddresses] = useState<string[]>(['1/1/1']);
    const [mode, setMode] = useState<'ga' | 'pa'>('ga');

    return (
      <div>
        <button onClick={() => setShow(!show)}>Toggle LastSeen</button>
        {show && (
          <LastSeenOverlay
            filterOptions={filterOptions}
            initialAddresses={addresses}
            initialMode={mode}
            limit={limit}
            onLimitChange={setLimit}
            autoRefresh={live}
            onAutoRefreshChange={setLive}
            onSelectionChange={(m, a) => {
              setMode(m);
              setAddresses(a);
            }}
          />
        )}
      </div>
    );
  }

  render(<TestWrapper />);
  expect(screen.getByText('Last Seen Values')).toBeInTheDocument();

  // Toggle autoRefresh
  const liveButton = screen.getByTitle('Frozen — click to go live');
  fireEvent.click(liveButton);
  expect(screen.getByTitle(/^Live: telegrams appear as they arrive/)).toBeInTheDocument();

  // Unmount
  fireEvent.click(screen.getByText('Toggle LastSeen'));
  expect(screen.queryByText('Last Seen Values')).not.toBeInTheDocument();

  // Remount
  fireEvent.click(screen.getByText('Toggle LastSeen'));
  expect(screen.getByText('Last Seen Values')).toBeInTheDocument();
  expect(screen.getByTitle(/^Live: telegrams appear as they arrive/)).toBeInTheDocument();
});
