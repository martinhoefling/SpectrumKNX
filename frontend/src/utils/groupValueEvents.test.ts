import { expect, test } from 'vitest';
import {
  answeredReadIds,
  applyGaReadResponse,
  busEventKind,
  classifyReadsInBuffer,
  cloneGaReadResponseIndex,
  createGaReadResponseIndex,
  earliestResponseAfter,
  gaPhaseFor,
  gaReadPhases,
  isGroupRead,
  isGroupResponse,
  isReadKind,
  matchingResponse,
  mergeGaReadPhase,
  readEventAnswered,
  readHasLaterResponse,
  rebuildGaReadResponseIndex,
  responsesFollowingReads,
  retractGaReadResponse,
  rowsIntersectingViewport,
  telegramBusEventKind,
} from './groupValueEvents';

const row = (
  timestamp: string,
  simplified_type: string,
  target_address = '1/2/3',
  telegram_type?: string,
  source_address = '1.1.1',
) => ({ timestamp, simplified_type, target_address, telegram_type, source_address });

test('display labels and APCI names share one Read/Response/Write classifier', () => {
  expect(busEventKind('READ')).toBe('read');
  expect(busEventKind('Read')).toBe('read');
  expect(busEventKind('RESPONSE')).toBe('response');
  expect(busEventKind('GroupValueResponse')).toBe('response');
  expect(busEventKind('GroupValueRead')).toBe('read');
  expect(busEventKind('GroupValueWrite')).toBe('write');
  expect(busEventKind('WRITE')).toBe('write');
  expect(isReadKind('READ')).toBe(true);
  expect(isReadKind('RESPONSE')).toBe(false);
  expect(isReadKind('GroupValueRead')).toBe(true);
  // "Response" does not contain "Read"; a response label is never a read.
  expect(isReadKind('GroupValueResponse')).toBe(false);
});

test('simplified_type wins, so a row is never both a Read and a Response', () => {
  const mixed = {
    simplified_type: 'Read',
    telegram_type: 'GroupValueResponse',
  };
  expect(telegramBusEventKind(mixed)).toBe('read');
  expect(isGroupRead(mixed)).toBe(true);
  expect(isGroupResponse(mixed)).toBe(false);

  expect(isGroupRead({ simplified_type: null, telegram_type: 'GroupValueRead' })).toBe(true);
  expect(isGroupResponse({ simplified_type: '', telegram_type: 'GroupValueResponse' })).toBe(true);
  expect(isGroupRead(null)).toBe(false);
});

test('a Response greens a Read only when the Read is strictly older', () => {
  const read = row('2026-01-01T10:00:02Z', 'Read');
  expect(readEventAnswered(read, [row('2026-01-01T10:00:01Z', 'Response')])).toBe(false);
  expect(readEventAnswered(read, [row('2026-01-01T10:00:02Z', 'Response')])).toBe(false);
  expect(readEventAnswered(read, [row('2026-01-01T10:00:03Z', 'Response')])).toBe(true);
  expect(readEventAnswered(read, [row('2026-01-01T10:00:03Z', 'Response', '9/9/9')])).toBe(false);
});

test('a later Response on the same GA answers the Read', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read');
  const ids = answeredReadIds([
    read,
    row('2026-01-01T10:00:01Z', 'Response'),
  ]);
  expect(ids.has(`${read.timestamp}|1/2/3`)).toBe(true);
});

