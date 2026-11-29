import { describe, expect, test } from 'vitest';
import { buildViewUrl, formatRel, parseViewUrl } from './viewUrl';
import { DEFAULT_FILTERS } from '../types/filters';

describe('parseViewUrl', () => {
  test('returns null without view=viz', () => {
    expect(parseViewUrl('')).toBeNull();
    expect(parseViewUrl('?plot=1/2/3&rel=24h')).toBeNull();
  });

  test('returns null without a usable range', () => {
    expect(parseViewUrl('?view=viz&plot=1/2/3')).toBeNull();
    expect(parseViewUrl('?view=viz&rel=abc')).toBeNull();
    expect(parseViewUrl('?view=viz&rel=0h')).toBeNull();
  });

  test('parses a relative view with filters', () => {
    const v = parseViewUrl('?view=viz&plot=1/2/3,1/2/4&src=1.1.5&tgt=1/2/3&type=Write&dir=Outgoing,bogus&dpt=1.001,9&before=500&after=1000&rel=24h&limit=5000');
    expect(v).not.toBeNull();
    expect(v!.plot).toEqual(['1/2/3', '1/2/4']);
    expect(v!.range).toEqual({ kind: 'relative', seconds: 86400 });
    expect(v!.filters.sources).toEqual(['1.1.5']);
    expect(v!.filters.targets).toEqual(['1/2/3']);
    expect(v!.filters.types).toEqual(['Write']);
    expect(v!.filters.directions).toEqual(['Outgoing']);
    expect(v!.filters.dpts).toEqual(['1.001', '9']);
    expect(v!.filters.deltaBeforeMs).toBe(500);
    expect(v!.filters.deltaAfterMs).toBe(1000);
    // Legacy URLs without qf_* copy the max into the applied QF window.
    expect(v!.filters.qfDeltaBeforeMs).toBe(500);
    expect(v!.filters.qfDeltaAfterMs).toBe(1000);
    expect(v!.limit).toBe(5000);
    expect(v!.embed).toBe(false);
  });

  test('parses an absolute view and embed options', () => {
    const v = parseViewUrl('?view=viz&start=2026-01-01T00:00&end=2026-01-02T00:00&embed=1&refresh=60&theme=dark');
    expect(v!.range).toEqual({ kind: 'absolute', startTime: '2026-01-01T00:00', endTime: '2026-01-02T00:00' });
    expect(v!.embed).toBe(true);
    expect(v!.refresh).toBe(60);
    expect(v!.theme).toBe('dark');
  });

  test('parses OR source/target relation', () => {
    const v = parseViewUrl('?view=viz&rel=1h&src=1.1.5&tgt=1/2/3&rel_st=OR');
    expect(v!.filters.sourceTargetRelation).toBe('OR');
  });

  test('qfDeltaContextEnabled defaults true and honors delta_off=1 (#318)', () => {
    expect(parseViewUrl('?view=viz&rel=1h&before=500')!.filters.qfDeltaContextEnabled).toBe(true);
    expect(parseViewUrl('?view=viz&rel=1h&before=500')!.filters.deltaContextEnabled).toBe(true);
    const disabled = parseViewUrl('?view=viz&rel=1h&before=500&delta_off=1');
    expect(disabled!.filters.qfDeltaContextEnabled).toBe(false);
    expect(disabled!.filters.deltaContextEnabled).toBe(true); // SP Power independent
    expect(disabled!.filters.deltaBeforeMs).toBe(500); // stored value survives being disabled
  });

  test('delta_max_off disables only the sidepanel category Power', () => {
    const v = parseViewUrl('?view=viz&rel=1h&before=500&delta_max_off=1');
    expect(v!.filters.deltaContextEnabled).toBe(false);
    expect(v!.filters.qfDeltaContextEnabled).toBe(true);
  });

  test('qf_before without a sidepanel max is not clamped to 0', () => {
    const v = parseViewUrl('?view=viz&rel=1h&qf_before=500&qf_after=250');
    expect(v!.filters.deltaBeforeMs).toBe(0);
    expect(v!.filters.qfDeltaBeforeMs).toBe(500);
    expect(v!.filters.qfDeltaAfterMs).toBe(250);
  });

  test('SP Time-Delta in play clamps qf_before down to the max', () => {
    const v = parseViewUrl('?view=viz&rel=1h&type=Write&before=200&qf_before=500');
    expect(v!.filters.deltaBeforeMs).toBe(200);
    expect(v!.filters.qfDeltaBeforeMs).toBe(200);
  });
});

