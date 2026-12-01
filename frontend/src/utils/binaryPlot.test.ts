import { describe, expect, test } from 'vitest';
import type { Telegram } from '../hooks/useWebSocket';
import { binaryBitWidth, isBinaryLikeDpt, parseBinaryPlotValue } from './binaryPlot';

const base: Telegram = {
  timestamp: '2026-07-16T10:00:00.000Z',
  source_address: '1.1.1',
  target_address: '1/1/1',
  telegram_type: 'GroupValueWrite',
  dpt: null, dpt_main: null, dpt_sub: null, dpt_name: null,
  value_numeric: null, value_json: null, raw_data: null,
};

describe('binaryPlot', () => {
  test('DPT1 boolean is 1-bit', () => {
    const t = { ...base, dpt_main: 1, value_json: true };
    expect(isBinaryLikeDpt(t)).toBe(true);
    expect(binaryBitWidth(t)).toBe(1);
    expect(parseBinaryPlotValue(t)).toEqual({ packed: 1, bitWidth: 1 });
  });

  test('DPT2 decoded object packs control|value bits', () => {
    const t = {
      ...base,
      dpt_main: 2,
      dpt_sub: 1,
      value_json: { control: true, value: 'on' } as unknown as Record<string, unknown>,
    };
    expect(isBinaryLikeDpt(t)).toBe(true);
    expect(binaryBitWidth(t)).toBe(2);
    expect(parseBinaryPlotValue(t)).toEqual({ packed: 3, bitWidth: 2 });
  });

  test('DPT2 value_numeric nibble is used when object is absent', () => {
    const t = { ...base, dpt_main: 2, dpt_sub: 1, value_numeric: 2 };
    expect(parseBinaryPlotValue(t)).toEqual({ packed: 2, bitWidth: 2 });
  });

  test('override 2.001 on untyped GA', () => {
    const t = {
      ...base,
      value_json: { control: false, value: 'off' } as unknown as Record<string, unknown>,
    };
    expect(isBinaryLikeDpt(t, '2.001')).toBe(true);
    expect(parseBinaryPlotValue(t, '2.001')).toEqual({ packed: 0, bitWidth: 2 });
  });
});
