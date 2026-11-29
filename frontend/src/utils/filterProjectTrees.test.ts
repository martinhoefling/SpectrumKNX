import { expect, test } from 'vitest';
import type { BuildingData } from '../components/BuildingOverlay';
import {
  buildAddressGroupAssociationTree,
  buildDeviceGaTree,
  buildDeviceToGasMap,
  buildDeviceToGasMapFromTelegrams,
  buildFlatAssociationBranches,
  buildFunctionTree,
  buildGaToDevicesMap,
  buildGaToDevicesMapFromTelegrams,
  buildLocationTree,
  buildTradeTree,
  filterNestedTreeByAddresses,
  liftLeavesToAssociationBranches,
  collectLeafAddresses,
  mergeAssociationLeafMaps,
  relatedFocusAddresses,
} from './filterProjectTrees';

const BUILDING: BuildingData = {
  status: 'ok',
  tree: [
    {
      kind: 'space',
      type: 'Building',
      name: 'Haus',
      spaces: [
        {
          kind: 'space',
          type: 'Floor',
          name: 'EG',
          spaces: [],
          devices: [
            {
              address: '1.1.1',
              name: 'Aktor',
              manufacturer: '',
              hardware: '',
              channels: [
                {
                  id: 'CH-1',
                  name: 'Kanal A',
                  kos: [
                    {
                      number: 1,
                      name: 'Schalten',
                      text: '',
                      function_text: '',
                      dpts: [],
                      flags: { transmit: true },
                      group_addresses: [
                        { address: '0/1/2', name: 'Schalten' },
                        { address: '0/1/3', name: 'Status' },
                      ],
                    },
                    {
                      number: 2,
                      name: 'Duplikat',
                      text: '',
                      function_text: '',
                      dpts: [],
                      // Same GA linked on a second KO — must dedupe under the device.
                      group_addresses: [{ address: '0/1/2', name: 'Schalten again' }],
                    },
                  ],
                },
              ],
              kos: [
                {
                  number: 10,
                  name: 'Unkanalisiert',
                  text: '',
                  function_text: '',
                  dpts: [],
                  group_addresses: [
                    { address: '0/2/1', name: 'Extra', dpt: { main: 5, sub: 1 } },
                  ],
                },
              ],
            },
            {
              address: '1.1.2',
              name: 'Leer',
              manufacturer: '',
              hardware: '',
              channels: [],
              kos: [],
            },
          ],
          functions: [
            {
              id: 'Func-1',
              name: 'Licht Küche',
              type: 'FT-1',
              type_name: 'Licht schalten',
              group_addresses: [{ address: '0/1/2', name: 'Schalten' }],
            },
          ],
        },
      ],
      devices: [],
    },
  ],
  unassigned_devices: [
    {
      address: '1.2.3',
      name: 'Frei',
      manufacturer: '',
      hardware: '',
      channels: [],
      kos: [
        {
          number: 1,
          name: 'KO',
          text: '',
          function_text: '',
          dpts: [],
          group_addresses: [{ address: '3/0/1', name: 'Frei GA' }],
        },
      ],
    },
    {
      address: '1.2.4',
      name: 'Ohne GA',
      manufacturer: '',
      hardware: '',
      channels: [],
      kos: [],
    },
  ],
};

test('buildLocationTree nests spaces and adds Unassigned', () => {
  const tree = buildLocationTree(BUILDING);
  expect(tree).toHaveLength(2);
  expect(tree[0].label).toBe('Haus');
  expect(tree[0].children?.[0].label).toBe('EG');
  expect(tree[0].children?.[0].leaves?.map(l => l.address)).toEqual(['1.1.1', '1.1.2']);
  expect(tree[1].id).toBe('loc:unassigned');
  expect(tree[1].leaves?.map(l => l.address)).toEqual(['1.2.3', '1.2.4']);
  expect(collectLeafAddresses(tree[0])).toEqual(['1.1.1', '1.1.2']);
});

