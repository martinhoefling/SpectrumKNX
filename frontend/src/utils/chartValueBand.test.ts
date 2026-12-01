import { expect, test } from 'vitest';
import { groupValueBandMarks, valueBandColorRuns } from './chartValueBand';

test('marks on the same pixel share one line, in legend order', () => {
  expect(groupValueBandMarks([
    { y: 10.2, color: 'blue', width: 2 },
    { y: 40, color: 'red', width: 1 },
    { y: 10.6, color: 'green', width: 3 },
  ])).toEqual([
    { y: 10, strokes: [{ color: 'blue', width: 2 }, { color: 'green', width: 3 }] },
    { y: 40, strokes: [{ color: 'red', width: 1 }] },
  ]);
});

test('one colour is a solid span, several colours take turns and repeat', () => {
  expect(valueBandColorRuns(0, 30, 10, [{ color: 'blue', width: 3 }], 12)).toEqual([
    { y: 10, x1: 0, x2: 30, color: 'blue', width: 3 },
  ]);
  expect(valueBandColorRuns(0, 30, 10, [
    { color: 'blue', width: 3 },
    { color: 'red', width: 2 },
  ], 12)).toEqual([
    { y: 10, x1: 0, x2: 12, color: 'blue', width: 3 },
    { y: 10, x1: 12, x2: 24, color: 'red', width: 2 },
    { y: 10, x1: 24, x2: 30, color: 'blue', width: 3 },
  ]);
});
