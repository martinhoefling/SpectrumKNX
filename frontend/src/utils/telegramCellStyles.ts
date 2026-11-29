/**
 * Telegram-table cell style class names. Visual tokens live as `--tt-*` CSS
 * variables / `.tt-*` classes in index.css so future prefs can restyle cells
 * without touching call sites. Read/Response detection lives in groupValueEvents.
 */

import { busEventKind } from './groupValueEvents';

export const TT = {
  cell: 'tt-cell',
  time: 'tt-time',
  timeDate: 'tt-time-date',
  /** One-line date part (dim, smaller) beside `.tt-time-inline`. */
  timeDateInline: 'tt-time-date tt-time-date-inline',
  /** One-line time part beside `.tt-time-date-inline`. */
  timeInline: 'tt-time tt-time-inline',
  delta: 'tt-delta',
  deltaRow: 'tt-delta-row',
  addr: 'tt-addr',
  addrSource: 'tt-addr-source',
  addrTarget: 'tt-addr-target',
  subtitle: 'tt-subtitle',
  subtitleTargetName: 'tt-subtitle-target-name',
  type: 'tt-type',
  typeWrite: 'tt-type-write',
  typeRead: 'tt-type-read',
  /** Read whose GA later received a Response — same green as the send-panel status. */
  typeReadAnswered: 'tt-type-read-answered',
  typeResponse: 'tt-type-response',
  typeOther: 'tt-type-other',
  directionIn: 'tt-direction-in',
  directionOut: 'tt-direction-out',
  /** @deprecated Prefer `dptKey` for the two-line DPT stack key. */
  dpt: 'tt-dpt',
  dptKey: 'tt-dpt-key',
  dptSubtitle: 'tt-dpt-subtitle',
  dptDot: 'tt-dpt-dot',
  dptDot1: 'tt-dpt-dot-1',
  dptDot5: 'tt-dpt-dot-5',
  dptDot9: 'tt-dpt-dot-9',
  dptDotUnknown: 'tt-dpt-dot-unknown',
  value: 'tt-value',
  valueUnit: 'tt-value-unit',
  valueRow: 'tt-value-row',
  valueToggle: 'tt-value-toggle',
  /** Clickable exclusive-facet hit target (TIME / VALUE rows); hover hugs text. */
  facetToggle: 'tt-facet-toggle',
  /** Blank ("none") facet: invisible next-facet preview sets the hover width. */
  facetToggleEmpty: 'tt-facet-toggle tt-facet-toggle-empty',
  rawBadge: 'raw-badge',
} as const;

export type TtAddrRole = 'source' | 'target';

/** Address key class for Source / Target columns (and matching filter leaves). */
export function ttAddrClass(role: TtAddrRole): string {
  return role === 'target' ? `${TT.addr} ${TT.addrTarget}` : `${TT.addr} ${TT.addrSource}`;
}

/** Address name/subtitle class for Source / Target. */
export function ttAddrSubtitleClass(role: TtAddrRole): string {
  return role === 'target'
    ? `${TT.subtitle} ${TT.subtitleTargetName}`
    : TT.subtitle;
}

/** Type label class for Write / Read / Response (falls back to other). */
export function ttTypeClass(simplified: string | null | undefined, answered = false): string {
  switch (busEventKind(simplified)) {
    case 'write': return `${TT.type} ${TT.typeWrite}`;
    case 'read': return `${TT.type} ${answered ? TT.typeReadAnswered : TT.typeRead}`;
    case 'response': return `${TT.type} ${TT.typeResponse}`;
    default: return `${TT.type} ${TT.typeOther}`;
  }
}

/** Direction subtitle class. */
export function ttDirectionClass(direction: string | null | undefined): string {
  return direction === 'Outgoing' ? TT.directionOut : TT.directionIn;
}

/** DPT key line class (two-line DPT stack). */
export function ttDptKeyClass(): string {
  return TT.dptKey;
}

/** DPT description line class (two-line DPT stack). */
export function ttDptSubtitleClass(): string {
  return TT.dptSubtitle;
}

/** DPT colour-dot class from main category. */
export function ttDptDotClass(dptMain: number | null | undefined): string {
  if (dptMain === 1) return `${TT.dptDot} ${TT.dptDot1}`;
  if (dptMain === 5) return `${TT.dptDot} ${TT.dptDot5}`;
  if (dptMain === 9) return `${TT.dptDot} ${TT.dptDot9}`;
  return `${TT.dptDot} ${TT.dptDotUnknown}`;
}
