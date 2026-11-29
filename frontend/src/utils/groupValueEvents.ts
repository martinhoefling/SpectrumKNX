/**
 * One classifier for GroupValue Read / Response / Write.
 *
 * Callers:
 * - Send panel and popover: GA phase comes from GaReadResponseIndex (latest Read
 *   plus newest Response per source), updated as telegrams enter/leave `ingested`.
 * - Telegram table: a Read is painted answered when earliestResponseAfter the
 *   row's timestamp is defined (all sorts). Jump still scans the telegram list
 *   for the earliest later Response via matchingResponse.
 */

import { createListMemo } from './listMemo';

export type BusEventKind = 'read' | 'response' | 'write' | 'other';

export interface GroupValueTelegram {
  timestamp: string;
  target_address: string;
  source_address?: string | null;
  simplified_type?: string | null;
  telegram_type?: string | null;
}

// The bus knows a handful of type labels, and every scan of the buffer asks for
// the kind of each telegram's label. Remembered per label, so a scan costs a
// lookup per telegram instead of trimming and searching the string again.
const kindByLabel = new Map<string, BusEventKind>();
const KIND_CACHE_LIMIT = 256;

function kindOfLabel(label: string): BusEventKind {
  const u = label.trim().toUpperCase();
  if (!u) return 'other';
  if (u.includes('RESPONSE')) return 'response';
  if (u.includes('READ')) return 'read';
  if (u.includes('WRITE')) return 'write';
  return 'other';
}

/** Response, then Read, then Write. A label that names a Response is never a Read. */
export function busEventKind(label: string | null | undefined): BusEventKind {
  if (!label) return 'other';
  let kind = kindByLabel.get(label);
  if (kind === undefined) {
    kind = kindOfLabel(label);
    if (kindByLabel.size < KIND_CACHE_LIMIT) kindByLabel.set(label, kind);
  }
  return kind;
}

/**
 * simplified_type wins when it is Read, Response, or Write (any casing).
 * Otherwise the raw telegram_type is used. A telegram is only one kind.
 */
export function telegramBusEventKind(
  t: { simplified_type?: string | null; telegram_type?: string | null } | null | undefined,
): BusEventKind {
  if (!t) return 'other';
  const simplified = busEventKind(t.simplified_type);
  if (simplified !== 'other') return simplified;
  return busEventKind(t.telegram_type);
}

export function isReadKind(kind: string | null | undefined): boolean {
  return busEventKind(kind) === 'read';
}

export function isResponseKind(kind: string | null | undefined): boolean {
  return busEventKind(kind) === 'response';
}

export function isGroupRead(
  t: { simplified_type?: string | null; telegram_type?: string | null } | null | undefined,
): boolean {
  return telegramBusEventKind(t) === 'read';
}

export function isGroupResponse(
  t: { simplified_type?: string | null; telegram_type?: string | null } | null | undefined,
): boolean {
  return telegramBusEventKind(t) === 'response';
}

export function isGroupWrite(
  t: { simplified_type?: string | null; telegram_type?: string | null } | null | undefined,
): boolean {
  return telegramBusEventKind(t) === 'write';
}

/** A Response answers a Read only when that Read is strictly older. */
export function responseAnswersRead(readMs: number, responseMs: number): boolean {
  return Number.isFinite(readMs) && Number.isFinite(responseMs) && readMs < responseMs;
}

export function readFollowKey(t: { timestamp: string; target_address: string }): string {
  return `${t.timestamp}|${t.target_address}`;
}

/**
 * Earliest Response on the same group address strictly after the Read.
 * Same address string, not a trimmed or normalised form. Equal timestamps
 * do not answer. Invalid timestamps are ignored.
 */
export function matchingResponse<T extends GroupValueTelegram>(
  read: T,
  rows: readonly T[],
): T | null {
  if (!read.target_address || !isGroupRead(read)) return null;
  const readMs = Date.parse(read.timestamp);
  if (!Number.isFinite(readMs)) return null;
  let best: T | null = null;
  let bestMs = Infinity;
  let bestOrder = Infinity;
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    if (t.target_address !== read.target_address || !isGroupResponse(t)) continue;
    const ms = Date.parse(t.timestamp);
    if (!responseAnswersRead(readMs, ms)) continue;
    if (ms < bestMs || (ms === bestMs && i < bestOrder)) {
      best = t;
      bestMs = ms;
      bestOrder = i;
    }
  }
  return best;
}

