import { describe, it, expect } from 'vitest';
import {
  anyChartGrouping,
  buildChartGroupIndex,
  gaHierarchyParent,
  groupSeriesIntoSections,
  majoritySourceByGa,
  partitionChartsByOuterGroup,
  paLineParent,
  sectionBoundaryIndices,
  sectionForGa,
  leafDirectParents,
} from './chartGrouping';
import type { ChartBucket, ChartSeries } from '../hooks/useChartData';
import type { NestedFilterNode } from './filterProjectTrees';
import type { BuildingData } from '../components/BuildingOverlay';

const series = (address: string): ChartSeries => ({
  address, name: address, data: [1], real: [true], keys: ['k'], views: [{ value_numeric: 1 }],
});

describe('paLineParent / gaHierarchyParent', () => {
  it('joins area and line for the Lines path', () => {
    expect(paLineParent('1.2.10', { '1': 'Area 1', '1.2': 'Line EG' })).toEqual({
      key: '1.2', label: 'Area 1 / Line EG',
    });
  });

  it('joins main and middle for the Hierarchy path', () => {
    expect(gaHierarchyParent('0/1/5', { '0': 'Zentral', '0/1': 'Licht' })).toEqual({
      key: '0/1', label: 'Zentral / Licht',
    });
  });
});

describe('majoritySourceByGa', () => {
  it('picks the most frequent source per GA', () => {
    const out = majoritySourceByGa([
      { target_address: '1/1/1', source_address: '1.1.1' },
      { target_address: '1/1/1', source_address: '1.1.2' },
      { target_address: '1/1/1', source_address: '1.1.2' },
    ]);
    expect(out.get('1/1/1')).toBe('1.1.2');
  });
});

describe('leafDirectParents', () => {
  const tree: NestedFilterNode[] = [{
    id: 'loc:0',
    label: 'Floor',
    children: [{
      id: 'loc:0/0',
      label: 'Room A',
      leaves: [{ address: '1.1.1', name: 'Dev' }],
    }],
  }];

  it('keeps only the direct parent', () => {
    expect(leafDirectParents(tree).get('1.1.1')).toEqual({
      key: 'loc:0/0', label: 'Room A',
    });
  });
});

