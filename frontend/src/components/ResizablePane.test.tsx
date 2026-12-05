import { render, screen, fireEvent } from '@testing-library/react';
import { expect, test, beforeEach } from 'vitest';
import { filterPaneSeamColor, PANE_HEADER_H, ResizablePane } from './ResizablePane';

const KEY = 'test-pane-width';
const STORED = `spectrum-knx.${KEY}`;
const HANDLE = 'Drag to resize · double-click to reset';

beforeEach(() => localStorage.clear());

/** The pane itself; its content sits in a box one handle gutter narrower (#533). */
const pane = () => screen.getByText('content').parentElement!.parentElement!;
const content = () => screen.getByText('content').parentElement!;
const seam = () => document.querySelector('[data-pane-seam]') as HTMLElement;

const drag = (fromX: number, toX: number) => {
  fireEvent.mouseDown(screen.getByTitle(HANDLE), { clientX: fromX });
  fireEvent.mouseMove(document, { clientX: toX });
  fireEvent.mouseUp(document);
};

test('the filter seam is subtle, orange, or gray', () => {
  expect(filterPaneSeamColor(false, true)).toBe('var(--border-subtle)');
  expect(filterPaneSeamColor(true, true)).toBe('var(--warning)');
  expect(filterPaneSeamColor(true, false)).toBe('var(--text-dim)');
});

test('uses the responsive default width until resized', () => {
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('max(220px, clamp(260px, 18vw, 340px))');
});

test('content floor raises the default before the first drag', () => {
  render(<ResizablePane open prefKey={KEY} minWidthPx={300}><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('max(300px, clamp(260px, 18vw, 340px))');
  expect(pane().style.minWidth).toBe('300px');
  expect(content().style.width).toBe('calc(100% - 6px)');
});

test('controlled widthPx disables flex-shrink for monitor-row layout', () => {
  render(
    <ResizablePane open prefKey={KEY} widthPx={310} minWidthPx={260}>
      <span>content</span>
    </ResizablePane>,
  );
  expect(pane().style.width).toBe('310px');
  expect(pane().style.flexShrink).toBe('0');
});

test('dragging the handle resizes the pane and remembers the width (#447)', () => {
  window.innerWidth = 1500;
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  // jsdom measures the pane as 0px wide, so the drag distance is the new width.
  drag(300, 720);
  expect(pane().style.width).toBe('420px');
  expect(localStorage.getItem(STORED)).toBe('420');
});

test('a remembered width is restored', () => {
  localStorage.setItem(STORED, '480');
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('480px');
});

test('double-click resets to the default', () => {
  localStorage.setItem(STORED, '480');
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  fireEvent.doubleClick(screen.getByTitle(HANDLE));
  expect(pane().style.width).toBe('max(220px, clamp(260px, 18vw, 340px))');
  expect(localStorage.getItem(STORED)).toBe('');
});

test('a closed pane collapses and offers no handle', () => {
  render(<ResizablePane open={false} prefKey={KEY}><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('0px');
  expect(screen.queryByTitle(HANDLE)).not.toBeInTheDocument();
});

test('edge=start inverts drag delta (focus pane grows leftward)', () => {
  window.innerWidth = 1500;
  render(<ResizablePane open prefKey={KEY} edge="start"><span>content</span></ResizablePane>);
  // Dragging the left handle leftward increases width.
  drag(720, 300);
  expect(pane().style.width).toBe('420px');
  expect(localStorage.getItem(STORED)).toBe('420');
});

test('showSeam hides the vertical line and keeps the resize handle', () => {
  render(<ResizablePane open prefKey={KEY} showSeam={false}><span>content</span></ResizablePane>);
  expect(document.querySelector('[data-pane-seam]')).toBeNull();
  expect(screen.getByTitle(HANDLE)).toBeInTheDocument();
});

test('seam defaults to under the header with structural border color', () => {
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  expect(seam().style.top).toBe(`${PANE_HEADER_H}px`);
  expect(seam().style.background).toBe('var(--border-color)');
});

test('seamTop and seamColor override the vertical status seam', () => {
  render(
    <ResizablePane
      open
      prefKey={KEY}
      seamTop={159}
      seamColor="var(--warning)"
    >
      <span>content</span>
    </ResizablePane>,
  );
  expect(seam().style.top).toBe('159px');
  expect(seam().style.background).toBe('var(--warning)');
  // Resize handle still starts under the shared header row.
  expect(screen.getByTitle(HANDLE).style.top).toBe(`${PANE_HEADER_H}px`);
});

test('seamTop above the header draws a structural cap for QI/QF chrome', () => {
  render(
    <ResizablePane
      open
      prefKey={KEY}
      seamTop={159}
      seamColor="var(--warning)"
    >
      <span>content</span>
    </ResizablePane>,
  );
  const cap = document.querySelector('[data-pane-seam-cap]') as HTMLElement;
  expect(cap.style.top).toBe(`${PANE_HEADER_H}px`);
  expect(cap.style.height).toBe(`${159 - PANE_HEADER_H}px`);
  // Structural only — status color meets the horizontal rule at seamTop.
  expect(cap.style.background).toBe('var(--border-color)');
});

test('the handle has its own gutter and does not cover the content scrollbar (#533)', () => {
  localStorage.setItem(STORED, '480');
  render(<ResizablePane open prefKey={KEY}><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('480px');
  expect(content().style.width).toBe('calc(100% - 6px)');
  const handle = screen.getByTitle(HANDLE);
  expect(handle.parentElement).toBe(pane());
  expect(content().contains(handle)).toBe(false);
});

test('a left-edge handle is clear of the scrollbar and needs no gutter', () => {
  localStorage.setItem(STORED, '480');
  render(<ResizablePane open prefKey={KEY} edge="start"><span>content</span></ResizablePane>);
  expect(pane().style.width).toBe('480px');
  expect(content().style.width).toBe('100%');
});