/**
 * Reads that a later Response on the same GA has followed.
 * The value is the earliest such Response. Keys are `timestamp|target`.
 */
export function responsesFollowingReads<T extends GroupValueTelegram>(
  rows: readonly T[],
): Map<string, T> {
  const responses = new Map<string, { ms: number; order: number; row: T }[]>();
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    if (!t.target_address || !isGroupResponse(t)) continue;
    const ms = Date.parse(t.timestamp);
    if (!Number.isFinite(ms)) continue;
    const entry = { ms, order: i, row: t };
    const list = responses.get(t.target_address);
    if (list) list.push(entry);
    else responses.set(t.target_address, [entry]);
  }
  for (const list of responses.values()) {
    list.sort((a, b) => a.ms - b.ms || a.order - b.order);
  }

  const followed = new Map<string, T>();
  for (const t of rows) {
    if (!t.target_address || !isGroupRead(t)) continue;
    const ms = Date.parse(t.timestamp);
    const list = responses.get(t.target_address);
    if (!list || !Number.isFinite(ms)) continue;
    let lo = 0;
    let hi = list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (!responseAnswersRead(ms, list[mid].ms)) lo = mid + 1;
      else hi = mid;
    }
    if (lo < list.length) followed.set(readFollowKey(t), list[lo].row);
  }
  return followed;
}

/** True when some Response on the Read's GA is strictly newer than the Read. */
export function readEventAnswered(
  read: { timestamp: string; target_address?: string | null; simplified_type?: string | null; telegram_type?: string | null } | null | undefined,
  rows: readonly GroupValueTelegram[],
): boolean {
  if (!read?.target_address) return false;
  return matchingResponse({ ...read, target_address: read.target_address }, rows) != null;
}

/**
 * How a Read was answered within its window (this Read → next Read on the same
 * GA, or end of buffer). Counted by distinct Response `source_address` (KO/PA).
 */
export type ReadOutcome = 'unanswered' | 'answered-one' | 'answered-multi';

/** Suffix for TT / filter labels: unanswered -, one +1, multi +x. */
export function readOutcomeLabelSuffix(outcome: ReadOutcome): string {
  // NBSP so "Read +1" never wraps between word and suffix.
  if (outcome === 'unanswered') return '\u00a0-';
  if (outcome === 'answered-one') return '\u00a0+1';
  return '\u00a0+x';
}

/**
 * Outcome of responses after `readMs` on a GA index entry (distinct sources
 * whose latest stored Response is strictly newer than the Read).
 */
export function readOutcomeAfter(
  entry: GaReadResponseEntry | undefined,
  readMs: number,
): ReadOutcome {
  let n = 0;
  if (entry && Number.isFinite(readMs)) {
    for (const ms of entry.responsesBySource.values()) {
      if (responseAnswersRead(readMs, ms)) n += 1;
    }
  }
  if (n === 0) return 'unanswered';
  if (n === 1) return 'answered-one';
  return 'answered-multi';
}

/** Outcome for the GA's latest Read window (`latestReadMs`), or null if none. */
export function readOutcomeFromGaEntry(
  entry: GaReadResponseEntry | undefined,
): ReadOutcome | null {
  if (!entry || entry.latestReadMs == null) return null;
  return readOutcomeAfter(entry, entry.latestReadMs);
}

/** Outcome for one Read telegram from the GA index (or null when not a Read). */
export function readOutcomeForTelegram(
  index: GaReadResponseIndex,
  t: { timestamp: string; target_address?: string | null; simplified_type?: string | null; telegram_type?: string | null },
): ReadOutcome | null {
  if (!isGroupRead(t) || !t.target_address) return null;
  const readMs = Date.parse(t.timestamp);
  if (!Number.isFinite(readMs)) return null;
  return readOutcomeAfter(index.get(t.target_address), readMs);
}

