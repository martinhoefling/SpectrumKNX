/**
 * Named values of KNX DPTs whose payload is at most 4 bits (xknx 4.0.0).
 * DPT 1 is one bit, DPT 2 is that bit plus a control bit, DPT 3 is a
 * direction plus a step code 0–7. Names are the subtype's own words
 * (on/off, true/false, up/down), not a generic boolean.
 */

import { isTextDptMain, textDptCharWidth } from './knxSend';
import { valueUnit } from './dpt';

export type BusPayload =
  | boolean
  | number
  | string
  | { control: boolean; value: string }
  | { control: string; step_code: number };

export interface DiscreteChoice {
  /** Button / option text, lowercase like the telegram list. */
  label: string;
  payload: BusPayload;
}

/** [value 0, value 1] for each 1-bit subtype. */
const DPT1: Record<number, [string, string]> = {
  1: ['off', 'on'],
  2: ['false', 'true'],
  3: ['disable', 'enable'],
  4: ['no_ramp', 'ramp'],
  5: ['no_alarm', 'alarm'],
  6: ['low', 'high'],
  7: ['decrease', 'increase'],
  8: ['up', 'down'],
  9: ['open', 'close'],
  10: ['stop', 'start'],
  11: ['inactive', 'active'],
  12: ['not_inverted', 'inverted'],
  13: ['start_stop', 'cyclically'],
  14: ['fixed', 'calculated'],
  15: ['no_action', 'reset'],
  16: ['no_action', 'acknowledge'],
  17: ['trigger_0', 'trigger'],
  18: ['not_occupied', 'occupied'],
  19: ['closed', 'open'],
  21: ['or', 'and'],
  22: ['scene_a', 'scene_b'],
  23: ['up_down_mode', 'step_stop_mode'],
  24: ['day', 'night'],
  100: ['cool', 'heat'],
  1200: ['consumer', 'producer'],
  1201: ['positive', 'negative'],
};

/** Value bit of each 2-bit controlled subtype. 2.009 is up/down, not open/close. */
const DPT2: Record<number, [string, string]> = {
  1: ['off', 'on'],
  2: ['false', 'true'],
  3: ['disable', 'enable'],
  4: ['no_ramp', 'ramp'],
  5: ['no_alarm', 'alarm'],
  6: ['low', 'high'],
  7: ['decrease', 'increase'],
  8: ['up', 'down'],
  9: ['up', 'down'],
  10: ['stop', 'start'],
  11: ['inactive', 'active'],
  12: ['not_inverted', 'inverted'],
};

/** Direction of each 4-bit control subtype; the step code is 0–7. */
const DPT3: Record<number, [string, string]> = {
  7: ['decrease', 'increase'],
  8: ['up', 'down'],
};

/** Underscores → spaces; keep lowercase for list/button parity with the backend. */
function displayName(name: string): string {
  return name.replace(/_/g, ' ').toLowerCase();
}

function parseDptKey(dptKey: string): { main: number; sub?: number } | null {
  const match = dptKey.trim().match(/^(\d+)(?:\.(\d+))?$/);
  if (!match) return null;
  return { main: Number(match[1]), sub: match[2] !== undefined ? Number(match[2]) : undefined };
}

function samePayload(a: BusPayload, b: BusPayload): boolean {
  if (typeof a !== 'object' || typeof b !== 'object' || a == null || b == null) return a === b;
  const aKeys = Object.keys(a);
  const bKeys = Object.keys(b);
  if (aKeys.length !== bKeys.length) return false;
  return aKeys.every(key => (a as Record<string, unknown>)[key] === (b as Record<string, unknown>)[key]);
}

/**
 * One choice per legal value, in DPT order (bit 0, then bit 1).
 * Null when this DPT is not a ≤4-bit type with a known vocabulary.
 */
export function discreteDptValues(dptKey?: string | null): DiscreteChoice[] | null {
  if (!dptKey) return null;
  const parsed = parseDptKey(dptKey);
  if (!parsed || parsed.sub == null) return null;

  if (parsed.main === 1) {
    const pair = DPT1[parsed.sub];
    if (!pair) return null;
    return [
      { label: displayName(pair[0]), payload: false },
      { label: displayName(pair[1]), payload: true },
    ];
  }

  if (parsed.main === 2) {
    const pair = DPT2[parsed.sub];
    if (!pair) return null;
    return [false, true].flatMap(control =>
      pair.map(name => ({
        label: control ? `${displayName(name)} (control)` : displayName(name),
        payload: { control, value: name },
      })),
    );
  }

  if (parsed.main === 3) {
    const pair = DPT3[parsed.sub];
    if (!pair) return null;
    return pair.flatMap(name =>
      Array.from({ length: 8 }, (_, step) => ({
        label: `${displayName(name)} ${step}`,
        payload: { control: name, step_code: step },
      })),
    );
  }

  return null;
}

