import { describe, expect, test } from 'vitest';
import { checkStateToTristate, resolveTristateClick } from './tristate';

describe('resolveTristateClick', () => {
  test('plain: off→on, partial→on, on→off', () => {
    expect(resolveTristateClick('off')).toBe('on');
    expect(resolveTristateClick('partial')).toBe('on');
    expect(resolveTristateClick('on')).toBe('off');
  });

  test('Ctrl/Cmd: off→on, partial→off, on→off', () => {
    expect(resolveTristateClick('off', { ctrlKey: true })).toBe('on');
    expect(resolveTristateClick('partial', { ctrlKey: true })).toBe('off');
    expect(resolveTristateClick('on', { ctrlKey: true })).toBe('off');
    expect(resolveTristateClick('partial', { metaKey: true })).toBe('off');
  });
});

describe('checkStateToTristate', () => {
  test('maps checked / partial / unchecked', () => {
    expect(checkStateToTristate('checked')).toBe('on');
    expect(checkStateToTristate('partial')).toBe('partial');
    expect(checkStateToTristate('unchecked')).toBe('off');
  });
});
