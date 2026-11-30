import { describe, it, expect } from 'vitest';
import { buildRowKeys, patchRowKeys, rowKey } from './rowKeys';

const row = (n: number, raw: string | null = `r${n}`) => ({
  timestamp: `2026-01-01T00:00:${String(n).padStart(2, '0')}.000Z`,
  source_address: '1.1.1',
  target_address: '1/2/3',
  raw_hex: raw,
});

describe('rowKeys', () => {
  it('keys a row by its identity, independent of its position', () => {
    expect(rowKey(row(1), 0)).toBe(rowKey(row(1), 7));
    expect(rowKey(row(1), 0)).not.toBe(rowKey(row(2), 0));
  });

  it('tells rows without raw data apart by position', () => {
    const a = row(1, null);
    expect(rowKey(a, 0)).not.toBe(rowKey(a, 1));
    expect(buildRowKeys([row(1), a]).positional).toBe(true);
    expect(buildRowKeys([row(1), row(2)]).positional).toBe(false);
  });

  it('builds one key per row', () => {
    const rows = [row(3), row(2), row(1)];
    expect(buildRowKeys(rows).keys).toEqual(rows.map((r, i) => rowKey(r, i)));
  });

  describe('patchRowKeys', () => {
    it('carries the kept keys over on a prepend', () => {
      const prevRows = [row(2), row(1)];
      const prev = buildRowKeys(prevRows);
      const rows = [row(4), row(3), ...prevRows];

      const next = patchRowKeys(rows, prev, { prevFrom: 0, dest: 2, keep: 2 });
      expect(next).toEqual(buildRowKeys(rows));
      // The same strings, not rebuilt ones.
      expect(next?.keys[2]).toBe(prev.keys[0]);
      expect(next?.keys[3]).toBe(prev.keys[1]);
    });

    it('drops the keys of rows that left at the tail', () => {
      const prevRows = [row(3), row(2), row(1)];
      const prev = buildRowKeys(prevRows);
      const rows = [row(4), row(3), row(2)];

      const next = patchRowKeys(rows, prev, { prevFrom: 0, dest: 1, keep: 2 });
      expect(next).toEqual(buildRowKeys(rows));
    });

    it('handles rows dropped at the head and appended at the tail', () => {
      const prevRows = [row(1), row(2), row(3)];
      const prev = buildRowKeys(prevRows);
      const rows = [row(2), row(3), row(4)];

      const next = patchRowKeys(rows, prev, { prevFrom: 1, dest: 0, keep: 2 });
      expect(next).toEqual(buildRowKeys(rows));
    });

    it('refuses when the previous keys depend on position', () => {
      const prev = buildRowKeys([row(2), row(1, null)]);
      expect(patchRowKeys([row(3), row(2), row(1, null)], prev, { prevFrom: 0, dest: 1, keep: 2 })).toBeNull();
    });

    it('refuses when a new row has no raw data', () => {
      const prev = buildRowKeys([row(2), row(1)]);
      expect(patchRowKeys([row(3, null), row(2), row(1)], prev, { prevFrom: 0, dest: 1, keep: 2 })).toBeNull();
      expect(patchRowKeys([row(2), row(1), row(0, null)], prev, { prevFrom: 0, dest: 0, keep: 2 })).toBeNull();
    });

    it('refuses an edge that does not fit the lists', () => {
      const prev = buildRowKeys([row(2), row(1)]);
      const rows = [row(3), row(2), row(1)];
      expect(patchRowKeys(rows, prev, { prevFrom: 0, dest: 1, keep: 3 })).toBeNull();
      expect(patchRowKeys(rows, prev, { prevFrom: 1, dest: 1, keep: 2 })).toBeNull();
      expect(patchRowKeys(rows, prev, { prevFrom: -1, dest: 1, keep: 2 })).toBeNull();
    });
  });
});
