import { describe, expect, test } from 'vitest';
import { makeTelegram } from '../test/telegramFactory';
import { columnCellLineTexts, columnFirstLine, type ColumnFirstLineContext } from './columnFirstLine';
import { formatDateTimeFacet } from './timeFormat';
import { readOutcomeLabelSuffix } from './groupValueEvents';

const ctx: ColumnFirstLineContext = {
  lineOrders: {},
  timeFacets: ['time', 'date'],
  valueFacets: ['decoded', 'hex'],
  showSourceName: true,
  showTargetName: true,
};

describe('columnFirstLine', () => {
  test('uses the visual first line, including a swapped line and a hidden name', () => {
    const row = {
      ...makeTelegram({ source_address: '1.1.1', source_name: 'Lamp', direction: 'Outgoing' }),
      deltaStr: '- 00:01.000',
      deltaNextStr: '+ 00:02.000',
    };
    expect(columnFirstLine(row, 'source', ctx)).toBe('1.1.1');
    expect(columnFirstLine(row, 'source', { ...ctx, lineOrders: { source: 'swapped' } })).toBe('Lamp');
    expect(columnFirstLine(row, 'source', {
      ...ctx, lineOrders: { source: 'swapped' }, showSourceName: false,
    })).toBe('');
    expect(columnFirstLine(row, 'delta', ctx)).toBe('- 00:01.000');
    expect(columnFirstLine(row, 'delta', { ...ctx, lineOrders: { delta: 'swapped' } })).toBe('+ 00:02.000');
    expect(columnFirstLine(row, 'type', ctx, { typeSuffix: readOutcomeLabelSuffix('answered-one') })).toBe('Write\u00a0+1');
    expect(columnFirstLine(row, 'type', { ...ctx, lineOrders: { type: 'swapped' } }, { typeSuffix: '\u00a0+1' })).toBe('Outgoing');
  });

  test('time and value follow the facet on the first line', () => {
    const row = makeTelegram();
    expect(columnFirstLine(row, 'time', ctx)).toBe(formatDateTimeFacet(row.timestamp, 'time', true));
    expect(columnFirstLine(row, 'time', { ...ctx, timeFacets: ['date', 'time'] }))
      .toBe(formatDateTimeFacet(row.timestamp, 'date', true));
    expect(columnFirstLine(row, 'time', { ...ctx, timeFacets: ['none', 'time'] })).toBe('');
    expect(columnFirstLine(row, 'value', ctx)).toBe('on');
    expect(columnFirstLine(row, 'value', { ...ctx, valueFacets: ['hex', 'decoded'] })).toBe('0x01');
  });

  test('columnCellLineTexts returns both natural lines', () => {
    const row = {
      ...makeTelegram({ source_address: '1.1.1', source_name: 'Lamp', direction: 'Outgoing' }),
      deltaStr: '- 00:01.000',
      deltaNextStr: '+ 00:02.000',
    };
    expect(columnCellLineTexts(row, 'source', ctx)).toEqual(['1.1.1', 'Lamp']);
    expect(columnCellLineTexts(row, 'delta', ctx)).toEqual(['- 00:01.000', '+ 00:02.000']);
    expect(columnCellLineTexts(row, 'type', ctx)).toEqual(['Write', 'Outgoing']);
  });
});
