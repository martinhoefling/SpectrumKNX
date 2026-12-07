// CSV export of telegrams (#522). The columns match the backend's
// `telegram_export.CSV_COLUMNS`, so a list export and a database export
// (`/api/export?format=csv`) open the same way in a spreadsheet.
import type { Telegram } from '../hooks/useWebSocket';

export type CsvDelimiter = ',' | ';';

/** Everything a column needs besides the telegram itself. */
interface RowContext {
  /** The row's timestamp in ms, or NaN when it doesn't parse. */
  ms: number;
  /** The previous row's timestamp in ms (NaN for the first row). */
  previousMs: number;
  /** Local wall-clock date and time of the row, formatted for the delimiter. */
  local: { date: string; time: string } | null;
}

type Cell = string | number | null | undefined;

const COLUMNS: [string, (t: Telegram, row: RowContext) => Cell][] = [
  ['timestamp', t => t.timestamp],
  ['date', (_, row) => row.local?.date],
  ['time', (_, row) => row.local?.time],
  ['delta_ms', (_, row) => (Number.isNaN(row.ms) || Number.isNaN(row.previousMs) ? '' : Math.abs(row.ms - row.previousMs))],
  ['source', t => t.source_address],
  ['source_name', t => t.source_name],
  ['target', t => t.target_address],
  ['target_name', t => t.target_name],
  ['type', t => t.simplified_type ?? t.telegram_type],
  ['direction', t => t.direction],
  ['dpt', t => (t.dpt_main == null ? '' : t.dpt_sub == null ? String(t.dpt_main) : `${t.dpt_main}.${String(t.dpt_sub).padStart(3, '0')}`)],
  ['dpt_name', t => t.dpt_name],
  ['value', t => t.value_formatted],
  ['value_numeric', t => t.value_numeric],
  ['unit', t => t.unit],
  ['raw', t => t.raw_hex],
];

/** Quotes a cell when it contains the delimiter, a quote or a line break (RFC 4180). */
function csvCell(value: Cell, delimiter: CsvDelimiter): string {
  if (value == null) return '';
  const s = String(value);
  return s.includes(delimiter) || /["\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Columns holding a number that a spreadsheet should read as one. */
const NUMBER_COLUMNS = new Set(['value', 'value_numeric']);
/** Columns holding a KNX address, which Excel would read as a date. */
const ADDRESS_COLUMNS = new Set(['source', 'target']);
/** A leading decimal, alone or followed by a unit: "22.2", "22.2 °C". */
const DECIMAL = /^(-?\d+)\.(\d+)(?=\s|$)/;

/**
 * A decimal number written with a comma, for ';'-separated CSV (#537): ';' is
 * what locales with a decimal comma use, e.g. German Excel, which reads "22.2"
 * as a date. Only a leading decimal, alone or followed by a unit ("22.2 °C"),
 * is converted; other text such as "red 1, green 2" is left alone.
 * Mirrors `telegram_export._decimal_comma` in the backend.
 */
function decimalComma(value: Cell): Cell {
  const s = typeof value === 'number' ? String(value) : value;
  return typeof s === 'string' && DECIMAL.test(s) ? s.replace(DECIMAL, '$1,$2') : value;
}

/**
 * An address as an Excel text formula (`="1/1/5"`), for ';'-separated CSV
 * (#537): Excel reads "1/1/5" and "1.1.5" as dates. Mirrors
 * `telegram_export._excel_text` in the backend.
 */
function excelText(value: Cell): Cell {
  return typeof value === 'string' && value ? `="${value}"` : value;
}

/** Formats a time stamp as local "YYYY-MM-DD" and "HH:MM:SS.mmm" in `timeZone` (default: the browser's). */
function localDateTime(timeZone?: string): (ms: number, decimalSeparator: string) => { date: string; time: string } {
  const format = new Intl.DateTimeFormat('en-GB', {
    timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  return (ms, decimalSeparator) => {
    const p = Object.fromEntries(format.formatToParts(ms).map(part => [part.type, part.value]));
    const millis = String(((ms % 1000) + 1000) % 1000).padStart(3, '0');
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}:${p.second}${decimalSeparator}${millis}` };
  };
}

/**
 * CSV text (header + one line per telegram, CRLF line ends like Python's csv module).
 *
 * `date` and `time` are wall-clock time in `timeZone` (default: the
 * browser's); `delta_ms` is the time since the previous row in whole
 * milliseconds. With ';' decimals use a comma and addresses are written as
 * Excel text (#537).
 */
export function telegramsToCsv(telegrams: Telegram[], delimiter: CsvDelimiter = ',', timeZone?: string): string {
  const excel = delimiter === ';';
  const toLocal = localDateTime(timeZone);
  const lines = [COLUMNS.map(([label]) => label).join(delimiter)];
  let previousMs = NaN;
  for (const t of telegrams) {
    const ms = Math.floor(Date.parse(t.timestamp));
    const row: RowContext = { ms, previousMs, local: Number.isNaN(ms) ? null : toLocal(ms, excel ? ',' : '.') };
    lines.push(COLUMNS.map(([label, get]) => {
      let value = get(t, row);
      if (excel && NUMBER_COLUMNS.has(label)) value = decimalComma(value);
      else if (excel && ADDRESS_COLUMNS.has(label)) value = excelText(value);
      return csvCell(value, delimiter);
    }).join(delimiter));
    if (!Number.isNaN(ms)) previousMs = ms;
  }
  return lines.join('\r\n') + '\r\n';
}

/** Default delimiter: ';' where the locale writes decimal commas (e.g. German Excel), else ','. */
export function defaultCsvDelimiter(locale?: string): CsvDelimiter {
  return (1.5).toLocaleString(locale).includes(',') ? ';' : ',';
}

/** Saves telegrams as a CSV file, with a UTF-8 BOM so Excel detects the encoding. */
export function downloadTelegramsCsv(telegrams: Telegram[], delimiter: CsvDelimiter = defaultCsvDelimiter()): void {
  const blob = new Blob(['﻿', telegramsToCsv(telegrams, delimiter)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  a.href = url;
  a.download = `spectrum-knx-view-${stamp}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