/** Words for a sent payload, matching the value shown in the telegram list. */
export function describeBusPayload(payload: BusPayload, dptKey?: string | null): string {
  const choices = discreteDptValues(dptKey);
  const hit = choices?.find(choice => samePayload(choice.payload, payload));
  if (hit) return hit.label;
  if (typeof payload === 'boolean') return payload ? 'on' : 'off';
  if (typeof payload === 'object') return JSON.stringify(payload);
  return String(payload);
}

/** Bit width of a ≤4-bit discrete DPT main (1 / 2 / 3), else null. */
export function discreteDptBitWidth(dptKey?: string | null): number | null {
  const parsed = dptKey ? parseDptKey(dptKey) : null;
  if (!parsed) return null;
  if (parsed.main === 1) return 1;
  if (parsed.main === 2) return 2;
  if (parsed.main === 3) return 4;
  return null;
}

/**
 * Raw nibble / bit pattern for a discrete ≤4-bit payload (same packing as
 * formatBusValueForDpt / the bus). Null when the payload is not a known
 * discrete encoding for this DPT.
 */
export function discretePayloadRawBits(
  payload: BusPayload,
  dptKey?: string | null,
): number | null {
  const parsed = dptKey ? parseDptKey(dptKey) : null;
  if (!parsed) return null;

  if (parsed.main === 1) {
    if (typeof payload === 'boolean') return payload ? 1 : 0;
    return null;
  }

  if (parsed.main === 2 && parsed.sub != null) {
    const pair = DPT2[parsed.sub];
    if (!pair || typeof payload !== 'object' || payload == null || !('value' in payload)) return null;
    const control = Boolean((payload as { control: boolean }).control);
    const name = String((payload as { value: string }).value);
    const valueBit = pair.indexOf(name);
    if (valueBit < 0) return null;
    return (control ? 2 : 0) | valueBit;
  }

  if (parsed.main === 3 && parsed.sub != null) {
    const pair = DPT3[parsed.sub];
    if (!pair || typeof payload !== 'object' || payload == null || !('step_code' in payload)) return null;
    const control = String((payload as { control: string }).control);
    const step = Number((payload as { step_code: number }).step_code);
    if (!Number.isFinite(step) || step < 0 || step > 7) return null;
    const dirBit = pair.indexOf(control);
    if (dirBit < 0) return null;
    return (dirBit ? 8 : 0) | (step & 7);
  }

  return null;
}

export type DiscreteLabelMode = 'name' | 'hex' | 'bin';

/** Cycle decoded → hex → binary → decoded (Ctrl-click on ≤4-bit send buttons). */
export function nextDiscreteLabelMode(mode: DiscreteLabelMode): DiscreteLabelMode {
  if (mode === 'name') return 'hex';
  if (mode === 'hex') return 'bin';
  return 'name';
}


/** Button label for a discrete choice under the active display mode. */
export function formatDiscreteChoiceLabel(
  choice: DiscreteChoice,
  dptKey: string | null | undefined,
  mode: DiscreteLabelMode,
): string {
  if (mode === 'name') return choice.label;
  const bits = discretePayloadRawBits(choice.payload, dptKey);
  const width = discreteDptBitWidth(dptKey);
  if (bits == null || width == null) return choice.label;
  if (mode === 'hex') {
    const hexDigits = Math.max(1, Math.ceil(width / 4));
    return `0x${bits.toString(16).toUpperCase().padStart(hexDigits, '0')}`;
  }
  return `0b${bits.toString(2).padStart(width, '0')}`;
}

export interface BusValueView {
  value_formatted?: string | null;
  value_numeric?: number | null;
  /** Decoded object/bool/string, or undecoded raw byte list from the store. */
  value_json?: Record<string, unknown> | number[] | null;
  raw_hex?: string | null;
  unit?: string | null;
}

/** Click-cycle modes for the reusable bus-value display control. */
export type ValueDisplayMode = 'decoded' | 'decimal' | 'hex' | 'bin' | 'none';

export interface ValueDisplayOption {
  mode: ValueDisplayMode;
  /** Plain label used for aria / title (no unit). */
  label: string;
  /** Optional unit shown only in decoded mode. */
  unit?: string;
}

