import type { Telegram } from '../hooks/useWebSocket';
import { discretePayloadRawBits, type BusPayload } from './dptValues';
import { formatDpt } from './knxSend';

/** Packed plot value for binary / 2-bit controlled DPTs (bit0 = value, bit1 = control). */
export interface BinaryPlotValue {
  packed: number;
  bitWidth: 1 | 2;
}

function dptKeyOf(t: Telegram, override?: string): string | undefined {
  if (override) return override;
  return formatDpt(t.dpt_main, t.dpt_sub) || t.dpt || undefined;
}

function mainOf(t: Telegram, override?: string): number | null {
  if (t.dpt_main != null) return t.dpt_main;
  const key = dptKeyOf(t, override);
  if (!key) return null;
  const m = key.trim().match(/^(\d+)/);
  return m ? Number(m[1]) : null;
}

function isDpt2Object(json: unknown): json is { control: boolean; value: string } {
  return !!(
    json
    && typeof json === 'object'
    && !Array.isArray(json)
    && 'control' in (json as object)
    && 'value' in (json as object)
  );
}

/** DPT 1 or DPT 2 (1-bit controlled) — timeline bars, not metrics/events. */
export function isBinaryLikeDpt(t: Telegram, override?: string): boolean {
  if (t.dpt_main === 1 || t.dpt_main === 2) return true;
  if (typeof t.value_json === 'boolean') return true;
  if (isDpt2Object(t.value_json)) return true;
  const main = mainOf(t, override);
  return main === 1 || main === 2;
}

/** Bit width for a binary-like telegram (1 = DPT1, 2 = DPT2). */
export function binaryBitWidth(t: Telegram, override?: string): 1 | 2 {
  if (t.dpt_main === 2 || isDpt2Object(t.value_json)) return 2;
  const main = mainOf(t, override);
  return main === 2 ? 2 : 1;
}

/**
 * Packed 0/1 (DPT1) or 0–3 (DPT2: bit0 = value, bit1 = control) from the
 * decoded telegram. Null when the payload cannot be read as binary-like.
 */
export function parseBinaryPlotValue(t: Telegram, override?: string): BinaryPlotValue | null {
  if (!isBinaryLikeDpt(t, override)) return null;
  const width = binaryBitWidth(t, override);
  const key = dptKeyOf(t, override);

  if (width === 1) {
    if (typeof t.value_json === 'boolean') {
      return { packed: t.value_json ? 1 : 0, bitWidth: 1 };
    }
    if (typeof t.value_numeric === 'number' && (t.value_numeric === 0 || t.value_numeric === 1)) {
      return { packed: t.value_numeric, bitWidth: 1 };
    }
    if (typeof t.value_json === 'number' && (t.value_json === 0 || t.value_json === 1)) {
      return { packed: t.value_json, bitWidth: 1 };
    }
    return null;
  }

  // DPT 2 — prefer decoded object, then numeric nibble 0–3, then raw byte.
  if (isDpt2Object(t.value_json)) {
    const packed = discretePayloadRawBits(t.value_json as BusPayload, key ?? '2.001');
    if (packed != null) return { packed, bitWidth: 2 };
  }
  if (typeof t.value_numeric === 'number' && t.value_numeric >= 0 && t.value_numeric <= 3) {
    return { packed: t.value_numeric & 0x3, bitWidth: 2 };
  }
  if (typeof t.value_json === 'number' && t.value_json >= 0 && t.value_json <= 3) {
    return { packed: t.value_json & 0x3, bitWidth: 2 };
  }
  if (Array.isArray(t.value_json) && typeof t.value_json[0] === 'number') {
    return { packed: (t.value_json[0] as number) & 0x3, bitWidth: 2 };
  }
  if (key) {
    const packed = discretePayloadRawBits(t.value_json as BusPayload, key);
    if (packed != null) return { packed, bitWidth: 2 };
  }
  return null;
}
