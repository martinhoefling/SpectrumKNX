import { describe, expect, test, vi } from 'vitest';
import {
  MONITOR_HEADER_CLUSTER_GAP_PX,
  MONITOR_LIST_ACTIONS_FLOOR_PX,
  MONITOR_VISU_ACTIONS_FLOOR_PX,
  longestExtraEarWidthPx,
  measureEarStripThroughChevronPx,
  measureMountedHeaderFloorPx,
  measureMonitorHeaderFloorPx,
  measureMonitorLeadingFloorPx,
  measureTrailingFromFirstButtonPx,
  monitorCenterMinWidthPx,
  monitorTrailingFloorPx,
} from './monitorCenterMinWidth';
import { earStripContributionPx, estimateExtraEarWidthPx } from './earStripOverflow';

describe('monitorCenterMinWidthPx', () => {
  test('sums core leading chrome, gap, trailing buttons', () => {
    expect(monitorCenterMinWidthPx({
      leadingWidth: 420,
      trailingWidth: 120,
    })).toBe(420 + MONITOR_HEADER_CLUSTER_GAP_PX + 120);
  });

  test('includes closed-pane padding', () => {
    expect(monitorCenterMinWidthPx({
      leadingWidth: 200,
      trailingWidth: 50,
      paddingInline: 28,
    })).toBe(200 + MONITOR_HEADER_CLUSTER_GAP_PX + 50 + 28);
  });

  test('tolerates empty leading', () => {
    expect(monitorCenterMinWidthPx({
      leadingWidth: 0,
      trailingWidth: 80,
    })).toBe(MONITOR_HEADER_CLUSTER_GAP_PX + 80);
  });
});

describe('longestExtraEarWidthPx', () => {
  test('picks the widest label estimate', () => {
    expect(longestExtraEarWidthPx(['Ab', 'Heating circuit long name'])).toBe(
      estimateExtraEarWidthPx('Heating circuit long name'),
    );
  });
});

