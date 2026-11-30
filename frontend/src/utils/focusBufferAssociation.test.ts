import { describe, expect, test } from 'vitest';
import {
  mergeFocusEntries,
  resolveFocusBufferAssociation,
  unionActiveAddresses,
} from './focusBufferAssociation';
import { tagListEdge } from './listEdge';

const t = (source: string, target: string) => ({ source_address: source, target_address: target });

describe('unionActiveAddresses', () => {
  test('skips empty lists and duplicates', () => {
    expect(unionActiveAddresses(['1.1.1'], undefined, ['1.1.1', '1.1.2'], [])).toEqual(['1.1.1', '1.1.2']);
  });
});

describe('resolveFocusBufferAssociation', () => {
  const buffer = [
    t('1.1.1', '1/1/1'),
    t('1.1.1', '1/1/2'),
    t('1.1.2', '1/1/2'),
    t('1.1.3', '9/9/9'),
  ];

  test('nothing toggled lists every PA and GA in the buffer', () => {
    const listed = resolveFocusBufferAssociation({
      telegrams: buffer,
      activeSources: [],
      activeTargets: [],
    });
    expect(listed.sources.sort()).toEqual(['1.1.1', '1.1.2', '1.1.3']);
    expect(listed.targets.sort()).toEqual(['1/1/1', '1/1/2', '9/9/9']);
  });

  test('active targets restrict sources to counterparts; all buffer GAs stay until a source is active', () => {
    const listed = resolveFocusBufferAssociation({
      telegrams: buffer,
      activeSources: [],
      activeTargets: ['1/1/2'],
    });
    expect(listed.sources.sort()).toEqual(['1.1.1', '1.1.2']);
    expect(listed.targets.sort()).toEqual(['1/1/1', '1/1/2', '9/9/9']);
  });

  test('active sources restrict targets to counterparts', () => {
    const listed = resolveFocusBufferAssociation({
      telegrams: buffer,
      activeSources: ['1.1.1'],
      activeTargets: [],
    });
    expect(listed.sources.sort()).toEqual(['1.1.1', '1.1.2', '1.1.3']);
    expect(listed.targets.sort()).toEqual(['1/1/1', '1/1/2']);
  });

  test('pins own-side toggles that have buffer telegrams but no counterpart', () => {
    const listed = resolveFocusBufferAssociation({
      telegrams: buffer,
      activeSources: ['1.1.1'],
      activeTargets: ['9/9/9'],
    });
    expect(listed.sources).toContain('1.1.1');
    expect(listed.sources).toContain('1.1.3');
    expect(listed.targets).toContain('9/9/9');
    expect(listed.targets).toContain('1/1/1');
    expect(listed.targets).toContain('1/1/2');
  });

  test('does not list toggles that have no telegram in the buffer', () => {
    expect(resolveFocusBufferAssociation({
      telegrams: buffer,
      activeSources: ['9.9.9'],
      activeTargets: ['0/0/1'],
    })).toEqual({
      sources: ['1.1.1', '1.1.2', '1.1.3'],
      targets: ['1/1/1', '1/1/2', '9/9/9'],
    });
    expect(resolveFocusBufferAssociation({
      telegrams: [],
      activeSources: ['1.1.1'],
      activeTargets: ['0/0/1'],
    })).toEqual({ sources: [], targets: [] });
  });

  test('follows a tagged live prepend without dropping known addresses', () => {
    const prev = [t('1.1.1', '1/1/1')];
    const next = tagListEdge([t('1.1.2', '1/1/2'), ...prev], prev, 0, 1, 1);
    const first = resolveFocusBufferAssociation({ telegrams: prev, activeSources: [], activeTargets: [] });
    expect(first.sources).toEqual(['1.1.1']);
    const second = resolveFocusBufferAssociation({ telegrams: next, activeSources: [], activeTargets: [] });
    expect(second.sources.sort()).toEqual(['1.1.1', '1.1.2']);
    expect(second.targets.sort()).toEqual(['1/1/1', '1/1/2']);
  });
});

describe('mergeFocusEntries', () => {
  test('keeps project name and synthesizes buffer-only rows', () => {
    expect(mergeFocusEntries(
      [{ address: '1/1/1', name: 'Light', main: 1, sub: 1 }],
      ['1/1/1', '9/9/9'],
    )).toEqual([
      { address: '1/1/1', name: 'Light', main: 1, sub: 1 },
      { address: '9/9/9', name: '' },
    ]);
  });
});
