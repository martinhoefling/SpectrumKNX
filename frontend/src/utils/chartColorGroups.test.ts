import { beforeEach, describe, expect, test } from 'vitest';
import { createElement } from 'react';
import { render } from '@testing-library/react';
import {
  commitLegendSwatch,
  legendSwatchAction,
  legendSwatchTitle,
  swatchColorFor,
  toggleLegendSeries,
} from './chartColorGroups';
import { clearSeriesHidden, isSeriesHidden, setSeriesHidden } from './legendVisibility';
import { eventDotRadiusCss } from './chartSeriesStyle';
import { resetTargetColors, setTargetColor, TARGET_COLORS, useTargetColors } from './targetColors';

beforeEach(() => {
  clearSeriesHidden(['1/1/1', '1/1/2', '1/1/3', '1/1/4']);
});

describe('legend visibility', () => {
  test('alt-click toggles only the clicked GA', () => {
    const { visibility } = toggleLegendSeries('1/1/2');
    expect(visibility.get('1/1/2')).toBe(false);
    expect(isSeriesHidden('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/1')).toBe(false);

    toggleLegendSeries('1/1/2');
    expect(isSeriesHidden('1/1/2')).toBe(false);
  });

  test('a click inside a selection applies to every selected GA', () => {
    setSeriesHidden('1/1/1', true, 'sec-a');
    const { visibility } = toggleLegendSeries('1/1/1', 'sec-a', ['1/1/1', '1/1/2']);
    expect(visibility.get('1/1/1')).toBe(true);
    expect(visibility.get('1/1/2')).toBe(true);
    expect(isSeriesHidden('1/1/1', 'sec-a')).toBe(false);
    expect(isSeriesHidden('1/1/2', 'sec-a')).toBe(false);
    expect(isSeriesHidden('1/1/1', 'sec-b')).toBe(false);
  });
});

describe('legend swatch', () => {
  test('plain click paints, ctrl clears, alt hides, shift does nothing', () => {
    expect(legendSwatchAction({}, true)).toBe('paint');
    expect(legendSwatchAction({ ctrlKey: true }, true)).toBe('clear');
    expect(legendSwatchAction({ metaKey: true }, true)).toBe('clear');
    expect(legendSwatchAction({ altKey: true }, true)).toBe('hide');
    expect(legendSwatchAction({ altKey: true }, false)).toBe('none');
    expect(legendSwatchAction({ shiftKey: true }, true)).toBe('none');
    expect(legendSwatchAction({ altKey: true, ctrlKey: true }, true)).toBe('none');
  });

  test('an uncoloured swatch keeps its shown colour, a coloured one advances', () => {
    expect(swatchColorFor('1/1/1', '#112233', {})).toBe('#112233');
    expect(swatchColorFor('1/1/1', '#112233', { '1/1/1': TARGET_COLORS[0] })).toBe(TARGET_COLORS[1]);
  });

  test('painting and clearing leave visibility alone', () => {
    setSeriesHidden('1/1/2', true);
    setTargetColor('1/1/1', TARGET_COLORS[0]);
    setTargetColor('1/1/2', TARGET_COLORS[0]);
    const read = (address: string) => {
      let color: string | undefined;
      function Probe() {
        color = useTargetColors()[address];
        return null;
      }
      const view = render(createElement(Probe));
      view.unmount();
      return color;
    };
    try {
      commitLegendSwatch(
        'paint',
        '1/1/2',
        TARGET_COLORS[0],
        { '1/1/1': TARGET_COLORS[0], '1/1/2': TARGET_COLORS[0] },
        ['1/1/2'],
      );
      expect(isSeriesHidden('1/1/2')).toBe(true);
      expect(isSeriesHidden('1/1/1')).toBe(false);
      expect(read('1/1/2')).toBe(TARGET_COLORS[1]);
      expect(legendSwatchTitle(true, true, true)).toBe(
        'Next colour. Ctrl-click clears it. Alt-click shows this series',
      );

      commitLegendSwatch(
        'clear',
        '1/1/1',
        TARGET_COLORS[0],
        { '1/1/1': TARGET_COLORS[0], '1/1/2': TARGET_COLORS[1] },
        ['1/1/1'],
      );
      expect(isSeriesHidden('1/1/1')).toBe(false);
      expect(isSeriesHidden('1/1/2')).toBe(true);
      expect(read('1/1/1')).toBeUndefined();
    } finally {
      resetTargetColors();
    }
  });
});

describe('event dot size', () => {
  test('grows only when the GA has a colour', () => {
    expect(eventDotRadiusCss(false, false)).toBe(2.5);
    expect(eventDotRadiusCss(true, false)).toBe(3);
    expect(eventDotRadiusCss(false, true)).toBe(10);
    expect(eventDotRadiusCss(true, true)).toBe(11);
  });
});