// The outcomes per buffer: the list and the filter pane's tallies classify the
// same published buffer in one render and share one pass.
const classifiedReads = createListMemo<GroupValueTelegram, Map<string, ReadOutcome>>();

/**
 * Classify every Read in `rows`. Window = responses on the same GA strictly
 * after the Read and strictly before the next Read on that GA.
 * The result is shared between callers and must not be modified.
 */
export function classifyReadsInBuffer(
  rows: readonly GroupValueTelegram[],
): Map<string, ReadOutcome> {
  return classifiedReads.get(rows)
    ?? classifiedReads.set(rows, outcomesOfPredecessor(rows) ?? classifyReads(rows));
}

function isReadOrResponse(t: GroupValueTelegram): boolean {
  const kind = telegramBusEventKind(t);
  return kind === 'read' || kind === 'response';
}

/**
 * A live buffer is its predecessor with a few telegrams in front and a few
 * dropped at the end. Outcomes depend on Reads and Responses alone, so an edit
 * without either leaves them as they were.
 */
function outcomesOfPredecessor(rows: readonly GroupValueTelegram[]): Map<string, ReadOutcome> | null {
  const before = classifiedReads.before(rows);
  if (!before) return null;
  const { edge } = before;
  for (let i = 0; i < edge.dest; i++) if (isReadOrResponse(rows[i])) return null;
  for (let i = edge.dest + edge.keep; i < rows.length; i++) if (isReadOrResponse(rows[i])) return null;
  for (let i = 0; i < edge.prevFrom; i++) if (isReadOrResponse(edge.prev[i])) return null;
  for (let i = edge.prevFrom + edge.keep; i < edge.prev.length; i++) if (isReadOrResponse(edge.prev[i])) return null;
  return before.value;
}

function classifyReads(rows: readonly GroupValueTelegram[]): Map<string, ReadOutcome> {
  type Ev = { ms: number; order: number; kind: 'read' | 'response'; key?: string; source?: string };
  const byGa = new Map<string, Ev[]>();
  for (let i = 0; i < rows.length; i++) {
    const t = rows[i];
    if (!t.target_address) continue;
    // Most telegrams are Writes: decide that before parsing their time.
    const kind = telegramBusEventKind(t);
    if (kind !== 'read' && kind !== 'response') continue;
    const ms = Date.parse(t.timestamp);
    if (!Number.isFinite(ms)) continue;
    let list = byGa.get(t.target_address);
    if (!list) {
      list = [];
      byGa.set(t.target_address, list);
    }
    if (kind === 'read') list.push({ ms, order: i, kind, key: readFollowKey(t) });
    else list.push({ ms, order: i, kind, source: (t.source_address ?? '').trim() });
  }

  const out = new Map<string, ReadOutcome>();
  for (const events of byGa.values()) {
    events.sort((a, b) => a.ms - b.ms || a.order - b.order);
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.kind !== 'read' || !ev.key) continue;
      let nextReadMs = Infinity;
      for (let j = i + 1; j < events.length; j++) {
        if (events[j].kind === 'read') {
          nextReadMs = events[j].ms;
          break;
        }
      }
      const sources = new Set<string>();
      for (let j = i + 1; j < events.length; j++) {
        const later = events[j];
        if (later.ms >= nextReadMs) break;
        if (later.kind !== 'response') continue;
        if (!responseAnswersRead(ev.ms, later.ms)) continue;
        sources.add(later.source ?? '');
      }
      out.set(
        ev.key,
        sources.size === 0 ? 'unanswered' : sources.size === 1 ? 'answered-one' : 'answered-multi',
      );
    }
  }
  return out;
}

/** Keys of reads that a later Response on the same GA has followed. */
export function answeredReadIds(rows: readonly GroupValueTelegram[]): Set<string> {
  return answeredReadIdsFromIndex(rebuildGaReadResponseIndex(rows), rows);
}

