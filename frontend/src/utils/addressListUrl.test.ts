import { describe, expect, it } from 'vitest';
import { decodeAddressList, packAddressList } from './addressListUrl';

describe('packAddressList', () => {
  it('round-trips three-level, two-level, free and physical addresses', () => {
    const addresses = ['31/7/255', '0/0/0', '31/2047', '65535', '15.15.255', '1.1.1'];
    const packed = packAddressList(addresses);
    expect(packed!.startsWith('.')).toBe(true);
    expect(decodeAddressList(packed)).toEqual(addresses);
  });

  it('returns null when an entry is not a 16-bit address', () => {
    expect(packAddressList(['1/2/3', 'kitchen'])).toBeNull();
    expect(packAddressList(['32/0/0'])).toBeNull();
    expect(packAddressList(['1/8/0'])).toBeNull();
    expect(packAddressList(['16.0.1'])).toBeNull();
  });

  it('reads a literal comma list unchanged', () => {
    expect(decodeAddressList('1/2/3,4/5/6')).toEqual(['1/2/3', '4/5/6']);
    expect(decodeAddressList(null)).toEqual([]);
  });
});
