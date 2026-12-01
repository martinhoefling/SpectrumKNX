import { describe, expect, test } from 'vitest';
import { buildChartShareUrl, buildViewUrl, formatRel, parseViewUrl } from './viewUrl';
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

describe('buildChartShareUrl', () => {
  const frame = {
    legend: true,
    legendPlace: 'left' as const,
    stepped: false,
    dots: true,
    vlines: true,
    yScale: true,
    timeAxis: true,
    band: 'both' as const,
  };

  test('a live chart sticks the right edge and round-trips the frame', () => {
    const url = buildChartShareUrl({
      plot: ['1/2/3', '4/5/6'],
      hide: ['4/5/6'],
      fromOldest: false,
      follow: true,
      startIso: '2026-06-01T10:00:00.000Z',
      frame: { ...frame, legend: false, stepped: true, dots: false, vlines: false, yScale: false, timeAxis: false, band: 'chart' },
    });
    const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(q.get('chart')).toBe('1');
    expect(q.get('embed')).toBe('1');
    expect(q.get('follow')).toBe('1');
    expect(q.has('end')).toBe(false);
    expect(q.has('from')).toBe(false);
    const parsed = parseViewUrl(url.slice(url.indexOf('?')))!;
    expect(parsed.chart).toBe(true);
    expect(parsed.follow).toBe(true);
    expect(parsed.fromOldest).toBe(false);
    expect(parsed.range).toEqual({ kind: 'absolute', startTime: '2026-06-01T10:00:00.000Z', endTime: '' });
    expect(parsed.hide).toEqual(['4/5/6']);
    expect(parsed.frame).toEqual({
      legend: false,
      legendPlace: 'left',
      stepped: true,
      dots: false,
      vlines: false,
      yScale: false,
      timeAxis: false,
      band: 'chart',
    });
  });

  test('oldest-to-a-time and a right-band-only card', () => {
    const url = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: true,
      follow: false,
      endIso: '2026-06-01T12:00:00.000Z',
      frame: { ...frame, band: 'right' },
    });
    const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(q.get('from')).toBe('oldest');
    expect(q.get('band')).toBe('only');
    expect(q.has('start')).toBe(false);
    expect(q.has('follow')).toBe(false);
    const parsed = parseViewUrl(url.slice(url.indexOf('?')))!;
    expect(parsed.fromOldest).toBe(true);
    expect(parsed.follow).toBe(false);
    expect(parsed.frame?.band).toBe('right');
    expect(parsed.range).toEqual({ kind: 'absolute', startTime: '', endTime: '2026-06-01T12:00:00.000Z' });
  });

  test('lpos places the legend left, right, or inside the plot', () => {
    const base = '?view=viz&chart=1&from=oldest&follow=1';
    expect(parseViewUrl(base)?.frame?.legendPlace).toBe('left');
    expect(parseViewUrl(`${base}&lpos=right`)?.frame?.legendPlace).toBe('right');
    expect(parseViewUrl(`${base}&lpos=in-left`)?.frame?.legendPlace).toBe('in-left');
    expect(parseViewUrl(`${base}&lpos=in-right`)?.frame?.legendPlace).toBe('in-right');
    expect(parseViewUrl(`${base}&lpos=over-left`)?.frame?.legendPlace).toBe('over-left');
    expect(parseViewUrl(`${base}&lpos=over-right`)?.frame?.legendPlace).toBe('over-right');
    const url = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: true,
      follow: true,
      frame: { ...frame, legendPlace: 'in-right' },
    });
    expect(new URLSearchParams(url.slice(url.indexOf('?') + 1)).get('lpos')).toBe('in-right');
  });

  test('tint and per-series colours round-trip, and a bad index is dropped', () => {
    const tinted = buildChartShareUrl({
      plot: ['1/2/3', '4/5/6'],
      fromOldest: true,
      follow: true,
      frame: { ...frame, tint: 2 },
    });
    const tintQ = new URLSearchParams(tinted.slice(tinted.indexOf('?') + 1));
    expect(tintQ.get('tint')).toBe('2');
    expect(tintQ.has('col')).toBe(false);
    expect(parseViewUrl(tinted.slice(tinted.indexOf('?')))!.frame?.tint).toBe(2);

    const own = buildChartShareUrl({
      plot: ['1/2/3', '4/5/6'],
      fromOldest: true,
      follow: true,
      frame: { ...frame, colors: [0, 4] },
    });
    expect(parseViewUrl(own.slice(own.indexOf('?')))!.frame?.colors).toEqual([0, 4]);
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&tint=9')?.frame?.tint).toBeUndefined();
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&col=0,x')?.frame?.colors).toBeUndefined();
  });

  test('dots=marks does not turn series dots on', () => {
    const parsed = parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&dots=marks&band=1');
    expect(parsed?.frame?.dots).toBe(false);
    expect(parsed?.frame?.band).toBe('both');
    expect(parsed?.follow).toBe(true);
  });

  test('band width, transparent background and grid flags round-trip', () => {
    const url = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: true,
      follow: true,
      frame: { ...frame, bandMin: 240, clearBg: true, hGrid: false, vGrid: false },
    });
    const q = new URLSearchParams(url.slice(url.indexOf('?') + 1));
    expect(q.get('bandw')).toBe('240');
    expect(q.get('bg')).toBe('0');
    expect(q.get('hgrid')).toBe('0');
    expect(q.get('vgrid')).toBe('0');
    const parsed = parseViewUrl(url.slice(url.indexOf('?')))!;
    expect(parsed.frame?.bandMin).toBe(240);
    expect(parsed.frame?.clearBg).toBe(true);
    expect(parsed.frame?.hGrid).toBe(false);
    expect(parsed.frame?.vGrid).toBe(false);
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&bandw=no')?.frame?.bandMin).toBeUndefined();
    const legend = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: true,
      follow: true,
      frame: { ...frame, legendBg: false, legendValue: false, legendAlign: 'left' },
    });
    const lq = new URLSearchParams(legend.slice(legend.indexOf('?') + 1));
    expect(lq.get('lbg')).toBe('0');
    expect(lq.get('lval')).toBe('0');
    expect(lq.get('lalign')).toBe('left');
    const legendParsed = parseViewUrl(legend.slice(legend.indexOf('?')))!;
    expect(legendParsed.frame?.legendBg).toBe(false);
    expect(legendParsed.frame?.legendValue).toBe(false);
    expect(legendParsed.frame?.legendAlign).toBe('left');
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1')?.frame?.legendBg).toBeUndefined();
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&lalign=middle')?.frame?.legendAlign).toBeUndefined();
    expect(parseViewUrl('?view=viz&chart=1&from=oldest&follow=1&theme=light')?.theme).toBe('light');
  });

  test('follow=1 is the right edge, and left follows only with a span', () => {
    const rightOnly = parseViewUrl('?view=viz&chart=1&from=oldest&follow=1')!;
    expect(rightOnly.follow).toBe(true);
    expect(rightOnly.followLeft).toBe(false);

    const both = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: true,
      follow: true,
      followLeft: true,
      spanSeconds: 3600,
      frame,
    });
    const q = new URLSearchParams(both.slice(both.indexOf('?') + 1));
    expect(q.get('follow')).toBe('both');
    expect(q.get('span')).toBe('1h');
    expect(q.has('from')).toBe(false);
    expect(q.has('start')).toBe(false);
    const parsed = parseViewUrl(both.slice(both.indexOf('?')))!;
    expect(parsed.follow).toBe(true);
    expect(parsed.followLeft).toBe(true);
    expect(parsed.span).toBe(3600);

    const left = buildChartShareUrl({
      plot: ['1/2/3'],
      fromOldest: false,
      follow: false,
      followLeft: true,
      spanSeconds: 90 * 60,
      endIso: '2026-06-01T12:00:00.000Z',
      frame,
    });
    const lq = new URLSearchParams(left.slice(left.indexOf('?') + 1));
    expect(lq.get('follow')).toBe('left');
    expect(lq.get('span')).toBe('90m');
    expect(lq.get('end')).toBe('2026-06-01T12:00:00.000Z');
    const leftParsed = parseViewUrl(left.slice(left.indexOf('?')))!;
    expect(leftParsed.follow).toBe(false);
    expect(leftParsed.followLeft).toBe(true);
    expect(leftParsed.span).toBe(5400);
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
