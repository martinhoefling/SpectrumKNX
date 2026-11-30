import { describe, expect, test } from 'vitest';
import { activeQuickFilter, compileQuickFilters, makeTextMatcher, migrateLegacyQuickPatterns, migrateLegacyQuickText } from './quickFilter';
import { expandWithDeltaContext } from './deltaContextExpansion';
import { classifyReadsInBuffer } from './groupValueEvents';
import { anchorKey } from './anchorKey';
import { makeTelegram } from '../test/telegramFactory';

const TELEGRAMS = [
  makeTelegram({ timestamp: '2024-01-01T10:00:00.000Z', target_address: '1/0/1', target_name: 'EG Licht' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:00.500Z', target_address: '2/0/1', target_name: 'OG Jalousie' }),
  makeTelegram({ timestamp: '2024-01-01T10:00:05.000Z', target_address: '3/0/1', target_name: 'OG Heizung' }),
];

describe('makeTextMatcher', () => {
  test('default is case-insensitive substring', () => {
    const m = makeTextMatcher('licht');
    expect(m('EG Licht')).toBe(true);
    expect(m('OG Jalousie')).toBe(false);
  });

  test('regex: prefix compiles a case-insensitive regex', () => {
    const m = makeTextMatcher('regex:^EG');
    expect(m('EG Licht')).toBe(true);
    expect(m('xEG')).toBe(false);
  });

  test('quoted wildcard list matches any entry', () => {
    const m = makeTextMatcher('"EG*","OG Heizung"');
    expect(m('EG Licht')).toBe(true);
    expect(m('OG Heizung')).toBe(true);
    expect(m('OG Jalousie')).toBe(false);
  });
});

describe('migrateLegacyQuickText', () => {
  test('prefixes a bare regex with regex:', () => {
    expect(migrateLegacyQuickText('Licht|Lampe')).toBe('regex:Licht|Lampe');
    const m = makeTextMatcher(migrateLegacyQuickText('Licht|Lampe'));
    expect(m('EG Licht')).toBe(true);
    expect(m('Lampe Flur')).toBe(true);
  });

  test('leaves literals and regex: prefixes alone', () => {
    expect(migrateLegacyQuickText('licht')).toBe('licht');
    expect(migrateLegacyQuickText('regex:^EG')).toBe('regex:^EG');
  });

  test('TYPE comma lists become an anchored alternation', () => {
    expect(migrateLegacyQuickText('write,read', { commaList: true })).toBe('regex:^(write|read)$');
    const m = makeTextMatcher(migrateLegacyQuickText('write,read', { commaList: true }));
    expect(m('Write')).toBe(true);
    expect(m('Read')).toBe(true);
    expect(m('Response')).toBe(false);
  });
});

describe('migrateLegacyQuickPatterns', () => {
  test('migrates name and TYPE cells only', () => {
    const next = migrateLegacyQuickPatterns({
      target: { top: '1/2/*', bottom: 'Licht|Lampe' },
      type: { top: 'write,read', bottom: '' },
    });
    expect(next.target?.top).toBe('1/2/*');
    expect(next.target?.bottom).toBe('regex:Licht|Lampe');
    expect(next.type?.top).toBe('regex:^(write|read)$');
  });
});

describe('activeQuickFilter', () => {
  test('is null while the bar is closed, disabled or empty', () => {
    const patterns = { target: { top: '', bottom: 'EG' } };
    expect(activeQuickFilter(false, true, patterns)).toBeNull();
    expect(activeQuickFilter(true, false, patterns)).toBeNull();
    expect(activeQuickFilter(true, true, {})).toBeNull();
    expect(activeQuickFilter(true, true, { delta: { top: '100', bottom: '' } })).toBeNull();
  });

  test('quick-filter matches anchor the Time-Delta-Context window (#520)', () => {
    const quick = activeQuickFilter(true, true, { target: { top: '', bottom: 'regex:^EG' } })!;
    const matches = TELEGRAMS.map(quick);
    const { items, contextKeys } = expandWithDeltaContext(TELEGRAMS, matches, anchorKey, new Set(), 1000, 1000);
    expect(items.map(t => t.target_name)).toEqual(['EG Licht', 'OG Jalousie']);
    expect([...contextKeys]).toEqual([anchorKey(TELEGRAMS[1])]);
  });

  test('a flagged telegram anchors even when it does not match the quick filter', () => {
    const quick = activeQuickFilter(true, true, { target: { top: '', bottom: 'regex:^EG' } })!;
    const matches = TELEGRAMS.map(quick);
    const matchKey = anchorKey(TELEGRAMS[0]);
    const idle = expandWithDeltaContext(TELEGRAMS, matches, anchorKey, new Set(), 1000, 1000, false);
    expect(idle.items.map(t => t.target_name)).toEqual(['EG Licht']);

    const { items, contextKeys } = expandWithDeltaContext(
      TELEGRAMS, matches, anchorKey,
      new Set([matchKey]),
      1000, 1000,
      false,
    );
    expect(items.map(t => t.target_name)).toEqual(['EG Licht', 'OG Jalousie']);
    expect([...contextKeys]).toEqual([anchorKey(TELEGRAMS[1])]);
  });

  test('skips patterns on a disabled column', () => {
    const patterns = { type: { top: 'Write', bottom: '' } };
    expect(activeQuickFilter(true, true, patterns, { type: false })).toBeNull();
  });
});

describe('compileQuickFilters TYPE', () => {
  const rows = [
    makeTelegram({
      timestamp: '2024-01-01T10:00:01.000Z',
      target_address: '1/2/3',
      simplified_type: 'Write',
      direction: 'Incoming',
    }),
    makeTelegram({
      timestamp: '2024-01-01T10:00:02.000Z',
      target_address: '1/2/3',
      simplified_type: 'Read',
      direction: 'Incoming',
    }),
    makeTelegram({
      timestamp: '2024-01-01T10:00:03.000Z',
      target_address: '1/2/3',
      source_address: '1.1.1',
      simplified_type: 'Response',
      direction: 'Outgoing',
    }),
  ];

  test('top is free text over the painted type line; bottom filters direction', () => {
    const byType = compileQuickFilters({ type: { top: 'wri', bottom: '' } });
    expect(rows.filter(byType).map(t => t.simplified_type)).toEqual(['Write']);

    const byDir = compileQuickFilters({ type: { top: '', bottom: 'Outgoing' } });
    expect(rows.filter(byDir).map(t => t.simplified_type)).toEqual(['Response']);

    const both = compileQuickFilters({ type: { top: 'regex:Write|Response', bottom: 'Outgoing' } });
    expect(rows.filter(both).map(t => t.simplified_type)).toEqual(['Response']);
  });

  test('top matches Read outcome suffixes when outcomes are provided', () => {
    const outcomes = classifyReadsInBuffer(rows);
    const bySuffix = compileQuickFilters(
      { type: { top: '+1', bottom: '' } },
      undefined,
      { readOutcomes: outcomes },
    );
    expect(rows.filter(bySuffix).map(t => t.simplified_type)).toEqual(['Read']);

    const unanswered = compileQuickFilters(
      { type: { top: 'READ\u00a0-', bottom: '' } },
      undefined,
      { readOutcomes: classifyReadsInBuffer(rows.slice(0, 2)) },
    );
    expect(rows.slice(0, 2).filter(unanswered).map(t => t.simplified_type)).toEqual(['Read']);
  });
});

describe('compileQuickFilters DPT cells', () => {
  const rows = [
    makeTelegram({ dpt_main: 1, dpt_sub: 1, dpt_name: '1.001 - Switch', unit: null }),
    makeTelegram({ dpt_main: 9, dpt_sub: 1, dpt_name: '9.001 - Temperature', unit: '°C' }),
  ];

  test('bottom matches the displayed description, not the composite dpt_name', () => {
    const bySw = compileQuickFilters({ dpt: { top: '', bottom: '"sw*"' } });
    expect(rows.filter(bySw).map(t => t.dpt_name)).toEqual(['1.001 - Switch']);

    const byTemp = compileQuickFilters({ dpt: { top: '', bottom: '"temp*"' } });
    expect(rows.filter(byTemp).map(t => t.dpt_main)).toEqual([9]);
  });

  test('top matches the displayed DPT key label', () => {
    const byKey = compileQuickFilters({ dpt: { top: '1.001', bottom: '' } });
    expect(rows.filter(byKey).map(t => t.dpt_main)).toEqual([1]);
  });
});