function normalizeHex(raw: string | null | undefined): string {
  const hex = (raw ?? '').trim();
  if (!hex) return '';
  return hex.toLowerCase().startsWith('0x') ? hex : `0x${hex}`;
}

function discreteBitsForView(value: BusValueView, dptKey?: string | null): number | null {
  const json = value.value_json;
  const fromJson = payloadFromJson(
    json != null && !Array.isArray(json) ? json : undefined,
  );
  if (fromJson != null) {
    const bits = discretePayloadRawBits(fromJson, dptKey);
    if (bits != null) return bits;
  }
  const parsed = dptKey ? parseDptKey(dptKey) : null;
  if (parsed?.main === 1) {
    const bit = coerceBit(value);
    if (bit != null) return bit ? 1 : 0;
  }
  return rawNibble(value);
}

function decimalLabelForView(value: BusValueView, dptKey?: string | null): string | null {
  const textMain = dptKey ? parseDptKey(dptKey)?.main : null;
  if (isTextDptMain(textMain)) return null;

  if (value.value_numeric != null && Number.isFinite(value.value_numeric)) {
    return String(value.value_numeric);
  }
  const bits = discreteBitsForView(value, dptKey);
  if (bits != null) return String(bits);
  const hex = (value.raw_hex ?? '').trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]+$/.test(hex)) {
    const n = Number.parseInt(hex, 16);
    if (Number.isFinite(n)) return String(n);
  }
  return null;
}

