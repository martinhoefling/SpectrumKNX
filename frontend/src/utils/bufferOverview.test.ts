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
  const out: OverviewSample = { mark: null, rowColor: null, source: null, wash: null };
  overviewSample(input, theme, out);
  return out;
};

describe('overviewSample', () => {
  it('leaves an unmarked row empty — zebra is not a wash', () => {
    expect(sample(row())).toEqual({ mark: null, rowColor: null, source: null, wash: null });
  });

  it('puts a device colour wash on the source stripe only', () => {
    expect(sample(row({ sourceColor: '#src' }))).toEqual({
      mark: null, rowColor: null, source: wash('#src'), wash: null,
    });
  });

  it('puts a group-address wash on the row wash and on a device without its own colour', () => {
    expect(sample(row({ targetColor: '#ga' }))).toEqual({
      mark: null, rowColor: null, source: wash('#ga'), wash: wash('#ga'),
    });
  });

  it('puts an explicit row colour on the row-colour and wash stripes at PA/GA strength', () => {
    expect(sample(row({ markColor: '#row' }))).toEqual({
      mark: null, rowColor: wash('#row'), source: wash('#row'), wash: wash('#row'),
    });
  });

  it('GA stripe shows the GA cell wash, covering row colour when GA is set', () => {
    expect(sample(row({ markColor: '#row', targetColor: '#ga' }))).toEqual({
      mark: null, rowColor: wash('#row'), source: wash('#ga'), wash: wash('#ga'),
    });
  });

  it('keeps a device wash when the row also has a wash', () => {
    expect(sample(row({ sourceColor: '#src', targetColor: '#ga' }))).toEqual({
      mark: null, rowColor: null, source: wash('#src'), wash: wash('#ga'),
    });
  });

  it('draws a colourless mark as solid dim grey (not GA, not washed)', () => {
    expect(sample(row({ marked: true, targetColor: '#ga' }))).toEqual({
      mark: '#dim', rowColor: null, source: wash('#ga'), wash: wash('#ga'),
    });
  });

  it('marks with the solid palette colour; GA stripe keeps the GA cell wash', () => {
    expect(sample(row({
      marked: true, markColor: '#row', targetColor: '#ga', sourceColor: '#src',
    }))).toEqual({
      mark: '#row',
      rowColor: wash('#row'),
      source: wash('#src'),
      wash: wash('#ga'),
    });
  });

  it('uses the selection wash when the GA cell has no own colour', () => {
    expect(sample(row({ selected: true }))).toEqual({
      mark: null, rowColor: null, source: wash('#accent', 55), wash: wash('#accent', 55),
    });
    expect(sample(row({ selected: true, latest: true, markColor: '#row' })).mark).toBeNull();
    expect(sample(row({ selected: true, latest: true })).wash).toBe(wash('#accent', 80));
  });

  it('GA own colour covers selection on the GA stripe', () => {
    expect(sample(row({ selected: true, targetColor: '#ga' }))).toEqual({
      mark: null, rowColor: null, source: wash('#ga'), wash: wash('#ga'),
    });
  });

  it('uses the context wash and mirrors it onto a device without its own colour', () => {
    const sampled = sample(row({ context: true, markColor: '#row' }));
    expect(sampled.wash).toBe(wash('#warn', 60));
    expect(sampled.source).toBe(wash('#warn', 60));
    expect(sampled.rowColor).toBe(wash('#row'));
    expect(sampled.mark).toBeNull();
  });

  it('GA own colour covers context on the GA stripe', () => {
    const sampled = sample(row({ context: true, targetColor: '#ga' }));
    expect(sampled.wash).toBe(wash('#ga'));
    expect(sampled.source).toBe(wash('#ga'));
  });

  it('dims the side-panel context wash', () => {
    const sampled = sample(row({ context: true, contextDimmed: true, markColor: '#row' }));
    expect(sampled.wash).toBe(wash('#warn', 35));
    expect(sampled.source).toBe(sampled.wash);
  });

  it('keeps a marked tick light while GA own colour covers a dimmed context wash', () => {
    expect(sample(row({
      context: true,
      contextDimmed: true,
      marked: true,
      markColor: '#row',
      targetColor: '#ga',
      sourceColor: '#src',
    }))).toEqual({
      mark: '#row',
      rowColor: wash('#row'),
      source: wash('#src'),
      wash: wash('#ga'),
    });
  });
});

describe('bucketOverview', () => {
  it('stretches one row across the bar', () => {
    const columns = bucketOverview(1, 4, (_i, out) => {
      out.mark = '#m';
      out.rowColor = null;
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#m', '#m', '#m', '#m']);
    expect(columns.source).toEqual([null, null, null, null]);
  });

  it('keeps the first colour when several rows share a pixel', () => {
    const columns = bucketOverview(4, 1, (i, out) => {
      out.mark = i === 0 ? '#first' : '#later';
      out.rowColor = null;
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#first']);
  });

  it('does not let an empty row cover a later colour in the same pixel', () => {
    const columns = bucketOverview(2, 1, (i, out) => {
      out.mark = i === 1 ? '#hit' : null;
      out.rowColor = null;
      out.source = null;
      out.wash = null;
    });
    expect(columns.mark).toEqual(['#hit']);
  });
});

describe('paintOverviewColumns', () => {
  it('draws four side-by-side stripes', () => {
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
      rowColor: ['#r'],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#m', x: 0, y: 0, w: 2 },
      { color: '#r', x: 2, y: 0, w: 2 },
      { color: '#s', x: 4, y: 0, w: 2 },
      { color: '#w', x: 6, y: 0, w: 2 },
    ]);
  });

  it('skips empty stripes without painting a full-width mark', () => {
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
      rowColor: [null],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#s', x: 4, y: 0, w: 2 },
      { color: '#w', x: 6, y: 0, w: 2 },
    ]);
  });
});

describe('paintOverviewHorizontal', () => {
  it('stacks four stripes top-to-bottom', () => {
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
      rowColor: ['#r'],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#m', x: 0, y: 0, h: 2 },
      { color: '#r', x: 0, y: 2, h: 2 },
      { color: '#s', x: 0, y: 4, h: 2 },
      { color: '#w', x: 0, y: 6, h: 2 },
    ]);
  });

  it('skips empty stripes without a full-height mark', () => {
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
      rowColor: [null],
      source: ['#s'],
      wash: ['#w'],
    });
    expect(fills).toEqual([
      { color: '#s', x: 0, y: 4, h: 2 },
      { color: '#w', x: 0, y: 6, h: 2 },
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
        out.rowColor = null;
        out.source = null;
        out.wash = null;
      },
    );
    expect(columns.mark[1]).toBe('#first');
    expect(columns.mark[9]).toBe('#end');
  });
});