/** Same as answeredReadIds, from an existing index (no second rebuild of responses). */
export function answeredReadIdsFromIndex(
  index: GaReadResponseIndex,
  rows: readonly GroupValueTelegram[],
): Set<string> {
  const ids = new Set<string>();
  for (const t of rows) {
    if (!t.target_address || !isGroupRead(t)) continue;
    if (readHasLaterResponse(index, t)) ids.add(readFollowKey(t));
  }
  return ids;
}

export interface ViewportSpan {
  index: number;
  start: number;
  end: number;
}

/**
 * Rows whose layout box intersects [scrollTop, scrollTop + viewportHeight).
 * A zero-height span is unmeasured and does not count. Overscan that does
 * not intersect the scrollport is excluded.
 */
export function rowsIntersectingViewport<T>(
  rows: readonly T[],
  spans: readonly ViewportSpan[],
  scrollTop: number,
  viewportHeight: number,
): T[] {
  if (!(viewportHeight > 0)) return [];
  const viewBottom = scrollTop + viewportHeight;
  const out: T[] = [];
  for (const span of spans) {
    if (!(span.end > span.start)) continue;
    if (!(span.end > scrollTop && span.start < viewBottom)) continue;
    const row = rows[span.index];
    if (row) out.push(row);
  }
  return out;
}

/** Seen-read state of one group address. Follows the latest Read or Response. */
export type GaReadPhase = 'none' | 'request' | 'answered';

/** Per-GA latest Read and newest Response timestamp per source PA. */
export type GaReadResponseEntry = {
  latestReadMs?: number;
  responsesBySource: Map<string, number>;
};

export type GaReadResponseIndex = Map<string, GaReadResponseEntry>;

export function createGaReadResponseIndex(): GaReadResponseIndex {
  return new Map();
}

function emptyEntry(): GaReadResponseEntry {
  return { responsesBySource: new Map() };
}

function ensureEntry(index: GaReadResponseIndex, addr: string): GaReadResponseEntry {
  let entry = index.get(addr);
  if (!entry) {
    entry = emptyEntry();
    index.set(addr, entry);
  }
  return entry;
}

/** Earliest stored response ms strictly after `readMs`; undefined if none. */
export function earliestResponseAfter(
  entry: GaReadResponseEntry | undefined,
  readMs: number,
): number | undefined {
  if (!entry || !Number.isFinite(readMs)) return undefined;
  let best: number | undefined;
  for (const ms of entry.responsesBySource.values()) {
    if (!responseAnswersRead(readMs, ms)) continue;
    if (best == null || ms < best) best = ms;
  }
  return best;
}

export function latestResponseMs(entry: GaReadResponseEntry | undefined): number | undefined {
  if (!entry || entry.responsesBySource.size === 0) return undefined;
  let best = -Infinity;
  for (const ms of entry.responsesBySource.values()) {
    if (ms > best) best = ms;
  }
  return best === -Infinity ? undefined : best;
}

/** Deep-enough copy for nested providers (new maps, same numeric values). */
export function cloneGaReadResponseIndex(index: GaReadResponseIndex): GaReadResponseIndex {
  const out = createGaReadResponseIndex();
  for (const [addr, entry] of index) {
    out.set(addr, {
      latestReadMs: entry.latestReadMs,
      responsesBySource: new Map(entry.responsesBySource),
    });
  }
  return out;
}

/**
 * Apply one telegram. Returns true when the index changed.
 * Writes and invalid rows are ignored.
 */
export function applyGaReadResponse(index: GaReadResponseIndex, t: GroupValueTelegram): boolean {
  const addr = t.target_address;
  if (!addr) return false;
  const ms = Date.parse(t.timestamp);
  if (!Number.isFinite(ms)) return false;

  if (isGroupRead(t)) {
    const entry = ensureEntry(index, addr);
    if (entry.latestReadMs != null && !(ms > entry.latestReadMs)) return false;
    entry.latestReadMs = ms;
    return true;
  }

  if (isGroupResponse(t)) {
    // Empty source still counts (legacy gaReadPhases ignored source). Slot "".
    const source = (t.source_address ?? '').trim();
    const entry = ensureEntry(index, addr);
    const prev = entry.responsesBySource.get(source);
    if (prev != null && !(ms > prev)) return false;
    entry.responsesBySource.set(source, ms);
    return true;
  }

  return false;
}

