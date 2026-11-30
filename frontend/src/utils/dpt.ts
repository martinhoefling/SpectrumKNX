import { formatDpt } from './knxSend';

/**
 * Data width / kind of each DPT main type, following the KNX System
 * Specification "Datapoint Types" main-type table (#273).
 */
const DPT_MAIN_WIDTHS: Record<number, string> = {
  1: '1-bit',
  2: '2-bit · 1-bit controlled',
  3: '4-bit · 3-bit controlled',
  4: '8-bit character',
  5: '8-bit unsigned',
  6: '8-bit signed',
  7: '2-byte unsigned',
  8: '2-byte signed',
  9: '2-byte float',
  10: '3-byte time',
  11: '3-byte date',
  12: '4-byte unsigned',
  13: '4-byte signed',
  14: '4-byte float',
  15: '4-byte access data',
  16: '14-byte string',
  17: '8-bit scene number',
  18: '8-bit scene control',
  19: '8-byte date & time',
  20: '8-bit enumeration',
  21: '8-bit bit set',
  22: '2-byte bit set',
  23: '2-bit enumeration',
  25: '2-nibble',
  26: '8-bit scene info',
  27: '4-byte bit set',
  28: 'UTF-8 string',
  29: '8-byte signed',
  232: '3-byte RGB colour',
  235: 'tariff & energy',
  238: '8-bit scene',
  251: '6-byte RGBW colour',
};

/** "1-bit" for main 1, '' for mains not in the spec table. */
export const dptWidthLabel = (main: number): string => DPT_MAIN_WIDTHS[main] ?? '';

/** Label for a bare main-type filter key ("1" = every 1.x subtype). */
export const bareDptLabel = (main: number): string => {
  const width = dptWidthLabel(main);
  return `DPT ${main} · all${width ? ` ${width}` : ''} subtypes`;
};

// Common DPTs offered as hints when overriding a GA's type (#342).
// The input stays free-text; these just guide the frequent cases and seed the
// write UI when no ETS project catalog is loaded.
export const COMMON_DPTS = [
  '1.001', '1.002', '2.001', '3.007', '4.001', '4.002', '5.001', '5.004', '5.010',
  '6.010', '7.001', '8.001', '9.001', '9.004', '10.001', '11.001', '12.001',
  '13.001', '14.056', '16.000', '16.001', '17.001', '18.001', '19.001', '20.102',
  '28.001', '232.600',
];

export interface DptCatalogEntry {
  main?: number | null;
  sub?: number | null;
  label?: string | null;
}

export interface DptChoice {
  key: string;
  name: string;
}

/**
 * Suggestion list for write DPT fields: common subtypes, every project-catalog
 * / extras entry, and bare main types ("5" = all 5.x). Shared by the send
 * panel and the send-to-GA popover so both offer the same choices.
 */
export function buildWriteDptOptions(
  catalog: DptCatalogEntry[] = [],
  extras: DptCatalogEntry[] = [],
): DptChoice[] {
  const byKey = new Map<string, string>();
  for (const key of COMMON_DPTS) byKey.set(key, dptDesignation(key));
  for (const t of extras) {
    if (t.main == null) continue;
    const key = formatDpt(t.main, t.sub);
    if (!byKey.has(key)) byKey.set(key, '');
  }
  for (const d of catalog) {
    if (d.main == null) continue;
    const key = formatDpt(d.main, d.sub);
    const name = dptDesignation(key, d.label);
    if (name) byKey.set(key, name);
    else if (!byKey.has(key)) byKey.set(key, '');
  }
  // Bare mains (Haupttypen) — from the spec table and every main already present.
  const mains = new Set<number>(Object.keys(DPT_MAIN_WIDTHS).map(Number));
  for (const key of byKey.keys()) {
    const main = Number(key.split('.')[0]);
    if (Number.isFinite(main)) mains.add(main);
  }
  for (const main of mains) {
    const key = String(main);
    if (!byKey.has(key)) {
      const width = dptWidthLabel(main);
      byKey.set(key, width ? `all ${width} subtypes` : 'all subtypes');
    }
  }
  return [...byKey.entries()]
    .map(([key, name]) => ({ key, name }))
    .sort((a, b) => {
      const [am, asub = -1] = a.key.includes('.')
        ? a.key.split('.').map(Number)
        : [Number(a.key), -1];
      const [bm, bsub = -1] = b.key.includes('.')
        ? b.key.split('.').map(Number)
        : [Number(b.key), -1];
      return am - bm || asub - bsub;
    });
}

/**
 * Bezeichnung of the DPTs offered in the write panel. Matches the names xknx
 * reports (`format_dpt_name`), with the unit where one exists.
 */