function hexLabelForView(value: BusValueView, dptKey?: string | null): string | null {
  const raw = normalizeHex(value.raw_hex);
  if (raw) return raw;
  const json = value.value_json;
  if (Array.isArray(json) && json.length > 0 && json.every(b => typeof b === 'number')) {
    return `0x${json.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }
  const bits = discreteBitsForView(value, dptKey);
  const width = discreteDptBitWidth(dptKey);
  if (bits == null || width == null) return null;
  const hexDigits = Math.max(1, Math.ceil(width / 4));
  return `0x${bits.toString(16).toUpperCase().padStart(hexDigits, '0')}`;
}

function binLabelForView(value: BusValueView, dptKey?: string | null): string | null {
  const width = discreteDptBitWidth(dptKey);
  if (width == null) return null;
  const bits = discreteBitsForView(value, dptKey);
  if (bits == null) return null;
  return `0b${bits.toString(2).padStart(width, '0')}`;
}

export interface BuildValueDisplayModesOptions {
  /**
   * When false, omit the decoded facet (no DPT, or payload does not fit the
   * DPT). Hex remains always available; bin stays ≤4-bit only.
   */
  allowDecoded?: boolean;
}

/**
 * Builds the click-cycle options for a bus value: decoded → decimal (only when
 * different from decoded) → hex → binary (≤4-bit discrete DPTs only).
 */
export function buildValueDisplayModes(
  value: BusValueView,
  dptKey?: string | null,
  opts?: BuildValueDisplayModesOptions,
): ValueDisplayOption[] {
  const allowDecoded = opts?.allowDecoded !== false && !!dptKey?.trim();
  const modes: ValueDisplayOption[] = [];

  let decodedText = '';
  if (allowDecoded) {
    const decoded = formatBusValueForDpt(value, dptKey);
    decodedText = decoded.text || '';
    // Skip empty and raw byte-list dumps; never invent a placeholder glyph.
    if (decodedText && !/^\[\s*-?\d+(\s*,\s*-?\d+)*\s*\]$/.test(decodedText.trim())) {
      modes.push({ mode: 'decoded', label: decodedText, unit: decoded.unit || undefined });
    } else {
      decodedText = '';
    }
  }

  const decimal = decimalLabelForView(value, dptKey);
  if (decimal != null && decimal !== decodedText) {
    modes.push({ mode: 'decimal', label: decimal });
  }

  const hex = hexLabelForView(value, dptKey);
  if (hex) modes.push({ mode: 'hex', label: hex });

  const bin = binLabelForView(value, dptKey);
  if (bin) modes.push({ mode: 'bin', label: bin });

  return modes;
}

/** Advance to the next display mode in the available cycle. */
export function nextValueDisplayMode(
  modes: readonly ValueDisplayOption[],
  current: ValueDisplayMode,
): ValueDisplayMode {
  if (modes.length === 0) return 'decoded';
  const idx = modes.findIndex(m => m.mode === current);
  const next = modes[(idx < 0 ? 0 : idx + 1) % modes.length];
  return next.mode;
}

/** Map a bus/telegram value onto the same words the send buttons use for this DPT. */
function coerceBit(value: BusValueView): boolean | null {
  if (value.value_numeric === 0 || value.value_numeric === 1) return value.value_numeric === 1;
  const raw = (value.value_formatted ?? '').trim().toLowerCase().replace(/_/g, ' ');
  if (!raw) return null;
  if (raw === '0' || raw === 'false' || raw === 'off') return false;
  if (raw === '1' || raw === 'true' || raw === 'on') return true;
  return null;
}

function rawNibble(value: BusValueView): number | null {
  if (typeof value.value_numeric === 'number' && Number.isFinite(value.value_numeric)) {
    return Math.trunc(value.value_numeric) & 0xff;
  }
  const hex = (value.raw_hex ?? '').trim().toLowerCase().replace(/^0x/, '');
  if (/^[0-9a-f]+$/.test(hex)) {
    const n = Number.parseInt(hex, 16);
    return Number.isFinite(n) ? (n & 0xff) : null;
  }
  const formatted = (value.value_formatted ?? '').trim();
  if (/^\d+$/.test(formatted)) return Number.parseInt(formatted, 10) & 0xff;
  return null;
}

function payloadFromJson(json: Record<string, unknown> | null | undefined): BusPayload | null {
  if (!json || typeof json !== 'object') return null;
  if ('step_code' in json && 'control' in json) {
    return { control: String(json.control), step_code: Number(json.step_code) };
  }
  if ('value' in json && 'control' in json && typeof json.control === 'boolean') {
    return { control: json.control, value: String(json.value) };
  }
  return null;
}

/**
 * Display text (+ optional unit) for a last-seen / bus value under an effective DPT.
 * Discrete ≤4-bit DPTs use the same lowercase words as the send buttons; other
 * DPTs keep value_formatted / numeric / hex and the telegram unit.
 */
export function formatBusValueForDpt(
  value: BusValueView,
  dptKey?: string | null,
): { text: string; unit: string } {
  const choices = discreteDptValues(dptKey);
  const parsed = dptKey ? parseDptKey(dptKey) : null;
  const textDpt = isTextDptMain(parsed?.main);
  // Text DPTs keep leading/trailing spaces; other DPTs still trim labels.
  const rawFormatted = value.value_formatted ?? '';
  const formatted = textDpt ? rawFormatted : rawFormatted.trim();
  const formattedKey = formatted.trim().toLowerCase().replace(/_/g, ' ');

  if (choices && choices.length > 0) {
    const json = value.value_json;
    const fromJson = payloadFromJson(
      json != null && !Array.isArray(json) ? json : undefined,
    );
    if (fromJson) {
      const hit = choices.find(c => samePayload(c.payload, fromJson));
      if (hit) return { text: hit.label, unit: '' };
    }

    const byLabel = choices.find(c => c.label === formattedKey);
    if (byLabel) return { text: byLabel.label, unit: '' };

    if (parsed?.main === 1 && choices.length === 2) {
      const bit = coerceBit(value);
      if (bit != null) return { text: choices[bit ? 1 : 0].label, unit: '' };
    }

    if (parsed?.main === 2 && parsed.sub != null) {
      const pair = DPT2[parsed.sub];
      const n = rawNibble(value);
      if (pair && n != null) {
        const valueBit = (n & 1) !== 0;
        const control = (n & 2) !== 0;
        const name = pair[valueBit ? 1 : 0];
        const label = control ? `${displayName(name)} (control)` : displayName(name);
        return { text: label, unit: '' };
      }
    }

    if (parsed?.main === 3 && parsed.sub != null) {
      const pair = DPT3[parsed.sub];
      const n = rawNibble(value);
      if (pair && n != null) {
        const step = n & 7;
        const dir = pair[(n & 8) !== 0 ? 1 : 0];
        return { text: `${displayName(dir)} ${step}`, unit: '' };
      }
    }
  }

  if (parsed?.main === 1 && parsed.sub == null) {
    const bit = coerceBit(value);
    if (bit != null) return { text: bit ? 'on' : 'off', unit: '' };
  }

  let text = formatted
    || (value.value_numeric != null ? String(value.value_numeric) : '')
    || value.raw_hex
    || '';
  if (textDpt && text) {
    const width = textDptCharWidth(parsed?.main);
    if (width != null) text = text.padEnd(width, ' ').slice(0, width);
  }
  const unit = text ? valueUnit(value.unit) : '';
  return { text, unit };
}
