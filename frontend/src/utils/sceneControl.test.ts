import { describe, expect, it } from 'vitest';
import type { Telegram } from '../hooks/useWebSocket';
import { isSceneDpt, parseSceneControl } from './sceneControl';

const base: Telegram = {
  timestamp: '2026-07-16T10:00:00.000Z',
  source_address: '1.1.1',
  target_address: '1/1/1',
  telegram_type: 'GroupValueWrite',
  dpt: null, dpt_main: null, dpt_sub: null, dpt_name: null,
  value_numeric: null, value_json: null, raw_data: null,
};

describe('sceneControl', () => {
  it('detects DPT 18 from main and parses learn + scene', () => {
    const t: Telegram = {
      ...base,
      dpt_main: 18,
      dpt_sub: 1,
      value_json: { scene_number: 2, learn: true } as unknown as Record<string, unknown>,
    };
    expect(isSceneDpt(t)).toBe(true);
    expect(parseSceneControl(t)).toEqual({ scene: 2, learn: true });
  });

  it('treats DPT 17 as recall even if learn is present', () => {
    const t: Telegram = {
      ...base,
      dpt_main: 17,
      dpt_sub: 1,
      value_json: { scene_number: 5, learn: true } as unknown as Record<string, unknown>,
    };
    expect(parseSceneControl(t)).toEqual({ scene: 5, learn: false });
  });

  it('decodes a raw scene-control byte', () => {
    // 0x81 = learn + scene 2 ((0x01)+1)
    const t: Telegram = {
      ...base,
      dpt_main: 18,
      dpt_sub: 1,
      value_json: [0x81] as unknown as Record<string, unknown>,
    };
    expect(parseSceneControl(t)).toEqual({ scene: 2, learn: true });
  });

  it('uses override 18.001 for untyped GAs', () => {
    const t: Telegram = {
      ...base,
      value_json: [0x00] as unknown as Record<string, unknown>,
    };
    expect(isSceneDpt(t, '18.001')).toBe(true);
    expect(parseSceneControl(t, '18.001')).toEqual({ scene: 1, learn: false });
  });
});
