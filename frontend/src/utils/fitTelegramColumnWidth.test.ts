import { describe, expect, test, vi } from 'vitest';
import {
  applyFitKeepTotalWidth,
  clampColumnFitWidth,
  DELTA_LEADING_TRACK_PX,
  fitTelegramColumnWidthPx,
  gridTemplateToMaxContent,
  measureCellContentFitPx,
  measureDeltaCellFloorPx,
  measureGridChildrenSumPx,
  measureGridChildNaturalPx,
  measureMountedHeaderFitPx,
  measurePaintedTextFloorPx,
  measureStackedLinesPx,
  measureTextWidthPx,
  resolveColumnGridChild,
} from './fitTelegramColumnWidth';

describe('fitTelegramColumnWidth (layout-based)', () => {
  test('clampColumnFitWidth respects minWidth', () => {
    expect(clampColumnFitWidth(40, 90)).toBe(90);
    expect(clampColumnFitWidth(120.2, 90)).toBe(121);
  });

  test('resolveColumnGridChild unwraps freeze sticky', () => {
    const wrap = document.createElement('div');
    wrap.setAttribute('data-tt-freeze-sticky', '');
    const inner = document.createElement('div');
    inner.textContent = 'cell';
    wrap.appendChild(inner);
    expect(resolveColumnGridChild(wrap)).toBe(inner);
  });

  test('gridTemplateToMaxContent expands fr tracks', () => {
    expect(gridTemplateToMaxContent('12px 1fr')).toBe('12px max-content');
  });

  test('measureGridChildNaturalPx uses explicit 16px context button size', () => {
    const btn = document.createElement('button');
    btn.setAttribute('data-context-flag', '');
    btn.style.width = '16px';
    btn.style.height = '16px';
    expect(measureGridChildNaturalPx(btn)).toBe(16);
  });

  test('Δt grid sum includes leading button + gap + value + padding', () => {
    const cell = document.createElement('div');
    cell.setAttribute('data-tt-delta-cell', '');
    cell.style.display = 'grid';
    cell.style.gridTemplateColumns = '16px 1fr';
    cell.style.columnGap = '6px';
    cell.style.paddingLeft = '16px';
    cell.style.paddingRight = '16px';

    const btn = document.createElement('button');
    btn.setAttribute('data-context-flag', '');
    btn.style.width = '16px';
    btn.style.height = '16px';

    const value = document.createElement('span');
    value.textContent = '00:01.000';

    // Two rows (top/bottom Δt lines), same structure as TelegramTable.
    const btn2 = document.createElement('button');
    btn2.setAttribute('data-context-flag', '');
    btn2.style.width = '16px';
    btn2.style.height = '16px';
    const value2 = document.createElement('span');
    value2.textContent = '00:02.000';

    cell.append(btn, value, btn2, value2);
    document.body.appendChild(cell);

    // Stub detached probes for value spans so jsdom layout is not required.
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const t = this.textContent ?? '';
      if (t === '00:01.000' || t === '00:02.000') {
        return { width: 70, height: 12, top: 0, left: 0, bottom: 12, right: 70, x: 0, y: 0, toJSON: () => ({}) };
      }
      return { width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        const t = this.textContent ?? '';
        if (t === '00:01.000' || t === '00:02.000') return 70;
        if (this.style.display === 'grid') return 16 + 6 + 70 + 32;
        return 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return (this as HTMLElement).offsetWidth;
      },
    });

    try {
      // Mock getComputedStyle for grid metrics (jsdom is weak here).
      const realGCS = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const base = realGCS.call(window, el);
        if (el === cell) {
          return {
            ...base,
            display: 'grid',
            gridTemplateColumns: '16px 100px',
            columnGap: '6px',
            gap: '6px',
            paddingLeft: '16px',
            paddingRight: '16px',
            paddingTop: '4px',
            paddingBottom: '4px',
          } as CSSStyleDeclaration;
        }
        return base;
      });

      const sum = measureGridChildrenSumPx(cell);
      // 16 (btn) + 6 (gap) + 70 (value) + 32 (pad) = 124
      expect(sum).toBe(124);
      expect(sum).toBeGreaterThan(70); // not value-alone

      const fitted = measureCellContentFitPx(cell);
      expect(fitted).toBeGreaterThanOrEqual(124);
    } finally {
      vi.restoreAllMocks();
      delete (HTMLElement.prototype as unknown as { offsetWidth?: unknown }).offsetWidth;
      delete (HTMLElement.prototype as unknown as { scrollWidth?: unknown }).scrollWidth;
      cell.remove();
    }
  });

  test('Δt glyph-only fit floors leading track at 16px (not glyph width)', () => {
    const cell = document.createElement('div');
    cell.setAttribute('data-tt-delta-cell', '');
    cell.style.display = 'grid';
    cell.style.gridTemplateColumns = '16px 1fr';
    cell.style.columnGap = '6px';
    cell.style.paddingLeft = '4px';
    cell.style.paddingRight = '4px';

    const glyph = document.createElement('span');
    glyph.textContent = '+';
    const valueWrap = document.createElement('span');
    const value = document.createElement('span');
    value.setAttribute('data-tt-cell-line', '');
    value.textContent = '00:01.000';
    valueWrap.appendChild(value);

    const glyph2 = document.createElement('span');
    glyph2.textContent = '-';
    const valueWrap2 = document.createElement('span');
    const value2 = document.createElement('span');
    value2.setAttribute('data-tt-cell-line', '');
    value2.textContent = '00:02.000';
    valueWrap2.appendChild(value2);

    cell.append(glyph, valueWrap, glyph2, valueWrap2);
    document.body.appendChild(cell);

    const valueW = 70;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const t = this.textContent ?? '';
      if (t === '00:01.000' || t === '00:02.000') {
        return { width: valueW, height: 12, top: 0, left: 0, bottom: 12, right: valueW, x: 0, y: 0, toJSON: () => ({}) };
      }
      if (t === '+' || t === '-') {
        return { width: 7, height: 12, top: 0, left: 0, bottom: 12, right: 7, x: 0, y: 0, toJSON: () => ({}) };
      }
      return { width: 0, height: 0, top: 0, left: 0, bottom: 0, right: 0, x: 0, y: 0, toJSON: () => ({}) };
    });
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        const t = this.textContent ?? '';
        if (t === '00:01.000' || t === '00:02.000') return valueW;
        if (t === '+' || t === '-') return 7;
        return 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) {
        return (this as HTMLElement).offsetWidth;
      },
    });

    try {
      const realGCS = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const base = realGCS.call(window, el);
        if (el === cell) {
          return {
            ...base,
            display: 'grid',
            gridTemplateColumns: '16px 100px',
            columnGap: '6px',
            gap: '6px',
            paddingLeft: '4px',
            paddingRight: '4px',
          } as CSSStyleDeclaration;
        }
        if (el === value || el === value2) {
          return {
            ...base,
            fontStyle: 'normal',
            fontWeight: '400',
            fontSize: '12px',
            fontFamily: 'monospace',
          } as CSSStyleDeclaration;
        }
        return base;
      });

      const sum = measureGridChildrenSumPx(cell);
      // Must use 16px track floor, not ~7px glyph: 16 + 6 + 70 + 8 = 100
      expect(sum).toBe(DELTA_LEADING_TRACK_PX + 6 + valueW + 8);
      expect(sum).toBeGreaterThan(7 + 6 + valueW + 8);

      const textOnly = measurePaintedTextFloorPx(cell);
      const deltaFloor = measureDeltaCellFloorPx(cell);
      expect(deltaFloor).toBeGreaterThan(textOnly);
      expect(deltaFloor).toBeGreaterThanOrEqual(DELTA_LEADING_TRACK_PX + 6);

      const fitted = measureCellContentFitPx(cell);
      expect(fitted).toBeGreaterThanOrEqual(sum);
      expect(fitted).toBeGreaterThanOrEqual(deltaFloor);
    } finally {
      vi.restoreAllMocks();
      delete (HTMLElement.prototype as unknown as { offsetWidth?: unknown }).offsetWidth;
      delete (HTMLElement.prototype as unknown as { scrollWidth?: unknown }).scrollWidth;
      cell.remove();
    }
  });

  test('measureMountedHeaderFitPx ignores the third (QF) band', () => {
    const root = document.createElement('div');
    const host = document.createElement('div');
    host.setAttribute('data-tt-col-header', '');
    const h0 = document.createElement('div');
    h0.className = 'header-col';
    const top = document.createElement('div');
    top.textContent = 'icons';
    const sort = document.createElement('div');
    sort.textContent = 'Δt';
    const qf = document.createElement('div');
    qf.textContent = 'x'.repeat(200);
    h0.append(top, sort, qf);
    host.appendChild(h0);
    root.appendChild(host);

    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement) {
        const t = this.textContent ?? '';
        if (t === 'icons') return 40;
        if (t === 'Δt') return 60;
        if (t.includes('xxx')) return 2000;
        return 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
      configurable: true,
      get(this: HTMLElement) { return this.offsetWidth; },
    });

    document.body.appendChild(root);
    try {
      expect(measureMountedHeaderFitPx(root, 0)).toBe(60);
    } finally {
      delete (HTMLElement.prototype as unknown as { offsetWidth?: unknown }).offsetWidth;
      delete (HTMLElement.prototype as unknown as { scrollWidth?: unknown }).scrollWidth;
      root.remove();
    }
  });

  test('fitTelegramColumnWidthPx floors at minWidth', () => {
    const root = document.createElement('div');
    document.body.appendChild(root);
    try {
      expect(fitTelegramColumnWidthPx({ root, colIndex: 0, minWidth: 90 })).toBe(90);
    } finally {
      root.remove();
    }
  });

  test('measurePaintedTextFloorPx uses live facet font + cell padding', () => {
    const cell = document.createElement('div');
    cell.style.paddingLeft = '16px';
    cell.style.paddingRight = '16px';
    const line = document.createElement('span');
    line.className = 'tt-facet-toggle tt-time';
    line.textContent = '12:34:56.78';
    line.style.font = '500 13px monospace';
    cell.appendChild(line);
    document.body.appendChild(cell);
    try {
      const realGCS = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const base = realGCS.call(window, el);
        if (el === cell) {
          return { ...base, paddingLeft: '16px', paddingRight: '16px' } as CSSStyleDeclaration;
        }
        if (el === line) {
          return {
            ...base,
            fontStyle: 'normal',
            fontWeight: '500',
            fontSize: '13px',
            fontFamily: 'monospace',
          } as CSSStyleDeclaration;
        }
        return base;
      });
      const floor = measurePaintedTextFloorPx(cell);
      const textW = measureTextWidthPx('12:34:56.78', 'normal 500 13px monospace');
      expect(floor).toBe(textW + 32 + 2);
    } finally {
      vi.restoreAllMocks();
      cell.remove();
    }
  });

  test('measurePaintedTextFloorPx keeps blank-facet previews and both VALUE formats', () => {
    const cell = document.createElement('div');
    // Blank TIME facet: invisible preview must still set the floor.
    const blank = document.createElement('span');
    blank.className = 'tt-facet-toggle tt-facet-toggle-empty';
    const preview = document.createElement('span');
    preview.style.visibility = 'hidden';
    preview.textContent = '2024-01-02';
    blank.appendChild(preview);
    // VALUE toggle stacks formats — floor is the wider of the two.
    const value = document.createElement('span');
    value.className = 'tt-value-toggle tt-facet-toggle';
    const decoded = document.createElement('span');
    decoded.textContent = '21.5 °C';
    const hex = document.createElement('span');
    hex.style.visibility = 'hidden';
    hex.textContent = '0x0C65';
    value.append(decoded, hex);
    cell.append(blank, value);
    document.body.appendChild(cell);
    try {
      const realGCS = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const base = realGCS.call(window, el);
        if (el === cell) {
          return { ...base, paddingLeft: '0px', paddingRight: '0px' } as CSSStyleDeclaration;
        }
        return {
          ...base,
          fontStyle: 'normal',
          fontWeight: '400',
          fontSize: '13px',
          fontFamily: 'monospace',
        } as CSSStyleDeclaration;
      });
      const floor = measurePaintedTextFloorPx(cell);
      const dateW = measureTextWidthPx('2024-01-02', 'normal 400 13px monospace');
      const decodedW = measureTextWidthPx('21.5 °C', 'normal 400 13px monospace');
      const hexW = measureTextWidthPx('0x0C65', 'normal 400 13px monospace');
      expect(floor).toBe(Math.max(dateW, decodedW, hexW) + 2);
    } finally {
      vi.restoreAllMocks();
      cell.remove();
    }
  });

  test('measureStackedLinesPx takes the wider of both cell lines', () => {
    const cell = document.createElement('div');
    cell.style.display = 'grid';
    const top = document.createElement('div');
    const topLine = document.createElement('span');
    topLine.setAttribute('data-tt-cell-line', '');
    topLine.textContent = '1.1.1';
    top.appendChild(topLine);
    const bottom = document.createElement('div');
    const bottomLine = document.createElement('span');
    bottomLine.setAttribute('data-tt-cell-line', '');
    bottomLine.textContent = 'Living room temperature sensor';
    bottom.appendChild(bottomLine);
    cell.append(top, bottom);
    document.body.appendChild(cell);
    try {
      const realGCS = window.getComputedStyle;
      vi.spyOn(window, 'getComputedStyle').mockImplementation((el: Element) => {
        const base = realGCS.call(window, el);
        if (el === cell) {
          return {
            ...base,
            display: 'grid',
            gridTemplateColumns: 'none',
            paddingLeft: '0px',
            paddingRight: '0px',
          } as CSSStyleDeclaration;
        }
        return {
          ...base,
          fontStyle: 'normal',
          fontWeight: '400',
          fontSize: '13px',
          fontFamily: 'sans-serif',
        } as CSSStyleDeclaration;
      });
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const t = (this.textContent ?? '').trim();
        const w = t.length * 7;
        return { width: w, height: 12, top: 0, left: 0, bottom: 12, right: w, x: 0, y: 0, toJSON: () => ({}) };
      });
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
        configurable: true,
        get(this: HTMLElement) { return Math.ceil(this.getBoundingClientRect().width); },
      });
      Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
        configurable: true,
        get(this: HTMLElement) { return (this as HTMLElement).offsetWidth; },
      });

      const stacked = measureStackedLinesPx(cell);
      const short = measureTextWidthPx('1.1.1', 'normal 400 13px sans-serif');
      const long = measureTextWidthPx('Living room temperature sensor', 'normal 400 13px sans-serif');
      expect(stacked).toBeGreaterThanOrEqual(long + 2);
      expect(stacked).toBeGreaterThan(short);
    } finally {
      vi.restoreAllMocks();
      cell.remove();
    }
  });

  test('applyFitKeepTotalWidth steals from the right when the fitted column grows', () => {
    const visibleCols = [
      { id: 'time', minWidth: 90 },
      { id: 'source', minWidth: 90 },
      { id: 'value', minWidth: 120 },
    ];
    const widths = { time: 100, source: 200, value: 300 };
    const next = applyFitKeepTotalWidth({
      widths,
      visibleCols,
      fitIndex: 0,
      fittedPx: 140,
      widthFor: id => widths[id as keyof typeof widths],
    });
    expect(next.time).toBe(140);
    expect(next.source + next.value).toBe(200 + 300 - 40);
    expect(next.time + next.source + next.value).toBe(100 + 200 + 300);
  });

  test('applyFitKeepTotalWidth gives slack to the right when the fitted column shrinks', () => {
    const visibleCols = [
      { id: 'time', minWidth: 90 },
      { id: 'source', minWidth: 90 },
    ];
    const widths = { time: 160, source: 200 };
    const next = applyFitKeepTotalWidth({
      widths,
      visibleCols,
      fitIndex: 0,
      fittedPx: 100,
      widthFor: id => widths[id as keyof typeof widths],
    });
    expect(next.time).toBe(100);
    expect(next.source).toBe(260);
    expect(next.time + next.source).toBe(360);
  });

  test('applyFitKeepTotalWidth grows the table when the right side hits minWidth', () => {
    const visibleCols = [
      { id: 'time', minWidth: 90 },
      { id: 'source', minWidth: 90 },
    ];
    const widths = { time: 100, source: 100 };
    const next = applyFitKeepTotalWidth({
      widths,
      visibleCols,
      fitIndex: 0,
      fittedPx: 180,
      widthFor: id => widths[id as keyof typeof widths],
    });
    // source can only give 10px → still apply full time fit; table widens
    expect(next.source).toBe(90);
    expect(next.time).toBe(180);
    expect(next.time + next.source).toBe(270);
  });
});
