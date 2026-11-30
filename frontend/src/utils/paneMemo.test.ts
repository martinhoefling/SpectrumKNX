import { describe, it, expect } from 'vitest';
import { panePropsEqual } from './paneMemo';

const onChange = () => {};
const a = { sources: { '1.1.1': 1 } };
const b = { sources: { '1.1.1': 2 } };

describe('panePropsEqual', () => {
  it('treats unchanged props as equal', () => {
    expect(panePropsEqual({ active: true, counts: a, onChange }, { active: true, counts: a, onChange })).toBe(true);
  });

  it('renders an open pane for new counts', () => {
    expect(panePropsEqual({ active: true, counts: a }, { active: true, counts: b })).toBe(false);
    // `active` absent counts as open.
    expect(panePropsEqual({ counts: a }, { counts: b })).toBe(false);
  });

  it('skips new counts while the pane is closed', () => {
    expect(panePropsEqual({ active: false, counts: a }, { active: false, counts: b })).toBe(true);
  });

  it('skips new telegrams while the pane is closed', () => {
    const t1 = [{ source_address: '1.1.1', target_address: '0/1/2' }];
    const t2 = [{ source_address: '1.1.1', target_address: '0/1/3' }];
    expect(panePropsEqual(
      { active: false, counts: a, telegrams: t1 },
      { active: false, counts: a, telegrams: t2 },
    )).toBe(true);
    expect(panePropsEqual(
      { active: true, counts: a, telegrams: t1 },
      { active: true, counts: a, telegrams: t2 },
    )).toBe(false);
  });

  it('renders a closed pane for any other prop', () => {
    expect(panePropsEqual(
      { active: false, counts: a, search: 'x' },
      { active: false, counts: b, search: 'y' },
    )).toBe(false);
  });

  it('renders when the pane opens or closes', () => {
    expect(panePropsEqual({ active: false, counts: a }, { active: true, counts: b })).toBe(false);
    expect(panePropsEqual({ active: true, counts: a }, { active: false, counts: a })).toBe(false);
  });

  it('renders when a prop is added or dropped', () => {
    expect(panePropsEqual<{ active: boolean; extra?: number }>({ active: true }, { active: true, extra: 1 })).toBe(false);
    expect(panePropsEqual<{ active: boolean; extra?: number }>({ active: true, extra: 1 }, { active: true })).toBe(false);
  });
});
