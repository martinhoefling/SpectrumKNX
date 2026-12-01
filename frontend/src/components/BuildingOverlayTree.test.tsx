import { render, screen, fireEvent, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { BuildingOverlay as BuildingOverlayType } from './BuildingOverlay';

// Expansion state lives at module scope (utils/buildingExpansion.ts): reset per test.
let BuildingOverlay: typeof BuildingOverlayType;
beforeEach(async () => {
  sessionStorage.clear();
  vi.resetModules();
  ({ BuildingOverlay } = await import('./BuildingOverlay'));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ko = (id: string, number: number, name: string, ga: string) => ({
  id, number, name, text: '', function_text: '', dpts: [], group_addresses: [{ address: ga, name: `${name} GA` }],
});

const DALI = {
  address: '1.0.11', name: 'DALI Gateway', manufacturer: 'MDT', hardware: 'DaliControl',
  // Flat grouping as before; the tree adds the ETS folders (#296).
  channels: [{ id: 'CH-1', name: 'G1, Kitchen', kos: [ko('O-2', 10, 'Group switch', '1/0/2')] }],
  kos: [ko('O-1', 1, 'Central', '1/0/1'), ko('O-4', 99, 'Loose', '1/0/9')],
  tree: [
    { type: 'Folder', id: 'PB-2', name: 'General', ko_ids: [], nodes: [
      { type: 'Folder', id: 'PB-10', name: 'Behaviour', ko_ids: ['O-1'], nodes: [] },
    ] },
    { type: 'Folder', id: 'PB-7', name: 'Groups', ko_ids: [], nodes: [
      { type: 'Channel', id: 'CH-1', name: 'G1, Kitchen', ko_ids: [], nodes: [
        { type: 'Folder', id: 'PB-1', name: 'Colour control', ko_ids: ['O-2'], nodes: [] },
      ] },
    ] },
  ],
};
const SENSOR = {
  address: '1.1.1', name: 'Sensor', manufacturer: 'OpenKNX', hardware: 'Big', channels: [], tree: [],
  kos: [ko('S-1', 1, 'Temperature', '2/0/1')],
};
const DATA = {
  status: 'ok',
  tree: [{ kind: 'space', type: 'Building', name: 'Home', spaces: [], devices: [DALI], functions: [] }],
  unassigned_devices: [SENSOR],
  trades: [
    { kind: 'trade', id: 'T-1', name: 'Lighting', number: '1', devices: [], trades: [
      { kind: 'trade', id: 'T-2', name: 'DALI', number: '', devices: ['1.0.11'], trades: [] },
    ] },
  ],
};

function mockFetch(body: unknown) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/building')) return { ok: true, json: async () => body } as Response;
    return { ok: true, json: async () => ({ telegrams: [] }) } as Response;
  });
}

const renderOverlay = (props: Partial<React.ComponentProps<typeof BuildingOverlayType>> = {}) => {
  const noop = () => {};
  return render(
    <BuildingOverlay
      onClose={noop} onFilterDevice={noop} onFilterGAs={noop} onLastSeen={noop}
      onVisualizeGAs={noop} onDeviceStatus={noop} {...props}
    />,
  );
};

test('device KOs nest in the channels and folders ETS shows (#296)', async () => {
  vi.stubGlobal('fetch', mockFetch(DATA));
  renderOverlay();
  fireEvent.click(await screen.findByText('DALI Gateway'));

  // Top level: folders, then the KO outside any node.
  expect(screen.getByText('General')).toBeInTheDocument();
  expect(screen.getByText('Groups')).toBeInTheDocument();
  expect(screen.getByText('Loose')).toBeInTheDocument();
  // Nested KOs only appear once their folders are opened.
  expect(screen.queryByText('Group switch')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('Groups'));
  fireEvent.click(screen.getByText('G1, Kitchen'));
  fireEvent.click(screen.getByText('Colour control'));
  expect(screen.getByText('Group switch')).toBeInTheDocument();
  // Central sits in General → Behaviour, not at the top.
  expect(screen.queryByText('Central')).not.toBeInTheDocument();
  fireEvent.click(screen.getByText('General'));
  fireEvent.click(screen.getByText('Behaviour'));
  expect(screen.getByText('Central')).toBeInTheDocument();
});

test('the search opens the folders down to the matching KO', async () => {
  vi.stubGlobal('fetch', mockFetch(DATA));
  renderOverlay({ searchQuery: 'group switch' });
  expect(await screen.findByText('Group switch')).toBeInTheDocument();
  expect(screen.getByText('Colour control')).toBeInTheDocument();
  // Folders without a match are hidden.
  expect(screen.queryByText('General')).not.toBeInTheDocument();
});

test('devices without a tree keep the flat channel view', async () => {
  const flat = { ...DALI, tree: [] };
  vi.stubGlobal('fetch', mockFetch({ ...DATA, tree: [{ ...DATA.tree[0], devices: [flat] }] }));
  renderOverlay();
  fireEvent.click(await screen.findByText('DALI Gateway'));
  expect(screen.getByText('G1, Kitchen')).toBeInTheDocument();
  expect(screen.queryByText('General')).not.toBeInTheDocument();
});

test('trades: switch the tree, filter a trade by its devices (#420)', async () => {
  vi.stubGlobal('fetch', mockFetch(DATA));
  const onFilterDevices = vi.fn();
  renderOverlay({ onFilterDevices });
  await screen.findByText('Home');

  fireEvent.click(screen.getByRole('button', { name: 'Trades' }));
  expect(screen.queryByText('Home')).not.toBeInTheDocument();
  expect(screen.getByText('Lighting')).toBeInTheDocument();
  // Top-level trades start open; the device sits in the sub-trade.
  fireEvent.click(screen.getByText('DALI'));
  expect(screen.getByText('DALI Gateway')).toBeInTheDocument();
  // Devices in no trade get their own bucket.
  expect(screen.getByText('Devices Without Trade')).toBeInTheDocument();
  expect(screen.getByText('Sensor')).toBeInTheDocument();

  const lighting = screen.getByText('Lighting').closest('div')!;
  fireEvent.click(within(lighting).getByTitle('Filter by the 1 device of this trade (sources)'));
  expect(onFilterDevices).toHaveBeenCalledWith(['1.0.11'], true);

  fireEvent.click(screen.getByRole('button', { name: 'Locations' }));
  expect(screen.getByText('Home')).toBeInTheDocument();
});

test('no trades switch when the project has none', async () => {
  vi.stubGlobal('fetch', mockFetch({ ...DATA, trades: [] }));
  renderOverlay();
  await screen.findByText('Home');
  expect(screen.queryByRole('button', { name: 'Trades' })).not.toBeInTheDocument();
});

test('trades-only project is not treated as empty (#420)', async () => {
  vi.stubGlobal('fetch', mockFetch({
    status: 'ok',
    tree: [],
    unassigned_devices: [],
    trades: [
      { kind: 'trade', id: 'T-1', name: 'Lighting', number: '1', devices: [], trades: [] },
    ],
  }));
  renderOverlay();
  expect(await screen.findByRole('button', { name: 'Trades' })).toBeInTheDocument();
  expect(screen.queryByText(/No building structure available/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Trades' }));
  expect(screen.getByText('Lighting')).toBeInTheDocument();
});
