import { describe, expect, test } from 'vitest';
import { resolvePlottedTargets } from './plottedTargets';

describe('resolvePlottedTargets', () => {
  test('no visualize toggles plots nothing without scanning telegrams', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: [],
      visualizedGas: [],
      telegrams: [{ source_address: '1.0.89', target_address: '1/1/2' }],
    })).toEqual([]);
  });

  test('plots explicit GAs with no project listing', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: [],
      visualizedGas: ['1/1/2'],
      telegrams: [],
    })).toEqual(['1/1/2']);
  });

  test('keeps visualized GAs that never appear in the buffer', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: [],
      visualizedGas: ['1/1/2', '2/2/2'],
      telegrams: [{ source_address: '1.0.89', target_address: '9/9/9' }],
    })).toEqual(['1/1/2', '2/2/2']);
  });

  test('source visu adds every GA that source addressed', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: ['1.0.89'],
      visualizedGas: [],
      telegrams: [
        { source_address: '1.0.89', target_address: '1/1/2' },
        { source_address: '1.0.89', target_address: '9/9/9' },
        { source_address: '9.9.9', target_address: '2/2/2' },
      ],
    })).toEqual(['1/1/2', '9/9/9']);
  });

  test('source visu plus explicit GAs unions both', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: ['1.0.89'],
      visualizedGas: ['3/3/3'],
      telegrams: [{ source_address: '1.0.89', target_address: '1/1/2' }],
    })).toEqual(['3/3/3', '1/1/2']);
  });

  test('allowedGas keeps only SP-matched GAs', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: ['1.0.89'],
      visualizedGas: ['3/3/3', '1/1/2'],
      telegrams: [
        { source_address: '1.0.89', target_address: '1/1/2' },
        { source_address: '1.0.89', target_address: '9/9/9' },
      ],
      allowedGas: ['1/1/2'],
    })).toEqual(['1/1/2']);
  });

  test('empty allowedGas plots nothing', () => {
    expect(resolvePlottedTargets({
      visualizedDevices: [],
      visualizedGas: ['1/1/2'],
      telegrams: [],
      allowedGas: [],
    })).toEqual([]);
  });
});
