import { beforeEach, describe, expect, test } from 'vitest';
import {
  clearColorGroupExtras,
  colorGroupLegendClick,
  enforceColorGroupVisibility,
  groupAddressesByColor,
  isColorGroupExtra,
} from './chartColorGroups';
import { clearSeriesHidden, isSeriesHidden, setSeriesHidden } from './legendVisibility';

const colorOf = (a: string) => ({
  '1/1/1': 'blue',
  '1/1/2': 'blue',
  '1/1/3': 'red',
  '1/1/4': 'blue',
}[a] ?? a);

beforeEach(() => {
  clearSeriesHidden(['1/1/1', '1/1/2', '1/1/3', '1/1/4']);
  clearColorGroupExtras();
});

describe('groupAddressesByColor', () => {
  test('keeps chart order inside each colour', () => {
    const groups = groupAddressesByColor(['1/1/2', '1/1/3', '1/1/1'], colorOf);
    expect([...groups.entries()]).toEqual([
      ['blue', ['1/1/2', '1/1/1']],
      ['red', ['1/1/3']],
    ]);
  });
});

describe('enforceColorGroupVisibility', () => {
  test('hides later siblings that share a colour', () => {
    expect(enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/3'], colorOf)).toBe(true);
    expect(isSeriesHidden('1/1/1')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/3')).toBe(false);
  });

  test('keeps Ctrl-forced extras visible', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf);
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2'], colorOf, { ctrlKey: true });
    expect(isColorGroupExtra('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf)).toBe(false);
    expect(isSeriesHidden('1/1/1')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(false);
  });

  test('promotes the first still-visible member when the primary was hidden', () => {
    setSeriesHidden('1/1/1', true);
    setSeriesHidden('1/1/2', false);
    enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/4'], colorOf);
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/4')).toBe(true);
  });

  test('does not revive a fully hidden colour group', () => {
    setSeriesHidden('1/1/1', true);
    setSeriesHidden('1/1/2', true);
    setSeriesHidden('1/1/4', true);
    expect(enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/4'], colorOf)).toBe(false);
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/4')).toBe(true);
  });
});

describe('colorGroupLegendClick', () => {
  test('plain click on a hidden sibling switches the primary', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf);
    const { visibility } = colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2'], colorOf, {});
    expect([...visibility.entries()]).toEqual([
      ['1/1/1', false],
      ['1/1/2', true],
    ]);
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(false);
  });

  test('plain click hides the only visible member', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf);
    colorGroupLegendClick('1/1/1', ['1/1/1', '1/1/2'], colorOf, {});
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(true);
  });

  test('plain click on a visible member hides the whole colour group including extras', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/4'], colorOf);
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2', '1/1/4'], colorOf, { ctrlKey: true });
    colorGroupLegendClick('1/1/4', ['1/1/1', '1/1/2', '1/1/4'], colorOf, { ctrlKey: true });
    expect(isSeriesHidden('1/1/1')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/4')).toBe(false);

    const { visibility } = colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2', '1/1/4'], colorOf, {});
    expect([...visibility.entries()]).toEqual([
      ['1/1/1', false],
      ['1/1/2', false],
      ['1/1/4', false],
    ]);
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/4')).toBe(true);
    expect(isColorGroupExtra('1/1/2')).toBe(false);
    expect(enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/4'], colorOf)).toBe(false);
  });

  test('ctrl-click shows a second blue without hiding the first', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf);
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2'], colorOf, { ctrlKey: true });
    expect(isSeriesHidden('1/1/1')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(false);
  });

  test('meta-click matches ctrl for extras', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf);
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2'], colorOf, { metaKey: true });
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isColorGroupExtra('1/1/2')).toBe(true);
  });

  test('solo colour toggles normally', () => {
    colorGroupLegendClick('1/1/3', ['1/1/1', '1/1/3'], colorOf, {});
    expect(isSeriesHidden('1/1/3')).toBe(true);
    colorGroupLegendClick('1/1/3', ['1/1/1', '1/1/3'], colorOf, {});
    expect(isSeriesHidden('1/1/3')).toBe(false);
  });

  test('alt-click shows only this GA and hides every other series', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/3'], colorOf);
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2', '1/1/3'], colorOf, { ctrlKey: true });
    expect(isSeriesHidden('1/1/1')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/3')).toBe(false);

    const { visibility } = colorGroupLegendClick(
      '1/1/2',
      ['1/1/1', '1/1/2', '1/1/3'],
      colorOf,
      { altKey: true, ctrlKey: true },
    );
    expect([...visibility.entries()]).toEqual([
      ['1/1/1', false],
      ['1/1/2', true],
      ['1/1/3', false],
    ]);
    expect(isSeriesHidden('1/1/1')).toBe(true);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/3')).toBe(true);
    expect(isColorGroupExtra('1/1/2')).toBe(false);
    expect(enforceColorGroupVisibility(['1/1/1', '1/1/2', '1/1/3'], colorOf)).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/3')).toBe(true);
  });

  test('alt-click on a hidden GA promotes it and leaves other sections alone', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf, 'sec-a');
    setSeriesHidden('1/1/3', false, 'sec-b');
    colorGroupLegendClick('1/1/2', ['1/1/1', '1/1/2'], colorOf, { altKey: true }, 'sec-a');
    expect(isSeriesHidden('1/1/1', 'sec-a')).toBe(true);
    expect(isSeriesHidden('1/1/2', 'sec-a')).toBe(false);
    expect(isSeriesHidden('1/1/3', 'sec-b')).toBe(false);
  });

  test('same colour in different scopes (Untergruppen) stays independent', () => {
    enforceColorGroupVisibility(['1/1/1', '1/1/2'], colorOf, 'sec-a');
    expect(isSeriesHidden('1/1/1', 'sec-a')).toBe(false);
    expect(isSeriesHidden('1/1/2', 'sec-a')).toBe(true);

    // Other Untergruppe with the same Focus colour — not suppressed.
    expect(enforceColorGroupVisibility(['1/1/4'], colorOf, 'sec-b')).toBe(false);
    expect(isSeriesHidden('1/1/4', 'sec-b')).toBe(false);

    colorGroupLegendClick('1/1/1', ['1/1/1', '1/1/2'], colorOf, {}, 'sec-a');
    expect(isSeriesHidden('1/1/1', 'sec-a')).toBe(true);
    expect(isSeriesHidden('1/1/4', 'sec-b')).toBe(false);
  });
});
