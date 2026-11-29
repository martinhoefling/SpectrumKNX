import { describe, expect, test } from 'vitest';
import { resolvePlottedTargets } from './plottedTargets';

describe('resolvePlottedTargets', () => {
  test('plots nothing when Focus Targets list is empty', () => {
    expect(resolvePlottedTargets({
      focusTargetsListed: [],
      visualizedDevices: ['1.0.89'],
      visualizedGas: ['1/1/2'],
      telegrams: [{ source_address: '1.0.89', target_address: '1/1/2' }],
    })).toEqual([]);
  });

  test('keeps visualized GAs that are listed in Focus Targets', () => {
    expect(resolvePlottedTargets({
      focusTargetsListed: ['1/1/2', '3/3/3'],
      visualizedDevices: [],
      visualizedGas: ['1/1/2', '2/2/2'],
      telegrams: [],
    })).toEqual(['1/1/2']);
  });

  test('source visu adds listed GAs from that source\'s telegrams (Focus checkbox irrelevant)', () => {
    expect(resolvePlottedTargets({
      focusTargetsListed: ['1/1/2', '2/2/2'],
      visualizedDevices: ['1.0.89'],
      visualizedGas: [],
      telegrams: [
        { source_address: '1.0.89', target_address: '1/1/2' },
        { source_address: '1.0.89', target_address: '9/9/9' }, // not in Focus Targets list
        { source_address: '9.9.9', target_address: '2/2/2' }, // source visu off
      ],
    })).toEqual(['1/1/2']);
  });

  test('source visu alone does not plot a GA outside the Focus Targets list', () => {
    expect(resolvePlottedTargets({
      focusTargetsListed: ['1/1/1'],
      visualizedDevices: ['1.0.89'],
      visualizedGas: [],
      telegrams: [{ source_address: '1.0.89', target_address: '1/1/2' }],
    })).toEqual([]);
  });
});
