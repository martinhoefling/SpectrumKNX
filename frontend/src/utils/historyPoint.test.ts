import { describe, it, expect, beforeEach } from 'vitest';
import { DEFAULT_POINT_OFFSETS, loadPointOffsets, pointRange, savePointOffsets, toLocalInput } from './historyPoint';

describe('history time point ± offset (#566)', () => {
  beforeEach(() => localStorage.clear());

  it('builds the range around the point', () => {
    const r = pointRange('2026-11-20T14:03:27', { beforeValue: 1, beforeUnit: 'hours', afterValue: 30, afterUnit: 'minutes' })!;
    expect(r.startTime).toBe('2026-11-20T13:03:27');
    expect(r.endTime).toBe('2026-11-20T14:33:27');
    expect(r.pointMs).toBe(new Date('2026-11-20T14:03:27').getTime());
  });

  it('accepts a point without seconds and zero offsets', () => {
    const r = pointRange('2026-11-20T14:03', { beforeValue: 0, beforeUnit: 'seconds', afterValue: 90, afterUnit: 'seconds' })!;
    expect(r.startTime).toBe('2026-11-20T14:03:00');
    expect(r.endTime).toBe('2026-11-20T14:04:30');
  });

  it('rejects an empty or invalid point', () => {
    expect(pointRange('', DEFAULT_POINT_OFFSETS)).toBeNull();
    expect(pointRange('not a time', DEFAULT_POINT_OFFSETS)).toBeNull();
  });

  it('remembers the offsets and sanitizes what it reads', () => {
    expect(loadPointOffsets()).toEqual(DEFAULT_POINT_OFFSETS);
    savePointOffsets({ beforeValue: 10, beforeUnit: 'seconds', afterValue: 5, afterUnit: 'seconds' });
    expect(loadPointOffsets()).toEqual({ beforeValue: 10, beforeUnit: 'seconds', afterValue: 5, afterUnit: 'seconds' });
    localStorage.setItem('spectrum-knx.historyPointOffsets', JSON.stringify({ beforeValue: -1, beforeUnit: 'days' }));
    expect(loadPointOffsets()).toEqual(DEFAULT_POINT_OFFSETS);
  });

  it('formats local times with seconds', () => {
    expect(toLocalInput(new Date('2026-01-02T03:04:05').getTime())).toBe('2026-01-02T03:04:05');
  });
});