test('classifyReadsInBuffer: unanswered / one KO / multiple KO within Read window', () => {
  const unanswered = row('2026-01-01T10:00:00Z', 'Read', '1/0/1');
  const one = row('2026-01-01T10:00:10Z', 'Read', '1/0/2');
  const multi = row('2026-01-01T10:00:20Z', 'Read', '1/0/3');
  const next = row('2026-01-01T10:00:30Z', 'Read', '1/0/3');
  const map = classifyReadsInBuffer([
    unanswered,
    one,
    row('2026-01-01T10:00:11Z', 'Response', '1/0/2', undefined, '1.1.1'),
    multi,
    row('2026-01-01T10:00:21Z', 'Response', '1/0/3', undefined, '1.1.1'),
    row('2026-01-01T10:00:22Z', 'Response', '1/0/3', undefined, '1.1.2'),
    next,
    // After next Read — must not count toward `multi`.
    row('2026-01-01T10:00:31Z', 'Response', '1/0/3', undefined, '1.1.3'),
  ]);
  expect(map.get(`${unanswered.timestamp}|1/0/1`)).toBe('unanswered');
  expect(map.get(`${one.timestamp}|1/0/2`)).toBe('answered-one');
  expect(map.get(`${multi.timestamp}|1/0/3`)).toBe('answered-multi');
  expect(map.get(`${next.timestamp}|1/0/3`)).toBe('answered-one');
});

test('a Read stays unanswered until a Response arrives, and a later Read is not answered by an earlier Response', () => {
  const first = row('2026-01-01T10:00:00Z', 'Read');
  const second = row('2026-01-01T10:00:05Z', 'Read');
  const ids = answeredReadIds([
    first,
    row('2026-01-01T10:00:02Z', 'Response'),
    second,
  ]);
  expect(ids.has(`${first.timestamp}|1/2/3`)).toBe(true);
  expect(ids.has(`${second.timestamp}|1/2/3`)).toBe(false);
});

test('a Response on another GA does not answer the Read', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read', '1/2/3');
  const ids = answeredReadIds([
    read,
    row('2026-01-01T10:00:01Z', 'Response', '9/9/9'),
  ]);
  expect(ids.has(`${read.timestamp}|1/2/3`)).toBe(false);
});

test('the goto target is the earliest later Response, not a later one', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read');
  const first = row('2026-01-01T10:00:02Z', 'Response');
  const second = row('2026-01-01T10:00:09Z', 'Response');
  expect(matchingResponse(read, [second, read, first])).toBe(first);
  const followed = responsesFollowingReads([read, second, first]);
  expect(followed.get(`${read.timestamp}|1/2/3`)).toBe(first);
});

test('address match is exact, including surrounding spaces', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read', '1/2/3');
  expect(matchingResponse(read, [row('2026-01-01T10:00:01Z', 'Response', '1/2/3 ')])).toBeNull();
});

test('send-panel phase follows telegrams as they arrive', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read', '1/2/3');
  expect(gaReadPhases([read]).get('1/2/3')).toBe('request');
  const response = row('2026-01-01T10:00:01Z', 'Response', '1/2/3');
  expect(gaReadPhases([read, response]).get('1/2/3')).toBe('answered');
  const again = row('2026-01-01T10:00:05Z', 'Read', '1/2/3');
  expect(gaReadPhases([read, response, again]).get('1/2/3')).toBe('request');
});

test('a later Read reopens an answered GA until the next Response', () => {
  const phases = gaReadPhases([
    row('2026-01-01T10:00:05Z', 'Read', '1/2/3'),
    row('2026-01-01T10:00:01Z', 'Response', '1/2/3'),
    row('2026-01-01T10:00:00Z', 'Read', '1/2/3'),
    row('2026-01-01T10:00:00Z', 'Read', '4/5/6'),
    row('2026-01-01T10:00:04Z', 'Response', '7/8/9'),
    row('2026-01-01T10:00:03Z', 'Read', '7/8/9'),
  ]);
  expect(phases.get('1/2/3')).toBe('request');
  expect(phases.get('4/5/6')).toBe('request');
  expect(phases.get('7/8/9')).toBe('answered');
  expect(phases.has('9/9/9')).toBe(false);
  expect(mergeGaReadPhase('request', 'answered')).toBe('request');
  expect(mergeGaReadPhase('none', 'answered')).toBe('answered');
  expect(mergeGaReadPhase('none', 'request')).toBe('request');
});