test('buildTradeTree nests trades, resolves names, and adds Without trade (#420)', () => {
  const withTrades: BuildingData = {
    ...BUILDING,
    trades: [
      {
        kind: 'trade',
        id: 'T-1',
        name: 'Lighting',
        number: '1',
        devices: [],
        trades: [
          {
            kind: 'trade',
            id: 'T-2',
            name: 'DALI',
            number: '',
            devices: ['1.1.1'],
            trades: [],
          },
        ],
      },
    ],
  };
  const tree = buildTradeTree(withTrades, [{ address: '1.1.1', name: 'From sources' }]);
  expect(tree).toHaveLength(2);
  expect(tree[0].id).toBe('trade:0');
  expect(tree[0].label).toBe('Lighting');
  expect(tree[0].sublabel).toBe('1');
  expect(tree[0].children?.[0].label).toBe('DALI');
  // Name from the locations tree wins over options.sources.
  expect(tree[0].children?.[0].leaves).toEqual([{ address: '1.1.1', name: 'Aktor' }]);
  expect(collectLeafAddresses(tree[0])).toEqual(['1.1.1']);

  expect(tree[1].id).toBe('trade:without');
  expect(tree[1].label).toBe('Without trade');
  expect(tree[1].leaves?.map(l => l.address)).toEqual(['1.1.2', '1.2.3', '1.2.4']);
});

test('buildTradeTree is empty when the project has no trades', () => {
  // Devices exist, but without any trade the panel shows the empty placeholder.
  expect(buildTradeTree({ ...BUILDING, trades: [] })).toEqual([]);
});

