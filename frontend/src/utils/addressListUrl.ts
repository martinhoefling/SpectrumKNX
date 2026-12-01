/**
 * Address lists in a monitor or share query (`plot`, `ls`, `src`, `tgt`).
 *
 * A short list stays comma-separated (`1/2/3,4/5/6`), which is what existing
 * links contain. Node rejects a request whose header block exceeds 16 KiB, and
 * the page URL is part of that block, so a list that would push the query past
 * {@link MONITOR_URL_BUDGET} is stored as 16-bit addresses in base64url. The
 * packed value starts with `.`, which a group or physical address never does,
 * so the two forms do not overlap. A list that cannot be packed, or that is
 * still too long afterwards, is left for the caller to keep out of the bar.
 */

/** Query length that stays inside Node's default header limit, cookies included. */
export const MONITOR_URL_BUDGET = 8 * 1024;

/** Marks a packed list. Absent from every literal group or physical address. */
const PACKED_PREFIX = '.';

const ADDRESS_PARAM = /^(?:plot|ls|src|tgt|hide|f\d+_(?:src|tgt))$/;

const GA3 = /^(\d+)\/(\d+)\/(\d+)$/;
const GA2 = /^(\d+)\/(\d+)$/;
const GAF = /^(\d+)$/;
const PA = /^(\d+)\.(\d+)\.(\d+)$/;

const KIND_GA3 = 1;
const KIND_GA2 = 2;
const KIND_FREE = 3;
const KIND_PA = 4;

interface PackedAddress {
  kind: number;
  value: number;
}

function classify(addr: string): PackedAddress | null {
  let m = GA3.exec(addr);
  if (m) {
    const main = Number(m[1]);
    const mid = Number(m[2]);
    const sub = Number(m[3]);
    if (main > 31 || mid > 7 || sub > 255) return null;
    return { kind: KIND_GA3, value: (main << 11) | (mid << 8) | sub };
  }
  m = GA2.exec(addr);
  if (m) {
    const main = Number(m[1]);
    const sub = Number(m[2]);
    if (main > 31 || sub > 2047) return null;
    return { kind: KIND_GA2, value: (main << 11) | sub };
  }
  m = PA.exec(addr);
  if (m) {
    const area = Number(m[1]);
    const line = Number(m[2]);
    const device = Number(m[3]);
    if (area > 15 || line > 15 || device > 255) return null;
    return { kind: KIND_PA, value: (area << 12) | (line << 8) | device };
  }
  m = GAF.exec(addr);
  if (m) {
    const n = Number(m[1]);
    if (n > 65535) return null;
    return { kind: KIND_FREE, value: n };
  }
  return null;
}

function formatPacked(kind: number, value: number): string | null {
  if (value < 0 || value > 65535) return null;
  if (kind === KIND_GA3) return `${(value >> 11) & 31}/${(value >> 8) & 7}/${value & 255}`;
  if (kind === KIND_GA2) return `${(value >> 11) & 31}/${value & 2047}`;
  if (kind === KIND_FREE) return String(value);
  if (kind === KIND_PA) return `${(value >> 12) & 15}.${(value >> 8) & 15}.${value & 255}`;
  return null;
}

function toBase64Url(bytes: number[]): string {
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array | null {
  if (!text || /[^A-Za-z0-9_-]/.test(text)) return null;
  const pad = text.length % 4 === 0 ? '' : '='.repeat(4 - (text.length % 4));
  try {
    const bin = atob(text.replace(/-/g, '+').replace(/_/g, '/') + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

/** Packed form, or null when an entry is not a 16-bit group or physical address. */
export function packAddressList(addresses: readonly string[]): string | null {
  if (addresses.length === 0) return null;
  const items: PackedAddress[] = [];
  for (const addr of addresses) {
    const item = classify(addr);
    if (!item) return null;
    items.push(item);
  }
  const bytes: number[] = [];
  const homogeneous = items.every(item => item.kind === items[0]!.kind);
  if (homogeneous) {
    bytes.push(items[0]!.kind);
    for (const item of items) bytes.push((item.value >> 8) & 255, item.value & 255);
  } else {
    bytes.push(0);
    for (const item of items) bytes.push(item.kind, (item.value >> 8) & 255, item.value & 255);
  }
  return PACKED_PREFIX + toBase64Url(bytes);
}

function unpackAddressList(payload: string): string[] | null {
  const bytes = fromBase64Url(payload);
  if (!bytes || bytes.length < 3) return null;
  const kind = bytes[0]!;
  const out: string[] = [];
  if (kind === 0) {
    if ((bytes.length - 1) % 3 !== 0) return null;
    for (let i = 1; i < bytes.length; i += 3) {
      const formatted = formatPacked(bytes[i]!, (bytes[i + 1]! << 8) | bytes[i + 2]!);
      if (!formatted) return null;
      out.push(formatted);
    }
    return out;
  }
  if (kind !== KIND_GA3 && kind !== KIND_GA2 && kind !== KIND_FREE && kind !== KIND_PA) return null;
  if ((bytes.length - 1) % 2 !== 0) return null;
  for (let i = 1; i < bytes.length; i += 2) {
    const formatted = formatPacked(kind, (bytes[i]! << 8) | bytes[i + 1]!);
    if (!formatted) return null;
    out.push(formatted);
  }
  return out;
}

/** Literal comma list, or the packed form when the value starts with `.`. */
export function decodeAddressList(value: string | null): string[] {
  if (!value) return [];
  if (value.startsWith(PACKED_PREFIX)) return unpackAddressList(value.slice(PACKED_PREFIX.length)) ?? [];
  return value.split(',').filter(Boolean);
}

/**
 * When the query is over the budget, rewrite address params into the packed
 * form. Lists that contain something other than a 16-bit address stay literal.
 */
export function compressAddressQuery(p: URLSearchParams): void {
  if (p.toString().length <= MONITOR_URL_BUDGET) return;
  for (const key of [...p.keys()]) {
    if (!ADDRESS_PARAM.test(key)) continue;
    const raw = p.get(key);
    if (!raw || raw.startsWith(PACKED_PREFIX)) continue;
    const packed = packAddressList(raw.split(',').filter(Boolean));
    if (packed) p.set(key, packed);
  }
}
