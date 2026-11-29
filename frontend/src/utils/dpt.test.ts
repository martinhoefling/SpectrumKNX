import { describe, expect, test } from 'vitest';
import { buildWriteDptOptions, COMMON_DPTS, formatDptCell, formatDptSubtitle } from './dpt';

describe('formatDptSubtitle', () => {
  test('strips the key prefix from a catalog label', () => {
    expect(formatDptSubtitle({ key: '5.001', label: '5.001 - Percent' })).toBe('Percent');
  });

  test('appends unit in parentheses when not already present', () => {
    expect(formatDptSubtitle({ key: '9.001', label: '9.001 - Temperature', unit: '°C' }))
      .toBe('Temperature (°C)');
  });

  test('does not duplicate an embedded unit', () => {
    expect(formatDptSubtitle({ key: '9.001', label: '9.001 - Temperature (°C)', unit: '°C' }))
      .toBe('Temperature (°C)');
  });

  test('falls back to the static designation catalog', () => {
    expect(formatDptSubtitle({ key: '9.001' })).toBe('Temperature (°C)');
  });
});

describe('formatDptCell', () => {
  test('builds key and subtitle with unit from main/sub/label/unit', () => {
    expect(formatDptCell({
      main: 9,
      sub: 1,
      label: '9.001 - Temperature',
      unit: '°C',
    })).toEqual({ key: '9.001', subtitle: 'Temperature (°C)' });
  });

  test('pads the subtype like filter keys', () => {
    expect(formatDptCell({ main: 5, sub: 1, label: '5.001 - Percent' }).key).toBe('5.001');
  });
});


describe('buildWriteDptOptions', () => {
  test('seeds common subtypes and bare main types when the catalog is empty', () => {
    const keys = buildWriteDptOptions().map(o => o.key);
    for (const key of COMMON_DPTS) expect(keys).toContain(key);
    // Bare Haupttypen sit before their subtypes.
    expect(keys).toContain('1');
    expect(keys).toContain('5');
    expect(keys).toContain('9');
    expect(keys.indexOf('5')).toBeLessThan(keys.indexOf('5.001'));
    expect(keys.indexOf('9')).toBeLessThan(keys.indexOf('9.001'));
  });

  test('merges project catalog subtypes with designations', () => {
    const options = buildWriteDptOptions([
      { main: 9, sub: 1, label: '9.001 - Temperature' },
      { main: 9, sub: 5, label: '9.005 - Wind speed' },
      { main: 5, sub: 1, label: '5.001 - Percent' },
    ]);
    const byKey = Object.fromEntries(options.map(o => [o.key, o.name]));
    expect(byKey['9.001']).toBe('Temperature'); // catalog label wins over COMMON
    expect(byKey['9.005']).toBe('Wind speed');
    expect(byKey['9.004']).toBe('Illuminance (lx)'); // from COMMON_DPTS
    expect(byKey['5.001']).toBe('Percent');
    expect(byKey['5']).toMatch(/subtypes/i);
    expect(byKey['9']).toMatch(/subtypes/i);
  });

  test('adds extras that are missing from the catalog', () => {
    const options = buildWriteDptOptions([], [{ main: 9, sub: 20 }]);
    expect(options.some(o => o.key === '9.020')).toBe(true);
    expect(options.some(o => o.key === '9')).toBe(true);
  });
});