test('buildFunctionTree nests location → function → GAs and joins target metadata', () => {
  const tree = buildFunctionTree(BUILDING, [
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  expect(tree).toHaveLength(1);
  expect(tree[0].label).toBe('Haus');
  expect(tree[0].sublabel).toBe('Building');

  const floor = tree[0].children?.[0];
  expect(floor?.label).toBe('EG');
  expect(floor?.sublabel).toBe('Floor');
  expect(floor?.children).toHaveLength(1);

  const func = floor?.children?.[0];
  expect(func?.id).toBe('fnloc:0/0:Func-1');
  expect(func?.label).toBe('Licht Küche');
  expect(func?.sublabel).toBe('Licht schalten');
  expect(func?.leaves).toEqual([
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  expect(collectLeafAddresses(tree[0])).toEqual(['0/1/2']);
});

test('location nodes carry space type as sublabel for inline display', () => {
  const tree = buildLocationTree(BUILDING);
  expect(tree[0].label).toBe('Haus');
  expect(tree[0].sublabel).toBe('Building');
  expect(tree[0].children?.[0].label).toBe('EG');
  expect(tree[0].children?.[0].sublabel).toBe('Floor');
});

test('buildDeviceGaTree nests location → device → KO-linked GAs and prunes empty devices', () => {
  const tree = buildDeviceGaTree(BUILDING, [
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  expect(tree).toHaveLength(2);
  expect(tree[0].label).toBe('Haus');
  expect(tree[0].sublabel).toBe('Building');

  const floor = tree[0].children?.[0];
  expect(floor?.label).toBe('EG');
  // Empty device 1.1.2 omitted; only Aktor remains under EG.
  expect(floor?.children).toHaveLength(1);

  const aktor = floor?.children?.[0];
  expect(aktor?.id).toBe('dev:0/0:1.1.1');
  expect(aktor?.label).toBe('Aktor');
  expect(aktor?.sublabel).toBe('1.1.1');
  expect(aktor?.leaves?.map(l => l.address)).toEqual(['0/1/2', '0/1/3', '0/2/1']);
  expect(aktor?.leaves?.[0]).toEqual({
    address: '0/1/2',
    name: 'Licht Küche Schalten',
    main: 1,
    sub: 1,
    sending: true,
  });
  expect(aktor?.leaves?.[1]?.sending).toBeUndefined();
  expect(aktor?.leaves?.[2]).toEqual({
    address: '0/2/1',
    name: 'Extra',
    main: 5,
    sub: 1,
  });
  expect(aktor?.leaves?.[2]?.sending).toBeUndefined();

  expect(tree[1].id).toBe('dev:unassigned');
  expect(tree[1].children).toHaveLength(1);
  expect(tree[1].children?.[0].label).toBe('Frei');
  expect(tree[1].children?.[0].leaves?.map(l => l.address)).toEqual(['3/0/1']);
  expect(collectLeafAddresses(tree[0])).toEqual(['0/1/2', '0/1/3', '0/2/1']);
});

test('filterNestedTreeByAddresses keeps only allowed leaves and drops empty branches', () => {
  const tree = buildDeviceGaTree(BUILDING, [
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  const filtered = filterNestedTreeByAddresses(tree, new Set(['0/1/2']));
  expect(collectLeafAddresses(filtered[0]!)).toEqual(['0/1/2']);
  // Empty allowed = no restriction (all leaves).
  expect(filterNestedTreeByAddresses(tree, new Set())).toBe(tree);
  expect(filterNestedTreeByAddresses(tree, new Set(['9/9/9']))).toEqual([]);
});

test('buildGaToDevicesMap links GAs to KO devices and marks sending PAs', () => {
  const map = buildGaToDevicesMap(BUILDING, [{ address: '1.1.1', name: 'Aktor' }]);
  expect(map.get('0/1/2')?.map(l => l.address)).toEqual(expect.arrayContaining(['1.1.1']));
  // Transmit KO lists 0/1/2 first → device PA framed as sending under that GA.
  expect(map.get('0/1/2')?.find(l => l.address === '1.1.1')?.sending).toBe(true);
  // 0/1/3 is linked but not the sending GA → no frame on the PA.
  expect(map.get('0/1/3')?.find(l => l.address === '1.1.1')?.sending).toBeUndefined();
});

test('buildDeviceToGasMap links devices to KO GAs', () => {
  const map = buildDeviceToGasMap(BUILDING, [
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  expect(map.get('1.1.1')?.some(l => l.address === '0/1/2')).toBe(true);
});

test('buffer association maps merge with project KO links', () => {
  const targets = [
    { address: '0/1/2', name: 'Licht', main: 1, sub: 1 },
    { address: '5/5/5', name: 'Extra', main: 1, sub: 1 },
  ];
  const sources = [{ address: '1.1.1', name: 'Aktor' }];
  const telegrams = [
    { source_address: '1.1.1', target_address: '5/5/5', dpt_main: 1, dpt_sub: 1 },
    { source_address: '9.9.9', target_address: '0/1/2', dpt_main: 1, dpt_sub: 1 },
  ];

  const fromProject = buildDeviceToGasMap(BUILDING, targets);
  const fromBuffer = buildDeviceToGasMapFromTelegrams(telegrams, targets);
  const merged = mergeAssociationLeafMaps(fromProject, fromBuffer);

  expect(merged.get('1.1.1')?.map(l => l.address)).toEqual(
    expect.arrayContaining(['0/1/2', '5/5/5']),
  );
  // Buffer-only GA → observed (dimmed), not ETS sending.
  const bufOnly = merged.get('1.1.1')?.find(l => l.address === '5/5/5');
  expect(bufOnly?.observed).toBe(true);
  expect(bufOnly?.sending).toBeUndefined();
  // Project transmit GA keeps ETS sending; buffer may also mark observed if present.
  expect(merged.get('1.1.1')?.find(l => l.address === '0/1/2')?.sending).toBe(true);
  expect(merged.get('9.9.9')?.map(l => l.address)).toEqual(['0/1/2']);
  expect(merged.get('9.9.9')?.find(l => l.address === '0/1/2')?.observed).toBe(true);

  const gaMerged = mergeAssociationLeafMaps(
    buildGaToDevicesMap(BUILDING, sources),
    buildGaToDevicesMapFromTelegrams(telegrams, sources),
  );
  expect(gaMerged.get('5/5/5')?.map(l => l.address)).toEqual(['1.1.1']);
  expect(gaMerged.get('5/5/5')?.[0]).toEqual(expect.objectContaining({ observed: true }));
  expect(gaMerged.get('0/1/2')?.map(l => l.address)).toEqual(
    expect.arrayContaining(['1.1.1', '9.9.9']),
  );
  expect(gaMerged.get('0/1/2')?.find(l => l.address === '1.1.1')?.sending).toBe(true);
  expect(gaMerged.get('0/1/2')?.find(l => l.address === '9.9.9')?.observed).toBe(true);

  // Target Assoc device branch: PA marked observed when buffer linked GAs exist.
  const deviceBranches = buildFlatAssociationBranches(
    [{ address: '1.1.1', name: 'Aktor', observed: true }],
    leaf => (leaf.address ? merged.get(leaf.address) : undefined),
    'assoc-dev',
  );
  expect(deviceBranches[0]?.observed).toBe(true);
  expect(deviceBranches[0]?.observedRole).toBe('source');
  expect(deviceBranches[0]?.branchRole).toBe('source');
  expect(deviceBranches[0]?.branchOption).toEqual(expect.objectContaining({ address: '1.1.1', name: 'Aktor' }));
  expect(deviceBranches[0]?.leaves?.find(l => l.address === '5/5/5')?.observed).toBe(true);
});

test('relatedFocusAddresses keeps both sides; expands the empty side via KO maps', () => {
  const deviceToGas = buildDeviceToGasMap(BUILDING, [
    { address: '0/1/2', name: 'Licht', main: 1, sub: 1 },
    { address: '0/1/3', name: 'Status', main: 1, sub: 1 },
  ]);
  const gaToDevices = buildGaToDevicesMap(BUILDING, [{ address: '1.1.1', name: 'Aktor' }]);

  expect(relatedFocusAddresses(['1.1.1'], ['0/1/2'])).toEqual({
    sources: ['1.1.1'],
    targets: ['0/1/2'],
  });

  const fromPa = relatedFocusAddresses(['1.1.1'], [], { deviceToGas });
  expect(fromPa.sources).toEqual(['1.1.1']);
  expect(fromPa.targets).toEqual(expect.arrayContaining(['0/1/2', '0/1/3']));

  const fromGa = relatedFocusAddresses([], ['0/1/2'], { gaToDevices });
  expect(fromGa.targets).toEqual(['0/1/2']);
  expect(fromGa.sources).toEqual(['1.1.1']);

  expect(relatedFocusAddresses([], [])).toEqual({ sources: [], targets: [] });
});

test('liftLeavesToAssociationBranches turns GA leaves into branches with devices', () => {
  const functions = buildFunctionTree(BUILDING, [
    { address: '0/1/2', name: 'Licht Küche Schalten', main: 1, sub: 1 },
  ]);
  const gaToDev = buildGaToDevicesMap(BUILDING, [{ address: '1.1.1', name: 'Aktor' }]);
  const lifted = liftLeavesToAssociationBranches(
    functions,
    leaf => (leaf.address ? gaToDev.get(leaf.address) : undefined),
    'assoc-ga',
  );
  const findById = (nodes: typeof lifted, id: string): (typeof lifted)[number] | undefined => {
    for (const n of nodes) {
      if (n.id === id) return n;
      const hit = findById(n.children ?? [], id);
      if (hit) return hit;
    }
    return undefined;
  };
  const gaBranch = findById(lifted, 'assoc-ga:0/1/2');
  expect(gaBranch?.label).toBe('0/1/2');
  expect(gaBranch?.leaves?.map(l => l.address)).toEqual(expect.arrayContaining(['1.1.1']));
});

test('buildFlatAssociationBranches and address-group tree share association leaves', () => {
  const resolve = (leaf: { address?: string }) =>
    leaf.address === '0/1/2' ? [{ address: '1.1.1', name: 'Aktor' }] : undefined;
  const flat = buildFlatAssociationBranches(
    [{ address: '0/1/2', name: 'Licht' }, { address: '9/9/9', name: 'None' }],
    resolve,
  );
  expect(flat).toHaveLength(1);
  expect(flat[0]!.leaves?.[0]?.address).toBe('1.1.1');
  expect(flat[0]!.branchRole).toBe('target');
  expect(flat[0]!.branchOption).toEqual(expect.objectContaining({ address: '0/1/2', name: 'Licht' }));

  const grouped = buildAddressGroupAssociationTree(
    [{ address: '0/1/2', name: 'Licht' }],
    { '0': 'Zentral', '0/1': 'Licht' },
    '/',
    resolve,
  );
  expect(grouped[0]?.label).toBe('0');
  const mid = grouped[0]?.children?.[0];
  expect(mid?.label).toBe('0/1');
  expect(mid?.children?.[0]?.id).toBe('assoc:0/1/2');
});

test('collectLeafAddresses dedupes the same GA under sibling devices', () => {
  const node = {
    id: 'devloc:0',
    label: 'EG',
    children: [
      {
        id: 'dev:0:1.1.1',
        label: 'Aktor A',
        leaves: [
          { address: '0/1/2', name: 'Schalten' },
          { address: '0/1/3', name: 'Status' },
        ],
      },
      {
        id: 'dev:0:1.1.2',
        label: 'Aktor B',
        leaves: [
          { address: '0/1/2', name: 'Schalten' },
          { address: '0/1/4', name: 'Dimmen' },
        ],
      },
    ],
  };
  expect(collectLeafAddresses(node)).toEqual(['0/1/2', '0/1/3', '0/1/4']);
});