describe('measureMonitorLeadingFloorPx', () => {
  test('returns full width when there are no overflow ears', () => {
    const leading = document.createElement('div');
    vi.spyOn(leading, 'getBoundingClientRect').mockReturnValue({
      width: 300, height: 30, top: 0, left: 0, right: 300, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    expect(measureMonitorLeadingFloorPx(leading)).toBe(300);
  });

  test('trims overflow ears after the first non-deletable extra', () => {
    const leading = document.createElement('div');
    vi.spyOn(leading, 'getBoundingClientRect').mockReturnValue({
      width: 500, height: 30, top: 0, left: 0, right: 500, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    const extra = document.createElement('div');
    extra.setAttribute('data-tt-ear', 'extra');
    leading.appendChild(extra);
    document.body.appendChild(leading);
    vi.spyOn(extra, 'getBoundingClientRect').mockReturnValue({
      width: 80, height: 30, top: 0, left: 0, right: 80, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      if (el === extra) {
        return { marginLeft: '-5.6px' } as CSSStyleDeclaration;
      }
      return {
        marginLeft: '0px',
      } as CSSStyleDeclaration;
    });
    // 500 - (80 + (-5.6)) = 425.6
    expect(measureMonitorLeadingFloorPx(leading)).toBeCloseTo(425.6, 5);
    leading.remove();
    vi.restoreAllMocks();
  });

  test('keeps the active-target ear in the floor', () => {
    const leading = document.createElement('div');
    vi.spyOn(leading, 'getBoundingClientRect').mockReturnValue({
      width: 500, height: 30, top: 0, left: 0, right: 500, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    const target = document.createElement('div');
    target.setAttribute('data-tt-ear', 'extra');
    target.setAttribute('data-tt-ear-target', '');
    const other = document.createElement('div');
    other.setAttribute('data-tt-ear', 'extra');
    leading.append(target, other);
    document.body.appendChild(leading);
    for (const el of [target, other]) {
      vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
        width: 90, height: 30, top: 0, left: 0, right: 90, bottom: 30,
        x: 0, y: 0, toJSON: () => ({}),
      });
    }
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      marginLeft: '-5.6px',
    } as CSSStyleDeclaration);
    // Only `other` is trimmed: 500 - (90 - 5.6) = 415.6
    expect(measureMonitorLeadingFloorPx(leading)).toBeCloseTo(415.6, 5);
    leading.remove();
    vi.restoreAllMocks();
  });

  test('reserves the longest extra name when no target ear is mounted', () => {
    const leading = document.createElement('div');
    vi.spyOn(leading, 'getBoundingClientRect').mockReturnValue({
      width: 400, height: 30, top: 0, left: 0, right: 400, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    const extra = document.createElement('div');
    extra.setAttribute('data-tt-ear', 'extra');
    leading.appendChild(extra);
    document.body.appendChild(leading);
    vi.spyOn(extra, 'getBoundingClientRect').mockReturnValue({
      width: 70, height: 30, top: 0, left: 0, right: 70, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    vi.spyOn(window, 'getComputedStyle').mockReturnValue({
      marginLeft: '-5.6px',
    } as CSSStyleDeclaration);
    const longest = 120;
    // trim extra → 400 - (70 - 5.6) = 335.6; add contribution of longest
    expect(measureMonitorLeadingFloorPx(leading, { longestExtraWidthPx: longest }))
      .toBeCloseTo(335.6 + earStripContributionPx(longest), 5);
    leading.remove();
    vi.restoreAllMocks();
  });

  test('grows the floor when longest exceeds the mounted target width', () => {
    const leading = document.createElement('div');
    vi.spyOn(leading, 'getBoundingClientRect').mockReturnValue({
      width: 400, height: 30, top: 0, left: 0, right: 400, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    const target = document.createElement('div');
    target.setAttribute('data-tt-ear', 'extra');
    target.setAttribute('data-tt-ear-target', '');
    leading.appendChild(target);
    document.body.appendChild(leading);
    vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
      width: 80, height: 30, top: 0, left: 0, right: 80, bottom: 30,
      x: 0, y: 0, toJSON: () => ({}),
    });
    expect(measureMonitorLeadingFloorPx(leading, { longestExtraWidthPx: 130 }))
      .toBe(400 + (130 - 80));
    leading.remove();
    vi.restoreAllMocks();
  });
});

function stubWidth(el: HTMLElement, width: number) {
  vi.spyOn(el, 'getBoundingClientRect').mockReturnValue({
    width, height: 24, top: 0, left: 0, right: width, bottom: 24,
    x: 0, y: 0, toJSON() { return {}; },
  });
}

describe('measureMonitorHeaderFloorPx', () => {
  test('sums through the chevron and from the first right button, skipping other extras', () => {
    const header = document.createElement('div');
    const leading = document.createElement('div');
    leading.setAttribute('data-tt-header-leading-content', '');
    leading.style.gap = '8px';
    const spacer = document.createElement('div');
    stubWidth(spacer, 40);
    const tabs = document.createElement('div');
    tabs.setAttribute('data-tt-panel-tabs', '');
    const fixed = document.createElement('button');
    fixed.setAttribute('data-tt-ear', 'fixed');
    stubWidth(fixed, 32);
    const extra = document.createElement('div');
    extra.setAttribute('data-tt-ear', 'extra');
    extra.style.marginLeft = '-5.6px';
    stubWidth(extra, 90);
    const target = document.createElement('div');
    target.setAttribute('data-tt-ear', 'extra');
    target.setAttribute('data-tt-ear-target', '');
    target.style.marginLeft = '-5.6px';
    stubWidth(target, 60);
    const add = document.createElement('span');
    add.setAttribute('data-tt-ear', 'add');
    const addBtn = document.createElement('button');
    addBtn.className = 'tt-panel-tab';
    addBtn.style.marginLeft = '-5.6px';
    add.appendChild(addBtn);
    stubWidth(add, 28);
    tabs.append(fixed, extra, target, add);
    leading.append(spacer, tabs);
    const trailing = document.createElement('div');
    trailing.setAttribute('data-tt-header-trailing-content', '');
    trailing.style.gap = '8px';
    const prefix = document.createElement('span');
    stubWidth(prefix, 20);
    const actions = document.createElement('div');
    actions.setAttribute('data-tt-header-actions', '');
    stubWidth(actions, 180);
    actions.append(document.createElement('button'), document.createElement('button'));
    const focus = document.createElement('div');
    stubWidth(focus, 48);
    focus.appendChild(document.createElement('button'));
    trailing.append(prefix, actions, focus);
    header.append(leading, trailing);
    document.body.appendChild(header);

    // ears: 32 + (60 - 5.6) + (28 - 5.6) = 108.8; leading: 40 + 8 + 108.8
    // trailing skips the prefix: 180 + 8 + 48
    const measured = measureMonitorHeaderFloorPx(header);
    expect(measured.leadingWidth).toBeCloseTo(40 + 8 + 108.8, 5);
    expect(measured.trailingWidth).toBeCloseTo(180 + 8 + 48, 5);
    expect(measureEarStripThroughChevronPx(tabs)).toBeCloseTo(108.8, 5);
    expect(measureTrailingFromFirstButtonPx(trailing)).toBeCloseTo(236, 5);

    header.remove();
    vi.restoreAllMocks();
  });

  test('grows the chevron strip when the longest extra name exceeds the target', () => {
    const tabs = document.createElement('div');
    const target = document.createElement('div');
    target.setAttribute('data-tt-ear', 'extra');
    target.setAttribute('data-tt-ear-target', '');
    stubWidth(target, 60);
    tabs.appendChild(target);
    expect(measureEarStripThroughChevronPx(tabs, { longestExtraWidthPx: 100 }))
      .toBeCloseTo(100, 5);
    vi.restoreAllMocks();
  });
});

describe('measureMountedHeaderFloorPx', () => {
  test('keeps the chevron and the first right button, not the open gap', () => {
    const header = document.createElement('div');
    const add = document.createElement('span');
    add.setAttribute('data-tt-ear', 'add');
    const trailing = document.createElement('div');
    trailing.setAttribute('data-tt-header-trailing-content', '');
    const button = document.createElement('button');
    trailing.appendChild(button);
    header.append(add, trailing);
    document.body.appendChild(header);
    vi.spyOn(header, 'getBoundingClientRect').mockReturnValue({
      width: 800, height: 32, top: 0, left: 0, right: 800, bottom: 32, x: 0, y: 0, toJSON() { return {}; },
    });
    vi.spyOn(add, 'getBoundingClientRect').mockReturnValue({
      width: 28, height: 24, top: 0, left: 271, right: 299, bottom: 24, x: 271, y: 0, toJSON() { return {}; },
    });
    vi.spyOn(button, 'getBoundingClientRect').mockReturnValue({
      width: 22, height: 22, top: 0, left: 455, right: 477, bottom: 22, x: 455, y: 0, toJSON() { return {}; },
    });
    // 299 through the chevron + 8 gap + (800 - 455) from the first button
    expect(measureMountedHeaderFloorPx(header, 8)).toBe(299 + 8 + 345);
    header.remove();
    vi.restoreAllMocks();
  });
});

describe('monitorTrailingFloorPx', () => {
  test('uses the wider of list/visu peaks and seeds', () => {
    const r = monitorTrailingFloorPx({
      liveWidth: 100,
      kind: 'list',
      peaks: { list: 0, visu: 0 },
    });
    expect(r.trailingWidth).toBe(Math.max(MONITOR_LIST_ACTIONS_FLOOR_PX, MONITOR_VISU_ACTIONS_FLOOR_PX, 100));
    expect(r.peaks.list).toBeGreaterThanOrEqual(100);
    expect(r.peaks.visu).toBe(MONITOR_VISU_ACTIONS_FLOOR_PX);
  });

  test('raises the active kind peak from live width', () => {
    const r = monitorTrailingFloorPx({
      liveWidth: 320,
      kind: 'visu',
      peaks: { list: 110, visu: 200 },
    });
    expect(r.peaks.visu).toBe(320);
    expect(r.trailingWidth).toBe(320);
  });
});