/** Rebuild one GA from `rows` (only that address). */
export function rebuildGaReadResponseAddress(
  index: GaReadResponseIndex,
  addr: string,
  rows: readonly GroupValueTelegram[],
): void {
  index.delete(addr);
  for (const t of rows) {
    if (t.target_address !== addr) continue;
    applyGaReadResponse(index, t);
  }
}

/**
 * Retract one telegram. When it was the stored latest on that side, rebuild
 * that GA (or that source slot) from `remaining`. Returns true if the index changed.
 */
export function retractGaReadResponse(
  index: GaReadResponseIndex,
  t: GroupValueTelegram,
  remaining: readonly GroupValueTelegram[],
): boolean {
  const addr = t.target_address;
  if (!addr) return false;
  const ms = Date.parse(t.timestamp);
  if (!Number.isFinite(ms)) return false;
  const entry = index.get(addr);
  if (!entry) return false;

  if (isGroupRead(t)) {
    if (entry.latestReadMs !== ms) return false;
    rebuildGaReadResponseAddress(index, addr, remaining);
    return true;
  }

  if (isGroupResponse(t)) {
    const source = (t.source_address ?? '').trim();
    if (entry.responsesBySource.get(source) !== ms) return false;
    // Rebuild this GA so an older response from the same source can resurface.
    rebuildGaReadResponseAddress(index, addr, remaining);
    return true;
  }

  return false;
}

export function rebuildGaReadResponseIndex(
  rows: readonly GroupValueTelegram[],
): GaReadResponseIndex {
  const index = createGaReadResponseIndex();
  for (const t of rows) applyGaReadResponse(index, t);
  return index;
}

export function gaPhaseFor(
  index: GaReadResponseIndex,
  address: string | null | undefined,
): GaReadPhase {
  const addr = (address ?? '').trim();
  if (!addr) return 'none';
  const entry = index.get(addr);
  if (!entry) return 'none';
  const readMs = entry.latestReadMs;
  const answered = readMs == null
    ? entry.responsesBySource.size > 0
    : earliestResponseAfter(entry, readMs) != null;
  if (answered) return 'answered';
  if (readMs != null) return 'request';
  return 'none';
}

export function readHasLaterResponse(
  index: GaReadResponseIndex,
  read: { timestamp: string; target_address?: string | null } | null | undefined,
): boolean {
  const addr = read?.target_address;
  if (!addr || !read) return false;
  const readMs = Date.parse(read.timestamp);
  if (!Number.isFinite(readMs)) return false;
  return earliestResponseAfter(index.get(addr), readMs) != null;
}

/**
 * Per-GA read phase from known telegrams (rebuild + gaPhaseFor).
 * Prefer the incremental index on the live path.
 */
export function gaReadPhases(rows: readonly GroupValueTelegram[]): Map<string, GaReadPhase> {
  const index = rebuildGaReadResponseIndex(rows);
  const map = new Map<string, GaReadPhase>();
  for (const addr of index.keys()) {
    const phase = gaPhaseFor(index, addr);
    if (phase !== 'none') map.set(addr, phase);
  }
  return map;
}

/** Across several addresses an open read wins, then an answered one. */
export function mergeGaReadPhase(a: GaReadPhase, b: GaReadPhase): GaReadPhase {
  if (a === 'request' || b === 'request') return 'request';
  if (a === 'answered' || b === 'answered') return 'answered';
  return 'none';
}

/** Phase across several addresses: an open read wins, then an answered one. */
export function combineGaReadPhase(
  map: Map<string, GaReadPhase>,
  addresses: string[],
): GaReadPhase {
  let phase: GaReadPhase = 'none';
  for (const address of addresses) {
    phase = mergeGaReadPhase(phase, map.get(address.trim()) ?? 'none');
    if (phase === 'request') return phase;
  }
  return phase;
}
