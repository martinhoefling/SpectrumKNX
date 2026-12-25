import { describe, expect, test } from 'vitest';
import {
  pauseModeForListFollow,
  pauseModeOnListArrival,
  pauseModeForToggle,
  cachePausedForMode,
  type PauseMode,
} from './bufferPauseMode';

describe('pauseModeOnListArrival (M7)', () => {
  test('landing on a following list resumes an auto-pause', () => {
    expect(pauseModeOnListArrival('auto', true)).toBe('playing');
  });

  test('landing on a following list keeps playing and a latched manual pause', () => {
    expect(pauseModeOnListArrival('playing', true)).toBe('playing');
    expect(pauseModeOnListArrival('manual', true)).toBe('manual');
  });

  test('landing on a list that does not follow leaves the pause as it is', () => {
    expect(pauseModeOnListArrival('playing', false)).toBe('playing');
    expect(pauseModeOnListArrival('auto', false)).toBe('auto');
    expect(pauseModeOnListArrival('manual', false)).toBe('manual');
  });
});

describe('pauseModeForListFollow', () => {
  test('unfollow while playing → auto-pause', () => {
    expect(pauseModeForListFollow('playing', false)).toBe('auto');
  });

  test('follow while auto-paused → resume playing', () => {
    expect(pauseModeForListFollow('auto', true)).toBe('playing');
  });

  test('manual pause latches across follow on/off', () => {
    expect(pauseModeForListFollow('manual', true)).toBe('manual');
    expect(pauseModeForListFollow('manual', false)).toBe('manual');
  });

  test('stay auto while still unfollowed', () => {
    expect(pauseModeForListFollow('auto', false)).toBe('auto');
  });

  test('stay playing while still following', () => {
    expect(pauseModeForListFollow('playing', true)).toBe('playing');
  });
});

describe('pauseModeForToggle', () => {
  test('Pause from playing latches as manual', () => {
    expect(pauseModeForToggle('playing')).toBe('manual');
  });

  test('while paused, Pause icon toggles auto ↔ manual', () => {
    expect(pauseModeForToggle('auto')).toBe('manual');
    expect(pauseModeForToggle('manual')).toBe('auto');
  });
});

describe('cachePausedForMode', () => {
  test('frozen in auto and manual; playing flushes', () => {
    expect(cachePausedForMode('playing')).toBe(false);
    expect(cachePausedForMode('auto')).toBe(true);
    expect(cachePausedForMode('manual')).toBe(true);
  });

  test('edge flush / Play moves auto → playing without needing follow', () => {
    let mode: PauseMode = 'auto';
    expect(cachePausedForMode(mode)).toBe(true);
    mode = 'playing'; // onPauseFlush / toggle
    expect(cachePausedForMode(mode)).toBe(false);
  });

  test('manual latch survives follow; pause-icon toggles to auto without flushing', () => {
    let mode: PauseMode = pauseModeForToggle('playing');
    expect(mode).toBe('manual');
    expect(cachePausedForMode(mode)).toBe(true);
    mode = pauseModeForListFollow(mode, true);
    expect(mode).toBe('manual');
    expect(cachePausedForMode(mode)).toBe(true);
    mode = pauseModeForToggle(mode);
    expect(mode).toBe('auto');
    expect(cachePausedForMode(mode)).toBe(true);
  });
});