const DPT_DESIGNATIONS: Record<string, string> = {
  '1.001': 'Switch',
  '1.002': 'Boolean',
  '2.001': 'Switch control',
  '3.007': 'Dimming control',
  '4.001': 'Character (ASCII)',
  '4.002': 'Character (Latin-1)',
  '5.001': 'Percent (%)',
  '5.004': 'Percent U8 (%)',
  '5.010': 'Pulse counter',
  '6.010': 'Counter pulses',
  '7.001': 'Pulse (2-byte)',
  '8.001': 'Pulse signed (2-byte)',
  '9.001': 'Temperature (°C)',
  '9.004': 'Illuminance (lx)',
  '10.001': 'Time',
  '11.001': 'Date',
  '12.001': 'Pulse (4-byte unsigned)',
  '13.001': 'Pulse (4-byte)',
  '14.056': 'Power (W)',
  '16.000': 'String (ASCII)',
  '16.001': 'String (Latin-1)',
  '17.001': 'Scene number',
  '18.001': 'Scene control',
  '19.001': 'Date time',
  '20.102': 'HVAC mode',
  '28.001': 'UTF-8 string',
  '232.600': 'RGB colour',
};

/** Name shown beside a DPT number. A catalog label ("5.001 - Percent") wins. */
export function dptDesignation(key: string, label?: string | null): string {
  if (label) {
    const stripped = label.replace(new RegExp(`^${key.replace(/\./g, '\\.')}\\s*[–-]\\s*`), '');
    if (stripped && stripped !== label) return stripped;
  }
  return DPT_DESIGNATIONS[key] ?? '';
}

/** Top DPT cell text in the telegram table (`1.001` / `1.x`). */
export function dptKeyLabel(dptMain: number | null, dptSub: number | null): string | null {
  if (dptMain == null) return null;
  if (dptSub == null) return `${dptMain}.x`;
  return `${dptMain}.${String(dptSub).padStart(3, '0')}`;
}

/** Bottom DPT cell text — description only, no leading type code. */
export function dptDescriptionLabel(
  dptName: string | null,
  unit: string | null | undefined,
): string | null {
  if (!dptName) return unit ? `(${unit})` : null;
  const cleaned = dptName.trim();
  // Stored names often look like "1.001 - Switch"; keep only the description row.
  const withoutCode = cleaned
    .replace(/^\d+(?:\.\d+)?\s*[-–:]\s*/u, '')
    .trim();
  const text = withoutCode || cleaned;
  if (unit && !text.includes(`(${unit})`)) return `${text} (${unit})`;
  return text;
}

/** Unit in parentheses at the end of a designation, e.g. "Temperature (°C)" → "°C". */
export function dptUnit(key: string, label?: string | null): string {
  const name = dptDesignation(key, label);
  const match = name.match(/\(([^)]+)\)\s*$/);
  return match ? valueUnit(match[1]) : '';
}

/**
 * Unit suffix for a decoded value. Empty when there is none.
 * A charset or width note in the same slot (Latin-1, ASCII, 2-byte) is the
 * DPT, not a unit, and is left off.
 */
export function valueUnit(unit: string | null | undefined): string {
  const text = (unit ?? '').trim();
  if (!text || isDptNote(text)) return '';
  return text;
}

function isDptNote(text: string): boolean {
  if (/^(ascii|latin-?1|utf-?8)$/i.test(text)) return true;
  if (/\bbyte\b/i.test(text)) return true;
  return false;
}

/**
 * Second line of a DPT cell: designation plus unit in parentheses when present
 * and not already embedded in the designation.
 */
export function formatDptSubtitle(opts: {
  key: string;
  label?: string | null;
  unit?: string | null;
}): string {
  const designation = dptDesignation(opts.key, opts.label);
  const unit = (opts.unit ?? '').trim() || dptUnit(opts.key, opts.label);
  if (!unit) return designation;
  if (designation.includes(`(${unit})`)) return designation;
  return designation ? `${designation} (${unit})` : `(${unit})`;
}

/** Canonical DPT key string ("5.001" / "5"), same padding as filter/TT keys. */
export function formatDptKey(main?: number | null, sub?: number | null): string {
  if (main == null) return '';
  return sub == null ? String(main) : `${main}.${String(sub).padStart(3, '0')}`;
}

/**
 * Shared DPT cell prep for TT and filter leaves: key + subtitle (with unit).
 * Prefer this over assembling key/subtitle ad hoc at call sites.
 */
export function formatDptCell(opts: {
  main?: number | null;
  sub?: number | null;
  /** Precomputed key; wins over main/sub when set. */
  key?: string | null;
  label?: string | null;
  unit?: string | null;
}): { key: string; subtitle: string } {
  const key = (opts.key && String(opts.key).trim()) || formatDptKey(opts.main, opts.sub);
  return {
    key,
    subtitle: key ? formatDptSubtitle({ key, label: opts.label, unit: opts.unit }) : '',
  };
}
