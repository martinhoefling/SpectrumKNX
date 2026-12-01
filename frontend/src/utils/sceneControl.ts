import type { Telegram } from '../hooks/useWebSocket';
import { formatDpt } from './knxSend';

/** Parsed DPT 17/18 scene control (scene 1–64; learn = store). */
export interface SceneControlValue {
  scene: number;
  /** True = store/learn (DPT 18); false = recall/activate. */
  learn: boolean;
}

function dptKey(t: Telegram, override?: string): string | undefined {
  if (override) return override;
  if (t.dpt_main == null) return undefined;
  return formatDpt(t.dpt_main, t.dpt_sub) || undefined;
}

/** True when this telegram is scene number (17) or scene control (18). */
export function isSceneDpt(t: Telegram, override?: string): boolean {
  if (t.dpt_main === 17 || t.dpt_main === 18) return true;
  const key = dptKey(t, override);
  if (key && (key.startsWith('17.') || key.startsWith('18.') || key === '17' || key === '18')) {
    return true;
  }
  const json = t.value_json;
  return !!(
    json
    && typeof json === 'object'
    && !Array.isArray(json)
    && 'scene_number' in (json as object)
  );
}

/**
 * Scene number + learn bit from a decoded telegram or raw scene byte.
 * Returns null when the payload cannot be read as a scene.
 */
export function parseSceneControl(t: Telegram, override?: string): SceneControlValue | null {
  if (!isSceneDpt(t, override)) return null;

  const json = t.value_json;
  if (json && typeof json === 'object' && !Array.isArray(json)) {
    const obj = json as { scene_number?: unknown; learn?: unknown };
    const scene = Number(obj.scene_number);
    if (Number.isFinite(scene) && scene >= 1 && scene <= 64) {
      // DPT 17 has no learn bit — treat as recall.
      const learn = t.dpt_main === 17 ? false : Boolean(obj.learn);
      return { scene, learn };
    }
  }

  // Raw single-byte payload (untyped GA + override, or undecoded).
  let byte: number | null = null;
  if (Array.isArray(json) && json.length >= 1 && typeof json[0] === 'number') {
    byte = json[0];
  } else if (typeof json === 'number') {
    byte = json;
  } else if (typeof t.value_numeric === 'number' && t.dpt_main === 17) {
    // Decoded scene number only (1–64).
    const scene = t.value_numeric;
    if (scene >= 1 && scene <= 64) return { scene, learn: false };
  }

  if (byte == null || !Number.isFinite(byte)) return null;
  const b = byte & 0xff;
  return {
    scene: (b & 0x3f) + 1,
    learn: t.dpt_main === 17 ? false : (b & 0x80) !== 0,
  };
}
