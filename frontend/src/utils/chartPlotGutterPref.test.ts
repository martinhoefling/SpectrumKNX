import { beforeEach, describe, expect, it } from 'vitest';
import { FIXED_VISU_ID } from './monitorViews';
import { readPlotGutterWant, writePlotGutterWant } from './chartPlotGutterPref';

beforeEach(() => localStorage.clear());

describe('plot gutter pref', () => {
  it('starts unset and remembers a dragged width per view', () => {
    expect(readPlotGutterWant()).toBeNull();
    writePlotGutterWant(FIXED_VISU_ID, 240.6);
    expect(readPlotGutterWant(FIXED_VISU_ID)).toBe(241);

    writePlotGutterWant('visu-other', 180);
    expect(readPlotGutterWant('visu-other')).toBe(180);
    expect(readPlotGutterWant(FIXED_VISU_ID)).toBe(241);
  });

  it('forgets a pinned gutter so auto-fit tracks GAs again', () => {
    writePlotGutterWant(FIXED_VISU_ID, 200);
    writePlotGutterWant(FIXED_VISU_ID, null);
    expect(readPlotGutterWant(FIXED_VISU_ID)).toBeNull();
  });

  it('ignores a malformed stored value', () => {
    writePlotGutterWant(FIXED_VISU_ID, 150);
    localStorage.setItem('spectrum-knx.vizPlotGutter', 'wide');
    expect(readPlotGutterWant(FIXED_VISU_ID)).toBeNull();
  });
});
