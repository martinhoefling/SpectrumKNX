import { afterEach, describe, expect, test } from 'vitest';
import { beginPaneDrag, endPaneDrag, isPaneDragging } from './paneDragLock';
import {
  longestAddressEstimatePx,
  SIDE_PANE_HANDLE_GUTTER_PX,
  SIDE_PANE_LIST_CHROME_PX,
  sidePaneListMinWidthPx,
  surroundingListChromePx,
} from './sidePaneListMinWidth';

afterEach(() => {
  while (isPaneDragging()) endPaneDrag();
});

describe('longestAddressEstimatePx', () => {
  test('uses the longest address string', () => {
    expect(longestAddressEstimatePx(['1.1.1', '15/2/80', '2.0.1'])).toBeCloseTo(7 * 7.2);
  });

  test('falls back when empty', () => {
    expect(longestAddressEstimatePx([])).toBe(48);
  });
});

describe('surroundingListChromePx', () => {
  test('sums ancestor padding up to the measure root', () => {
    const root = document.createElement('div');
    root.style.paddingLeft = '12px';
    root.style.paddingRight = '12px';
    const body = document.createElement('div');
    body.style.paddingLeft = '8px';
    body.style.paddingRight = '8px';
    const row = document.createElement('div');
    row.setAttribute('data-focus-address', '');
    body.appendChild(row);
    root.appendChild(body);
    document.body.appendChild(root);
    expect(surroundingListChromePx(row, root)).toBe(40);
    root.remove();
  });
});

describe('sidePaneListMinWidthPx', () => {
  test('sums a painted address row, surrounding padding, and handle gutter', () => {
    const root = document.createElement('div');
    root.style.padding = '0 10px';
    root.innerHTML = `
      <div data-focus-address style="padding: 4px 8px; gap: 6px; display: flex;">
        <div style="width: 14px;"><button class="tri-checkbox" style="width:14px;height:14px"></button></div>
        <div style="flex:1;min-width:0">
          <div data-focus-address-line style="display:flex;gap:6px">
            <div data-focus-addr-cluster style="display:inline-flex">
              <div class="tt-addr" style="width:72px">15/2/80</div>
            </div>
            <div data-focus-actions style="width:60px"></div>
            <span data-badge-slot style="width:28px"></span>
          </div>
        </div>
      </div>
    `;
    document.body.appendChild(root);
    const next = sidePaneListMinWidthPx(root, '[data-focus-address]', 48);
    expect(next).not.toBeNull();
    expect(next!).toBeGreaterThanOrEqual(SIDE_PANE_HANDLE_GUTTER_PX + 20);
    root.remove();
  });

  test('Focus can omit the end-edge handle gutter', () => {
    const root = document.createElement('div');
    expect(sidePaneListMinWidthPx(root, '[data-focus-address]', 72, { handleGutterPx: 0 }))
      .toBe(Math.ceil(8 + 14 + 5.6 + 72 + 5.6 + 66 + 5.6 + 28 + 24));
  });

  test('falls back when no address row is painted', () => {
    const root = document.createElement('div');
    expect(sidePaneListMinWidthPx(root, '[data-focus-address]', 72))
      .toBe(Math.ceil(8 + 14 + 5.6 + 72 + 5.6 + 66 + 5.6 + 28 + 24 + SIDE_PANE_LIST_CHROME_PX));
  });

  test('returns null while a pane drag is active', () => {
    const root = document.createElement('div');
    beginPaneDrag();
    expect(sidePaneListMinWidthPx(root, '[data-focus-address]', 48)).toBeNull();
    endPaneDrag();
  });
});
