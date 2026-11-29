import { describe, expect, it } from 'vitest';
import {
  bucketOverview,
  bucketOverviewByTime,
  overviewSample,
  paintOverviewColumns,
  paintOverviewHorizontal,
  type OverviewInput,
  type OverviewPainter,
  type OverviewSample,
  type OverviewTheme,
} from './bufferOverview';

const theme: OverviewTheme = { accent: '#accent', warning: '#warn', dim: '#dim' };
const wash = (color: string, pct = 55) => `color-mix(in srgb, ${color} ${pct}%, transparent)`;

const row = (patch: Partial<OverviewInput> = {}): OverviewInput => ({
  markColor: null,
  sourceColor: null,
  targetColor: null,
  marked: false,
  selected: false,
  context: false,
  ...patch,
});

const sample = (input: OverviewInput): OverviewSample => {
  const out: OverviewSample = { mark: null, source: null, wash: null };
  overviewSample(input, theme, out);
  return out;
};

describe('overviewSample', () => {
  it('leaves an unmarked row empty — zebra is not a wash', () => {
    expect(sample(row())).toEqual({ mark: null, source: null, wash: null });
  });

  it('puts a device colour wash on the source stripe only', () => {
    expect(sample(row({ sourceColor: '#src' }))).toEqual({
      mark: null, source: wash('#src'), wash: null,
    });
  });

  it('puts a group-address wash on the row wash and on a device without its own colour', () => {
    expect(sample(row({ targetColor: '#ga' }))).toEqual({
      mark: null, source: wash('#ga'), wash: wash('#ga'),
    });
  });

  it('draws a set row colour as its wash, ahead of the group-address colour', () => {
    expect(sample(row({ markColor: '#row', targetColor: '#ga' }))).toEqual({
      mark: null, source: wash('#row'), wash: wash('#row'),
    });
  });

  it('keeps a device wash when the row also has a wash', () => {
    expect(sample(row({ sourceColor: '#src', targetColor: '#ga' }))).toEqual({
      mark: null, source: wash('#src'), wash: wash('#ga'),
    });
  });

  it('draws a colourless rail mark as a full-width dim tick', () => {
    expect(sample(row({ marked: true }))).toEqual({
      mark: '#dim', source: null, wash: null,
    });
  });

  it('draws a marked row colour solid and leaves the other stripes as washes', () => {
    expect(sample(row({ marked: true, markColor: '#row', targetColor: '#ga', sourceColor: '#src' }))).toEqual({
      mark: '#row', source: wash('#src'), wash: wash('#row'),
    });
  });

  it('uses the selection wash for the row wash and not the mark tick', () => {
    expect(sample(row({ selected: true, targetColor: '#ga' }))).toEqual({
      mark: null, source: wash('#accent', 55), wash: wash('#accent', 55),
    });
    expect(sample(row({ selected: true, latest: true, markColor: '#row' })).mark).toBeNull();
    expect(sample(row({ selected: true, latest: true })).wash).toBe(wash('#accent', 80));
  });

  it('uses the context wash and not the address colour', () => {
    const sampled = sample(row({ context: true, targetColor: '#ga' }));
    expect(sampled.wash).toBe(wash('#warn', 60));
    expect(sampled.source).toBe(wash('#warn', 60));
    expect(sampled.mark).toBeNull();
  });

  it('dims the side-panel context wash', () => {
    const sampled = sample(row({ context: true, contextDimmed: true, targetColor: '#ga' }));
    expect(sampled.wash).toBe(wash('#warn', 35));
    expect(sampled.source).toBe(sampled.wash);
  });

  it('keeps a marked tick solid while the context wash stays dimmed', () => {
    expect(sample(row({
      context: true,
      contextDimmed: true,
      marked: true,
      markColor: '#row',
      targetColor: '#ga',
      sourceColor: '#src',
    }))).toEqual({ mark: '#row', source: wash('#src'), wash: wash('#warn', 35) });
  });
});

describe('bucketOverview', () => {
  it('stretches one row across the bar', () => {
    const columns = bucketOverview(1, 4, (_i, out) => {
      out.mark = '#m';
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#m', '#m', '#m', '#m']);
    expect(columns.source).toEqual([null, null, null, null]);
  });

  it('keeps the first colour when several rows share a pixel', () => {
    const columns = bucketOverview(4, 1, (i, out) => {
      out.mark = i === 0 ? '#first' : '#later';
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#first']);
  });

  it('does not let an empty row cover a later colour in the same pixel', () => {
    const columns = bucketOverview(2, 1, (i, out) => {
      out.mark = i === 1 ? '#hit' : null;
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#hit']);
  });
});

describe('paintOverviewColumns', () => {
  it('draws source and wash as side-by-side stripes when there is no mark', () => {
    const fills: { color: string; x: number; y: number; w: number }[] = [];
    const ctx: OverviewPainter = {
      fillStyle: '',
      clearRect() {},
      fillRect(x, y, w) {
        fills.push({ color: String(this.fillStyle), x, y, w });
      },
    };
    paintOverviewColumns(ctx, 8, 1, {
      mark: [null],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#s', x: 3, y: 0, w: 3 },
      { color: '#w', x: 6, y: 0, w: 2 },
    ]);
  });

  it('draws a rail mark as a full-width tick over the other stripes', () => {
    const fills: { color: string; x: number; y: number; w: number }[] = [];
    const ctx: OverviewPainter = {
      fillStyle: '',
      clearRect() {},
      fillRect(x, y, w) {
        fills.push({ color: String(this.fillStyle), x, y, w });
      },
    };
    paintOverviewColumns(ctx, 8, 1, {
      mark: ['#m'],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#m', x: 0, y: 0, w: 8 },
    ]);
  });
});

describe('paintOverviewHorizontal', () => {
  it('stacks source and wash top-to-bottom when there is no mark', () => {
    const fills: { color: string; x: number; y: number; h: number }[] = [];
    const ctx: OverviewPainter = {
      fillStyle: '',
      clearRect() {},
      fillRect(x, y, _w, h) {
        fills.push({ color: String(this.fillStyle), x, y, h });
      },
    };
    paintOverviewHorizontal(ctx, 1, 8, {
      mark: [null],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#s', x: 0, y: 3, h: 3 },
      { color: '#w', x: 0, y: 6, h: 2 },
    ]);
  });

  it('draws a rail mark as a full-height tick', () => {
    const fills: { color: string; x: number; y: number; h: number }[] = [];
    const ctx: OverviewPainter = {
      fillStyle: '',
      clearRect() {},
      fillRect(x, y, _w, h) {
        fills.push({ color: String(this.fillStyle), x, y, h });
      },
    };
    paintOverviewHorizontal(ctx, 1, 8, {
      mark: ['#m'],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#m', x: 0, y: 0, h: 8 },
    ]);
  });
});

describe('bucketOverviewByTime', () => {
  it('places samples on the time axis and keeps the first colour in a bin', () => {
    const columns = bucketOverviewByTime(
      3,
      10,
      0,
      1000,
      i => [100, 100, 900][i]!,
      (i, out) => {
        out.mark = i === 0 ? '#first' : i === 1 ? '#later' : '#end';
        out.source = null;
        out.wash = null;
      },
    );
    expect(columns.mark[1]).toBe('#first');
    expect(columns.mark[9]).toBe('#end');
  });
});