describe('buildViewUrl', () => {
  test('round-trips through parseViewUrl', () => {
    const state = {
      plot: ['1/2/3', '4/5/6'],
      filters: {
        ...DEFAULT_FILTERS,
        sources: ['1.1.5'],
        targets: ['1/2/3'],
        types: ['Write', 'Response'],
        directions: ['Incoming'],
        dpts: ['9.001'],
        deltaBeforeMs: 250,
        deltaAfterMs: 0,
        // All filters combine with AND now (#275); `rel_st` is no longer written,
        // so only AND round-trips. Old OR links are covered separately below.
        sourceTargetRelation: 'AND' as const,
      },
      range: { kind: 'relative' as const, seconds: 6 * 3600 },
      limit: 10000,
    };
    const url = buildViewUrl(state);
    const parsed = parseViewUrl(url.slice(url.indexOf('?')));
    expect(parsed).not.toBeNull();
    expect(parsed!.plot).toEqual(state.plot);
    expect(parsed!.filters).toEqual(state.filters);
    expect(parsed!.range).toEqual(state.range);
    expect(parsed!.limit).toBe(state.limit);
  });

  test('omits defaults for a minimal view', () => {
    const url = buildViewUrl({
      plot: ['1/2/3'],
      filters: DEFAULT_FILTERS,
      range: { kind: 'relative', seconds: 3600 },
    });
    expect(url).toContain('view=viz');
    expect(url).toContain('rel=1h');
    expect(url).not.toContain('src=');
    expect(url).not.toContain('dir=');
    expect(url).not.toContain('before=');
    expect(url).not.toContain('limit=');
    expect(url).not.toContain('rel_st=');
    expect(url).not.toContain('delta_off='); // enabled is the default (#318)
  });

  test('writes delta_off=1 only when the QF applied window is disabled', () => {
    const url = buildViewUrl({
      plot: [],
      filters: { ...DEFAULT_FILTERS, deltaBeforeMs: 500, qfDeltaContextEnabled: false },
      range: { kind: 'relative', seconds: 3600 },
    });
    expect(url).toContain('delta_off=1');
    expect(url).not.toContain('delta_max_off=');
    expect(parseViewUrl(url.slice(url.indexOf('?')))!.filters.qfDeltaContextEnabled).toBe(false);
  });

  test('writes delta_max_off=1 only when the sidepanel category Power is off', () => {
    const url = buildViewUrl({
      plot: [],
      filters: {
        ...DEFAULT_FILTERS,
        deltaBeforeMs: 500,
        deltaContextEnabled: false,
        qfDeltaContextEnabled: true,
      },
      range: { kind: 'relative', seconds: 3600 },
    });
    expect(url).toContain('delta_max_off=1');
    expect(url).not.toContain('delta_off=');
    expect(parseViewUrl(url.slice(url.indexOf('?')))!.filters.deltaContextEnabled).toBe(false);
  });

  test('round-trips two OR filter sets and master-off', () => {
    const a = { ...DEFAULT_FILTERS, sources: ['1.1.1'] };
    const b = { ...DEFAULT_FILTERS, targets: ['0/1/2'] };
    const sets = [
      { id: 'fs-a', name: 'Licht', enabled: true, filters: a },
      { id: 'fs-b', name: 'HVAC', enabled: false, filters: b },
    ];
    const url = buildViewUrl({
      plot: ['1/2/3'],
      filters: a,
      filterSets: sets,
      activeFilterSetId: 'fs-b',
      filtersEnabled: false,
      range: { kind: 'relative', seconds: 3600 },
    });
    expect(url).toContain('filters_off=1');
    expect(url).toContain('f0_src=1.1.1');
    expect(url).toContain('f1_en=0');
    const parsed = parseViewUrl(url.slice(url.indexOf('?')))!;
    expect(parsed.filtersEnabled).toBe(false);
    expect(parsed.filterSets).toHaveLength(2);
    expect(parsed.filterSets![0]!.filters.sources).toEqual(['1.1.1']);
    expect(parsed.filterSets![1]!.enabled).toBe(false);
    expect(parsed.activeFilterSetId).toBe(parsed.filterSets![1]!.id);
  });

  test('round-trips a QF window with no sidepanel max', () => {
    const url = buildViewUrl({
      plot: [],
      filters: { ...DEFAULT_FILTERS, qfDeltaBeforeMs: 500, qfDeltaAfterMs: 250 },
      range: { kind: 'relative', seconds: 3600 },
    });
    const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(q.get('qf_before')).toBe('500');
    expect(q.get('qf_after')).toBe('250');
    expect(q.has('before')).toBe(false);
    expect(q.has('after')).toBe(false);
    const parsed = parseViewUrl(url.slice(url.indexOf('?')));
    expect(parsed!.filters.qfDeltaBeforeMs).toBe(500);
    expect(parsed!.filters.qfDeltaAfterMs).toBe(250);
  });

  test('absolute ranges keep datetime-local strings', () => {
    const url = buildViewUrl({
      plot: [],
      filters: DEFAULT_FILTERS,
      range: { kind: 'absolute', startTime: '2026-01-01T00:00', endTime: '' },
    });
    const parsed = parseViewUrl(url.slice(url.indexOf('?')));
    expect(parsed!.range).toEqual({ kind: 'absolute', startTime: '2026-01-01T00:00', endTime: '' });
  });
});

describe('formatRel', () => {
  test('picks the largest evenly-dividing unit', () => {
    expect(formatRel(86400)).toBe('1d');
    expect(formatRel(7 * 86400)).toBe('7d');
    expect(formatRel(6 * 3600)).toBe('6h');
    expect(formatRel(90 * 60)).toBe('90m');
    expect(formatRel(45)).toBe('45s');
  });
});