describe('buildChartGroupIndex + sections', () => {
  const building: BuildingData = {
    status: 'ok',
    tree: [{
      kind: 'space',
      name: 'Floor',
      type: 'Floor',
      spaces: [{
        kind: 'space',
        name: 'Room',
        type: 'Room',
        spaces: [],
        devices: [{
          address: '1.1.1',
          name: 'Actuator',
          manufacturer: '',
          hardware: '',
          channels: [],
          kos: [{
            number: 1,
            name: 'KO',
            text: '',
            function_text: '',
            dpts: [],
            flags: { transmit: true },
            group_addresses: [{ address: '1/1/1', name: 'Light' }],
          }],
        }],
        functions: [{
          id: 'fn1',
          name: 'Lighting',
          type: 'Light',
          type_name: 'Light',
          group_addresses: [{ address: '1/1/1', name: 'Light' }],
        }],
      }],
      devices: [],
      functions: [],
    }],
    unassigned_devices: [],
    trades: [{
      kind: 'trade',
      id: 't1',
      name: 'HVAC',
      number: '1',
      devices: ['1.1.1'],
      trades: [],
    }],
  };

  it('resolves source from project KO links', () => {
    const index = buildChartGroupIndex(
      building,
      [{ address: '1.1.1', name: 'Actuator' }],
      [{ address: '1/1/1', name: 'Light' }],
      { '1.1': 'Line 1' },
      { '1/1': 'Lights' },
      [],
    );
    expect(index.gaToSource.get('1/1/1')).toBe('1.1.1');
    expect(sectionForGa('1/1/1', 'source', index).label).toBe('1.1.1 Actuator');
    expect(sectionForGa('1/1/1', 'line', index)).toEqual({ key: '1.1', label: '1 / Line 1' });
    expect(sectionForGa('1/1/1', 'hierarchy', index)).toEqual({ key: '1/1', label: '1 / Lights' });
    expect(sectionForGa('1/1/1', 'location', index).label).toBe('Room');
    expect(sectionForGa('1/1/1', 'trades', index).label).toBe('HVAC');
    expect(sectionForGa('1/1/1', 'function', index).label).toBe('Lighting');
    expect(sectionForGa('9/9/9', 'function', index).label).toBe('none');
  });

  it('falls back to telegram majority when project has no link', () => {
    const index = buildChartGroupIndex(
      null,
      [{ address: '2.2.2', name: 'Other' }],
      [{ address: '9/9/9', name: 'X' }],
      { '2': 'Area 2', '2.2': 'Line 2' },
      {},
      [
        { target_address: '9/9/9', source_address: '2.2.2' },
        { target_address: '9/9/9', source_address: '2.2.2' },
      ],
    );
    expect(index.gaToSource.get('9/9/9')).toBe('2.2.2');
    expect(sectionForGa('9/9/9', 'line', index)).toEqual({ key: '2.2', label: 'Area 2 / Line 2' });
  });

  it('groups and orders series by section', () => {
    const index = buildChartGroupIndex(
      null,
      [
        { address: '1.1.1', name: 'A' },
        { address: '1.1.2', name: 'B' },
      ],
      [],
      {},
      { '1': 'M1', '1/1': 'G1', '2': 'M2', '2/2': 'G2' },
      [
        { target_address: '1/1/1', source_address: '1.1.1' },
        { target_address: '2/2/1', source_address: '1.1.2' },
        { target_address: '1/1/2', source_address: '1.1.1' },
      ],
    );
    const sections = groupSeriesIntoSections(
      [series('2/2/1'), series('1/1/2'), series('1/1/1')],
      'hierarchy',
      index,
    );
    expect(sections.map(s => s.label)).toEqual(['M1 / G1', 'M2 / G2']);
    expect(sections[0].series.map(s => s.address)).toEqual(['1/1/1', '1/1/2']);
    expect(sectionBoundaryIndices(sections)).toEqual([2]);
  });

  it('sorts subgroups by address, and placeholder sections last', () => {
    const index = buildChartGroupIndex(
      null,
      [
        { address: '1.1.10', name: 'Late' },
        { address: '1.1.2', name: 'Early' },
      ],
      [],
      {},
      {},
      [
        { target_address: '1/1/10', source_address: '1.1.10' },
        { target_address: '1/1/2', source_address: '1.1.2' },
      ],
    );
    const sections = groupSeriesIntoSections(
      [series('9/9/9'), series('1/1/10'), series('1/1/2')],
      'source',
      index,
    );
    expect(sections.map(s => s.label)).toEqual(['1.1.2 Early', '1.1.10 Late', 'unknown']);
  });

  it('partitions metric charts into outer attribute sections', () => {
    const index = buildChartGroupIndex(
      null,
      [
        { address: '1.1.1', name: 'A' },
        { address: '2.2.2', name: 'B' },
      ],
      [],
      {},
      {},
      [
        { target_address: '1/1/1', source_address: '1.1.1' },
        { target_address: '2/2/1', source_address: '2.2.2' },
      ],
    );
    const bucket = (unit: string, addresses: string[]): ChartBucket => ({
      unit,
      isBinary: false,
      isEvents: false, isScenes: false,
      timestamps: [1],
      series: addresses.map(address => series(address)),
    });
    const items = [
      { key: 'c', bucket: bucket('°C', ['2/2/1', '1/1/1']) },
      { key: 'bin', bucket: { ...bucket('binary', ['1/1/1']), isBinary: true } },
    ];
    const outer = partitionChartsByOuterGroup(items, 'source', index);
    expect(outer.map(s => s.label)).toEqual(['1.1.1 A', '2.2.2 B']);
    expect(outer[0].items.map(i => i.key)).toEqual(['1.1.1::c', '1.1.1::bin']);
    expect(outer[0].items[0].bucket.series.map(s => s.address)).toEqual(['1/1/1']);
    expect(outer[1].items.map(i => i.bucket.unit)).toEqual(['°C']);
  });
});

describe('anyChartGrouping', () => {
  it('is off only while the header and every chart stay on no grouping', () => {
    expect(anyChartGrouping('none', {})).toBe(false);
    expect(anyChartGrouping('none', { c: 'none' })).toBe(false);
    expect(anyChartGrouping('source', { c: 'none' })).toBe(true);
    expect(anyChartGrouping('none', { c: 'line' })).toBe(true);
  });
});
