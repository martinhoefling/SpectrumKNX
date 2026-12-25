import { describe, expect, test } from 'vitest';
import {
  panesToAutoClose,
  workspaceBrandSlotMinPx,
  workspaceChromeMinWidthPx,
  workspaceContentMinWidthPx,
  workspaceWindowMinWidthPx,
} from './workspaceChromeMinWidth';

describe('workspaceBrandSlotMinPx', () => {
  test('uses the brand title width only', () => {
    expect(workspaceBrandSlotMinPx({ brandPx: 160 })).toBe(160);
  });

  test('floors at zero', () => {
    expect(workspaceBrandSlotMinPx({ brandPx: -4 })).toBe(0);
  });
});

describe('workspaceChromeMinWidthPx', () => {
  test('sums tabs and brand (pill does not expand chrome)', () => {
    expect(workspaceChromeMinWidthPx({
      tabsPx: 280,
      brandPx: 140,
    })).toBe(420);
  });

  test('adds an optional gap', () => {
    expect(workspaceChromeMinWidthPx({
      tabsPx: 280,
      brandPx: 140,
      gapPx: 12,
    })).toBe(432);
  });
});

describe('workspaceContentMinWidthPx', () => {
  test('keeps the wider of chrome and the monitor header floor', () => {
    expect(workspaceContentMinWidthPx({
      chromeMinPx: 420,
      headerFloorPx: 640,
    })).toBe(640);
    expect(workspaceContentMinWidthPx({
      chromeMinPx: 700,
      headerFloorPx: 640,
    })).toBe(700);
  });

  test('ignores a missing header', () => {
    expect(workspaceContentMinWidthPx({ chromeMinPx: 420 })).toBe(420);
  });
});

describe('workspaceWindowMinWidthPx', () => {
  test('adds open outer pane mins onto the chrome floor', () => {
    expect(workspaceWindowMinWidthPx({
      chromeMinPx: 420,
      filterOpen: true,
      focusOpen: true,
      filterMinPx: 260,
      focusMinPx: 240,
    })).toBe(920);
  });

  test('ignores closed panes', () => {
    expect(workspaceWindowMinWidthPx({
      chromeMinPx: 420,
      filterOpen: false,
      focusOpen: true,
      filterMinPx: 260,
      focusMinPx: 240,
    })).toBe(660);
  });
});

describe('panesToAutoClose', () => {
  const base = {
    chromeMinPx: 400,
    filterMinPx: 250,
    focusMinPx: 220,
  };

  test('closes nothing when the window fits', () => {
    expect(panesToAutoClose({
      ...base,
      windowPx: 900,
      filterOpen: true,
      focusOpen: true,
    })).toEqual({ closeFilter: false, closeFocus: false });
  });

  test('closes Filter first when both are open', () => {
    expect(panesToAutoClose({
      ...base,
      windowPx: 700, // < 400+250+220, >= 400+220 after Filter closes
      filterOpen: true,
      focusOpen: true,
    })).toEqual({ closeFilter: true, closeFocus: false });
  });

  test('closes Filter then Focus when still too narrow', () => {
    expect(panesToAutoClose({
      ...base,
      windowPx: 500, // < 400+220 after Filter would close
      filterOpen: true,
      focusOpen: true,
    })).toEqual({ closeFilter: true, closeFocus: true });
  });

  test('closes Focus alone when Filter is already closed', () => {
    expect(panesToAutoClose({
      ...base,
      windowPx: 500,
      filterOpen: false,
      focusOpen: true,
    })).toEqual({ closeFilter: false, closeFocus: true });
  });
});
