import { expect, test } from 'vitest';
import { defaultCsvDelimiter, telegramsToCsv } from './telegramCsv';
import { makeTelegram } from '../test/telegramFactory';

test('telegrams become CSV lines with the backend export columns (#522)', () => {
  const csv = telegramsToCsv([
    makeTelegram({
      timestamp: '2026-03-05T00:00:00.000Z', source_address: '1.0.18', source_name: 'Aktor; Küche',
      target_address: '2/4/61', target_name: 'Dimmwert "EG"', simplified_type: 'Write', direction: 'Incoming',
      dpt_main: 5, dpt_sub: 1, dpt_name: 'DPT 5.001', value_formatted: '78 %', value_numeric: 78, unit: '%', raw_hex: '0xc8',
    }),
  ], ',', 'UTC');
  const [header, row, end] = csv.split('\r\n');
  expect(header).toBe('timestamp,date,time,delta_ms,source,source_name,target,target_name,type,direction,dpt,dpt_name,value,value_numeric,unit,raw');
  expect(row).toBe('2026-03-05T00:00:00.000Z,2026-03-05,00:00:00.000,,1.0.18,Aktor; Küche,2/4/61,"Dimmwert ""EG""",Write,Incoming,5.001,DPT 5.001,78 %,78,%,0xc8');
  expect(end).toBe('');
});

test('the default delimiter follows the locale decimal separator', () => {
  expect(defaultCsvDelimiter('de-DE')).toBe(';');
  expect(defaultCsvDelimiter('en-US')).toBe(',');
});

test("';'-separated CSV writes decimal commas so German Excel reads numbers (#537)", () => {
  const t = makeTelegram({
    source_address: '1.1.5', target_address: '1/1/5', value_formatted: '22.25 °C', value_numeric: 22.25, unit: '°C',
  });
  const cells = (csv: string, d: string) => {
    const [header, row] = csv.split('\r\n');
    const h = header.split(d);
    const r = row.split(d);
    return Object.fromEntries(h.map((k, i) => [k, r[i]]));
  };
  const semi = cells(telegramsToCsv([t], ';'), ';');
  expect(semi.value).toBe('22,25 °C');
  expect(semi.value_numeric).toBe('22,25');
  // addresses become Excel text formulas, quoted RFC-4180 style
  expect(semi.source).toBe('"=""1.1.5"""');
  expect(semi.target).toBe('"=""1/1/5"""');
  const comma = cells(telegramsToCsv([t], ','), ',');
  expect(comma.value).toBe('22.25 °C');
  expect(comma.value_numeric).toBe('22.25');
  expect(comma.source).toBe('1.1.5');
  expect(comma.target).toBe('1/1/5');
  // composite values are text, not numbers
  const rgb = cells(telegramsToCsv([makeTelegram({ value_formatted: 'red 1, green 2', value_numeric: null })], ';'), ';');
  expect(rgb.value).toBe('red 1, green 2');
});

test('date, time and delta_ms columns: wall-clock time in the zone, gap to the previous row (#537)', () => {
  const csv = telegramsToCsv([
    makeTelegram({ timestamp: '2026-03-29T01:00:02.750000Z' }),
    makeTelegram({ timestamp: '2026-03-28T23:00:00.750400Z' }),
    makeTelegram({ timestamp: '2026-03-28T22:59:59.500000Z' }),
  ], ';', 'Europe/Berlin');
  const [header, ...rows] = csv.trimEnd().split('\r\n');
  const h = header.split(';');
  const cols = rows.map(r => Object.fromEntries(r.split(';').map((v, i) => [h[i], v])));
  // newest first, as the list shows it: the gap is to the row above, across
  // the switch to summer time (CET → CEST)
  expect(cols.map(c => [c.date, c.time, c.delta_ms])).toEqual([
    ['2026-03-29', '03:00:02,750', ''],
    ['2026-03-29', '00:00:00,750', '7202000'],
    ['2026-03-28', '23:59:59,500', '1250'],
  ]);
  // ',' keeps the decimal point in the time
  expect(telegramsToCsv([makeTelegram({ timestamp: '2026-03-05T12:00:00.005Z' })], ',', 'UTC'))
    .toContain(',2026-03-05,12:00:00.005,,');
});