test('Read paint uses the index for every sort — a later Response answers even if off screen', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read');
  const earliest = row('2026-01-01T10:00:02Z', 'Response');
  const newer = row('2026-01-01T10:00:05Z', 'Write');
  const rows = [newer, earliest, read];
  expect(matchingResponse(read, rows)).toBe(earliest);
  const index = rebuildGaReadResponseIndex(rows);
  expect(readHasLaterResponse(index, read)).toBe(true);
  expect(gaPhaseFor(index, '1/2/3')).toBe('answered');
});

test('Responses without source_address still answer a Read (empty source slot)', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read');
  const response = {
    timestamp: '2026-01-01T10:00:02Z',
    simplified_type: 'Response',
    target_address: '1/2/3',
    source_address: '',
  };
  const index = rebuildGaReadResponseIndex([read, response]);
  expect(readHasLaterResponse(index, read)).toBe(true);
  expect(gaPhaseFor(index, '1/2/3')).toBe('answered');
  expect(index.get('1/2/3')!.responsesBySource.get('')).toBe(Date.parse(response.timestamp));
});

test('GaReadResponseIndex apply/retract matches rebuild; two sources keep separate slots', () => {
  const read = row('2026-01-01T10:00:00Z', 'Read');
  const r1 = row('2026-01-01T10:00:02Z', 'Response', '1/2/3', undefined, '1.1.1');
  const r2 = row('2026-01-01T10:00:04Z', 'Response', '1/2/3', undefined, '1.1.2');
  const r1b = row('2026-01-01T10:00:09Z', 'Response', '1/2/3', undefined, '1.1.1');
  const rows = [read, r1, r2, r1b];

  const incremental = createGaReadResponseIndex();
  for (const t of rows) applyGaReadResponse(incremental, t);
  const rebuilt = rebuildGaReadResponseIndex(rows);
  expect(incremental.get('1/2/3')?.latestReadMs).toBe(rebuilt.get('1/2/3')?.latestReadMs);
  expect([...incremental.get('1/2/3')!.responsesBySource.entries()].sort()).toEqual(
    [...rebuilt.get('1/2/3')!.responsesBySource.entries()].sort(),
  );
  expect(incremental.get('1/2/3')!.responsesBySource.get('1.1.1')).toBe(Date.parse(r1b.timestamp));
  expect(incremental.get('1/2/3')!.responsesBySource.get('1.1.2')).toBe(Date.parse(r2.timestamp));

  const afterRead = Date.parse(read.timestamp);
  // Newest-per-source: 1.1.1 holds r1b, so min-after-read among stored slots is r2.
  expect(earliestResponseAfter(incremental.get('1/2/3'), afterRead)).toBe(Date.parse(r2.timestamp));

  const remaining = [read, r1, r2];
  expect(retractGaReadResponse(incremental, r1b, remaining)).toBe(true);
  expect(incremental.get('1/2/3')!.responsesBySource.get('1.1.1')).toBe(Date.parse(r1.timestamp));
  expect(earliestResponseAfter(incremental.get('1/2/3'), afterRead)).toBe(Date.parse(r1.timestamp));

  const cloned = cloneGaReadResponseIndex(incremental);
  applyGaReadResponse(cloned, row('2026-01-01T10:00:10Z', 'Read'));
  expect(gaPhaseFor(cloned, '1/2/3')).toBe('request');
  expect(gaPhaseFor(incremental, '1/2/3')).toBe('answered');
});

test('rowsIntersectingViewport still selects intersecting spans', () => {
  const rows = ['a', 'b', 'c'];
  const spans = [
    { index: 0, start: 0, end: 85 },
    { index: 1, start: 85, end: 170 },
    { index: 2, start: 170, end: 255 },
  ];
  expect(rowsIntersectingViewport(rows, spans, 180, 70)).toEqual(['c']);
  expect(rowsIntersectingViewport(rows, spans, 0, 0)).toEqual([]);
});
